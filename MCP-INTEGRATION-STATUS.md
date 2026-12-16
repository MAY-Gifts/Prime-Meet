# PrimeMeet ChatGPT MCP integration — implementation status

This is an initial backend implementation draft, not a production-ready release.

## Included
- A Cloudflare Worker `/mcp` JSON-RPC endpoint.
- Supabase Auth bearer-token validation through `/auth/v1/user`.
- MCP tools: `list_meetings`, `get_meeting`, `create_meeting`, `update_meeting`, `cancel_meeting`, and `check_availability`.
- User identity is derived from the validated access token. Tool arguments cannot select another `user_id`.
- Database requests use the Supabase anon key plus the user's bearer token, so database Row Level Security remains in force.
- Cancellation updates `status` to `Cancelled`; it does not hard-delete the row.
- Existing Worker push and cron routes are retained.

## Required before deployment
1. Complete and test the Supabase OAuth consent route using the Supabase OAuth server SDK (`getAuthorizationDetails`, `approveAuthorization`, and `denyAuthorization`).
2. Verify the exact OAuth authorization-server metadata and issuer values against this project's live Supabase discovery document. Do not assume scopes or issuer values.
3. Implement and test reminder reconciliation for MCP-created and MCP-updated meetings. The current draft writes the meeting row but does not yet sync `reminders` and `scheduled_notifications`; therefore push reminders may not be scheduled for meetings created through MCP.
4. Add strict input validation for all fields, URL validation, date/time validation, and conflict checks before writes.
5. Run TypeScript checks, unit/integration tests, and MCP Inspector tests against a staging deployment.
6. Confirm the Supabase OAuth client registration, redirect URI, and required scopes from the actual ChatGPT client.
7. Review RLS policies for `meetings` and related reminder tables.

## Security notes
- Do not expose or use the Supabase service-role key in the MCP request path.
- Do not accept `user_id` from MCP tool arguments.
- Keep the OAuth access token in the Authorization header only; never log it.
- Do not deploy this draft to the live Worker until the required checks above pass.

## Endpoint
`https://prime-meet.oghenetegaumunadi.workers.dev/mcp`

Protected resource metadata:
`https://prime-meet.oghenetegaumunadi.workers.dev/.well-known/oauth-protected-resource/mcp`

The MCP transport currently implements JSON responses for JSON-RPC requests. It still needs full Streamable HTTP conformance testing before use with a production client.
