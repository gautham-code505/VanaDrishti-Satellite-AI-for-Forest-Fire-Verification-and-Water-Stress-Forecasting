export type PatrolStatus = 'SCHEDULED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export interface Beat { id: string; name: string; sector: string; description: string; riskLevel: string; active: boolean; }
export interface Patrol { id: string; name: string; officerName: string; status: PatrolStatus; scheduledFor: string; beatId?: string; notes: string; createdAt: string; updatedAt: string; beat?: Beat; }
export interface PatrolAssignment { id: number; patrolId: string; beatId: string; notes: string; assignedAt: string; }
export interface PatrolRecommendation { recommendation: string; priorityBeatId?: string; generatedAt: string; }
