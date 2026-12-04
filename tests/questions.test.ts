import { describe, expect, it } from 'vitest';
import { questionInput } from '../src/modules/questions/questions.js';

const valid = { topicSlug: 'javascript', title: 'Closures', prompt: 'Explain closures', answer: 'A function retains access to its lexical environment.', difficulty: 'easy', kind: 'theory' };

describe('Practice question validation', () => {
  it('accepts valid content', () => expect(questionInput.safeParse(valid).success).toBe(true));
  it('rejects invalid difficulty, blank answers and extra fields', () => {
    expect(questionInput.safeParse({ ...valid, difficulty: 'expert' }).success).toBe(false);
    expect(questionInput.safeParse({ ...valid, answer: ' ' }).success).toBe(false);
    expect(questionInput.safeParse({ ...valid, published: true }).success).toBe(false);
  });
});
