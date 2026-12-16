import type { Meeting, UserProfile } from '../types/meeting';
import { toLocalDateString } from '../utils/meetingUtils';

function offsetDate(base: Date, dayDelta: number): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayDelta);
  return toLocalDateString(d);
}

export const DEFAULT_PROFILE_AVATAR =
  '/src/assets/images/avatar_presales_user_1796838396780.jpg';

export function createDefaultProfile(
  id = 'local-presales-user',
  email = 'elena.vance@primemeet.app',
  fullName = 'Elena Vance'
): UserProfile {
  const detectedTimezone =
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles'
      : 'America/Los_Angeles';

  return {
    id,
    email,
    fullName,
    roleTitle: 'Principal Solutions Architect',
    timezone: detectedTimezone,
    defaultReminderMinutes: 15,
    defaultDurationMinutes: 45,
    weekStartsOn: 1,
    browserNotificationsEnabled: true,
    emailRemindersEnabled: false,
    avatarUrl: DEFAULT_PROFILE_AVATAR,
  };
}

export function createSampleMeetings(userId = 'local-presales-user', now: Date = new Date()): Meeting[] {
  const today = offsetDate(now, 0);
  const tomorrow = offsetDate(now, 1);
  const plus2 = offsetDate(now, 2);
  const plus3 = offsetDate(now, 3);
  const plus5 = offsetDate(now, 5);
  const minus1 = offsetDate(now, -1);
  const minus2 = offsetDate(now, -2);
  const minus4 = offsetDate(now, -4);
  const isoNow = now.toISOString();

  return [
    {
      id: 'mtg-101',
      userId,
      title: 'Enterprise Data Fabric Discovery',
      clientCompany: 'Meridian Financial Group',
      contactPerson: 'Marcus Sterling',
      contactEmail: 'm.sterling@meridianfg.com',
      category: 'Discovery',
      date: today,
      startTime: '09:30',
      endTime: '10:30',
      physicalLocation: '',
      onlineUrl: 'https://meet.google.com/mfg-disc-204',
      agenda:
        '1. Map legacy warehouse bottlenecks\n2. Identify Q1 compliance & residency constraints\n3. Align on POC success criteria',
      notes: 'VP of Data Engineering joining for first 20 mins. Focus on SOC2 Type II audit trail.',
      reminderMinutes: 15,
      status: 'Completed',
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'mtg-102',
      userId,
      title: 'Live Platform Walkthrough & RBAC Demo',
      clientCompany: 'Kestrel BioLabs',
      contactPerson: 'Dr. Priya Nair',
      contactEmail: 'pnair@kestrelbio.org',
      category: 'Product Demonstration',
      date: today,
      startTime: '13:30',
      endTime: '14:30',
      physicalLocation: '',
      onlineUrl: 'https://zoom.us/j/9841120394',
      agenda:
        '1. Multi-region workspace isolation\n2. SSO + SCIM provisioning demo\n3. Audit log export API',
      notes: 'Prepare custom healthcare dataset in staging tenant before call.',
      reminderMinutes: 30,
      status: 'Scheduled',
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'mtg-103',
      userId,
      title: 'POC Architecture & Latency Sign-off',
      clientCompany: 'Northstar Logistics',
      contactPerson: 'Henrik Lindqvist',
      contactEmail: 'hlindqvist@northstar-freight.eu',
      category: 'POC Review',
      date: today,
      startTime: '16:00',
      endTime: '16:45',
      physicalLocation: '200 Spear St, Suite 1400, San Francisco',
      onlineUrl: 'https://teams.microsoft.com/l/meetup-join/northstar',
      agenda:
        '1. Review p99 ingestion benchmark results\n2. Confirm failover SLA targets\n3. Next steps for security questionnaire',
      notes: 'Account Executive David Chen will co-host on-site.',
      reminderMinutes: 15,
      status: 'Scheduled',
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'mtg-104',
      userId,
      title: 'Kafka Connector & Webhook Architecture',
      clientCompany: 'Aether Retail Systems',
      contactPerson: 'Sofia Alvarez',
      contactEmail: 'salvarez@aetherretail.com',
      category: 'Technical Discussion',
      date: tomorrow,
      startTime: '10:00',
      endTime: '11:00',
      physicalLocation: '',
      onlineUrl: 'https://meet.google.com/aet-tech-881',
      agenda:
        '1. Schema registry integration pattern\n2. Backpressure & retry policies\n3. Dedicated VPC peering setup',
      notes: 'Share reference Terraform module during technical Q&A.',
      reminderMinutes: 60,
      status: 'Scheduled',
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'mtg-105',
      userId,
      title: 'Annual Licensing & Rollout Proposal',
      clientCompany: 'Cobalt Manufacturing',
      contactPerson: 'Jonathan Vance',
      contactEmail: 'jvance@cobaltmfg.com',
      category: 'Proposal Presentation',
      date: plus2,
      startTime: '11:00',
      endTime: '12:00',
      physicalLocation: 'Cobalt HQ, Building 4, Room Cedar',
      onlineUrl: 'https://zoom.us/j/7720194421',
      agenda:
        '1. Phase 1 & Phase 2 deployment timeline\n2. Volume tier pricing & enterprise support SLA\n3. Procurement timeline',
      notes: 'CFO and Head of IT Procurement attending.',
      reminderMinutes: 1440,
      status: 'Scheduled',
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'mtg-106',
      userId,
      title: 'Weekly Presales Deal Desk Sync',
      clientCompany: 'Internal — Solutions Team',
      contactPerson: 'Rachel Kim',
      contactEmail: 'rachel.kim@primemeet.app',
      category: 'Internal Meeting',
      date: plus3,
      startTime: '09:00',
      endTime: '09:45',
      physicalLocation: '',
      onlineUrl: 'https://meet.google.com/int-sync-309',
      agenda: '1. Review active Q4 POC blockers\n2. Engineering escalation prioritization',
      notes: 'Bring updated Meridian & Kestrel technical risk notes.',
      reminderMinutes: 15,
      status: 'Scheduled',
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'mtg-107',
      userId,
      title: 'Post-POC Security Questionnaire Follow-up',
      clientCompany: 'Solstice Energy Grid',
      contactPerson: 'Liam O’Connor',
      contactEmail: 'loconnor@solsticegrid.com',
      category: 'Follow-up',
      date: plus5,
      startTime: '14:30',
      endTime: '15:15',
      physicalLocation: '',
      onlineUrl: 'https://meet.google.com/sol-sec-512',
      agenda: '1. Confirm penetration test report sign-off\n2. Finalize mutual action plan',
      notes: 'All 42 InfoSec items answered prior to session.',
      reminderMinutes: 60,
      status: 'Scheduled',
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'mtg-108',
      userId,
      title: 'Initial Technical Qualification',
      clientCompany: 'Vanguard Maritime',
      contactPerson: 'Claire Beaumont',
      contactEmail: 'cbeaumont@vanguardmaritime.co.uk',
      category: 'Discovery',
      date: minus1,
      startTime: '11:00',
      endTime: '11:45',
      physicalLocation: '',
      onlineUrl: 'https://zoom.us/j/5519083321',
      agenda: '1. Assess fleet telemetry ingestion volume\n2. Identify key stakeholders',
      notes: 'Qualified for January technical demonstration.',
      reminderMinutes: 15,
      status: 'Completed',
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'mtg-109',
      userId,
      title: 'Sandbox API Rate Limit Review',
      clientCompany: 'Helios Payments',
      contactPerson: 'Devon Brooks',
      contactEmail: 'dbrooks@heliospay.io',
      category: 'Technical Discussion',
      date: minus2,
      startTime: '15:00',
      endTime: '16:00',
      physicalLocation: '',
      onlineUrl: 'https://meet.google.com/hel-api-119',
      agenda: '1. Burst throughput limits\n2. Idempotency key handling',
      notes: 'Sent updated Postman collection after meeting.',
      reminderMinutes: 30,
      status: 'Completed',
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'mtg-110',
      userId,
      title: 'Executive Sponsor Reschedule',
      clientCompany: 'Harborline Insurance',
      contactPerson: 'Nina Patel',
      contactEmail: 'npatel@harborline.com',
      category: 'Proposal Presentation',
      date: minus4,
      startTime: '13:00',
      endTime: '13:45',
      physicalLocation: '',
      onlineUrl: 'https://teams.microsoft.com/l/meetup-join/harborline',
      agenda: '1. Present phased rollout budget',
      notes: 'Cancelled due to client board offsite; rebooking for next week.',
      reminderMinutes: 15,
      status: 'Cancelled',
      createdAt: isoNow,
      updatedAt: isoNow,
    },
  ];
}
