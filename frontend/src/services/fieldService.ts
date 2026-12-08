import {
  AgreementSummary,
  FieldReport,
  FieldReportCreatePayload,
} from '../types/auth';
import { apiRequest } from './apiClient';

export function listFieldReports(params?: {
  kind?: 'FIRE' | 'WATER';
  reserve?: string;
}): Promise<FieldReport[]> {
  const sp = new URLSearchParams();
  if (params?.kind) sp.set('kind', params.kind);
  if (params?.reserve) sp.set('reserve', params.reserve);
  const qs = sp.toString();
  return apiRequest<FieldReport[]>(`/api/field-reports${qs ? `?${qs}` : ''}`);
}

export function createFieldReport(payload: FieldReportCreatePayload): Promise<FieldReport> {
  return apiRequest<FieldReport>('/api/field-reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchFieldAgreement(reserve?: string): Promise<AgreementSummary> {
  const qs = reserve ? `?reserve=${encodeURIComponent(reserve)}` : '';
  return apiRequest<AgreementSummary>(`/api/field-reports/agreement${qs}`);
}
