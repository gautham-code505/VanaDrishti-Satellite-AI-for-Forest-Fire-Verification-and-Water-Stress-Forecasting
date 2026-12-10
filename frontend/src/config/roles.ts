import { Role, User } from '../types/auth';

export type TabType =
  | 'inbox'
  | 'reserve-today'
  | 'map'
  | 'alert-triage'
  | 'my-beat'
  | 'model-room'
  | 'hand-check'
  | 'incidents'
  | 'dispatch'
  | 'patrols'
  | 'water-tankers'
  | 'field-reports'
  | 'reports'
  | 'users'
  | 'audit-log'
  | 'settings';

export type NavSection = 'OPERATIONS' | 'FIELD' | 'ANALYSIS' | 'ADMIN';

export const NAV_SECTION_ORDER: NavSection[] = [
  'OPERATIONS',
  'FIELD',
  'ANALYSIS',
  'ADMIN',
];

export const TAB_META: Record<
  TabType,
  { label: string; staffLabel?: string; section: NavSection }
> = {
  inbox: { label: 'Inbox', section: 'OPERATIONS' },
  'reserve-today': { label: 'Reserve Today', section: 'OPERATIONS' },
  'alert-triage': { label: 'Alert Triage', section: 'OPERATIONS' },
  map: { label: 'Map', section: 'OPERATIONS' },
  incidents: { label: 'Incidents', section: 'OPERATIONS' },
  dispatch: { label: 'Dispatch', section: 'OPERATIONS' },
  'my-beat': { label: 'My Beat Today', section: 'FIELD' },
  patrols: { label: 'Patrols', section: 'FIELD' },
  'water-tankers': { label: 'Water Tankers', section: 'FIELD' },
  'field-reports': {
    label: 'Field Reports',
    staffLabel: 'Report Fire / Water',
    section: 'FIELD',
  },
  'model-room': { label: 'Model Room', section: 'ANALYSIS' },
  'hand-check': { label: 'Hand Check', section: 'ANALYSIS' },
  reports: { label: 'Reports', section: 'ANALYSIS' },
  users: { label: 'Users', section: 'ADMIN' },
  'audit-log': { label: 'Audit Log', section: 'ADMIN' },
  settings: { label: 'Settings', section: 'ADMIN' },
};

export const ROLE_HOME_TAB: Record<Role, TabType> = {
  FIELD_DIRECTOR: 'reserve-today',
  RANGE_OFFICER: 'alert-triage',
  FIELD_STAFF: 'my-beat',
  ANALYST: 'model-room',
  VIEWER: 'reserve-today',
};

export const ROLE_TABS: Record<Role, TabType[]> = {
  FIELD_DIRECTOR: [
    'inbox',
    'reserve-today',
    'alert-triage',
    'map',
    'incidents',
    'dispatch',
    'patrols',
    'water-tankers',
    'field-reports',
    'model-room',
    'reports',
    'users',
    'audit-log',
  ],
  RANGE_OFFICER: [
    'inbox',
    'alert-triage',
    'map',
    'incidents',
    'dispatch',
    'patrols',
    'water-tankers',
    'field-reports',
    'reports',
  ],
  FIELD_STAFF: ['inbox', 'my-beat', 'map', 'field-reports'],
  ANALYST: ['inbox', 'model-room', 'hand-check', 'map', 'field-reports', 'reports', 'audit-log'],
  VIEWER: ['inbox', 'reserve-today', 'map', 'model-room', 'water-tankers'],
};

export const ROLE_DISPLAY: Record<Role, { label: string; summary: string }> = {
  FIELD_DIRECTOR: {
    label: 'Field Director',
    summary:
      'Full reserve oversight, aerial tanker dispatch, user management and audit log.',
  },
  RANGE_OFFICER: {
    label: 'Range Officer',
    summary:
      'Triage alerts, manage incidents, dispatch ground/drone crews and schedule patrols.',
  },
  FIELD_STAFF: {
    label: 'Field Staff',
    summary:
      'Start/complete beat patrols, verify fire alerts on foot and report 1 km water cells.',
  },
  ANALYST: {
    label: 'Analyst',
    summary:
      'Inspect model metrics, field-vs-model agreement, reports and audit trail across reserves.',
  },
  VIEWER: {
    label: 'Viewer',
    summary:
      'Read-only overview of reserve status, map, model room and tanker priority list.',
  },
};

export function formatUserArea(
  user: Pick<User, 'reserve' | 'rangeName' | 'beatId'>
): string {
  if (!user.reserve) return 'All reserves';
  const parts = [user.reserve];
  if (user.rangeName) parts.push(user.rangeName);
  if (user.beatId) parts.push(user.beatId);
  return parts.join(' · ');
}

export function formatBreadcrumbReserve(reserve: string | null | undefined): string {
  if (!reserve) return 'All reserves';
  return reserve.endsWith('TR') ? reserve : `${reserve} TR`;
}

export function getInitials(displayName: string): string {
  const tokens = displayName
    .replace(/,/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return 'VD';
  if (tokens.length === 1) return tokens[0].slice(0, 2).toUpperCase();
  return `${tokens[0][0]}${tokens[tokens.length - 1][0]}`.toUpperCase();
}
