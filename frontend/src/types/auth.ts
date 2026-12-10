export type Role =
  | 'FIELD_DIRECTOR'
  | 'RANGE_OFFICER'
  | 'FIELD_STAFF'
  | 'ANALYST'
  | 'VIEWER';

export interface User {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  reserve: string | null;
  rangeName: string | null;
  beatId: string | null;
  active: boolean;
}

export interface TokenResponse {
  accessToken: string;
  tokenType: string;
  expiresAt: string;
  user: User;
}

export interface UserCreatePayload {
  username: string;
  displayName: string;
  password: string;
  role: 'RANGE_OFFICER' | 'FIELD_STAFF' | 'VIEWER';
  rangeName?: string;
  beatId?: string;
}

export type FireVerdict = 'FIRE' | 'NO_FIRE' | 'CANNOT_REACH';
export type WaterVerdict = 'OK' | 'LOW' | 'DRY';

export interface FieldReportCreatePayload {
  kind: 'FIRE' | 'WATER';
  alertId?: string;
  incidentId?: string;
  cellId?: string;
  verdict: FireVerdict | WaterVerdict;
  note: string;
}

export interface FieldReport {
  id: string;
  kind: 'FIRE' | 'WATER';
  alertId: string | null;
  incidentId: string | null;
  cellId: string | null;
  eventId?: string | null;
  verdict: string;
  note: string;
  reserve: string | null;
  username: string;
  createdAt: string;
}

export interface AgreementMatrixRow {
  FIRE: number;
  NO_FIRE: number;
}

export interface AgreementSummary {
  n: number;
  agree: number;
  agreement: number | null;
  matrix: {
    verified: AgreementMatrixRow;
    uncertain: AgreementMatrixRow;
    likely_false: AgreementMatrixRow;
  };
}

export interface AuditEntry {
  id: number;
  at: string;
  username: string;
  role: Role;
  action: string;
  targetType: string | null;
  targetId: string | null;
  reserve: string | null;
  detail: string;
}
