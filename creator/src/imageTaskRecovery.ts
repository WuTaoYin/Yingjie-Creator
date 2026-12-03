import type { GenerationRequest, GenerationTask } from './types';
import type { MediaTaskResult, TaskSnapshot } from './services/creatorApi';

const JOURNAL_KEY = 'creator-image-submission-journal-v1';
type JournalStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const newImageRequestId = () => crypto.randomUUID().replaceAll('-', '');

export function pendingImageSnapshot(request: GenerationRequest): TaskSnapshot<MediaTaskResult> {
  if (!request.requestId || !/^[a-f0-9]{32}$/.test(request.requestId)) throw new Error('图片请求编号无效');
  return {
    // This is a request-recovery handle, not the backend's hashed task nonce.
    // The SRAI adapter resolves it with a read-only GET until the 202 receipt arrives.
    taskId: `imgrequest:${request.requestId}`, operation: 'image-generation',
    status: 'awaiting_provider', progress: 0, source: 'gateway',
    message: '图片请求身份已保存，正在提交本机后台。请勿重复提交。',
    createdAt: request.createdAt, updatedAt: request.createdAt,
  };
}

export function imageTaskWithSnapshot(request: GenerationRequest, snapshot: TaskSnapshot<MediaTaskResult>): GenerationTask {
  return {
    id: request.id, request, status: snapshot.status === 'awaiting_provider' ? 'awaiting_api'
      : snapshot.status === 'demo' ? 'running' : snapshot.status,
    progress: snapshot.progress, assetIds: [], providerTaskId: snapshot.taskId,
    error: snapshot.error, createdAt: request.createdAt, updatedAt: snapshot.updatedAt,
  };
}

export function imageSubmissionFailure(request: GenerationRequest, error: unknown, submissionStarted = true): TaskSnapshot<MediaTaskResult> {
  const detail = typeof error === 'object' && error !== null ? error as { status?: number; code?: string } : {};
  const uncertain = submissionStarted && detail.code !== 'provider_rejected' && (!detail.status || detail.status === 408 || detail.status >= 500);
  const message = error instanceof Error ? error.message : '图片请求响应未能读取';
  return {
    ...pendingImageSnapshot(request), status: uncertain ? 'awaiting_provider' : 'failed',
    message: uncertain ? '图片请求结果待确认，已保留任务编号；仅查询原任务，不自动重发。'
      : submissionStarted ? '图片请求未能提交。' : '本地准备失败，图片请求尚未发出。',
    error: uncertain ? `${message} 受理结果待确认，请先检查任务记录，避免重复计费。` : message,
    updatedAt: new Date().toISOString(),
  };
}

export function migrateImageTimeout(task: GenerationTask): GenerationTask {
  // Compatibility with the short-lived client that mistook requestId for the
  // backend nonce. A genuine imglocal receipt uses SHA-256 and stays untouched.
  if (['image', 'inpaint', 'outpaint'].includes(task.request.mode) && task.request.requestId
    && task.providerTaskId === `imglocal:${task.request.requestId}:${task.request.count}`) {
    task = { ...task, providerTaskId: `imgrequest:${task.request.requestId}` };
  }
  if (!['image', 'inpaint', 'outpaint'].includes(task.request.mode) || task.status !== 'failed' || !(task.providerTaskId?.startsWith('imglocal:') || task.providerTaskId?.startsWith('imgrequest:'))
    || !task.error?.includes('SRAI 请求超时')) return task;
  return { ...task, status: 'awaiting_api', progress: 0, error: `${task.error} 原任务受理结果待确认，未重新提交。` };
}

export function shouldPollImageTask(task: GenerationTask): boolean {
  return ['image', 'inpaint', 'outpaint'].includes(task.request.mode) && Boolean(task.providerTaskId) && ['queued', 'running', 'awaiting_api'].includes(task.status);
}

export function matchingPendingImage(tasks: GenerationTask[], request: GenerationRequest): GenerationTask | undefined {
  const references = (ids: string[]) => [...ids].sort().join('\u0000');
  return tasks.find(task => task.request.mode === 'image' && ['queued', 'running', 'awaiting_api'].includes(migrateImageTimeout(task).status)
    && task.request.prompt === request.prompt && task.request.model === request.model && task.request.ratio === request.ratio
    && task.request.quality === request.quality && task.request.count === request.count
    && references(task.request.referenceIds) === references(request.referenceIds));
}

export function taskStatusLabel(task: GenerationTask): string {
  const labels: Record<GenerationTask['status'], string> = { awaiting_api: '等待提交', queued: '排队中', running: '生成中', succeeded: '已完成', failed: '失败', cancelled: '已取消' };
  return task.status === 'awaiting_api' && task.providerTaskId ? '受理待确认' : labels[task.status];
}

export function readImageSubmissionJournal(storage: JournalStorage = localStorage): GenerationTask[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(JOURNAL_KEY) || '[]');
    if (!Array.isArray(value)) return [];
    return value.filter((task): task is GenerationTask => Boolean(task && typeof task.id === 'string'
      && ['image', 'inpaint', 'outpaint'].includes(task.request?.mode) && /^[a-f0-9]{32}$/.test(task.request?.requestId || '')
      && ['awaiting_api', 'queued', 'running', 'succeeded', 'failed', 'cancelled'].includes(task.status)
      && ['prompt', 'model', 'ratio', 'quality', 'createdAt'].every(key => typeof task.request[key] === 'string')
      && Number.isInteger(task.request.count) && task.request.count >= 1 && task.request.count <= 4
      && Array.isArray(task.request.referenceIds) && task.request.referenceIds.every((id: unknown) => typeof id === 'string')
      && typeof task.providerTaskId === 'string' && (task.providerTaskId.startsWith('imglocal:') || /^imgrequest:[a-f0-9]{32}$/.test(task.providerTaskId))
      && typeof task.updatedAt === 'string'));
  } catch { return []; }
}

/** Write before sending: an interrupted browser can recover the original local job. */
export function rememberImageSubmission(task: GenerationTask, storage: JournalStorage = localStorage): void {
  const records = readImageSubmissionJournal(storage).filter(item => item.id !== task.id);
  storage.setItem(JOURNAL_KEY, JSON.stringify([...records, task]));
}

export function restoreImageSubmissions(tasks: GenerationTask[], journal: GenerationTask[]): GenerationTask[] {
  const restored = new Map(tasks.map(task => [task.id, task]));
  for (const task of journal) {
    const saved = restored.get(task.id);
    if (!saved || Date.parse(task.updatedAt) > Date.parse(saved.updatedAt)) restored.set(task.id, task);
  }
  return [...restored.values()].map(migrateImageTimeout);
}

/** Remove the small journal only after its latest state has reached IndexedDB. */
export function acknowledgeImageSubmissions(tasks: GenerationTask[], storage: JournalStorage = localStorage): void {
  const records = readImageSubmissionJournal(storage).filter(record => !tasks.some(task => task.id === record.id
    && (Date.parse(task.updatedAt) > Date.parse(record.updatedAt)
      || task.status === record.status && Date.parse(task.updatedAt) === Date.parse(record.updatedAt))));
  if (records.length) storage.setItem(JOURNAL_KEY, JSON.stringify(records));
  else storage.removeItem(JOURNAL_KEY);
}
