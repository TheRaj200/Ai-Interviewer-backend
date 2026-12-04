import { describe, expect, it } from 'vitest';
import { topicInput } from '../src/modules/topics/topics.js';

describe('Topic validation', () => {
  it('accepts a valid topic and defaults the display order', () => {
    expect(topicInput.parse({ slug: 'system-design', name: 'System Design', description: '' }).order).toBe(0);
  });
  it('rejects invalid slugs, empty names and unexpected properties', () => {
    const topic = { slug: 'javascript', name: 'JavaScript', description: '' };
    expect(topicInput.safeParse({ ...topic, slug: 'bad slug' }).success).toBe(false);
    expect(topicInput.safeParse({ ...topic, name: ' ' }).success).toBe(false);
    expect(topicInput.safeParse({ ...topic, active: false }).success).toBe(false);
  });
});
