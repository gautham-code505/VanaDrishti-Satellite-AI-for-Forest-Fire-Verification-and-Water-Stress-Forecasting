import { Role, User } from '../types/auth';

export type TabType =
  | 'reserve-today'
  | 'map'
  | 'alert-triage'
  | 'my-beat'
  | 'model-room'
  | 'incidents'
  | 'dispatch'
  | 'patrols'
  | 'water-tankers'
  | 'field-reports'
  | 'reports'
  | 'users'
  | 'audit-log'
  | 'settings';

export const ROLE_HOME_TAB: Record<Role, TabType> = {
  FIELD_DIRECTOR: 'reserve-today',
  RANGE_OFFICER: 'alert-triage',
  FIELD_STAFF: 'my-beat',
  ANALYST: 'model-room',
  VIEWER: 'reserve-today',
};

export const ROLE_TABS: Record<Role, TabType[]> = {
  FIELD_DIRECTOR: [
    'reserve-today',
    'map',
    'alert-triage',
    'incidents',
    'dispatch',
    'patrols',
    'water-tankers',
    'field-reports',
    'reports',
    'users',
    'audit-log',
  ],
  RANGE_OFFICER: [
    'alert-triage',
    'map',
    'incidents',
    'dispatch',
    'patrols',
    'water-tankers',
    'field-reports',
    'reports',
  ],
  FIELD_STAFF: ['my-beat', 'map', 'field-reports'],
  ANALYST: ['model-room', 'map', 'field-reports', 'reports', 'audit-log'],
  VIEWER: ['reserve-today', 'map', 'model-room', 'water-tankers'],
};

export const ROLE_DISPLAY: Record<
  Role,
  { label: string; summary: string }
> = {
  FIELD_DIRECTOR: {
    label: 'Field Director',
    summary: 'Full reserve oversight, aerial tanker dispatch, user management and audit log.',
  },
  RANGE_OFFICER: {
    label: 'Range Officer',
    summary: 'Triage alerts, manage incidents, dispatch ground/drone crews and schedule patrols.',
  },
  FIELD_STAFF: {
    label: 'Field Staff',
    summary: 'Start/complete beat patrols, verify fire alerts on foot and report 1 km water cells.',
  },
  ANALYST: {
    label: 'Analyst',
    summary: 'Inspect model metrics, field-vs-model agreement, reports and audit trail across reserves.',
  },
  VIEWER: {
    label: 'Viewer',
    summary: 'Read-only overview of reserve status, map, model room and tanker priority list.',
  },
};

export function formatUserArea(user: Pick<User, 'reserve' | 'rangeName' | 'beatId'>): string {
  if (!user.reserve) return 'All reserves';
  const parts = [user.reserve];
  if (user.rangeName) parts.push(user.rangeName);
  if (user.beatId) parts.push(user.beatId);
  return parts.join(' · ');
}
