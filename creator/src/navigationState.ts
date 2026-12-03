import type { GenerationTask } from './types';
import type { TaskSnapshot } from './services/creatorApi';

export type LiquidNavigationState = 'idle' | 'working' | 'completed' | 'error';

const TERMINAL_STATUSES = new Set<GenerationTask['status']>(['succeeded', 'failed', 'cancelled']);

export function isConfirmedProviderWork(snapshot: Pick<TaskSnapshot, 'source' | 'status'>): boolean {
  return snapshot.source === 'gateway' && (snapshot.status === 'queued' || snapshot.status === 'running');
}

/** Only report a terminal transition observed during this app session, never a persisted history item. */
export function getRecentTaskResultTransition(
  previous: ReadonlyMap<string, GenerationTask['status']> | null,
  tasks: readonly GenerationTask[],
  now = Date.now(),
): 'completed' | 'error' | null {
  if (!previous) return null;

  const transitions = tasks.flatMap(task => {
    if (task.isSample || (task.status !== 'succeeded' && task.status !== 'failed')) return [];
    const oldStatus = previous.get(task.id);
    const changedFromActive = oldStatus !== undefined && oldStatus !== task.status && !TERMINAL_STATUSES.has(oldStatus);
    if (!changedFromActive) return [];
    return [{ result: task.status === 'succeeded' ? 'completed' as const : 'error' as const, updatedAt: Date.parse(task.updatedAt || task.createdAt) || 0 }];
  });

  return transitions.sort((a, b) => b.updatedAt - a.updatedAt)[0]?.result ?? null;
}

export function resolveLiquidNavigationState(
  isWorking: boolean,
  recentResult: 'idle' | 'completed' | 'error',
): LiquidNavigationState {
  return isWorking ? 'working' : recentResult;
}
