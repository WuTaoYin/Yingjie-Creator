import type { GenerationRequest, GenerationTask, StudioState } from './types';
import { validCulturalProductDraft, validCulturalProductTask } from './culturalProductWorkflow';

export function validateGenerationRequest(input: Pick<GenerationRequest, 'mode' | 'prompt' | 'ratio' | 'duration' | 'count' | 'referenceIds' | 'workflowAssembly'>): string | null {
  if (!input.prompt.trim()) return '请先写下你的创作描述';
  if (input.prompt.length > 4000) return '创作描述不能超过 4000 字';
  if (!/^\d+:\d+$/.test(input.ratio)) return '请选择有效的画面比例';
  if (!Number.isInteger(input.count) || input.count < 1 || input.count > 4) return '生成数量需在 1 到 4 之间';
  if (input.mode === 'video' && input.workflowAssembly && (!Number.isFinite(input.duration) || input.duration < 0.2 || input.duration > 1800)) return '本地合成视频总时长需在 0.2 到 1800 秒之间';
  if (input.mode === 'video' && !input.workflowAssembly && (!Number.isFinite(input.duration) || input.duration < 3 || input.duration > 180)) return '视频时长需在 3 到 180 秒之间';
  return null;
}

export function createAwaitingTask(request: GenerationRequest, now = new Date().toISOString()): GenerationTask {
  return {
    id: request.id,
    request,
    status: 'awaiting_api',
    progress: 0,
    assetIds: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function migrateLegacyPortfolioAssets(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  const snapshot = value as { assets?: unknown[] };
  if (!Array.isArray(snapshot.assets)) return value;
  const namedSources = new Set(snapshot.assets.flatMap(entry => {
    const asset = entry as Partial<StudioState['assets'][number]> | null;
    return typeof asset?.id === 'string' && /^(sample|demo)-/.test(asset.id)
      && typeof asset.src === 'string' && asset.src.startsWith('/samples/')
      ? [asset.src] : [];
  }));
  return { ...snapshot, assets: snapshot.assets.filter(entry => {
    const asset = entry as Partial<StudioState['assets'][number]> | null;
    return !(asset?.id === undefined && asset?.type === 'image' && typeof asset.src === 'string' && namedSources.has(asset.src));
  }) };
}

export function validateStudioImport(value: unknown): value is StudioState {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<StudioState>;
  const isSource = (source: unknown) => typeof source === 'string'
    && ((source.startsWith('/samples/') && !source.includes('..'))
      || /^data:(image|video)\/[a-z0-9.+-]+;base64,/i.test(source));
  const isLayer = (layer: unknown) => {
    if (!layer || typeof layer !== 'object') return false;
    const item = layer as Record<string, unknown>;
    return typeof item.id === 'string' && typeof item.name === 'string'
      && ['image', 'video', 'text'].includes(String(item.type))
      && ['x', 'y', 'width', 'height', 'rotation', 'opacity'].every(key => typeof item[key] === 'number' && Number.isFinite(item[key]))
      && typeof item.locked === 'boolean' && typeof item.visible === 'boolean'
      && (item.src === undefined || isSource(item.src))
      && (item.assetId === undefined || typeof item.assetId === 'string')
      && (item.text === undefined || typeof item.text === 'string');
  };
  const isWorkflowClip = (value: unknown) => {
    if (value === undefined) return true;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const clip = value as Record<string, unknown>;
    return Number.isInteger(clip.order) && Number(clip.order) >= 0
      && ['title', 'visual', 'motion', 'sourceImageId'].every(key => typeof clip[key] === 'string' && String(clip[key]).length <= 4000)
      && typeof clip.trimSeconds === 'number' && Number.isFinite(clip.trimSeconds) && clip.trimSeconds > 0 && clip.trimSeconds <= 180
      && (clip.sceneAssetId === undefined || typeof clip.sceneAssetId === 'string' && clip.sceneAssetId.length <= 200)
      && (clip.workflowId === undefined || typeof clip.workflowId === 'string' && clip.workflowId.length <= 200);
  };
  const isWorkflowAssembly = (value: unknown) => {
    if (value === undefined) return true;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const assembly = value as Record<string, unknown>;
    return typeof assembly.workflowId === 'string' && assembly.workflowId.length > 0 && assembly.workflowId.length <= 200
      && Array.isArray(assembly.shotIds) && assembly.shotIds.length >= 1 && assembly.shotIds.length <= 120
      && assembly.shotIds.every(id => typeof id === 'string' && id.length > 0 && id.length <= 200)
      && new Set(assembly.shotIds).size === assembly.shotIds.length;
  };
  const isResearchBinding = (value: unknown) => {
    if (value === undefined) return true;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const binding = value as Record<string, unknown>;
    return typeof binding.runId === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(binding.runId)
      && typeof binding.version === 'string' && binding.version.length > 0 && binding.version.length <= 200
      && typeof binding.synthetic === 'boolean' && Array.isArray(binding.evidenceIds) && binding.evidenceIds.length <= 10000
      && binding.evidenceIds.every(id => typeof id === 'string' && id.length > 0 && id.length <= 300);
  };
  if (candidate.version !== 1 || !Array.isArray(candidate.assets) || candidate.assets.length > 1000
    || !Array.isArray(candidate.projects) || candidate.projects.length > 200
    || !Array.isArray(candidate.tasks) || candidate.tasks.length > 5000
    || typeof candidate.activeProjectId !== 'string'
    || (candidate.culturalProduct !== undefined && !validCulturalProductDraft(candidate.culturalProduct))
    || (candidate.historicalImageDraft !== undefined && !validCulturalProductDraft(candidate.historicalImageDraft))
    || (candidate.viewingHistoricalImageDraft !== undefined && typeof candidate.viewingHistoricalImageDraft !== 'boolean')
    || (candidate.restoredImageTaskId !== undefined && (typeof candidate.restoredImageTaskId !== 'string' || candidate.restoredImageTaskId.length > 200))
    || (candidate.restoredImageModel !== undefined && (typeof candidate.restoredImageModel !== 'string' || candidate.restoredImageModel.length > 200))
    || [candidate.imageReferences, candidate.historicalImageReferences].some(ids => ids !== undefined
      && (!Array.isArray(ids) || ids.length > 8 || !ids.every(id => typeof id === 'string' && id.length > 0 && id.length <= 200)))
    || !candidate.connection || typeof candidate.connection.gatewayUrl !== 'string' || typeof candidate.connection.enabled !== 'boolean') return false;
  const assetsValid = candidate.assets.every(asset => !!asset && typeof asset.id === 'string' && asset.id.length > 0
    && typeof asset.name === 'string' && isSource(asset.src) && (asset.type === 'image' || asset.type === 'video')
    && typeof asset.width === 'number' && Number.isFinite(asset.width) && typeof asset.height === 'number' && Number.isFinite(asset.height)
    && typeof asset.createdAt === 'string' && typeof asset.favorite === 'boolean' && Array.isArray(asset.tags) && asset.tags.every(tag => typeof tag === 'string')
    && (asset.thumbnail === undefined || isSource(asset.thumbnail)));
  const projectsValid = candidate.projects.every(project => !!project && typeof project.id === 'string' && typeof project.name === 'string'
    && typeof project.updatedAt === 'string' && Array.isArray(project.layers) && project.layers.every(isLayer)
    && !!project.viewport && ['x', 'y', 'zoom'].every(key => typeof project.viewport[key as keyof typeof project.viewport] === 'number' && Number.isFinite(project.viewport[key as keyof typeof project.viewport])));
  const tasksValid = candidate.tasks.every(task => !!task && typeof task.id === 'string'
    && ['awaiting_api', 'queued', 'running', 'succeeded', 'failed', 'cancelled'].includes(task.status)
    && typeof task.progress === 'number' && Number.isFinite(task.progress) && Array.isArray(task.assetIds) && task.assetIds.every(id => typeof id === 'string')
    && typeof task.createdAt === 'string' && typeof task.updatedAt === 'string' && !!task.request
    && typeof task.request.id === 'string' && typeof task.request.prompt === 'string' && typeof task.request.model === 'string'
    && (task.request.requestId === undefined || typeof task.request.requestId === 'string' && /^[a-f0-9]{32}$/.test(task.request.requestId))
    && typeof task.request.ratio === 'string' && typeof task.request.duration === 'number' && typeof task.request.quality === 'string'
    && typeof task.request.count === 'number' && Array.isArray(task.request.referenceIds) && task.request.referenceIds.every(id => typeof id === 'string')
    && (task.request.workflowShotId === undefined || typeof task.request.workflowShotId === 'string' && task.request.workflowShotId.length <= 200)
    && isWorkflowClip(task.request.workflowClip)
    && isWorkflowAssembly(task.request.workflowAssembly)
    && isResearchBinding(task.request.researchBinding)
    && (task.request.culturalProduct === undefined || validCulturalProductTask(task.request.culturalProduct))
    && ['image', 'video', 'inpaint', 'outpaint'].includes(task.request.mode)
    && (!task.request.edit || ['edit', 'inpaint', 'outpaint'].includes(task.request.edit.mode) && typeof task.request.edit.sourceAssetId === 'string' && isSource(task.request.edit.source)
      && typeof task.request.edit.prompt === 'string' && typeof task.request.edit.outputWidth === 'number' && typeof task.request.edit.outputHeight === 'number'
      && (task.request.edit.mask === undefined || /^data:image\/[a-z0-9.+-]+;base64,/i.test(task.request.edit.mask))));
  return assetsValid && projectsValid && tasksValid;
}
