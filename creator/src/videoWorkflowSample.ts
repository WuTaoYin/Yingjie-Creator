import type { ScreenplayDraft, StoryboardDraft, TaskSnapshot, MediaTaskResult } from './services/creatorApi';
import type { ScreenplayForm } from './scriptComposer';
import { SAMPLE_SCENE_VIDEO_TASK_ID, SAMPLE_TURNAROUND_ASSET_ID as turnaroundAssetId } from './samples';
import { multiShotExample, productVideoExample, sampleVideoStatusLabel, videoCreationRecords, type VideoSample } from './data/productVideoExample';
import type { VideoWorkflowDraft } from './videoWorkflowDraft';
import type { GenerationTask } from './types';

export const SAMPLE_TURNAROUND_ASSET_ID = turnaroundAssetId;
export const SAMPLE_VIDEO_TASK_ID = productVideoExample.assembly?.taskId || SAMPLE_SCENE_VIDEO_TASK_ID;

/** Never let an earlier failed multi-shot request label the current independent clips. */
export function currentSampleVideoGeneration(record: VideoSample) {
  const clips = record.clipVideos || [];
  const currentClip = clips.find(clip => clip.status === 'succeeded' && clip.file)
    || clips.find(clip => clip.status !== 'planned') || clips[0];
  const model = currentClip?.model || record.videoGeneration?.model || record.video.model;
  const recordedPrice = record.videoGeneration?.model === model ? record.videoGeneration : undefined;
  const usesLegacyModel = model === record.video.model;
  return {
    model,
    resolution: currentClip?.resolution || record.videoGeneration?.resolution || record.video.resolution,
    aspectRatio: currentClip?.aspectRatio || record.videoGeneration?.aspectRatio || record.video.aspectRatio,
    generatedSeconds: clips.reduce((total, clip) => total + clip.seconds, 0) || record.videoGeneration?.generatedSeconds || record.video.seconds,
    priceLabel: recordedPrice?.priceLabel || (usesLegacyModel ? record.video.priceLabel : '以模型目录为准'),
    estimate: recordedPrice?.estimate || (usesLegacyModel ? record.video.estimate : '未记录本次费用；以供应商账单为准'),
  };
}

export function getDefaultVideoSampleRecord(): VideoSample {
  return multiShotExample ?? productVideoExample;
}

export function getVideoSampleRecord(revisionOrWorkflowId?: string): VideoSample {
  const revision = revisionOrWorkflowId?.replace(/^sample-/, '');
  return videoCreationRecords.find(record => record.version === revision) ?? getDefaultVideoSampleRecord();
}

export function describeVideoSample(record: VideoSample) {
  const generation = currentSampleVideoGeneration(record);
  const assembly = record.assembly;
  const completeImages = record.shots.filter(shot => shot.status === 'succeeded' && shot.file).length;
  const trims = record.shots.map(shot => shot.durationSeconds).join('＋');
  return {
    ...record,
    historicalVideo: record.video,
    submittedPrompt: record.brief,
    polishedPrompt: record.analysis?.fusedPrompt || record.video.prompt || record.brief,
    video: {
      ...record.video,
      ...generation,
      status: assembly?.status || 'planned',
      progress: assembly?.progress || 0,
      file: assembly?.file || null,
      cover: assembly?.cover || null,
      taskId: assembly?.taskId || null,
      message: assembly?.message || '等待逐镜生成后合成',
      source: assembly?.status === 'succeeded' ? assembly.file : null,
      duration: `${assembly?.seconds || record.video.seconds} 秒`,
      unitPrice: generation.priceLabel,
      note: assembly?.message,
    },
    provenance: `${completeImages}/${record.shots.length} 张分镜图完成；${sampleVideoStatusLabel(record)}。每张分镜分别生成视频，再按 ${trims} 秒合成。`,
  };
}

export const productVideoSample = describeVideoSample(productVideoExample);

/** Reconstruct the recorded workflow without submitting or inventing a generated result. */
export function createSampleWorkflowData(record: VideoSample = productVideoExample) {
  const generation = currentSampleVideoGeneration(record);
  const sceneReady = record.scene?.status === 'succeeded' && Boolean(record.scene.file);
  const sharedSceneAssetId = sceneReady ? record.sceneAssetId : '';
  const shotIds = new Set(record.shots.map(shot => shot.id));
  const sharedSceneShotIds = sharedSceneAssetId ? (record.sharedSceneShotIds ?? [...shotIds]).filter(id => shotIds.has(id)) : [];
  const selectedReferenceIds = Array.from(new Set([
    ...(record.referenceAssetIds ?? [SAMPLE_TURNAROUND_ASSET_ID]),
    ...(sharedSceneAssetId ? [sharedSceneAssetId] : []),
  ]));
  const trims = record.shots.map(shot => shot.durationSeconds).join('＋');
  const screenplay: ScreenplayDraft = record.screenplay ?? {
    title: record.title,
    logline: record.brief,
    scenes: record.shots.map((shot, index) => ({
      id: `sample-scene-${index + 1}`,
      title: shot.title,
      location: shot.location ?? record.storyLocations?.[shot.id] ?? (record.culture ? '分镜场景' : '同一温润木案、灰米色墙面与左上柔光的静物空间'),
      durationSeconds: shot.durationSeconds,
      action: shot.visual,
      dialogue: '',
      narration: shot.narration ?? record.narrationByShot?.[shot.id] ?? '',
    })),
    totalDurationSeconds: record.video.seconds,
    provenance: 'mock-demo',
  };
  const storyboard: StoryboardDraft = record.storyboard ?? {
    title: record.title,
    aspectRatio: record.video.aspectRatio,
    shots: record.shots.map(shot => ({
      id: shot.id,
      title: shot.title,
      durationSeconds: shot.durationSeconds,
      shotSize: shot.shotSize,
      visual: shot.visual,
      cameraMovement: shot.cameraMovement,
      dialogue: '',
      narration: shot.narration ?? record.narrationByShot?.[shot.id] ?? '',
      referenceAssetIds: [...shot.referenceIds],
    })),
    totalDurationSeconds: record.shots.reduce((total, shot) => total + shot.durationSeconds, 0),
    provenance: 'mock-demo',
  };
  const motionByShot = Object.fromEntries(record.shots.map(shot => [shot.id, shot.cameraMovement]));
  const form: ScreenplayForm = record.form ?? {
    title: record.title,
    culture: record.culture ?? '良渚玉文化灵感',
    product: record.product ?? '青玉桌面香器',
    audience: '年轻设计爱好者与博物馆观众',
    platform: 'douyin',
    duration: record.video.seconds,
    style: '文化叙事',
    requiredDetails: record.consistencyLocks.join('\n'),
    avoidDetails: record.culture ? '保留文物造型与可见细节。避免字幕、水印和无关道具。' : '不要更换桌面或房间；不要重塑器型、复制器物或增删纹饰；不要生成字幕、文字、水印、人物或无关道具。',
  };
  const assembly = record.assembly;
  const status = assembly?.status || 'planned';
  const videoTask: TaskSnapshot<MediaTaskResult> = {
    taskId: assembly?.taskId || (record.version === productVideoExample.version ? SAMPLE_SCENE_VIDEO_TASK_ID : `sample-${record.version}-assembly`),
    operation: 'image-to-video',
    status: status === 'succeeded' && !assembly?.file ? 'awaiting_provider' : ['succeeded', 'failed', 'queued', 'running'].includes(status)
      ? status as 'succeeded' | 'failed' | 'queued' | 'running'
      : 'awaiting_provider',
    progress: assembly?.progress || 0,
    source: 'gateway',
    message: assembly?.message || `每张分镜图独立生成视频，全部完成后按 ${trims} 秒裁剪合成。`,
    error: status === 'failed' ? assembly?.message : undefined,
    result: status === 'succeeded' && assembly?.file ? {
      media: [{ url: assembly.file, mediaType: 'video', contentType: 'video/mp4' }],
    } : undefined,
    createdAt: assembly?.createdAt || (assembly?.status === 'succeeded' ? record.updatedAt : record.video.createdAt) || record.createdAt,
    updatedAt: assembly?.updatedAt || record.updatedAt,
  };
  const clipTasks = Object.fromEntries((record.clipVideos || []).filter(clip => clip.status !== 'planned').map(clip => [clip.shotId, {
    taskId: clip.taskId ? clip.taskId.startsWith('vid:') ? clip.taskId : `vid:${clip.taskId}` : `sample-clip-${clip.shotId}`,
    operation: 'image-to-video' as const,
    status: clip.status === 'succeeded' && clip.file ? 'succeeded' as const : ['queued', 'running', 'failed'].includes(clip.status) ? clip.status as 'queued' | 'running' | 'failed' : 'awaiting_provider' as const,
    progress: clip.progress, source: 'gateway' as const, message: clip.message,
    error: clip.status === 'failed' ? clip.message : undefined,
    result: clip.status === 'succeeded' && clip.file ? { media: [{ url: clip.file, mediaType: 'video' as const, contentType: 'video/mp4' }] } : undefined,
    createdAt: clip.createdAt, updatedAt: clip.updatedAt,
  }]));

  return {
    form,
    screenplay,
    storyboard,
    imageByShot: Object.fromEntries(record.shots.map(shot => [shot.id, shot.status === 'succeeded' && shot.file ? shot.assetId : ''])),
    motionByShot,
    videoPrompt: record.analysis?.fusedPrompt || record.video.prompt || record.brief,
    videoModel: generation.model,
    quality: generation.resolution === '480p' ? '标准' : generation.resolution === '1080p' ? '超清' : '高清',
    sharedSceneAssetId,
    sharedSceneShotIds,
    selectedReferenceIds,
    sceneAnalysisSummary: record.analysis?.reason || '',
    sceneAnalysisConfidence: record.analysis?.confidence || 0,
    clipTasks,
    videoTask,
  };
}

export function createSampleEditableDraft(record: VideoSample = productVideoExample): VideoWorkflowDraft {
  const sample = createSampleWorkflowData(record);
  return {
    version: 1, workflowId: `sample-${record.version}`, isSample: true, sampleRevision: record.version, step: 'video',
    form: sample.form, screenplay: sample.screenplay, storyboard: sample.storyboard,
    imageByShot: sample.imageByShot, motionByShot: sample.motionByShot,
    clipPromptByShot: Object.fromEntries((record.clipVideos || []).map(clip => [clip.shotId, clip.prompt])),
    sharedSceneAssetId: sample.sharedSceneAssetId, sharedSceneShotIds: sample.sharedSceneShotIds,
    sceneAnalysisSummary: sample.sceneAnalysisSummary, sceneAnalysisConfidence: sample.sceneAnalysisConfidence,
    videoPrompt: sample.videoPrompt, quality: sample.quality, videoModel: sample.videoModel, textModel: '', imageModel: '',
  };
}

export function forkSampleVideoDraft(record: VideoSample, workflowId: string): VideoWorkflowDraft {
  const sample = createSampleWorkflowData(record);
  const storyboard = { ...sample.storyboard, shots: sample.storyboard.shots.map((shot, index) => ({ ...shot, id: `${workflowId}-shot-${index + 1}` })) };
  const idMap = new Map(sample.storyboard.shots.map((shot, index) => [shot.id, storyboard.shots[index].id]));
  const withNewIds = <T>(values: Record<string, T>) => Object.fromEntries(Object.entries(values).flatMap(([previousId, value]) => {
    const newId = idMap.get(previousId);
    return newId ? [[newId, value]] : [];
  }));
  const title = record.title.replace(/三镜样板$/, '三镜短片');
  return { version: 1, workflowId, isSample: false, step: 'screenplay',
    form: record.form ?? { ...sample.form, title }, screenplay: record.screenplay ?? { ...sample.screenplay, title },
    storyboard: record.storyboard ? storyboard : { ...storyboard, title },
    imageByShot: withNewIds(sample.imageByShot), motionByShot: withNewIds(sample.motionByShot),
    clipPromptByShot: withNewIds(Object.fromEntries((record.clipVideos || []).map(clip => [clip.shotId, clip.prompt]))),
    imagePromptByShot: withNewIds(Object.fromEntries(record.shots.map(shot => [shot.id, shot.prompt]))),
    imageReferencesByShot: withNewIds(Object.fromEntries(record.shots.map(shot => [shot.id, [...shot.referenceIds]]))),
    sharedSceneAssetId: sample.sharedSceneAssetId, sharedSceneShotIds: sample.sharedSceneAssetId
      ? (record.clipVideos || []).flatMap(clip => clip.referenceIds.includes(sample.sharedSceneAssetId) ? idMap.get(clip.shotId) ?? [] : []) : [],
    selectedReferenceIds: sample.selectedReferenceIds.filter(id => id !== sample.sharedSceneAssetId),
    sceneAnalysisSummary: sample.sceneAnalysisSummary, sceneAnalysisConfidence: sample.sceneAnalysisConfidence,
    videoPrompt: sample.videoPrompt, quality: sample.quality, videoModel: sample.videoModel, textModel: record.textModel ?? '', imageModel: record.shots.find(shot => shot.model)?.model ?? '',
  };
}

export function findVideoSampleTask(task: GenerationTask): VideoSample | undefined {
  if (!task.isSample) return;
  const group = task.request.workflowClip?.workflowId || task.request.workflowAssembly?.workflowId;
  const shot = task.request.workflowShotId;
  return videoCreationRecords.find(record => group === `sample-${record.version}`
    || record.shots.some(item => item.id === shot)
    || Boolean(record.scene && task.id.startsWith(`sample-task-${record.scene.assetId}`)));
}
