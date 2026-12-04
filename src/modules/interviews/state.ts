import type { z } from 'zod';
import type { interviewSelection, interviewContent } from '../ai/generation.js';

export type Interview = {
  userId: string;
  requestId: string;
  selection: z.infer<typeof interviewSelection>;
  status: 'generating' | 'active' | 'terminated';
  active: boolean;
  revision: number;
  question: z.infer<typeof interviewContent> | null;
  model: string;
  createdAt: Date;
  deadline: Date;
  reason: string | null;
  extensionUsed: boolean;
};
export function durationMs(selection: Interview['selection']) {
  return (selection.kind === 'theory' ? 10 : selection.difficulty === 'hard' ? 20 : 10) * 60_000;
}
export function expired(row: Pick<Interview,'deadline'>, now: Date) {
  return row.deadline.getTime() <= now.getTime();
}
export function publicInterview(row: Interview & { _id: { toHexString(): string } }, now = new Date()) {
  return {
    id: row._id.toHexString(), selection: row.selection, status: row.status,
    revision: row.revision, deadline: row.deadline, serverNow: now,
    extensionUsed: row.extensionUsed, reason: row.reason,
    question: row.status === 'active' && row.question ? { title: row.question.title, prompt: row.question.prompt } : null,
    ranked: false,
  };
}
