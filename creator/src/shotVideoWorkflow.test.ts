import { describe, expect, it } from 'vitest';
import { buildShotVideoPrompt, canResubmitClip, canSubmitClip, clipGenerationSeconds, clipMediaUrl, currentWorkflowAssembly, fitShotVideoPrompt, isActiveClip, isUncertainVideoFailure, latestWorkflowVideoTasks, localClipSnapshot, recoverClipStoryboard, savedShotVideoTasks } from './shotVideoWorkflow';
import type { Asset, GenerationTask } from './types';
import type { MediaTaskResult, StoryboardShot, TaskSnapshot } from './services/creatorApi';

const createdAt = '2026-11-17T01:00:00Z';

function snapshot(status: TaskSnapshot<MediaTaskResult>['status']): TaskSnapshot<MediaTaskResult> {
  return { taskId: 'vid:shot-1', operation: 'image-to-video', status, progress: 26, source: 'gateway', createdAt, updatedAt: createdAt };
}

function savedTask(shotId: string, order: number, trimSeconds: number, workflowId?: string): GenerationTask {
  return {
    id: `local-${shotId}`, providerTaskId: `vid:${shotId}`, status: 'running', progress: 26, assetIds: [], createdAt, updatedAt: createdAt,
    request: {
      id: `local-${shotId}`, mode: 'video', prompt: `只生成${shotId}`, model: 'seedance2.0-a', ratio: '9:16', duration: 4, quality: '480p', count: 1,
      referenceIds: [`image-${shotId}`, 'shared-scene'], createdAt, workflowShotId: shotId,
      workflowClip: { workflowId, order, title: `${shotId} 标题`, visual: `${shotId} 画面`, motion: '缓慢推进', trimSeconds, sourceImageId: `image-${shotId}`, sceneAssetId: 'shared-scene' },
    },
  };
}

describe('independent storyboard video workflow', () => {
  it('generates three short clips for the model minimum while retaining a ten-second trim plan', () => {
    const trimPlan = [3, 3, 4];
    expect(trimPlan.map(clipGenerationSeconds)).toEqual([4, 4, 4]);
    expect(trimPlan.reduce((sum, seconds) => sum + seconds, 0)).toBe(10);
    expect(trimPlan.map(clipGenerationSeconds).reduce((sum, seconds) => sum + seconds, 0) * 0.4).toBeCloseTo(4.8);
    expect(clipGenerationSeconds(4.5)).toBe(5);
    expect(clipGenerationSeconds(15)).toBe(15);
  });

  it('only permits fresh or explicitly failed shots to be submitted again', () => {
    expect(canSubmitClip()).toBe(true);
    expect(canSubmitClip(snapshot('failed'))).toBe(true);
    for (const status of ['succeeded', 'queued', 'running', 'awaiting_provider'] as const) {
      expect(canSubmitClip(snapshot(status)), status).toBe(false);
    }
    for (const status of ['queued', 'running', 'awaiting_provider'] as const) expect(isActiveClip(snapshot(status))).toBe(true);
    expect(isActiveClip(snapshot('failed'))).toBe(false);
    expect(isActiveClip(snapshot('succeeded'))).toBe(false);
  });

  it('distinguishes explicit provider rejection from an uncertain submission outcome', () => {
    const providerRejection = Object.assign(new Error('上游明确拒绝'), { code: 'provider_rejected', status: 502 });
    expect(isUncertainVideoFailure(providerRejection, true)).toBe(false);
    expect(isUncertainVideoFailure(new TypeError('Failed to fetch'), true)).toBe(true);
    expect(isUncertainVideoFailure({ status: 408 }, true)).toBe(true);
    for (const status of [500, 502, 503, 504]) expect(isUncertainVideoFailure({ status }, true), String(status)).toBe(true);
    for (const status of [400, 401, 403, 404, 422, 429]) expect(isUncertainVideoFailure({ status }, true), String(status)).toBe(false);
    for (const error of [new Error('本地图片无法读取'), new TypeError('Failed to fetch'), { status: 408 }, { status: 503 }, providerRejection]) {
      expect(isUncertainVideoFailure(error, false)).toBe(false);
    }
  });

  it('selects only the current workflow assembly and invalidates it after any newer clip attempt without deleting history', () => {
    const clip = savedTask('shot-1', 0, 3, 'current-workflow');
    const assembly = (id: string, at: string, workflowId = 'current-workflow'): GenerationTask => ({
      ...clip, id, createdAt: at, updatedAt: at, status: 'succeeded', progress: 100, assetIds: [`asset-${id}`],
      request: { ...clip.request, id, createdAt: at, workflowShotId: undefined, workflowClip: undefined, workflowAssembly: { workflowId, shotIds: ['shot-1'] } },
    });
    const stale = assembly('stale', '2026-11-17T00:59:00Z');
    const sameTime = assembly('same-time', createdAt);
    const current = assembly('current', '2026-11-17T02:00:00Z');
    const unrelated = assembly('unrelated', '2026-11-17T04:00:00Z', 'another-workflow');
    const unrelatedClip = { ...savedTask('other-shot', 0, 3, 'another-workflow'), createdAt: '2026-11-17T05:00:00Z' };
    expect(currentWorkflowAssembly([clip, stale], 'current-workflow')).toBeUndefined();
    expect(currentWorkflowAssembly([clip, stale, sameTime], 'current-workflow')).toBe(sameTime);
    const tasks = [unrelated, stale, current, clip, sameTime, unrelatedClip];
    expect(currentWorkflowAssembly(tasks, 'current-workflow')).toBe(current);

    const failedRetry = { ...clip, id: 'failed-retry', status: 'failed' as const, createdAt: '2026-11-17T03:00:00Z', error: '上游明确拒绝' };
    tasks.push(failedRetry);
    const savedHistory = structuredClone(tasks);
    expect(currentWorkflowAssembly(tasks, 'current-workflow')).toBeUndefined();
    expect(tasks).toEqual(savedHistory);
    expect(tasks.find(task => task.id === 'current')?.assetIds).toEqual(['asset-current']);
    expect(tasks).toContain(stale);
    expect(tasks).toContain(unrelated);
  });

  it('constrains a request to its own storyboard image and the shared scene', () => {
    const shot: StoryboardShot = { id: 'shot-1', title: '回纹特写', durationSeconds: 3, shotSize: 'close-up', visual: '青玉香器左侧纹样', cameraMovement: '固定镜头轻微推进', dialogue: '', narration: '', referenceAssetIds: ['image-1'] };
    const prompt = buildShotVideoPrompt(shot, '同一胡桃木案与左上柔光', '沿同一轴线缓慢推进', true);
    expect(prompt).toContain('只生成当前这一个镜头的连续视频');
    expect(prompt).toContain('第一张图片是本镜头画面与主体依据');
    expect(prompt).toContain('第二张图片是统一场景参考');
    expect(prompt).toContain('主体外观、构图与景别以第一张图片为准');
    expect(prompt).toContain('青玉香器左侧纹样');
    expect(prompt).toContain('沿同一轴线缓慢推进');
    expect(prompt).toContain('同一胡桃木案与左上柔光');
    const noScene = buildShotVideoPrompt(shot, '', '', false);
    expect(noScene).not.toContain('第二张图片');
    expect(noScene).toContain(shot.cameraMovement);
  });

  it('keeps edited prompts and motion within the provider limit while preserving the latest text', () => {
    const result = fitShotVideoPrompt('主体保持稳定。'.repeat(500), '沿同一轴线缓慢推进。'.repeat(100));
    expect(result.prompt.length + result.motion.length).toBeLessThanOrEqual(3650);
    expect(result.prompt).toContain('主体保持稳定');
    expect(result.motion).toContain('沿同一轴线缓慢推进');
    expect(result.truncated).toBe(true);
  });

  it('recovers the newest video attempt per shot and supports legacy records without group metadata', () => {
    const first = savedTask('shot-1', 0, 3);
    const second = savedTask('shot-2', 1, 3);
    const third = savedTask('shot-3', 2, 4);
    const retry = { ...first, id: 'latest-retry', createdAt: '2026-11-17T02:00:00Z', progress: 67 };
    const newerImage: GenerationTask = { ...first, id: 'image-task', createdAt: '2026-11-17T03:00:00Z', request: { ...first.request, mode: 'image' } };
    const tasks = [third, first, newerImage, second, retry];
    expect(savedShotVideoTasks(tasks).map(task => task.id)).toEqual(['latest-retry', second.id, third.id]);
    const restored = recoverClipStoryboard(tasks)!;
    expect(restored.shots.map(shot => shot.id)).toEqual(['shot-1', 'shot-2', 'shot-3']);
    expect(restored.shots.map(shot => shot.durationSeconds)).toEqual([3, 3, 4]);
    expect(restored.totalDurationSeconds).toBe(10);
    expect(restored.aspectRatio).toBe('9:16');
    expect(restored.shots[0]).toMatchObject({ title: 'shot-1 标题', visual: 'shot-1 画面', cameraMovement: '缓慢推进', referenceAssetIds: ['image-shot-1', 'shared-scene'] });
    expect(recoverClipStoryboard([newerImage])).toBeNull();
  });

  it('restores only the latest workflow group without importing older shots or legacy tasks', () => {
    const old = savedTask('old-shot', 0, 8, 'old-workflow');
    const first = { ...savedTask('new-shot-1', 0, 3, 'new-workflow'), createdAt: '2026-11-17T03:00:00Z' };
    const second = { ...savedTask('new-shot-2', 1, 4, 'new-workflow'), createdAt: '2026-11-17T03:01:00Z' };
    const legacy = savedTask('legacy-shot', 2, 10);
    const tasks = [old, second, legacy, first];
    expect(latestWorkflowVideoTasks(tasks).map(task => task.request.workflowShotId)).toEqual(['new-shot-1', 'new-shot-2']);
    expect(recoverClipStoryboard(tasks)?.shots.map(shot => shot.id)).toEqual(['new-shot-1', 'new-shot-2']);
    expect(recoverClipStoryboard(tasks)?.totalDurationSeconds).toBe(7);
  });

  it('filters the workflow before deduplicating reused shot IDs', () => {
    const first = { ...savedTask('shot-1', 0, 3, 'current'), createdAt: '2026-11-17T02:00:00Z' };
    const oldRetry = { ...savedTask('shot-1', 0, 8, 'older'), createdAt: '2026-11-17T03:00:00Z' };
    const second = { ...savedTask('shot-2', 1, 4, 'current'), createdAt: '2026-11-17T04:00:00Z' };
    expect(latestWorkflowVideoTasks([first, oldRetry, second]).map(task => task.request.workflowClip?.workflowId)).toEqual(['current', 'current']);
    expect(recoverClipStoryboard([first, oldRetry, second])?.totalDurationSeconds).toBe(7);
  });

  it.each([40, 60])('restores all %i ordered clips and retains each reference and editable shot field', count => {
    const tasks = Array.from({ length: count }, (_, index) => savedTask(`long-shot-${index + 1}`, index, 3, 'long-workflow'));
    const retry = { ...tasks[23], id: 'newer-shot-24', createdAt: '2026-11-17T02:00:00Z', request: { ...tasks[23].request, prompt: '第24镜人工修改后重试', workflowClip: { ...tasks[23].request.workflowClip!, motion: '人工修改为固定机位' } } };
    const old = savedTask('other-project', 0, 8, 'old-workflow');
    const shuffled = [retry, old, ...[...tasks].reverse()];
    const attempts = latestWorkflowVideoTasks(shuffled);
    const restored = recoverClipStoryboard(shuffled)!;
    expect(attempts).toHaveLength(count);
    expect(restored.shots).toHaveLength(count);
    expect(restored.totalDurationSeconds).toBe(count * 3);
    expect(restored.shots.map(shot => shot.id)).toEqual(tasks.map(task => task.request.workflowShotId));
    for (const [index, shot] of restored.shots.entries()) {
      expect(shot.referenceAssetIds).toEqual([`image-long-shot-${index + 1}`, 'shared-scene']);
      expect(shot.visual).toBe(`long-shot-${index + 1} 画面`);
      expect(shot.durationSeconds).toBe(3);
    }
    expect(attempts[23].request.prompt).toBe('第24镜人工修改后重试');
    expect(restored.shots[23].cameraMovement).toBe('人工修改为固定机位');
  });

  it('restores provider progress and only makes succeeded video assets available for assembly', () => {
    const task = savedTask('shot-1', 0, 3);
    const asset: Asset = { id: 'clip-1', name: '视频片段', type: 'video', src: '/outputs/clip-1.mp4', width: 480, height: 854, favorite: false, tags: [], createdAt };
    const running = localClipSnapshot(task, [asset]);
    expect(running).toMatchObject({ taskId: 'vid:shot-1', status: 'running', progress: 26 });
    expect(clipMediaUrl(running)).toBeUndefined();
    const successful = localClipSnapshot({ ...task, status: 'succeeded', progress: 100, assetIds: [asset.id] }, [asset]);
    expect(clipMediaUrl(successful)).toBe(asset.src);
    expect(clipMediaUrl(localClipSnapshot({ ...task, status: 'succeeded', assetIds: ['missing'] }, [asset]))).toBeUndefined();
    const uncertain = localClipSnapshot({ ...task, status: 'awaiting_api', providerTaskId: undefined, error: '受理待确认' }, []);
    expect(uncertain).toMatchObject({ status: 'awaiting_provider', message: '受理待确认' });
    expect(canSubmitClip(uncertain)).toBe(false);
  });
});

describe('clip resubmission gating after generation', () => {
  it('allows first submission and failed retries without flags', () => {
    expect(canResubmitClip(undefined)).toBe(true);
    expect(canResubmitClip(snapshot('failed'))).toBe(true);
  });

  it('requires an explicit regenerate click for succeeded clips', () => {
    expect(canResubmitClip(snapshot('succeeded'))).toBe(false);
    expect(canResubmitClip(snapshot('succeeded'), true)).toBe(true);
  });

  it('requires human acknowledgement for awaiting_provider clips', () => {
    expect(canResubmitClip(snapshot('awaiting_provider'))).toBe(false);
    expect(canResubmitClip(snapshot('awaiting_provider'), true)).toBe(false);
    expect(canResubmitClip(snapshot('awaiting_provider'), false, true)).toBe(true);
  });

  it('never duplicates in-flight clips', () => {
    expect(canResubmitClip(snapshot('queued'), true, true)).toBe(false);
    expect(canResubmitClip(snapshot('running'), true, true)).toBe(false);
  });
});
