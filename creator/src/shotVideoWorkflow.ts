import type { Asset, GenerationTask } from './types';
import type { MediaTaskResult, StoryboardDraft, StoryboardShot, TaskSnapshot } from './services/creatorApi';

export const MAX_VIDEO_PROMPT_LENGTH = 4000;
const VIDEO_PROMPT_OVERHEAD = 350;

export function clipGenerationSeconds(trimSeconds: number): number {
  return Math.min(15, Math.max(4, Math.ceil(trimSeconds)));
}

export function buildShotVideoPrompt(shot: StoryboardShot, globalPrompt: string, motion: string, hasSharedScene: boolean): string {
  return [
    '只生成当前这一个镜头的连续视频，不做多镜头剪辑、不切换景别或场景。第一张图片是本镜头画面与主体依据。',
    globalPrompt.trim() ? `全片统一设定（只应用与本镜有关的部分）：${globalPrompt.trim()}` : '',
    `当前镜头：${shot.title}。画面：${shot.visual}`,
    `当前镜头运动：${motion.trim() || shot.cameraMovement}`,
    hasSharedScene ? '第二张图片是统一场景参考。仅用于维持桌面、背景、光线、色调和空间布局；主体外观、构图与景别以第一张图片为准。' : '',
    '保持同一主体、相同朝向和放置点。只发生本镜要求的小幅镜头运动和自然轻烟运动，不变形、不复制、不增加文字、水印、人物、配乐或无关物体。',
  ].filter(Boolean).join('\n\n');
}

/** Fit an edited shot prompt and its motion text into the provider limit. */
export function fitShotVideoPrompt(prompt: string, motion: string, maxLength = MAX_VIDEO_PROMPT_LENGTH): { prompt: string; motion: string; truncated: boolean } {
  const boundedMotion = motion.trim().slice(0, Math.max(1, Math.min(240, maxLength - VIDEO_PROMPT_OVERHEAD - 1)));
  const availablePromptLength = Math.max(1, maxLength - boundedMotion.length - VIDEO_PROMPT_OVERHEAD);
  const boundedPrompt = prompt.trim().slice(0, availablePromptLength);
  return {
    prompt: boundedPrompt,
    motion: boundedMotion,
    truncated: boundedPrompt.length < prompt.trim().length || boundedMotion.length < motion.trim().length,
  };
}

export function isActiveClip(snapshot?: TaskSnapshot<MediaTaskResult>): boolean {
  return Boolean(snapshot && ['queued', 'running', 'awaiting_provider'].includes(snapshot.status));
}

export function canSubmitClip(snapshot?: TaskSnapshot<MediaTaskResult>): boolean {
  return !snapshot || snapshot.status === 'failed';
}

/** 显式重生成口径：成功结果需用户主动点"重新生成"（重新计费）；受理待确认需人工确认原任务未受理；进行中一律不重复提交。 */
export function canResubmitClip(snapshot?: TaskSnapshot<MediaTaskResult>, regenerate = false, acknowledgedUncertain = false): boolean {
  if (canSubmitClip(snapshot)) return true;
  if (regenerate && snapshot?.status === 'succeeded') return true;
  if (acknowledgedUncertain && snapshot?.status === 'awaiting_provider') return true;
  return false;
}

export function isUncertainVideoFailure(error: unknown, submitted: boolean): boolean {
  if (!submitted) return false;
  const detail = typeof error === 'object' && error !== null ? error as { code?: string; status?: number } : {};
  if (detail.code === 'provider_rejected') return false;
  return !detail.status || detail.status === 408 || detail.status >= 500;
}

export function clipMediaUrl(snapshot?: TaskSnapshot<MediaTaskResult>): string | undefined {
  return snapshot?.status === 'succeeded' ? snapshot.result?.media.find(media => media.mediaType === 'video')?.url : undefined;
}

export function localClipSnapshot(task: GenerationTask, assets: Asset[]): TaskSnapshot<MediaTaskResult> {
  const asset = task.assetIds.map(id => assets.find(item => item.id === id && item.type === 'video')).find(Boolean);
  return {
    taskId: task.providerTaskId || task.id,
    operation: 'image-to-video',
    status: task.status === 'awaiting_api' ? 'awaiting_provider' : task.status === 'cancelled' ? 'failed' : task.status,
    progress: task.progress,
    source: 'gateway',
    message: task.error || (task.status === 'succeeded' ? '本镜视频生成完成。' : task.status === 'running' ? '本镜视频正在生成。' : '本镜视频任务已保存。'),
    error: task.error,
    result: asset ? { media: [{ url: asset.src, mediaType: 'video', contentType: 'video/mp4' }] } : undefined,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

/** Restore each shot's newest saved video attempt; ordinary image tasks never override it. */
export function savedShotVideoTasks(tasks: GenerationTask[]): GenerationTask[] {
  const byShot = new Map<string, GenerationTask>();
  for (const task of tasks) {
    if (task.request.mode !== 'video' || !task.request.workflowShotId) continue;
    const previous = byShot.get(task.request.workflowShotId);
    if (!previous || Date.parse(task.createdAt) > Date.parse(previous.createdAt)) byShot.set(task.request.workflowShotId, task);
  }
  return [...byShot.values()].sort((a, b) => (a.request.workflowClip?.order ?? 0) - (b.request.workflowClip?.order ?? 0));
}

/** Keep another project's clips out of the restored timeline. */
export function latestWorkflowVideoTasks(tasks: GenerationTask[]): GenerationTask[] {
  const clips = tasks.filter(task => task.request.mode === 'video' && task.request.workflowShotId && task.request.workflowClip);
  const newest = [...clips].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  if (!newest) return [];
  const workflowId = newest.request.workflowClip?.workflowId;
  return savedShotVideoTasks(clips.filter(task => task.request.workflowClip?.workflowId === workflowId));
}

/** A new clip attempt invalidates the earlier assembly without deleting its asset. */
export function currentWorkflowAssembly(tasks: GenerationTask[], workflowId: string): GenerationTask | undefined {
  const group = tasks.filter(task => task.request.workflowClip?.workflowId === workflowId);
  const latestClipTime = Math.max(0, ...group.map(task => Date.parse(task.createdAt) || 0));
  return tasks.filter(task => task.request.workflowAssembly?.workflowId === workflowId && Date.parse(task.createdAt) >= latestClipTime)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
}

export function recoverClipStoryboard(tasks: GenerationTask[]): StoryboardDraft | null {
  const clips = latestWorkflowVideoTasks(tasks);
  return storyboardFromVideoClips(clips);
}

export function storyboardFromVideoClips(clips: GenerationTask[]): StoryboardDraft | null {
  if (!clips.length) return null;
  const shots: StoryboardShot[] = clips.map(task => {
    const clip = task.request.workflowClip!;
    return {
      id: task.request.workflowShotId!, title: clip.title, durationSeconds: clip.trimSeconds,
      shotSize: 'medium', visual: clip.visual, cameraMovement: clip.motion, dialogue: '', narration: '',
      referenceAssetIds: [...task.request.referenceIds],
    };
  });
  return { title: '已恢复的逐镜视频工作流', aspectRatio: clips[0].request.ratio, shots, totalDurationSeconds: shots.reduce((sum, shot) => sum + shot.durationSeconds, 0), provenance: 'gateway' };
}
