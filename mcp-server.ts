import type { Env } from './push-cron-worker';

const SUPABASE_PROJECT = 'iingjvendniofimqotlb';
const AUTH_ISSUER = `https://${SUPABASE_PROJECT}.supabase.co/auth/v1`;
const RESOURCE = 'https://prime-meet.oghenetegaumunadi.workers.dev/mcp';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}

function getConfig(env: Env) {
  return {
    url: (env.SUPABASE_URL || env.VITE_SUPABASE_URL || `https://${SUPABASE_PROJECT}.supabase.co`).replace(/\/$/, ''),
    anon: (env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim(),
  };
}

async function authenticate(request: Request, env: Env) {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  const { url, anon } = getConfig(env);
  if (!token || !anon) return null;
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anon, authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const user = await response.json() as { id?: string; email?: string };
  return user.id ? { id: user.id, email: user.email || '' } : null;
}

async function db(env: Env, token: string, path: string, init: RequestInit = {}) {
  const { url, anon } = getConfig(env);
  const headers = new Headers(init.headers);
  headers.set('apikey', anon);
  headers.set('authorization', `Bearer ${token}`);
  headers.set('content-type', 'application/json');
  headers.set('accept', 'application/json');
  return fetch(`${url}/rest/v1/${path}`, { ...init, headers });
}

const tools = [
  { name: 'list_meetings', description: 'List the authenticated user’s PrimeMeet meetings. Optional date range and status filters.', inputSchema: { type: 'object', properties: { from_date: { type: 'string', description: 'Inclusive YYYY-MM-DD' }, to_date: { type: 'string', description: 'Inclusive YYYY-MM-DD' }, status: { type: 'string', enum: ['Scheduled', 'Completed', 'Cancelled'] } }, additionalProperties: false } },
  { name: 'get_meeting', description: 'Get one of the authenticated user’s meetings by ID.', inputSchema: { type: 'object', properties: { meeting_id: { type: 'string' } }, required: ['meeting_id'], additionalProperties: false } },
  { name: 'create_meeting', description: 'Create a meeting in the authenticated user’s PrimeMeet calendar.', inputSchema: { type: 'object', properties: { title: { type: 'string' }, client_company: { type: 'string' }, contact_person: { type: 'string' }, contact_email: { type: 'string' }, category: { type: 'string', enum: ['Discovery','Product Demonstration','POC Review','Technical Discussion','Proposal Presentation','Follow-up','Internal Meeting'] }, meeting_date: { type: 'string', description: 'YYYY-MM-DD' }, start_time: { type: 'string', description: 'HH:mm' }, end_time: { type: 'string', description: 'HH:mm' }, physical_location: { type: 'string' }, online_url: { type: 'string' }, agenda: { type: 'string' }, notes: { type: 'string' }, reminder_minutes: { type: 'number' }, status: { type: 'string', enum: ['Scheduled','Completed'] } }, required: ['title','meeting_date','start_time','end_time'], additionalProperties: false } },
  { name: 'update_meeting', description: 'Update an existing meeting owned by the authenticated user.', inputSchema: { type: 'object', properties: { meeting_id: { type: 'string' }, title: { type: 'string' }, client_company: { type: 'string' }, contact_person: { type: 'string' }, contact_email: { type: 'string' }, category: { type: 'string' }, meeting_date: { type: 'string' }, start_time: { type: 'string' }, end_time: { type: 'string' }, physical_location: { type: 'string' }, online_url: { type: 'string' }, agenda: { type: 'string' }, notes: { type: 'string' }, reminder_minutes: { type: 'number' }, status: { type: 'string', enum: ['Scheduled','Completed','Cancelled'] } }, required: ['meeting_id'], additionalProperties: false } },
  { name: 'cancel_meeting', description: 'Cancel a meeting by marking its status Cancelled; it is not permanently deleted.', inputSchema: { type: 'object', properties: { meeting_id: { type: 'string' } }, required: ['meeting_id'], additionalProperties: false } },
  { name: 'check_availability', description: 'Check whether the authenticated user has overlapping scheduled meetings in a date and time window.', inputSchema: { type: 'object', properties: { meeting_date: { type: 'string' }, start_time: { type: 'string' }, end_time: { type: 'string' }, exclude_meeting_id: { type: 'string' } }, required: ['meeting_date','start_time','end_time'], additionalProperties: false } },
];

function textResult(value: unknown) {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

async function callTool(name: string, args: Record<string, unknown>, env: Env, token: string, userId: string) {
  const esc = (s: unknown) => encodeURIComponent(String(s ?? ''));
  if (name === 'list_meetings') {
    const filters = [`user_id=eq.${esc(userId)}`, 'select=*', 'order=meeting_date.asc,start_time.asc'];
    if (args.from_date) filters.push(`meeting_date=gte.${esc(args.from_date)}`);
    if (args.to_date) filters.push(`meeting_date=lte.${esc(args.to_date)}`);
    if (args.status) filters.push(`status=eq.${esc(args.status)}`);
    const r = await db(env, token, `meetings?${filters.join('&')}`);
    return r.ok ? textResult(await r.json()) : textResult({ error: await r.text() });
  }
  if (name === 'get_meeting') {
    const r = await db(env, token, `meetings?id=eq.${esc(args.meeting_id)}&user_id=eq.${esc(userId)}&select=*`);
    const rows = r.ok ? await r.json() as unknown[] : [];
    return textResult(rows[0] || { error: 'Meeting not found.' });
  }
  if (name === 'check_availability') {
    if (String(args.end_time) <= String(args.start_time)) return textResult({ error: 'End time must be later than start time.' });
    const filters = [`user_id=eq.${esc(userId)}`, `meeting_date=eq.${esc(args.meeting_date)}`, 'status=eq.Scheduled', `start_time=lt.${esc(args.end_time)}`, `end_time=gt.${esc(args.start_time)}`, 'select=id,title,client_company,start_time,end_time'];
    if (args.exclude_meeting_id) filters.push(`id=neq.${esc(args.exclude_meeting_id)}`);
    const r = await db(env, token, `meetings?${filters.join('&')}`);
    const rows = r.ok ? await r.json() as unknown[] : [];
    return textResult({ available: rows.length === 0, conflicts: rows });
  }
  if (name === 'create_meeting') {
    const required = ['title','meeting_date','start_time','end_time'];
    if (required.some(k => !String(args[k] ?? '').trim())) return textResult({ error: 'Title, date, start time and end time are required.' });
    if (String(args.end_time) <= String(args.start_time)) return textResult({ error: 'End time must be later than start time.' });
    const payload: Record<string, unknown> = {
      user_id: userId, title: String(args.title).trim(), client_company: args.client_company || '',
      contact_person: args.contact_person || '', contact_email: args.contact_email || '',
      category: args.category || 'Discovery', meeting_date: args.meeting_date,
      start_time: args.start_time, end_time: args.end_time, physical_location: args.physical_location || '',
      online_url: args.online_url || '', agenda: args.agenda || '', notes: args.notes || '',
      reminder_minutes: args.reminder_minutes ?? 15, status: args.status || 'Scheduled',
    };
    const r = await db(env, token, 'meetings?select=*', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(payload) });
    return textResult(r.ok ? await r.json() : { error: await r.text() });
  }
  if (name === 'update_meeting' || name === 'cancel_meeting') {
    const id = esc(args.meeting_id);
    const payload: Record<string, unknown> = name === 'cancel_meeting' ? { status: 'Cancelled' } : {};
    if (name === 'update_meeting') {
      const map: Record<string, string> = { title:'title', client_company:'client_company', contact_person:'contact_person', contact_email:'contact_email', category:'category', meeting_date:'meeting_date', start_time:'start_time', end_time:'end_time', physical_location:'physical_location', online_url:'online_url', agenda:'agenda', notes:'notes', reminder_minutes:'reminder_minutes', status:'status' };
      for (const [key, column] of Object.entries(map)) if (args[key] !== undefined) payload[column] = args[key];
      if (Object.keys(payload).length === 0) return textResult({ error: 'No update fields supplied.' });
      if (payload.start_time && payload.end_time && String(payload.end_time) <= String(payload.start_time)) return textResult({ error: 'End time must be later than start time.' });
    }
    const r = await db(env, token, `meetings?id=eq.${id}&user_id=eq.${esc(userId)}&select=*`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(payload) });
    const rows = r.ok ? await r.json() as unknown[] : [];
    return textResult(r.ok ? (rows[0] || { error: 'Meeting not found.' }) : { error: await r.text() });
  }
  return textResult({ error: `Unknown tool: ${name}` });
}

export async function handleMcpRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const base = url.origin;
  if (url.pathname === '/.well-known/oauth-protected-resource/mcp' || url.pathname === '/.well-known/oauth-protected-resource') {
    return json({ resource: RESOURCE, authorization_servers: [AUTH_ISSUER], bearer_methods_supported: ['header'], scopes_supported: ['openid','email','profile'] });
  }
  if (url.pathname !== '/mcp') return json({ error: 'Not found' }, 404);
  if (request.method === 'GET') return new Response('MCP Streamable HTTP endpoint. Send JSON-RPC POST requests.', { headers: { 'content-type': 'text/plain' } });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'GET, POST' } });
  const user = await authenticate(request, env);
  if (!user) return json({ error: 'Unauthorized', error_description: 'A valid Supabase OAuth access token is required.' }, 401, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` });
  let body: { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
  try { body = await request.json() as typeof body; } catch { return json({ error: 'Invalid JSON' }, 400); }
  const id = body.id ?? null;
  if (body.jsonrpc !== '2.0' || !body.method) return json({ jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid Request' } });
  if (body.method === 'initialize') return json({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'primemeet', version: '0.1.0' } } });
  if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
  if (body.method === 'ping') return json({ jsonrpc: '2.0', id, result: {} });
  if (body.method === 'tools/list') return json({ jsonrpc: '2.0', id, result: { tools } });
  if (body.method === 'tools/call') {
    const p = body.params || {};
    const name = String(p.name || '');
    const args = (p.arguments && typeof p.arguments === 'object' ? p.arguments : {}) as Record<string, unknown>;
    if (!tools.some(t => t.name === name)) return json({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown tool' } });
    const result = await callTool(name, args, env, request.headers.get('authorization')!.replace(/^Bearer\s+/i, '').trim(), user.id);
    return json({ jsonrpc: '2.0', id, result });
  }
  return json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
}
