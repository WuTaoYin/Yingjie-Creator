import { describe, expect, it } from 'vitest';
import type { GenerationRequest, GenerationTask } from './types';
import { acknowledgeImageSubmissions, imageSubmissionFailure, imageTaskWithSnapshot, matchingPendingImage, migrateImageTimeout, pendingImageSnapshot, readImageSubmissionJournal, rememberImageSubmission, restoreImageSubmissions, shouldPollImageTask, taskStatusLabel } from './imageTaskRecovery';

function requestFixture(): GenerationRequest {
  return { id: 'task-test', requestId: '0123456789abcdef0123456789abcdef', mode: 'image', prompt: '青玉文创香器，保留回纹', model: 'image-model', ratio: '9:16', duration: 0, quality: 'standard', count: 1, referenceIds: ['jade', 'scene'], createdAt: '2026-11-17T12:00:00Z' };
}
function taskFixture(): GenerationTask {
  const request = requestFixture();
  return imageTaskWithSnapshot(request, pendingImageSnapshot(request));
}
function storageFixture() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
}

describe('durable image submission recovery', () => {
  it('keeps a request recovery handle instead of guessing the backend task nonce', () => {
    const request = requestFixture();
    const snapshot = pendingImageSnapshot(request);
    expect(snapshot).toMatchObject({ taskId: `imgrequest:${request.requestId}`, status: 'awaiting_provider', progress: 0, source: 'gateway' });
    expect(snapshot.result).toBeUndefined();
    expect(imageTaskWithSnapshot(request, snapshot)).toMatchObject({ id: request.id, status: 'awaiting_api', providerTaskId: snapshot.taskId });
    expect(() => pendingImageSnapshot({ ...request, requestId: '../bad' })).toThrow('编号无效');
  });

  it('migrates guessed old request handles without changing real SHA-256 task receipts', () => {
    const pending = taskFixture();
    const guessed = { ...pending, providerTaskId: `imglocal:${pending.request.requestId}:1` };
    expect(restoreImageSubmissions([guessed], [])[0].providerTaskId).toBe(`imgrequest:${pending.request.requestId}`);
    const real = { ...pending, providerTaskId: `imglocal:${'a'.repeat(64)}:1` };
    expect(restoreImageSubmissions([real], [])[0]).toBe(real);
    const oldTimeout = { ...guessed, status: 'failed' as const, error: 'SRAI 请求超时' };
    expect(migrateImageTimeout(oldTimeout)).toMatchObject({ status: 'awaiting_api', providerTaskId: `imgrequest:${pending.request.requestId}` });
  });

  it.each([undefined, 408, 502, 504])('keeps ambiguous %s failures recoverable rather than retryable', status => {
    const error = Object.assign(new Error('SRAI 请求超时'), status ? { status } : {});
    const snapshot = imageSubmissionFailure(requestFixture(), error);
    expect(snapshot.status).toBe('awaiting_provider');
    expect(snapshot.error).toContain('避免重复计费');
    expect(snapshot.result).toBeUndefined();
    expect(snapshot.progress).toBe(0);
  });

  it.each([{ status: 400 }, { status: 502, code: 'provider_rejected' }])('allows definite rejection %j to remain failed', detail => {
    const error = Object.assign(new Error('上游明确未受理'), detail);
    expect(imageSubmissionFailure(requestFixture(), error)).toMatchObject({ status: 'failed', error: '上游明确未受理' });
  });

  it('keeps local preparation errors retryable when no network submission started', () => {
    const snapshot = imageSubmissionFailure(requestFixture(), new Error('本地存储空间不足'), false);
    expect(snapshot).toMatchObject({ status: 'failed', error: '本地存储空间不足', message: '本地准备失败，图片请求尚未发出。' });
    expect(shouldPollImageTask(imageTaskWithSnapshot(requestFixture(), snapshot))).toBe(false);
    expect(matchingPendingImage([imageTaskWithSnapshot(requestFixture(), snapshot)], requestFixture())).toBeUndefined();
  });

  it('restores a pending request after a refresh without replacing a newer completed result', () => {
    const storage = storageFixture();
    const pending = taskFixture();
    rememberImageSubmission(pending, storage);
    expect(readImageSubmissionJournal(storage)).toEqual([pending]);
    expect(restoreImageSubmissions([], readImageSubmissionJournal(storage))).toEqual([pending]);
    const completed = { ...pending, status: 'succeeded' as const, progress: 100, assetIds: ['result'], updatedAt: '2026-11-17T12:02:00Z' };
    expect(restoreImageSubmissions([completed], [pending])).toEqual([completed]);
    const newerPending = { ...pending, updatedAt: '2026-11-17T12:03:00Z' };
    expect(restoreImageSubmissions([pending], [newerPending])).toEqual([newerPending]);
  });

  it('clears the journal only after the matching or newer state is saved', () => {
    const storage = storageFixture();
    const pending = taskFixture();
    rememberImageSubmission(pending, storage);
    acknowledgeImageSubmissions([{ ...pending, updatedAt: '2026-11-17T11:59:00Z' }], storage);
    expect(readImageSubmissionJournal(storage)).toHaveLength(1);
    acknowledgeImageSubmissions([pending], storage);
    expect(readImageSubmissionJournal(storage)).toEqual([]);
    rememberImageSubmission(pending, storage);
    acknowledgeImageSubmissions([{ ...pending, status: 'succeeded', updatedAt: '2026-11-17T12:01:00Z' }], storage);
    expect(readImageSubmissionJournal(storage)).toEqual([]);
  });

  it('migrates only old local image timeout failures, not authentication or video failures', () => {
    const failed = { ...taskFixture(), status: 'failed' as const, progress: 100, error: 'SRAI 请求超时。若任务创建请求超时，请先检查服务商任务记录，避免重复提交。' };
    expect(migrateImageTimeout(failed)).toMatchObject({ status: 'awaiting_api', progress: 0, providerTaskId: failed.providerTaskId });
    const auth = { ...failed, error: 'SRAI 图片接口认证失败' };
    expect(migrateImageTimeout(auth)).toBe(auth);
    const video = { ...failed, request: { ...failed.request, mode: 'video' as const } };
    expect(migrateImageTimeout(video)).toBe(video);
    const unknown = { ...failed, providerTaskId: undefined };
    expect(migrateImageTimeout(unknown)).toBe(unknown);
  });

  it('polls known pending local images and labels unknown acceptance accurately', () => {
    const task = taskFixture();
    expect(shouldPollImageTask(task)).toBe(true);
    expect(taskStatusLabel(task)).toBe('受理待确认');
    expect(shouldPollImageTask({ ...task, status: 'failed' })).toBe(false);
    expect(shouldPollImageTask({ ...task, providerTaskId: undefined })).toBe(false);
    expect(taskStatusLabel({ ...task, providerTaskId: undefined })).toBe('等待提交');
  });

  it('persists and polls inpaint and outpaint jobs through the same request recovery handle', () => {
    const request = { ...requestFixture(), mode: 'inpaint' as const, edit: { mode: 'inpaint' as const, sourceAssetId: 'jade', source: '/jade.png', prompt: '重绘纹样', outputWidth: 1024, outputHeight: 1024 } };
    const task = imageTaskWithSnapshot(request, pendingImageSnapshot(request));
    const storage = storageFixture();
    rememberImageSubmission(task, storage);
    expect(readImageSubmissionJournal(storage)).toEqual([task]);
    expect(shouldPollImageTask(task)).toBe(true);
    expect(shouldPollImageTask({ ...task, request: { ...request, mode: 'video' } })).toBe(false);
  });

  it('blocks the same unresolved image but permits a different creative request', () => {
    const task = taskFixture();
    expect(matchingPendingImage([task], { ...task.request, id: 'new-local-id', referenceIds: ['scene', 'jade'] })).toBe(task);
    for (const change of [{ prompt: '另一个文创产品' }, { model: 'another-model' }, { ratio: '1:1' }, { count: 2 }, { referenceIds: ['jade'] }]) {
      expect(matchingPendingImage([task], { ...task.request, ...change })).toBeUndefined();
    }
    expect(matchingPendingImage([{ ...task, status: 'succeeded' }], task.request)).toBeUndefined();
    expect(matchingPendingImage([{ ...task, status: 'failed', error: 'SRAI 请求超时' }], task.request)?.id).toBe(task.id);
  });

  it('ignores malformed journal content instead of corrupting the workspace', () => {
    const storage = storageFixture();
    storage.setItem('creator-image-submission-journal-v1', JSON.stringify([{ id: 'bad', request: {} }]));
    expect(readImageSubmissionJournal(storage)).toEqual([]);
  });
});
