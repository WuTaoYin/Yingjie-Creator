import { describe, expect, it } from 'vitest';
import { isPending, type CulturalProductRun } from './CulturalProductWorkflow';

const run = (status: CulturalProductRun['status']): CulturalProductRun => ({ status, images: [] });

describe('cultural workflow busy gating', () => {
  it('treats queued and running as pending', () => {
    expect(isPending(run('queued'))).toBe(true);
    expect(isPending(run('running'))).toBe(true);
  });

  it('does not lock the whole workflow on awaiting_api receipts', () => {
    // 受理待确认是未决回执而非进行中：计入 busy 曾把全部阶段按钮永久锁死（2026-11-21 文创死锁修复）。
    expect(isPending(run('awaiting_api'))).toBe(false);
  });

  it('keeps terminal and idle stages unlocked', () => {
    expect(isPending(run('idle'))).toBe(false);
    expect(isPending(run('succeeded'))).toBe(false);
    expect(isPending(run('failed'))).toBe(false);
  });
});