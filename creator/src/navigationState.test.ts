import { describe, expect, it } from 'vitest';
import type { GenerationTask } from './types';
import { getRecentTaskResultTransition, isConfirmedProviderWork, resolveLiquidNavigationState } from './navigationState';

function task(overrides: Partial<GenerationTask> = {}): GenerationTask {
  return {
    id: 'task-1', request: { id: 'request-1', mode: 'image', prompt: 'test', model: 'test-model', ratio: '1:1', duration: 5, quality: '标准', count: 1, referenceIds: [], createdAt: '2026-11-19T00:00:00.000Z' },
    status: 'running', progress: 50, assetIds: [], createdAt: '2026-11-19T00:00:00.000Z', updatedAt: '2026-11-19T00:00:00.000Z',
    ...overrides,
  };
}

describe('liquid navigation task state', () => {
  it('does not turn persisted history into a current completed/error state', () => {
    const oldSuccess = task({ status: 'succeeded', createdAt: '2026-11-18T00:00:00.000Z', updatedAt: '2026-11-18T00:00:00.000Z' });
    expect(getRecentTaskResultTransition(null, [oldSuccess], Date.parse('2026-11-19T00:00:00.000Z'))).toBeNull();
    expect(getRecentTaskResultTransition(new Map([['task-1', 'succeeded']]), [oldSuccess], Date.parse('2026-11-19T00:00:00.000Z'))).toBeNull();
    expect(resolveLiquidNavigationState(false, 'idle')).toBe('idle');
  });

  it('shows a recent genuine completion or failure after a tracked active state', () => {
    const previous = new Map<string, GenerationTask['status']>([['task-1', 'running']]);
    expect(getRecentTaskResultTransition(previous, [task({ status: 'succeeded', progress: 100 })], Date.parse('2026-11-19T00:00:01.000Z'))).toBe('completed');
    expect(getRecentTaskResultTransition(previous, [task({ status: 'failed', progress: 0 })], Date.parse('2026-11-19T00:00:01.000Z'))).toBe('error');
    expect(resolveLiquidNavigationState(true, 'completed')).toBe('working');
  });

  it('counts only provider-confirmed queued/running snapshots as current work', () => {
    expect(isConfirmedProviderWork({ source: 'gateway', status: 'queued' })).toBe(true);
    expect(isConfirmedProviderWork({ source: 'gateway', status: 'running' })).toBe(true);
    expect(isConfirmedProviderWork({ source: 'gateway', status: 'awaiting_provider' })).toBe(false);
    expect(isConfirmedProviderWork({ source: 'mock', status: 'running' })).toBe(false);
    expect(isConfirmedProviderWork({ source: 'gateway', status: 'succeeded' })).toBe(false);
  });

  it('ignores sample records and stale newly observed terminal records', () => {
    const sample = task({ isSample: true, status: 'succeeded' });
    const stale = task({ id: 'task-old', status: 'failed', createdAt: '2026-11-18T00:00:00.000Z' });
    const newlyLoadedSuccess = task({ id: 'task-new', status: 'succeeded', createdAt: '2026-11-19T00:00:00.000Z' });
    expect(getRecentTaskResultTransition(new Map(), [sample, stale, newlyLoadedSuccess], Date.parse('2026-11-19T00:00:00.000Z'))).toBeNull();
  });
});
