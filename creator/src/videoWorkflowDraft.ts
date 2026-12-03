import type { ScreenplayForm } from './scriptComposer';
import type { ScreenplayDraft, StoryboardDraft } from './services/creatorApi';

export const VIDEO_WORKFLOW_DRAFT_KEY = 'creator-video-workflow-draft-v2';
export const VIDEO_WORKFLOW_PREVIOUS_DRAFT_KEY = 'creator-video-workflow-previous-draft-v1';
export const VIDEO_WORKFLOW_CLEAN_START_KEY = 'creator-video-workflow-clean-start-v1';
export const VIDEO_WORKFLOW_ARCHIVED_DRAFT_KEY = 'creator-video-workflow-archived-draft-v1';

/** 可持久化步骤：保留旧值用于迁移，界面只展示 active 四步。 */
export type VideoWorkflowStep = 'screenplay' | 'storyboard' | 'image' | 'video' | 'image-video' | 'export';
export type ActiveVideoWorkflowStep = 'screenplay' | 'storyboard' | 'image' | 'video';

/** 旧草稿归一化：视频制作旧步骤→生图片，导出成片旧步骤→生视频。 */
export function normalizeVideoWorkflowStep(step: VideoWorkflowStep): ActiveVideoWorkflowStep {
  if (step === 'image' || step === 'image-video') return 'video';
  if (step === 'export') return 'video';
  return step;
}

/** Editable workflow state complements, but never replaces, persisted provider tasks. */
export interface VideoWorkflowDraft {
  version: 1;
  workflowId: string;
  step: VideoWorkflowStep;
  isSample: boolean;
  /** Public sample content version; task progress updates do not discard manual edits. */
  sampleRevision?: string;
  selectedReferenceIds?: string[];
  form: ScreenplayForm;
  screenplay: ScreenplayDraft | null;
  storyboard: StoryboardDraft | null;
  storyboardOnCanvas?: boolean;
  imageByShot: Record<string, string>;
  motionByShot: Record<string, string>;
  clipPromptByShot: Record<string, string>;
  imagePromptByShot?: Record<string, string>;
  imageReferencesByShot?: Record<string, string[]>;
  sharedSceneAssetId: string;
  sharedSceneShotIds: string[];
  sceneAnalysisSummary: string;
  sceneAnalysisConfidence: number;
  videoPrompt: string;
  quality: string;
  textModel: string;
  imageModel: string;
  videoModel: string;
}

export function parseVideoWorkflowDraft(value: string | null): VideoWorkflowDraft | null {
  if (!value) return null;
  try {
    const { fixedDogWorkflow: _legacyWorkflow, fixedDogVideoMaterialIds: _legacyMedia, ...draft } =
      JSON.parse(value) as VideoWorkflowDraft & { fixedDogWorkflow?: unknown; fixedDogVideoMaterialIds?: unknown };
    const stringMap = (input: unknown) => Boolean(input && typeof input === 'object' && !Array.isArray(input) && Object.values(input).every(item => typeof item === 'string'));
    if (draft.version !== 1 || typeof draft.workflowId !== 'string' || !['screenplay', 'storyboard', 'image', 'video', 'image-video', 'export'].includes(draft.step)
      || typeof draft.isSample !== 'boolean' || !draft.form || typeof draft.form.title !== 'string'
      || draft.storyboardOnCanvas !== undefined && typeof draft.storyboardOnCanvas !== 'boolean'
      || draft.sampleRevision !== undefined && typeof draft.sampleRevision !== 'string'
      || draft.selectedReferenceIds !== undefined && (!Array.isArray(draft.selectedReferenceIds) || draft.selectedReferenceIds.length > 8 || !draft.selectedReferenceIds.every(id => typeof id === 'string'))
      || !stringMap(draft.imageByShot) || !stringMap(draft.motionByShot) || !stringMap(draft.clipPromptByShot)
      || draft.imagePromptByShot !== undefined && !stringMap(draft.imagePromptByShot)
      || draft.imageReferencesByShot !== undefined && (!draft.imageReferencesByShot || typeof draft.imageReferencesByShot !== 'object'
        || Array.isArray(draft.imageReferencesByShot) || !Object.values(draft.imageReferencesByShot).every(ids => Array.isArray(ids) && ids.length <= 8 && ids.every(id => typeof id === 'string')))
      || !Array.isArray(draft.sharedSceneShotIds) || !draft.sharedSceneShotIds.every(id => typeof id === 'string')
      || !['sharedSceneAssetId', 'sceneAnalysisSummary', 'videoPrompt', 'quality', 'textModel', 'imageModel', 'videoModel'].every(key => typeof draft[key as keyof VideoWorkflowDraft] === 'string')
      || !Number.isFinite(draft.sceneAnalysisConfidence)
      || draft.screenplay !== null && (!draft.screenplay || !Array.isArray(draft.screenplay.scenes))
      || draft.storyboard !== null && (!draft.storyboard || !Array.isArray(draft.storyboard.shots) || !draft.storyboard.shots.every(shot => typeof shot.id === 'string' && Number.isFinite(shot.durationSeconds)))) return null;
    return { ...draft, step: normalizeVideoWorkflowStep(draft.step) };
  } catch { return null; }
}

export function parseLiveVideoWorkflowDraft(value: string | null): VideoWorkflowDraft | null {
  const draft = parseVideoWorkflowDraft(value);
  return draft && !draft.isSample && !draft.workflowId.startsWith('sample-') ? draft : null;
}

export function restoreEditableVideoWorkflowDraft(draft: VideoWorkflowDraft, currentSample: VideoWorkflowDraft): VideoWorkflowDraft {
  if (!draft.isSample) return draft;
  const sameSource = draft.sampleRevision !== undefined
    ? draft.sampleRevision === currentSample.sampleRevision
    : draft.workflowId === currentSample.workflowId;
  return sameSource ? { ...draft, sampleRevision: currentSample.sampleRevision } : { ...currentSample, step: draft.step };
}
