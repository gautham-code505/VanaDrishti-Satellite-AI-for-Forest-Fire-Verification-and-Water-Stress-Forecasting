import { ReserveName } from './ml';
import { Role } from './auth';

export type EventFamily = 'FIRE' | 'WATER' | 'FOREST';

export type EventState =
  | 'NEW'
  | 'ASSIGNED'
  | 'VERIFYING'
  | 'RESOLVED'
  | 'FALSE_ALARM'
  | 'MERGED'
  | 'EXPIRED';

export type EventPriority = 'P1' | 'P2' | 'P3' | 'P4';

export type FireVerdictValue = 'FIRE' | 'NO_FIRE' | 'CANNOT_REACH';
export type WaterVerdictValue = 'DRY' | 'LOW' | 'OK';
export type ForestVerdictValue = 'CLEARED' | 'NATURAL' | 'CANNOT_REACH';
export type EventVerdictValue = FireVerdictValue | WaterVerdictValue | ForestVerdictValue;

export interface ClearingEventDetails {
  areaHa?: number;
  gladAgrees?: boolean;
  reasons?: string[];
  label?: string;
}

export interface FireEventDetails {
  alertId?: string;
  satellite?: string;
  reasons?: string[];
  labelCounts?: Record<string, number>;
  scored?: boolean;
  weatherLagDays?: number;
}

export interface WaterEventDetails {
  cellId?: string;
  daysToDry?: number | null;
  ciDays?: [number, number] | null;
  stress?: number;
  week?: string;
}

export interface InboxEvent {
  id: string;
  type: string;
  family: EventFamily;
  title: string;
  state: EventState;
  priority: EventPriority;
  priorityScore: number;
  priorityReason: string;
  observedAt: string;
  createdAt: string;
  updatedAt: string;
  lat: number;
  lng: number;
  cellId: string | null;
  reserve: ReserveName | string;
  rangeName: string | null;
  beatId: string | null;
  confidence: number | null;
  confidenceLow: number | null;
  confidenceHigh: number | null;
  confidenceMethod: string | null;
  label: string | null;
  sourceId: string;
  sources: string[];
  modelVersion: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  mergedCount: number;
  details: FireEventDetails &
    WaterEventDetails &
    ClearingEventDetails &
    Record<string, unknown>;
}

export interface EventVerdict {
  id: string;
  eventId: string;
  verdict: EventVerdictValue;
  note: string;
  username: string;
  role: Role;
  at: string;
  offlineCreatedAt: string | null;
  modelVersion: string | null;
  confidenceAtTime: number | null;
}

export interface EventHistoryItem {
  at: string;
  username: string;
  action: string;
  detail: string;
}

export interface EventAttachment {
  id: string;
  eventId: string;
  verdictId: string | null;
  kind: 'PHOTO' | 'VOICE';
  mime: string;
  sizeBytes: number;
  durationSeconds: number | null;
  username: string;
  at: string;
  offlineCreatedAt: string | null;
  url: string;
}

export interface AttachmentCreatePayload {
  kind: 'PHOTO' | 'VOICE';
  mime: string;
  dataBase64: string;
  durationSeconds?: number | null;
  clientId: string;
  offlineCreatedAt: string | null;
  verdictClientId?: string | null;
}

export interface InboxEventDetail extends InboxEvent {
  verdicts: EventVerdict[];
  history: EventHistoryItem[];
  attachments?: EventAttachment[];
  isOfflineCopy?: boolean;
  isSampleData?: boolean;
}

export interface EventsPageResponse {
  items: InboxEvent[];
  total: number;
  isSampleData?: boolean;
}

export interface EventAssignee {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  rangeName: string | null;
  beatId: string | null;
}

export interface GeoUnit {
  id: string;
  kind: 'RESERVE' | 'RANGE' | 'BEAT';
  name: string;
  parentId: string | null;
  reserve: string;
  bbox: [number, number, number, number] | null;
  geometry: GeoJSON.GeoJsonObject | null;
}

export interface DataSource {
  id: string;
  kind: string;
  name: string;
  version: string | null;
  lastSuccessAt: string | null;
  expectedEveryMinutes: number | null;
  stale: boolean;
  lagMinutes: number | null;
}

export interface IngestRunError {
  index: number;
  externalId: string;
  reason: string;
}

export interface IngestRun {
  id: string;
  sourceId: string;
  runId: string;
  status: 'ok' | 'partial' | 'failed';
  startedAt: string;
  finishedAt: string | null;
  received: number;
  created: number;
  merged: number;
  updated: number;
  skipped: number;
  rejected: number;
  errors: IngestRunError[];
}

export type ModelVersionStatus = 'live' | 'shadow' | 'retired';

export interface ModelVersion {
  version: string;
  family: string;
  status: ModelVersionStatus;
  createdAt: string;
  promotedAt: string | null;
  promotedBy: string | null;
  promoteReason: string | null;
  metrics: Record<string, unknown>;
  card: string;
}

export interface RangeComparison {
  rangeName: string;
  n: number;
  agreeLive: number | null;
  agreeShadow: number | null;
}

export interface PromotionGate {
  passed: boolean;
  reasons: string[];
}

export interface ModelComparison {
  shadowVersion: string;
  liveVersion: string | null;
  n: number;
  nFire: number;
  nNoFire: number;
  minLabels: number;
  minPerClass: number;
  brierLive: number | null;
  brierShadow: number | null;
  brierGain: number | null;
  brierGainLow: number | null;
  brierGainHigh: number | null;
  agreeLive: number | null;
  agreeShadow: number | null;
  byRange: RangeComparison[];
  cvAucDelta: number | null;
  gate: PromotionGate;
}

export interface ModelsResponse {
  items: ModelVersion[];
  comparison: ModelComparison | null;
}

export interface ModuleLayerSpec {
  id: string;
  kind: string;
  source: string;
}

export interface ModuleWidgetSpec {
  id: string;
  page: string;
  roles: Role[];
}

export interface ModuleInfo {
  id: string;
  name: string;
  eventTypes: string[];
  layers: ModuleLayerSpec[];
  widgets: ModuleWidgetSpec[];
}

export type StressLevel = 'normal' | 'moderate' | 'high' | 'severe';

export interface StressComponents {
  ndmi: number | null;
  rain: number | null;
  lst: number | null;
  water: number | null;
}

export interface StressForecast {
  waterLossNext: number;
  fireProbNext: number;
  skillVsClimatology: number;
}

export interface StressCellProperties {
  cell_id: string;
  reserve: string;
  index: number;
  level: StressLevel;
  components: StressComponents;
  forecast: StressForecast | null;
}

export interface StressGridFeature {
  type: 'Feature';
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon;
  properties: StressCellProperties;
}

export interface StressGridGeoJSON {
  type: 'FeatureCollection';
  issueDate: string;
  period: string;
  modelVersion: string;
  features: StressGridFeature[];
}

export interface StressSummaryRow {
  reserve: string;
  rangeName: string | null;
  cells: number;
  index: number;
  severe: number;
  high: number;
  topComponent: keyof StressComponents;
}

export type HandCheckLabel = 'CLEARING' | 'BURN' | 'SEASONAL' | 'OTHER' | 'CANT_TELL';

export interface HandCheckItem {
  id: string;
  family: string;
  alertId: string;
  reserve: string;
  alertDate: string;
  areaHa: number;
  lat: number;
  lng: number;
  beforeDate: string;
  afterDate: string;
  labels: number;
}

export interface HandCheckProgress {
  items: number;
  labelled1: number;
  labelled2: number;
  mine: number;
  agreement: number | null;
}

export interface MonthlyReportTotals {
  events: number;
  open: number;
  resolved: number;
  falseAlarm: number;
  verified: number;
  verdicts: number;
  medianResponseHours: number | null;
  photos: number;
  voiceNotes: number;
}

export interface MonthlyReportByType {
  type: string;
  family: string;
  events: number;
  open: number;
  resolved: number;
  falseAlarm: number;
  verdicts: number;
  medianResponseHours: number | null;
}

export interface MonthlyReportByRange {
  rangeName: string;
  events: number;
  open: number;
  verdicts: number;
  medianResponseHours: number | null;
}

export interface MonthlyReport {
  reserve: string;
  rangeName: string | null;
  month: string;
  generatedAt: string;
  generatedBy: string;
  totals: MonthlyReportTotals;
  byType: MonthlyReportByType[];
  byRange: MonthlyReportByRange[];
  fire: {
    alerts: number;
    modelLabels: {
      verified: number;
      uncertain: number;
      likely_false: number;
    };
    fieldChecked: number;
    fieldFire: number;
    fieldNoFire: number;
    modelAgreement: number | null;
  };
  water: {
    cellsAtRisk: number;
    cellsChecked: number;
    dry: number;
    low: number;
    ok: number;
  };
  clearing: {
    alerts: number;
    areaHa: number;
    cleared: number;
    natural: number;
    unverified: number;
  };
  stress: {
    cells: number;
    index: number;
    severe: number;
    high: number;
    topComponent: keyof StressComponents;
    issueDate?: string | null;
    period?: string | null;
    modelVersion?: string | null;
  } | null;
  sources: Array<{
    id: string;
    name: string;
    runs: number;
    ok: number;
    failed: number;
    lastRunAt: string | null;
  }>;
  modelChanges: Array<{
    at: string;
    action: string;
    detail: string;
  }>;
  notes: string[];
}
