import type { Evaluation } from './evaluation.js';
import type { z } from 'zod';
import type { interviewSelection, interviewContent } from '../ai/generation.js';

export type Interview = {
  userId: string;
  requestId: string;
  selection: z.infer<typeof interviewSelection>;
  status: 'generating' | 'introduction' | 'active' | 'extension_offer' | 'followup' | 'submitted' | 'terminated';
  active: boolean;
  revision: number;
  question: z.infer<typeof interviewContent> | null;
  model: string;
  createdAt: Date;
  deadline: Date;
  reason: string | null;
  extensionUsed: boolean;
  draft?: string;
  submittedAt?: Date;
  finishedAt?: Date;
  lastSeenAt?: Date;
  reconnectUsedMs?: number;
  groqTurnAfter?: Date;
  hiddenTestSummary?: import('./grading.js').Grade;
  evaluation?: Evaluation;
  evaluationLeaseUntil?: Date;
  evaluationLeaseId?: string;
};
export function durationMs(selection: Interview['selection']) {
  return (selection.kind === 'theory' ? 10 : selection.difficulty === 'hard' ? 20 : 10) * 60_000;
}
export function openingPhase(selection: Interview['selection'], now: Date, supportsIntroduction: boolean) {
  const startImmediately = selection.kind === 'theory' || !supportsIntroduction;
  return {
    status: startImmediately ? 'active' as const : 'introduction' as const,
    deadline: new Date(now.getTime() + (startImmediately ? durationMs(selection) : 120_000)),
  };
}
export function expired(row: Pick<Interview,'deadline'>, now: Date) {
  return row.deadline.getTime() <= now.getTime();
}
export function publicInterview(row: Interview & { _id: { toHexString(): string } }, now = new Date()) {
  return {
    id: row._id.toHexString(), selection: row.selection, status: row.status,
    revision: row.revision, deadline: row.deadline, serverNow: now,
    extensionUsed: row.extensionUsed, reason: row.reason,
    draft: row.active ? row.draft ?? '' : undefined,
    question: (row.status === 'introduction' || row.status === 'active' || row.status === 'extension_offer' || row.status === 'followup') && row.question ? { title: row.question.title, prompt: row.question.prompt, samples: row.question.samples ?? [] } : null,
    evaluation: row.status==='submitted'?row.evaluation??null:null,
    ranked: false,
  };
}

export const FOLLOWUP_MS = 5 * 60_000;
export function lockCode(now: Date, reason: string): Partial<Interview> {
  return {status:'followup',active:true,submittedAt:now,deadline:new Date(now.getTime()+FOLLOWUP_MS),reason};
}

export const OFFER_MS = 30_000;
export const EXTENSION_MS = 10 * 60_000;
export const HEARTBEAT_MS = 10_000;
export const RECONNECT_MS = 30_000;
export const TOTAL_RECONNECT_MS = 60_000;

export function deadlineTransition(row: Interview, now: Date): Partial<Interview> | null {
  if (!row.active || !expired(row, now)) return null;
  if (row.status === 'introduction') return {active:false,status:'terminated',reason:'introduction_expired',finishedAt:row.deadline,question:null,draft:''};
  if (row.status === 'generating') return {active:false,status:'terminated',reason:'generation_expired',finishedAt:row.deadline,question:null,draft:''};
  if (row.status === 'active' && row.selection.kind !== 'theory' && !row.extensionUsed && now.getTime() < row.deadline.getTime()+OFFER_MS) {
    return {status:'extension_offer',deadline:new Date(row.deadline.getTime()+OFFER_MS)};
  }
  if(row.status==='followup')return {status:'submitted',active:false,finishedAt:row.deadline,reason:'followup_expired'};
  if(row.selection.kind!=='theory'){
    const submittedAt=new Date(row.deadline.getTime()+(row.status==='active'&&!row.extensionUsed?OFFER_MS:0));
    const patch=lockCode(submittedAt,'auto_submitted');
    if(now.getTime()>=submittedAt.getTime()+FOLLOWUP_MS)return {...patch,status:'submitted',active:false,finishedAt:new Date(submittedAt.getTime()+FOLLOWUP_MS),reason:'followup_expired'};
    return patch;
  }
  return {status:'submitted',active:false,finishedAt:row.deadline,submittedAt:row.deadline,reason:'auto_submitted'};
}

export function reconnectTransition(row: Interview, now: Date): Partial<Interview> | null {
  if (!row.active || !row.lastSeenAt || row.status === 'generating') return null;
  const gap = Math.max(0,now.getTime()-row.lastSeenAt.getTime()-HEARTBEAT_MS);
  const total = (row.reconnectUsedMs ?? 0)+gap;
  if (gap>RECONNECT_MS || total>TOTAL_RECONNECT_MS) return {status:'terminated',active:false,reason:'connection_lost',finishedAt:now,question:null,draft:''};
  return {lastSeenAt:now,reconnectUsedMs:total};
}

// Resolve deadlines before reconnect loss when the scheduled interview has
// already finished; a late history/read request must not erase a completed attempt.
export function expirationTransition(row: Interview, now: Date): Partial<Interview> | null {
  const deadline = deadlineTransition(row, now);
  if (deadline?.active === false) return deadline;
  const reconnect = reconnectTransition(row, now);
  return reconnect?.status === 'terminated' ? reconnect : deadline;
}
