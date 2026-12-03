import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Asset, GenerationRequest, GenerationTask } from '../types';
import { uid } from '../types';
import type { CreatorApi, MediaTaskResult, ScreenplayDraft, StoryboardDraft, TaskSnapshot } from '../services/creatorApi';
import { defaultScreenplayForm, toScreenplayInput } from '../scriptComposer';
import { screenplayArticleVisible, screenplayStepPrimaryAction } from '../screenplayVisibility';
import type { ScreenplayForm } from '../scriptComposer';
import { sampleSpecs } from '../samples';
import { videoProcessExample, type VideoSample } from '../data/productVideoExample';
import { findVideoSampleTask, forkSampleVideoDraft } from '../videoWorkflowSample';
import { Icon } from './Icon';
import { SphereLoader } from './SphereLoader';
import FlowButton from './FlowButton';
import ScreenplayChatPanel from './ScreenplayChatPanel';
import TextStoryboard from './TextStoryboard';
import ImagePreviewDialog from './ImagePreviewDialog';
import SelectMenu from './SelectMenu';
import CreatorModelSelector from './CreatorModelSelector';
import PromptAssistPanel from './PromptAssistPanel';
import VideoWorkflowSample, { VideoWorkflowSampleArchive } from './VideoWorkflowSample';
import VideoCanvas from './VideoCanvas';
import { DEFAULT_WORKFLOW_VIDEO_MODEL } from '../videoWorkflowCanvas';
import type { RenderWorkflowCanvas, WorkflowCanvasModel } from '../workflowCanvas';
import { REFERENCE_CANVAS_TITLE } from '../jimengReferenceCanvas';
import { EXAMPLE_CANVAS_PROJECT_ID, DREAMINA_CANVAS_SELECTION_KEY, isDreaminaProjectId, loadDreaminaCanvas, type ImportedDreaminaCanvas } from '../dreaminaCanvasImport';
import { buildShotVideoPrompt, canResubmitClip, canSubmitClip, clipGenerationSeconds, clipMediaUrl, currentWorkflowAssembly, fitShotVideoPrompt, isActiveClip, isUncertainVideoFailure, localClipSnapshot, savedShotVideoTasks, storyboardFromVideoClips } from '../shotVideoWorkflow';
import { parseLiveVideoWorkflowDraft, VIDEO_WORKFLOW_ARCHIVED_DRAFT_KEY, VIDEO_WORKFLOW_CLEAN_START_KEY, VIDEO_WORKFLOW_DRAFT_KEY, VIDEO_WORKFLOW_PREVIOUS_DRAFT_KEY, type VideoWorkflowDraft } from '../videoWorkflowDraft';
import { imageSubmissionFailure, imageTaskWithSnapshot, migrateImageTimeout, newImageRequestId, pendingImageSnapshot, rememberImageSubmission } from '../imageTaskRecovery';
import './video-workflow.css';
import './video-workflow-simple.css';

type WorkflowStep = VideoWorkflowDraft['step'];
const SCREENPLAY_BRIEF_LIMIT = 2000;
const SCREENPLAY_BRIEF_PLACEHOLDER = '描述你想拍的故事，比如主角、场景和风格';

function waitForGenerationFeedback(): Promise<void> {
  const milliseconds = 3000 + Math.floor(Math.random() * 3001);
  return new Promise(resolve => window.setTimeout(resolve, milliseconds));
}

function VideoReferenceImages({ images }: { images: Asset[] }) {
  const [activeId, setActiveId] = useState<string | null>(null);
  return <>
    <div className="video-simple-reference">
      {images.map(image => <button key={image.id} type="button" aria-haspopup="dialog"
        aria-label={'查看大图：' + image.name} onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          setActiveId(image.id);
        }}>
        <img src={image.thumbnail || image.src} alt="" />
        <span>{image.name}</span>
        <Icon name="zoomIn" size={15} />
      </button>)}
    </div>
    <ImagePreviewDialog images={images} activeId={activeId} onActiveChange={setActiveId} imageLabel="参考图" />
  </>;
}

function VideoShotPromptLibrary({ shots, imagePrompt, videoPrompt, onShotChange, onNotify }: {
  shots: StoryboardDraft['shots'];
  imagePrompt: (shot: StoryboardDraft['shots'][number]) => string;
  videoPrompt: (shot: StoryboardDraft['shots'][number]) => string;
  onShotChange: (shotId: string) => void;
  onNotify: (message: string) => void;
}) {
  const panel = useRef<HTMLDetailsElement>(null);
  const [shotId, setShotId] = useState('');
  const [kind, setKind] = useState<'image' | 'video'>('image');
  const [copyFailed, setCopyFailed] = useState(false);
  const preview = useRef<HTMLTextAreaElement>(null);
  const shot = shots.find(item => item.id === shotId) ?? shots[0];
  useEffect(() => { if (shot) onShotChange(shot.id); }, [shot?.id, onShotChange]);
  if (!shot) return null;
  const prompt = kind === 'image' ? imagePrompt(shot) : videoPrompt(shot);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      if (panel.current) panel.current.open = false;
      setCopyFailed(false);
      onNotify('已复制提示词');
    } catch {
      setCopyFailed(true);
      preview.current?.focus();
      preview.current?.select();
    }
  };
  return <details ref={panel} className="video-shot-prompt-library" onKeyDown={event => {
    if (event.key === 'Escape' && !event.defaultPrevented && panel.current?.open) {
      event.preventDefault();
      panel.current.open = false;
      panel.current.querySelector('summary')?.focus();
    }
  }}>
    <summary className="jm-top-btn"><Icon name="text" size={14}/>分镜提示词</summary>
    <div className="video-shot-prompt-pop">
      <SelectMenu className="long-select-menu video-shot-prompt-menu" label="镜头" value={shot.id}
        options={shots.map((item, index) => ({ value: item.id, label: /^镜\d/.test(item.title) ? item.title : `${index + 1}. ${item.title}` }))}
        onChange={id => { setShotId(id); onShotChange(id); setCopyFailed(false); }} />
      <div className="video-shot-prompt-switch" role="group" aria-label="提示词类型">
        <button type="button" aria-pressed={kind === 'image'} onClick={() => { setKind('image'); setCopyFailed(false); }}>首帧图片</button>
        <button type="button" aria-pressed={kind === 'video'} onClick={() => { setKind('video'); setCopyFailed(false); }}>视频</button>
      </div>
      <textarea ref={preview} aria-label="分镜提示词预览" readOnly value={prompt} rows={6}/>
      {copyFailed && <span role="status">无法自动复制，已选中提示词</span>}
      <button className="primary-button" type="button" onClick={() => void copy()}><Icon name="copy" size={14}/>复制提示词</button>
    </div>
  </details>;
}

const shotSizes = [
  ['extreme-wide', '大远景'], ['wide', '全景'], ['medium', '中景'], ['close-up', '近景'], ['extreme-close-up', '特写'],
] as const;

async function createAnalysisThumbnail(source: string): Promise<Blob> {
  const response = await fetch(source);
  if (!response.ok) throw new Error('有候选参考图无法读取，请在文物墙重新选择');
  const bitmap = await createImageBitmap(await response.blob());
  const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    throw new Error('当前浏览器无法处理候选图片');
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const thumbnail = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.72));
  if (!thumbnail) throw new Error('候选图片压缩失败，请重试');
  return thumbnail;
}

function SharedSceneReferenceControls({ shots, imageAssets, assetId, selectedShotIds, candidateCount = 0, analysisBusy = false, analysisSummary = '', analysisConfidence = 0, analysisError = '', textModel = '', showTextModelSelector = false, onAnalyze = () => {}, onTextModelChange = () => {}, onNotify = () => {}, onAssetChange, onShotToggle }: {
  shots: StoryboardDraft['shots'];
  imageAssets: Asset[];
  assetId: string;
  selectedShotIds: string[];
  candidateCount?: number;
  analysisBusy?: boolean;
  analysisSummary?: string;
  analysisConfidence?: number;
  analysisError?: string;
  textModel?: string;
  showTextModelSelector?: boolean;
  onAnalyze?: () => void;
  onTextModelChange?: (model: string) => void;
  onNotify?: (message: string) => void;
  onAssetChange: (assetId: string) => void;
  onShotToggle: (shotId: string) => void;
}) {
  const selectedAsset = imageAssets.find(asset => asset.id === assetId);
  return <section className="shared-scene-controls" aria-label="统一场景参考">
    <div className="shared-scene-heading"><div><strong>统一场景参考</strong><small>AI分析文物墙候选图，推荐场景图片和适用镜头；结果可调整</small></div><button className="quiet-button" type="button" disabled={!candidateCount || analysisBusy} onClick={onAnalyze}><Icon name={analysisBusy ? 'clock' : 'wand'} size={14}/>{analysisBusy ? 'AI正在看图…' : 'AI分析并推荐'}</button></div>
    <div className="shared-scene-analysis-meta"><span>{candidateCount ? `分析文物墙已选的 ${candidateCount} 张图片 · 使用当前文本模型` : '先从文物墙选择候选图片，AI负责匹配场景与镜头'}</span>{showTextModelSelector && <CreatorModelSelector kind="text" value={textModel} onChange={onTextModelChange} onNotify={onNotify}/>}</div>
    {analysisSummary && <p className="shared-scene-analysis-result" role="status">AI建议{analysisConfidence > 0 ? ` · 置信度 ${Math.round(analysisConfidence * 100)}%` : ''}：{analysisSummary}</p>}
    {analysisError && <p className="shared-scene-analysis-error" role="alert">{analysisError}</p>}
    <div className="shared-scene-settings">
      <SelectMenu className="shared-scene-select-menu long-select-menu" label="场景图片" value={assetId} disabled={analysisBusy} onChange={onAssetChange} options={[
        { value: '', label: '不使用统一场景图' },
        ...imageAssets.map(asset => ({ value: asset.id, label: asset.name })),
      ]}/>
      {selectedAsset && <div className="shared-scene-preview"><img src={selectedAsset.thumbnail || selectedAsset.src} alt=""/><span>{selectedAsset.name}</span></div>}
      <fieldset className="shared-scene-shot-picker" disabled={!selectedAsset || analysisBusy}>
        <legend>应用到镜头 · {selectedShotIds.length}/{shots.length}</legend>
        <div>{shots.map((shot, index) => <label key={shot.id}>
          <input type="checkbox" checked={selectedShotIds.includes(shot.id)} aria-label={`统一场景参考应用到镜头 ${index + 1}：${shot.title}`} onChange={() => onShotToggle(shot.id)}/>
          <span>{String(index + 1).padStart(2, '0')} {shot.title}</span>
        </label>)}</div>
      </fieldset>
    </div>
  </section>;
}

export default function VideoWorkflow({ assets, tasks, ready = true, openLiveHistory = false, openCanvasExample = false, selectedReferenceIds, onRestoreReferences, onToggleReference, api, onCreateTask, onWorkingChange, onNotify, onSampleViewChange, restoreTask, onRestoreTaskHandled, renderCanvas }: {
  assets: Asset[];
  tasks: GenerationTask[];
  ready?: boolean;
  openLiveHistory?: boolean;
  openCanvasExample?: boolean;
  selectedReferenceIds: string[];
  onRestoreReferences?: (assetIds: string[]) => void;
  onToggleReference: (assetId: string) => void;
  api: CreatorApi;
  onCreateTask: (request: GenerationRequest, snapshot?: TaskSnapshot<MediaTaskResult>) => void;
  onWorkingChange: (working: boolean) => void;
  onNotify: (message: string) => void;
  onSampleViewChange?: (open: boolean) => void;
  restoreTask?: GenerationTask;
  onRestoreTaskHandled?: () => void;
  renderCanvas?: RenderWorkflowCanvas;
}) {
  const [step, setStep] = useState<WorkflowStep>('screenplay');
  const [showCanvasExample, setShowCanvasExample] = useState(openCanvasExample);
  const [dreaminaCanvasId, setDreaminaCanvasId] = useState(() => {
    const selected = new URLSearchParams(window.location.search).get('dreamina');
    if (isDreaminaProjectId(selected)) return selected;
    try { return localStorage.getItem(DREAMINA_CANVAS_SELECTION_KEY) === EXAMPLE_CANVAS_PROJECT_ID ? EXAMPLE_CANVAS_PROJECT_ID : ''; }
    catch { return ''; }
  });
  const [dreaminaCanvas, setDreaminaCanvas] = useState<ImportedDreaminaCanvas | null>(null);
  const [dreaminaLoading, setDreaminaLoading] = useState(false);
  const [dreaminaError, setDreaminaError] = useState('');
  const [dreaminaRetry, setDreaminaRetry] = useState(0);
  const [expandedShotId, setExpandedShotId] = useState<string | null>(null);
  const [editingFirstFrame, setEditingFirstFrame] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsRef = useRef<HTMLElement>(null);
  const detailsTriggerRef = useRef<HTMLElement | null>(null);
  const stepsRef = useRef<HTMLElement>(null);
  const stepsFallbackRef = useRef<HTMLSpanElement>(null);
  const [form, setForm] = useState<ScreenplayForm>(defaultScreenplayForm);
  const [screenplay, setScreenplay] = useState<ScreenplayDraft | null>(null);
  // 开局不展示历史长剧本；仅本次会话提交生成或主动切换草稿后显示。
  const [screenplayRevealed, setScreenplayRevealed] = useState(false);
  const [storyboard, setStoryboard] = useState<StoryboardDraft | null>(null);
  const [storyboardOnCanvas, setStoryboardOnCanvas] = useState(false);
  const [imageByShot, setImageByShot] = useState<Record<string, string>>({});
  const [sharedSceneAssetId, setSharedSceneAssetId] = useState('');
  const [sharedSceneShotIds, setSharedSceneShotIds] = useState<string[]>([]);
  const [sceneAnalysisBusy, setSceneAnalysisBusy] = useState(false);
  const [sceneAnalysisSummary, setSceneAnalysisSummary] = useState('');
  const [sceneAnalysisConfidence, setSceneAnalysisConfidence] = useState(0);
  const [sceneAnalysisError, setSceneAnalysisError] = useState('');
  const sceneAnalysisRequestRef = useRef(0);
  const [promptFusionBusy, setPromptFusionBusy] = useState(false);
  const [motionByShot, setMotionByShot] = useState<Record<string, string>>({});
  const [videoPrompt, setVideoPrompt] = useState('');
  const [clipPromptByShot, setClipPromptByShot] = useState<Record<string, string>>({});
  const [promptShotId, setPromptShotId] = useState('');
  const [imagePromptByShot, setImagePromptByShot] = useState<Record<string, string>>({});
  const [imageReferencesByShot, setImageReferencesByShot] = useState<Record<string, string[]>>({});
  const [workflowId, setWorkflowId] = useState(() => uid('workflow'));
  const [draftRestored, setDraftRestored] = useState(false);
  const [previousDraft, setPreviousDraft] = useState<VideoWorkflowDraft | null>(null);
  const [archivedDraft, setArchivedDraft] = useState<VideoWorkflowDraft | null>(null);
  const restoredLegacyTasks = useRef(false);
  const [quality, setQuality] = useState('标准');
  const [textModel, setTextModel] = useState('');
  const [imageModel, setImageModel] = useState('');
  const [videoModel, setVideoModel] = useState(DEFAULT_WORKFLOW_VIDEO_MODEL);
  const [busy, setBusy] = useState<'screenplay' | 'storyboard' | 'video' | null>(null);
  const [imageBusyShot, setImageBusyShot] = useState<string | null>(null);
  const imageSubmissionLock = useRef(false);
  const [batchImageBusy, setBatchImageBusy] = useState(false);
  const [imageErrors, setImageErrors] = useState<Record<string, string>>({});
  const [videoTask, setVideoTask] = useState<TaskSnapshot<MediaTaskResult> | null>(null);
  const [assemblyOptions, setAssemblyOptions] = useState<{ transition: 'cut' | 'fade'; voiceAudio?: File; musicAudio?: File; voiceVolume: number; musicVolume: number }>({ transition: 'cut', voiceVolume: 1, musicVolume: .25 });
  const [assemblyNeedsRefresh, setAssemblyNeedsRefresh] = useState(false);
  const [videoModelCatalog, setVideoModelCatalog] = useState<Array<{ id: string; priceLabel: string }>>([]);
  const [clipTasks, setClipTasks] = useState<Record<string, TaskSnapshot<MediaTaskResult>>>({});
  const clipTasksRef = useRef(clipTasks);
  useEffect(() => {
    if (!ready || !dreaminaCanvasId) return;
    const controller = new AbortController();
    setDreaminaLoading(true);
    setDreaminaError('');
    void loadDreaminaCanvas(dreaminaCanvasId, controller.signal).then(canvas => {
      if (controller.signal.aborted) return;
      setDreaminaCanvas(canvas);
      setShowCanvasExample(false);
      setStep('video');
    }).catch(error => {
      if (!controller.signal.aborted) setDreaminaError(error instanceof Error ? error.message : '无法读取即梦画布');
    }).finally(() => {
      if (!controller.signal.aborted) setDreaminaLoading(false);
    });
    return () => controller.abort();
  }, [ready, dreaminaCanvasId, dreaminaRetry]);
  const selectDreaminaCanvas = (open: boolean) => {
    const id = open ? EXAMPLE_CANVAS_PROJECT_ID : '';
    setDreaminaCanvasId(id);
    setShowCanvasExample(false);
    setDetailsOpen(false);
    setExpandedShotId(null);
    setStep('video');
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('dreamina', id);
    else url.searchParams.delete('dreamina');
    url.searchParams.set('view', 'video');
    window.history.replaceState(window.history.state, '', url);
    try {
      if (id) localStorage.setItem(DREAMINA_CANVAS_SELECTION_KEY, id);
      else localStorage.removeItem(DREAMINA_CANVAS_SELECTION_KEY);
    } catch { /* The URL still restores this selection when local storage is unavailable. */ }
    if (open && dreaminaError) setDreaminaRetry(value => value + 1);
  };
  const [videoBusyShot, setVideoBusyShot] = useState<string | null>(null);
  const [batchVideoBusy, setBatchVideoBusy] = useState(false);
  const videoSubmissionLock = useRef(new Set<string>());
  const batchVideoLock = useRef(false);
  const componentAlive = useRef(true);
  const [sampleRecord, setSampleRecord] = useState<VideoSample | null>(() => openLiveHistory ? videoProcessExample : null);
  const [sampleOpening, setSampleOpening] = useState<{ stage: number; shot?: string }>({ stage: 0 });
  const handledRestore = useRef<GenerationTask | undefined>(undefined);
  const [restoredTaskRecord, setRestoredTaskRecord] = useState<GenerationTask | null>(null);
  const sampleTrigger = useRef<HTMLElement | null>(null);
  const imageAssets = assets.filter(asset => asset.type === 'image');
  const shotClipUrlFor = (shotId: string) => clipMediaUrl(clipTasks[shotId]);
  const requestBusy = Boolean(busy || imageBusyShot || batchImageBusy || promptFusionBusy || sceneAnalysisBusy || videoBusyShot || batchVideoBusy);
  const editableDraft: VideoWorkflowDraft = { version: 1, workflowId, step, isSample: false, selectedReferenceIds, form, screenplay, storyboard, storyboardOnCanvas, imageByShot, motionByShot, clipPromptByShot, imagePromptByShot, imageReferencesByShot, sharedSceneAssetId, sharedSceneShotIds, sceneAnalysisSummary, sceneAnalysisConfidence, videoPrompt, quality, textModel, imageModel, videoModel };

  useEffect(() => {
    onWorkingChange(Boolean(busy || imageBusyShot || batchImageBusy || promptFusionBusy || videoBusyShot || batchVideoBusy));
  }, [busy, imageBusyShot, batchImageBusy, promptFusionBusy, videoBusyShot, batchVideoBusy, onWorkingChange]);

  useEffect(() => {
    if (step !== 'video' || sampleRecord) return;
    const controller = new AbortController();
    void fetch('/api/creator/models/video', { signal: controller.signal })
      .then(response => response.ok ? response.json() as Promise<{ models: Array<{ id: string; priceLabel: string }> }> : null)
      .then(data => { if (data) setVideoModelCatalog(data.models); })
      .catch(() => { /* Makes the price unavailable while leaving the draft editable. */ });
    return () => controller.abort();
  }, [step, sampleRecord]);

  useEffect(() => { componentAlive.current = true; return () => { componentAlive.current = false; }; }, []);

  useEffect(() => () => onWorkingChange(false), [onWorkingChange]);

  const shotTasks = tasks.filter(task => !task.isSample && task.request.mode === 'image' && Boolean(task.request.workflowShotId));
  const referenceIds = selectedReferenceIds;
  const sceneCandidates = referenceIds.slice(0, 8).flatMap(id => {
    const asset = imageAssets.find(item => item.id === id);
    return asset ? [asset] : [];
  });
  const storyReferences = [
    ...sceneCandidates,
    ...imageAssets.filter(asset => !referenceIds.includes(asset.id)).slice(0, 12),
  ];
  const promptReferenceIds = [...new Set([...referenceIds, ...(sharedSceneAssetId ? [sharedSceneAssetId] : [])])].slice(0, 8);
  const promptReferenceAssets = promptReferenceIds.flatMap(id => {
    const asset = imageAssets.find(item => item.id === id);
    return asset ? [asset] : [];
  });
  const promptReferenceSummaries = promptReferenceAssets.map(asset => {
    const sample = sampleSpecs.find(item => item.id === asset.id);
    return {
      name: asset.name,
      tags: sample ? [sample.category, sample.culture, sample.date, sample.material] : asset.tags.slice(0, 16),
    };
  });
  const selectedReferenceDetails = referenceIds.flatMap(id => {
    const asset = imageAssets.find(item => item.id === id);
    if (!asset) return [];
    const sample = sampleSpecs.find(item => item.id === id);
    return [sample ? `${sample.name}（${sample.culture}；${sample.date}；${sample.material}）` : asset.name];
  });
  const cultureContext = [form.culture.trim(), selectedReferenceDetails.length ? `参考文物：${selectedReferenceDetails.join('；')}` : ''].filter(Boolean).join('；');

  const shotTaskFor = (shotId: string) => shotTasks.find(task => task.request.workflowShotId === shotId);
  const firstFramePending = (shotId: string) => imageBusyShot === shotId
    || ['queued', 'running', 'awaiting_api'].includes(shotTaskFor(shotId)?.status ?? '');
  const sceneReferenceFor = (shotId: string) => sharedSceneShotIds.includes(shotId) ? sharedSceneAssetId : '';
  const imageReferenceIdsFor = (shotId: string) => imageReferencesByShot[shotId]
    ?? [...new Set([...selectedReferenceIds, sceneReferenceFor(shotId)].filter(Boolean))].slice(0, 8);
  const imagePromptFor = (shot: StoryboardDraft['shots'][number]) => imagePromptByShot[shot.id]?.trim() || [
    '生成一张用于本镜视频的首帧，画面无拼图、边框、文字、字幕、标志和水印。',
    cultureContext ? `文化与产品设定：${cultureContext}。` : '',
    `镜头标题：${shot.title}。景别：${shot.shotSize}。`,
    `画面描述：${shot.visual}`,
    '按参考文物图保留主体特征；若有文创产品设定，保持产品造型、材料、颜色与纹样一致。',
    sceneReferenceFor(shot.id) ? '统一场景参考：沿用该图的空间布局、背景、光线与色调；主体仍以本镜画面描述及文物参考为准。' : '',
    storyboard ? `画幅：${storyboard.aspectRatio}。画面需清晰呈现当前镜头主体。` : '',
  ].filter(Boolean).join('\n').slice(0, 4000);
  const shotImageFor = (shotId: string) => {
    const manualOrGeneratedId = imageByShot[shotId];
    const selected = imageAssets.find(asset => asset.id === manualOrGeneratedId);
    if (selected) return selected;
    const task = shotTaskFor(shotId);
    if (task?.status !== 'succeeded') return undefined;
    return task.assetIds.map(id => imageAssets.find(asset => asset.id === id)).find(Boolean);
  };

  useEffect(() => {
    if (!storyboard) return;
    setImageByShot(current => {
      let next = current;
      for (const shot of storyboard.shots) {
        if (imageBusyShot === shot.id) continue;
        const task = shotTaskFor(shot.id);
        if (task?.status !== 'succeeded') continue;
        const image = task.assetIds.map(id => imageAssets.find(asset => asset.id === id)).find(Boolean);
        const currentImageIsGenerated = Boolean(current[shot.id] && shotTasks.some(
          item => item.request.workflowShotId === shot.id && item.assetIds.includes(current[shot.id]),
        ));
        if (image && (!current[shot.id] || currentImageIsGenerated) && current[shot.id] !== image.id) {
          if (next === current) next = { ...current };
          next[shot.id] = image.id;
        }
      }
      return next;
    });
  }, [storyboard, shotTasks, imageAssets, imageBusyShot]);

  const applyDraft = useCallback((draft: VideoWorkflowDraft, revealScreenplay = false) => {
    setWorkflowId(draft.workflowId);
    setForm(draft.form);
    setScreenplay(draft.screenplay);
    setScreenplayRevealed(revealScreenplay);
    setStoryboard(draft.storyboard);
    setStoryboardOnCanvas(draft.storyboardOnCanvas === true);
    setImageByShot(draft.imageByShot);

    setMotionByShot(draft.motionByShot);
    setClipPromptByShot(draft.clipPromptByShot);
    setImagePromptByShot(draft.imagePromptByShot ?? {});
    setImageReferencesByShot(draft.imageReferencesByShot ?? {});
    setSharedSceneAssetId(draft.sharedSceneAssetId);
    setSharedSceneShotIds(draft.sharedSceneShotIds);
    setSceneAnalysisSummary(draft.sceneAnalysisSummary);
    setSceneAnalysisConfidence(draft.sceneAnalysisConfidence);
    setVideoPrompt(draft.videoPrompt);
    setQuality(draft.quality);
    setTextModel(draft.textModel);
    setImageModel(draft.imageModel);
    setVideoModel(draft.videoModel || DEFAULT_WORKFLOW_VIDEO_MODEL);
    setStep(draft.step);
    if (draft.selectedReferenceIds) onRestoreReferences?.(draft.selectedReferenceIds);
  }, [onRestoreReferences]);

  useEffect(() => {
    if (!ready || draftRestored) return;
    let draft: VideoWorkflowDraft | null = null;
    let previous: VideoWorkflowDraft | null = null;
    let archived: VideoWorkflowDraft | null = null;
    try {
      draft = parseLiveVideoWorkflowDraft(localStorage.getItem(VIDEO_WORKFLOW_DRAFT_KEY));
      previous = parseLiveVideoWorkflowDraft(localStorage.getItem(VIDEO_WORKFLOW_PREVIOUS_DRAFT_KEY));
      archived = parseLiveVideoWorkflowDraft(localStorage.getItem(VIDEO_WORKFLOW_ARCHIVED_DRAFT_KEY));
      if (localStorage.getItem(VIDEO_WORKFLOW_CLEAN_START_KEY) !== '1') {
        if (draft) {
          localStorage.setItem(VIDEO_WORKFLOW_ARCHIVED_DRAFT_KEY, JSON.stringify(draft));
          archived = draft;
        }
        localStorage.setItem(VIDEO_WORKFLOW_CLEAN_START_KEY, '1');
        draft = null;
      }
    } catch { /* Saved tasks are stored separately. */ }
    setPreviousDraft(previous);
    setArchivedDraft(archived);
    setDraftRestored(true);
    if (draft) {
      applyDraft(draft);
      const assembly = currentWorkflowAssembly(tasks, draft.workflowId);
      if (assembly) setVideoTask(localClipSnapshot(assembly, assets));
    }
    if (openCanvasExample) setStep('video');
  }, [ready, draftRestored, tasks, assets, applyDraft, openCanvasExample]);

  useEffect(() => {
    if (!draftRestored || sampleRecord || showCanvasExample || dreaminaCanvasId) return;
    try { localStorage.setItem(VIDEO_WORKFLOW_DRAFT_KEY, JSON.stringify(editableDraft)); } catch { /* Provider tasks are stored separately. */ }
  }, [draftRestored, workflowId, step, sampleRecord, showCanvasExample, dreaminaCanvasId, selectedReferenceIds, form, screenplay, storyboard, storyboardOnCanvas, imageByShot, motionByShot, clipPromptByShot, imagePromptByShot, imageReferencesByShot, sharedSceneAssetId, sharedSceneShotIds, sceneAnalysisSummary, sceneAnalysisConfidence, videoPrompt, quality, textModel, imageModel, videoModel]);

  useEffect(() => {
    if (!storyboard) return;
    setClipTasks(current => {
      let next = current;
      const groupTasks = tasks.filter(task => !task.isSample && (task.request.workflowClip?.workflowId === workflowId || restoredLegacyTasks.current && !task.request.workflowClip?.workflowId));
      for (const task of savedShotVideoTasks(groupTasks)) {
        const shotId = task.request.workflowShotId!;
        if (!storyboard.shots.some(shot => shot.id === shotId)) continue;
        const existing = current[shotId];
        if (existing && (Date.parse(existing.updatedAt) > Date.parse(task.updatedAt) || existing.taskId === (task.providerTaskId || task.id) && existing.status === 'succeeded' && task.status !== 'succeeded')) continue;
        const snapshot = localClipSnapshot(task, assets);
        if (existing?.taskId === snapshot.taskId && clipMediaUrl(existing) && snapshot.status === 'succeeded' && !clipMediaUrl(snapshot)) continue;
        if (existing && existing.taskId === snapshot.taskId && existing.status === snapshot.status && existing.progress === snapshot.progress && clipMediaUrl(existing) === clipMediaUrl(snapshot)) continue;
        if (next === current) next = { ...current };
        next[shotId] = snapshot;
      }
      clipTasksRef.current = next;
      return next;
    });
  }, [tasks, assets, storyboard, workflowId]);

  useEffect(() => {
    const assembly = currentWorkflowAssembly(tasks, workflowId);
    if (assembly) {
      const snapshot = localClipSnapshot(assembly, assets);
      setVideoTask(current => current?.taskId === snapshot.taskId && current.status === snapshot.status && current.progress === snapshot.progress && clipMediaUrl(current) === clipMediaUrl(snapshot) ? current : snapshot);
    } else if (tasks.some(task => task.request.workflowClip?.workflowId === workflowId)) {
      setVideoTask(current => current && tasks.some(task => task.request.workflowClip?.workflowId === workflowId && Date.parse(task.createdAt) > Date.parse(current.createdAt)) ? null : current);
    }
  }, [tasks, assets, workflowId]);

  const storeClipSnapshot = (shotId: string, snapshot: TaskSnapshot<MediaTaskResult>) => {
    clipTasksRef.current = { ...clipTasksRef.current, [shotId]: snapshot };
    setClipTasks(clipTasksRef.current);
  };
  useEffect(() => {
    const nav = stepsRef.current;
    if (!nav) return;
    const liquid = window.__workbenchLiquidMount?.(nav, stepsFallbackRef.current);
    return () => liquid?.destroy();
  }, []);

  useLayoutEffect(() => {
    const nav = stepsRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="step"]');
    const fallback = stepsFallbackRef.current;
    if (!nav || !active || !fallback) return;

    const updateLayout = () => {
      const rect = active.getBoundingClientRect();
      const base = nav.getBoundingClientRect();
      fallback.style.width = `${rect.width}px`;
      fallback.style.height = `${rect.height}px`;
      fallback.style.transform = `translate(${rect.left - base.left - nav.clientLeft}px, ${rect.top - base.top - nav.clientTop}px)`;
      fallback.hidden = false;
    };
    const frame = requestAnimationFrame(updateLayout);
    const resize = new ResizeObserver(updateLayout);
    resize.observe(nav);
    resize.observe(active);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [step, sampleRecord]);

  useEffect(() => {
    if (!detailsOpen) return;
    const drawer = detailsRef.current;
    drawer?.querySelector<HTMLElement>('.video-simple-drawer-close')?.focus({ preventScroll: true });
    if (window.matchMedia('(max-width: 899px)').matches) {
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      drawer?.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  }, [detailsOpen, expandedShotId, step]);
  const clearSceneAnalysis = () => {
    sceneAnalysisRequestRef.current += 1;
    setSceneAnalysisBusy(false);
    setSceneAnalysisSummary('');
    setSceneAnalysisConfidence(0);
    setSceneAnalysisError('');
  };

  const updateStoryboardShot = (shotId: string, changes: Partial<StoryboardDraft['shots'][number]>) => {
    clearSceneAnalysis();
    setStoryboard(current => {
      if (!current) return current;
      const shots = current.shots.map(shot => shot.id === shotId ? { ...shot, ...changes } : shot);
      return { ...current, shots, totalDurationSeconds: shots.reduce((total, shot) => total + shot.durationSeconds, 0) };
    });
  };

  const updateForm = (changes: Partial<ScreenplayForm>) => setForm(current => ({ ...current, ...changes }));
  const analyzeSceneReferences = async () => {
    if (!storyboard?.shots.length) { onNotify('请先生成分镜脚本，再让 AI 匹配场景参考图'); return; }
    if (!sceneCandidates.length) { onNotify('先在文物墙选中 1 到 8 张参考图片'); return; }
    const requestId = ++sceneAnalysisRequestRef.current;
    const shots = storyboard.shots;
    const candidates = sceneCandidates;
    setSceneAnalysisBusy(true);
    setSceneAnalysisSummary('');
    setSceneAnalysisConfidence(0);
    setSceneAnalysisError('');
    try {
      const references = await Promise.all(candidates.map(async asset => ({
        image: {
          assetId: asset.id,
          file: await createAnalysisThumbnail(asset.thumbnail || asset.src),
          fileName: `${asset.name}.jpg`,
        },
        name: asset.name,
        tags: asset.tags.slice(0, 16),
      })));
      const recommendation = await api.analyzeSceneReferences({
        shots: shots.map(({ id, title, durationSeconds, shotSize, visual }) => ({ id, title, durationSeconds, shotSize, visual })),
        references,
        model: textModel || undefined,
      });
      if (sceneAnalysisRequestRef.current !== requestId) return;
      const candidateIds = new Set(candidates.map(asset => asset.id));
      const recommendedAssetId = recommendation.sharedSceneAssetId && candidateIds.has(recommendation.sharedSceneAssetId)
        ? recommendation.sharedSceneAssetId
        : '';
      const recommendedShotIds = recommendedAssetId
        ? [...new Set(recommendation.sharedSceneShotIndexes)]
          .filter(index => Number.isInteger(index) && index >= 1 && index <= shots.length)
          .map(index => shots[index - 1].id)
        : [];
      setSharedSceneAssetId(recommendedAssetId);
      setSharedSceneShotIds(recommendedShotIds);
      setSceneAnalysisSummary(recommendation.reason || (recommendedAssetId ? '已按图片内容与分镜匹配。' : '没有找到适合复用的场景图，可手动挑选。'));
      setSceneAnalysisConfidence(recommendation.confidence);
      onNotify(recommendedAssetId ? 'AI 已推荐统一场景图和适用镜头，可继续调整' : 'AI 没有找到合适的统一场景图，可以手动选择');
    } catch (error) {
      if (sceneAnalysisRequestRef.current !== requestId) return;
      const message = error instanceof Error ? error.message : '参考图分析失败，请检查文本模型是否支持图片输入';
      setSceneAnalysisError(message);
      onNotify(message);
    } finally {
      if (sceneAnalysisRequestRef.current === requestId) setSceneAnalysisBusy(false);
    }
  };
  const toggleReference = (assetId: string) => {
    clearSceneAnalysis();
    onToggleReference(assetId);
  };
  const loadSampleWorkflow = (record: VideoSample) => {
    if (dreaminaCanvasId) selectDreaminaCanvas(false);
    sampleTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSampleOpening({ stage: 0 });
    setSampleRecord(record);
  };
  const closeSampleWorkflow = () => {
    setSampleRecord(null);
    requestAnimationFrame(() => sampleTrigger.current?.focus({ preventScroll: true }));
  };
  const isSampleOpen = Boolean(sampleRecord);
  useEffect(() => {
    onSampleViewChange?.(isSampleOpen);
    return () => onSampleViewChange?.(false);
  }, [isSampleOpen, onSampleViewChange]);

  function switchVideoDraft(next: VideoWorkflowDraft) {
    if (!draftRestored || requestBusy) return false;
    if ((hasDraftContent || step === 'video') && next.workflowId !== workflowId) {
      try {
        localStorage.setItem(VIDEO_WORKFLOW_PREVIOUS_DRAFT_KEY, JSON.stringify(editableDraft));
      } catch {
        onNotify('无法保存当前草稿，继续保留当前创作');
        return false;
      }
      setPreviousDraft(editableDraft);
    }
    if (dreaminaCanvasId) selectDreaminaCanvas(false);
    setShowCanvasExample(false);
    setDetailsOpen(false);
    setExpandedShotId(null);
    setImageErrors({});
    setSceneAnalysisError('');
    setAssemblyNeedsRefresh(false);
    setAssemblyOptions({ transition: 'cut', voiceVolume: 1, musicVolume: .25 });
    restoredLegacyTasks.current = false;
    clipTasksRef.current = {};
    setClipTasks({});
    setVideoTask(null);
    setRestoredTaskRecord(null);
    applyDraft({ ...next, selectedReferenceIds: next.selectedReferenceIds ?? [] }, true);
    if (sampleRecord) closeSampleWorkflow();
    return true;
  }

  const hasDraftContent = Boolean(screenplay || storyboard || selectedReferenceIds.length || videoPrompt.trim()
    || Object.keys(defaultScreenplayForm).some(key => form[key as keyof ScreenplayForm] !== defaultScreenplayForm[key as keyof ScreenplayForm]));

  const startNewCreation = () => {
    if (!draftRestored || requestBusy) return;
    const next: VideoWorkflowDraft = {
      version: 1, workflowId: uid('workflow'), step: 'screenplay', isSample: false,
      selectedReferenceIds: [], form: defaultScreenplayForm, screenplay: null, storyboard: null,
      storyboardOnCanvas: false, imageByShot: {}, motionByShot: {}, clipPromptByShot: {},
      imagePromptByShot: {}, imageReferencesByShot: {}, sharedSceneAssetId: '', sharedSceneShotIds: [],
      sceneAnalysisSummary: '', sceneAnalysisConfidence: 0, videoPrompt: '', quality: '标准',
      textModel: '', imageModel: '', videoModel: DEFAULT_WORKFLOW_VIDEO_MODEL,
    };
    switchVideoDraft(next);
  };

  const screenplayAction = screenplayStepPrimaryAction(screenplay, screenplayRevealed, Boolean(storyboard) && busy !== 'storyboard');

  useEffect(() => {
    if (!restoreTask) { handledRestore.current = undefined; return; }
    if (!draftRestored || requestBusy || handledRestore.current === restoreTask) return;
    handledRestore.current = restoreTask;
    setShowCanvasExample(false);
    onRestoreTaskHandled?.();
    const request = restoreTask.request;
    const historical = findVideoSampleTask(restoreTask);
    if (historical) {
      loadSampleWorkflow(historical);
      setSampleOpening({ stage: request.mode === 'video' ? 3 : 2, shot: request.workflowShotId });
      return;
    }

    const workflow = request.workflowClip?.workflowId || request.workflowAssembly?.workflowId;
    const matchingDraft = [editableDraft, previousDraft, archivedDraft].find(draft => draft && (workflow
      ? draft.workflowId === workflow
      : request.workflowShotId && draft.storyboard?.shots.some(shot => shot.id === request.workflowShotId)));
    const groupedTasks = savedShotVideoTasks(tasks.filter(task => !task.isSample && (workflow
      ? task.request.workflowClip?.workflowId === workflow
      : task.id === restoreTask.id)));
    const clips = groupedTasks.filter(task => task.request.workflowClip);
    const selectedShotId = request.workflowShotId || (!request.workflowAssembly && request.mode === 'video' ? `${request.id}-shot` : undefined);
    const step = request.workflowAssembly || request.mode === 'video' || request.workflowShotId ? 'video' : 'storyboard';
    const form: ScreenplayForm = matchingDraft?.form || { ...defaultScreenplayForm, duration: request.duration || defaultScreenplayForm.duration };
    const recoveredStoryboard = matchingDraft?.storyboard || storyboardFromVideoClips(clips);
    const fallbackShot: StoryboardDraft['shots'][number] | undefined = selectedShotId ? {
      id: selectedShotId, title: request.workflowClip?.title || '已恢复的镜头',
      durationSeconds: request.workflowClip?.trimSeconds || request.duration || 4,
      visual: request.workflowClip?.visual || '', cameraMovement: request.workflowClip?.motion || '',
      shotSize: 'medium', dialogue: '', narration: '', referenceAssetIds: request.referenceIds,
    } : undefined;
    let shots = recoveredStoryboard?.shots || [];
    if (fallbackShot && !shots.some(shot => shot.id === fallbackShot.id)) shots = [...shots, fallbackShot];
    else if (fallbackShot && request.workflowClip) shots = shots.map(shot => shot.id === fallbackShot.id ? { ...shot, title: fallbackShot.title, visual: fallbackShot.visual,
      cameraMovement: fallbackShot.cameraMovement, durationSeconds: fallbackShot.durationSeconds, referenceAssetIds: fallbackShot.referenceAssetIds } : shot);
    const sceneId = request.workflowClip?.sceneAssetId || matchingDraft?.sharedSceneAssetId || clips.find(task => task.request.workflowClip?.sceneAssetId)?.request.workflowClip?.sceneAssetId || '';
    const imageByShot = { ...Object.fromEntries(clips.map(task => [task.request.workflowShotId!, task.request.workflowClip!.sourceImageId])), ...matchingDraft?.imageByShot };
    const motionByShot = { ...Object.fromEntries(clips.map(task => [task.request.workflowShotId!, task.request.workflowClip!.motion])), ...matchingDraft?.motionByShot };
    const clipPromptByShot = { ...Object.fromEntries(clips.map(task => [task.request.workflowShotId!, task.request.prompt])), ...matchingDraft?.clipPromptByShot };
    const imagePromptByShot = { ...matchingDraft?.imagePromptByShot };
    const imageReferencesByShot = { ...matchingDraft?.imageReferencesByShot };
    if (selectedShotId && request.mode === 'video') {
      imageByShot[selectedShotId] = request.workflowClip?.sourceImageId || request.referenceIds[0] || '';
      motionByShot[selectedShotId] = request.workflowClip?.motion || '';
      clipPromptByShot[selectedShotId] = request.prompt;
    } else if (selectedShotId) {
      imagePromptByShot[selectedShotId] = request.prompt;
      imageReferencesByShot[selectedShotId] = [...request.referenceIds];
      const source = restoreTask.assetIds.find(id => imageAssets.some(asset => asset.id === id));
      if (source) imageByShot[selectedShotId] = source;
    }
    const selectedReferenceIds = request.workflowAssembly ? matchingDraft?.selectedReferenceIds ?? [] : request.referenceIds.filter(id => id !== sceneId).slice(0, 8);
    const next: VideoWorkflowDraft = {
      version: 1, isSample: false, workflowId: workflow || matchingDraft?.workflowId || uid('workflow'), step, form,
      selectedReferenceIds, screenplay: matchingDraft?.screenplay ?? null,
      storyboard: shots.length ? { title: recoveredStoryboard?.title || '已恢复的镜头', aspectRatio: request.ratio,
        totalDurationSeconds: shots.reduce((total, shot) => total + shot.durationSeconds, 0), shots, provenance: 'gateway' } : null,
      storyboardOnCanvas: step === 'video',

      imageByShot, motionByShot, clipPromptByShot, imagePromptByShot, imageReferencesByShot, sharedSceneAssetId: sceneId,

      sharedSceneShotIds: request.workflowClip ? [...new Set([...(matchingDraft?.sharedSceneShotIds || []).filter(id => id !== selectedShotId),
        ...clips.flatMap(task => task.request.workflowClip?.sceneAssetId === sceneId && task.request.workflowShotId !== selectedShotId ? [task.request.workflowShotId!] : []),
        ...(request.workflowClip.sceneAssetId && selectedShotId ? [selectedShotId] : [])])] : matchingDraft?.sharedSceneShotIds ?? [],
      sceneAnalysisSummary: matchingDraft?.sceneAnalysisSummary ?? '', sceneAnalysisConfidence: matchingDraft?.sceneAnalysisConfidence ?? 0,
      videoPrompt: matchingDraft?.videoPrompt ?? '', quality: request.mode === 'video' && !request.workflowAssembly
        ? (request.quality === '480p' ? '标准' : request.quality === '1080p' ? '超清' : ['720p', '768p'].includes(request.quality) ? '高清' : request.quality)
        : matchingDraft?.quality || '标准',
      textModel: matchingDraft?.textModel ?? '', imageModel: request.mode === 'image' ? request.model : matchingDraft?.imageModel ?? '',
      videoModel: request.mode === 'video' && !request.workflowAssembly ? request.model : matchingDraft?.videoModel || clips[0]?.request.model || '',
    };
    if (!switchVideoDraft(next)) return;
    setRestoredTaskRecord(restoreTask);
    if (request.workflowAssembly) setVideoTask(localClipSnapshot(restoreTask, assets));
    else if (selectedShotId) { setExpandedShotId(selectedShotId); setDetailsOpen(true); }
  }, [restoreTask, draftRestored, requestBusy, tasks, assets]);
  const generateScreenplay = async () => {
    const selectedRelic = referenceIds.map(id => sampleSpecs.find(item => item.id === id)).find(Boolean);
    const inputForm = {
      ...form,
      culture: form.culture.trim() || selectedRelic?.culture || selectedReferenceDetails[0] || '以提供的资料为准，不补写未经证实的历史细节',
      product: form.product.trim() || selectedRelic?.name || '文创主题短片',
      audience: form.audience.trim() || '大众观众',
    };


    setBusy('screenplay');
    try {
      const screenplayInput = toScreenplayInput(inputForm);
      const screenplayRequest = api.generateScreenplay({ ...screenplayInput, cultureContext: (cultureContext || screenplayInput.cultureContext).slice(0, 160), model: textModel || undefined });
      const [snapshot] = await Promise.all([screenplayRequest, waitForGenerationFeedback()]);
      if (!snapshot.result) throw new Error(snapshot.message || '剧本服务没有返回内容');
      setVideoTask(null);
      setAssemblyNeedsRefresh(false);
      setAssemblyOptions({ transition: 'cut', voiceVolume: 1, musicVolume: .25 });
      if (screenplay || storyboard) setWorkflowId(uid('workflow'));
      restoredLegacyTasks.current = false;
      setClipPromptByShot({});
      setImagePromptByShot({});
      setImageReferencesByShot({});
      setImageByShot({});

      clipTasksRef.current = {};
      setClipTasks({});
      setScreenplay(snapshot.result);
      setScreenplayRevealed(true);
      setStoryboard(null);
      setStoryboardOnCanvas(false);
      setSharedSceneShotIds([]);
      setSharedSceneAssetId('');
      setStep('screenplay');
      onNotify(snapshot.message || '剧本草稿已生成');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '剧本生成失败');
    } finally { setBusy(null); }
  };

  const generateStoryboard = async () => {
    if (!screenplay) { onNotify('请先完成剧本草稿'); return; }

    setBusy('storyboard');
    const nextWorkflowId = storyboard ? uid('workflow') : workflowId;
    try {
      const storyboardRequest = api.generateStoryboard({
          screenplay,
          cultureContext: cultureContext.slice(0, 400),
          aspectRatio: '9:16',
          referenceAssetIds: referenceIds.slice(0, 6),
          model: textModel || undefined,
        });
      const [snapshot] = await Promise.all([storyboardRequest, waitForGenerationFeedback()]);
      if (!snapshot.result) throw new Error(snapshot.message || '分镜服务没有返回内容');
      const nextStoryboard = { ...snapshot.result, shots: snapshot.result.shots.map((shot, index) => ({ ...shot, id: `${nextWorkflowId}-shot-${index + 1}` })) };
      setVideoTask(null);
      setAssemblyNeedsRefresh(false);
      setAssemblyOptions({ transition: 'cut', voiceVolume: 1, musicVolume: .25 });
      setWorkflowId(nextWorkflowId);
      restoredLegacyTasks.current = false;
      setClipPromptByShot({});
      setImagePromptByShot({});
      setImageReferencesByShot({});

      clipTasksRef.current = {};
      setClipTasks({});
      setStoryboard(nextStoryboard);
      setStoryboardOnCanvas(false);
      setImageByShot(Object.fromEntries(nextStoryboard.shots.map(shot => [shot.id, ''])));
      clearSceneAnalysis();
      setSharedSceneAssetId('');
      setSharedSceneShotIds([]);
      setMotionByShot(Object.fromEntries(nextStoryboard.shots.map(shot => [shot.id, shot.cameraMovement])));
      setStep('storyboard');
      onNotify(snapshot.message || '分镜草稿已生成');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '分镜生成失败');
    } finally { setBusy(null); }
  };

  const generateShotImage = async (shot: StoryboardDraft['shots'][number], acknowledgedUncertain = false) => {
    if (!storyboard || imageBusyShot || imageSubmissionLock.current) return false;
    const rawExistingTask = shotTaskFor(shot.id);
    const existingTask = rawExistingTask ? migrateImageTimeout(rawExistingTask) : undefined;
    if (existingTask && (['queued', 'running'].includes(existingTask.status) || (existingTask.status === 'awaiting_api' && !acknowledgedUncertain))) {
      onNotify(existingTask.status === 'awaiting_api' ? `「${shot.title}」的受理结果待确认，请先检查原任务，未重复提交。` : `「${shot.title}」的分镜图仍在生成`);
      return false;
    }
    setImageBusyShot(shot.id);
    imageSubmissionLock.current = true;
    let savedRequest: GenerationRequest | undefined;
    let submissionStarted = false;
    setImageErrors(current => ({ ...current, [shot.id]: '' }));
    try {
      const sceneReferenceId = sceneReferenceFor(shot.id);
      const referenceIdsForImage = imageReferenceIdsFor(shot.id);
      const referenceImages = await Promise.all(referenceIdsForImage.map(async id => {
        const asset = imageAssets.find(item => item.id === id);
        if (!asset) throw new Error('有参考图片已从素材库移除，请重新选择');
        const response = await fetch(asset.src);
        if (!response.ok) throw new Error(`无法读取参考图片：${asset.name}`);
        return { assetId: asset.id, file: await response.blob(), fileName: `${asset.name}.png` };
      }));
      let prompt = imagePromptFor(shot);
      let submittedReferences = referenceImages;
      let snapshot: TaskSnapshot<MediaTaskResult>;
      savedRequest = {
        id: uid('task'), requestId: newImageRequestId(), mode: 'image', prompt, model: imageModel || 'SRAI 图片模型',
        ratio: storyboard.aspectRatio, duration: 0, quality: 'standard', count: 1,
        referenceIds: submittedReferences.map(item => item.assetId).filter((id): id is string => Boolean(id)),
        createdAt: new Date().toISOString(), workflowShotId: shot.id,
      };
      const pending = pendingImageSnapshot(savedRequest);
      rememberImageSubmission(imageTaskWithSnapshot(savedRequest, pending));
      await onCreateTask(savedRequest, pending);
      try {
        submissionStarted = true;
        snapshot = await api.generateImage({
          requestId: savedRequest.requestId, prompt, referenceImages: submittedReferences, aspectRatio: storyboard.aspectRatio, quality: 'standard', count: 1, model: imageModel || undefined,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (!submittedReferences.length || !message.includes('当前图片模型不支持参考图')) throw error;
        submittedReferences = [];
        prompt = prompt.replace(
          '按参考文物图保留主体特征；若有文创产品设定，保持产品造型、材料、颜色与纹样一致。',
          '根据文字设定保持文创产品造型、材料、颜色与纹样一致。',
        );
        if (sceneReferenceId) {
          prompt = prompt.replace(
            '统一场景参考：沿用该图的空间布局、背景、光线与色调；主体仍以本镜画面描述及文物参考为准。',
            '根据文字设定保持空间布局、背景、光线与色调；主体仍以本镜画面描述为准。',
          );
        }
        snapshot = await api.generateImage({
          requestId: savedRequest.requestId, prompt, referenceImages: [], aspectRatio: storyboard.aspectRatio, quality: 'standard', count: 1, model: imageModel || undefined,
        });
      }
      const request: GenerationRequest = {
        ...savedRequest, prompt, ratio: storyboard.aspectRatio,
        duration: 0, quality: 'standard', count: 1, referenceIds: submittedReferences.map(item => item.assetId).filter((id): id is string => Boolean(id)),
        createdAt: new Date().toISOString(), workflowShotId: shot.id,
      };
      savedRequest = request;
      try { rememberImageSubmission(imageTaskWithSnapshot(request, snapshot)); } catch { /* The initial request identity is already durable. */ }
      await onCreateTask(request, snapshot);
      if (snapshot.status === 'failed') {
        const message = snapshot.error || snapshot.message || '分镜图生成失败';
        setImageErrors(current => ({ ...current, [shot.id]: message }));
        onNotify(message);
        return false;
      }
      const referenceNote = !submittedReferences.length && referenceImages.length
        ? '所选模型不支持参考图，已按文字提示生成；主体与场景的一致性可能降低。'
        : '';
      onNotify([referenceNote, snapshot.message || `已提交「${shot.title}」分镜图`].filter(Boolean).join(' '));
      return true;
    } catch (error) {
      if (savedRequest) {
        const snapshot = imageSubmissionFailure(savedRequest, error, submissionStarted);
        try { rememberImageSubmission(imageTaskWithSnapshot(savedRequest, snapshot)); } catch { /* Original identity stays recoverable. */ }
        await onCreateTask(savedRequest, snapshot);
      }
      const message = error instanceof Error ? error.message : '分镜图生成失败';
      setImageErrors(current => ({ ...current, [shot.id]: message }));
      onNotify(message.includes('当前图片模型不支持参考图')
        ? `${imageModel || '当前图片模型'} 不支持已选参考图；请切换支持参考图的图片模型，或减少参考图。`
        : message);
      return false;
    } finally { imageSubmissionLock.current = false; setImageBusyShot(null); }
  };

  const generateMissingShotImages = async () => {
    if (!storyboard || batchImageBusy || imageBusyShot) return;
    const missing = storyboard.shots.filter(shot => !shotImageFor(shot.id));
    if (!missing.length) { onNotify('所有分镜都已有图片'); return; }
    setBatchImageBusy(true);
    try {
      for (const shot of missing) {
        if (!await generateShotImage(shot)) break;
      }
    } finally { setBatchImageBusy(false); }
  };

  const generateShotVideo = async (shot: StoryboardDraft['shots'][number], promptOverride?: string, regenerate = false, acknowledgedUncertain = false): Promise<TaskSnapshot<MediaTaskResult> | undefined> => {
    if (!storyboard || videoSubmissionLock.current.has(shot.id)) return;
    if (firstFramePending(shot.id)) { onNotify(`「${shot.title}」正在等待首帧，完成后可以生成视频`); return; }
    const existing = clipTasksRef.current[shot.id];
    if (!canResubmitClip(existing, regenerate, acknowledgedUncertain)) {
      onNotify(existing?.status === 'awaiting_provider' ? `「${shot.title}」的视频受理结果待确认，请先检查原任务，未重复提交。` : '本镜已有成功结果或待完成任务，已跳过重复提交');
      return existing;
    }
    if (shot.durationSeconds > 15) { onNotify('单镜最多生成15秒，请先把较长镜头拆分后再生成。'); return; }
    const asset = shotImageFor(shot.id);
    if (!asset) { onNotify(`请先为「${shot.title}」选择分镜图片`); return; }
    const sceneAsset = imageAssets.find(item => item.id === sceneReferenceFor(shot.id));
    const seconds = clipGenerationSeconds(shot.durationSeconds);
    const rawMotion = motionByShot[shot.id]?.trim() || shot.cameraMovement;
    const rawPrompt = (promptOverride === undefined ? clipPromptByShot[shot.id]?.trim() : '') || buildShotVideoPrompt(shot, promptOverride ?? videoPrompt, rawMotion, Boolean(sceneAsset));
    const fitted = fitShotVideoPrompt(rawPrompt, rawMotion);
    const prompt = fitted.prompt;
    const motion = fitted.motion;
    if (fitted.truncated) onNotify(`「${shot.title}」提示词较长，已按接口限制保留当前修改后提交。`);
    videoSubmissionLock.current.add(shot.id);
    setVideoBusyShot(shot.id);
    setVideoTask(null);
    const request: GenerationRequest = {
      id: uid('task'), mode: 'video', prompt, model: videoModel || DEFAULT_WORKFLOW_VIDEO_MODEL, ratio: storyboard.aspectRatio,
      duration: seconds, quality, count: 1, referenceIds: [asset.id, ...(sceneAsset ? [sceneAsset.id] : [])],
      createdAt: new Date().toISOString(), workflowShotId: shot.id,
      workflowClip: { workflowId, order: storyboard.shots.findIndex(item => item.id === shot.id), title: shot.title, visual: shot.visual, motion, trimSeconds: shot.durationSeconds, sourceImageId: asset.id, sceneAssetId: sceneAsset?.id },
    };
    let submitted = false;
    try {
      const imageResponse = await fetch(asset.src);
      if (!imageResponse.ok) throw new Error(`无法读取分镜图片：${asset.name}`);
      const image = { assetId: asset.id, file: await imageResponse.blob(), fileName: `${asset.name}.jpg` };
      const sharedSceneReference = sceneAsset ? await (async () => {
        const response = await fetch(sceneAsset.src);
        if (!response.ok) throw new Error(`无法读取统一场景图：${sceneAsset.name}`);
        return { image: { assetId: sceneAsset.id, file: await response.blob(), fileName: `${sceneAsset.name}.png` }, shotIndexes: [1] };
      })() : undefined;
      submitted = true;
      const snapshot = await api.generateVideoFromImages({
        shots: [{ shot: { ...shot, durationSeconds: seconds, visual: prompt, cameraMovement: motion }, image }],
        aspectRatio: storyboard.aspectRatio, quality, model: videoModel || DEFAULT_WORKFLOW_VIDEO_MODEL, sharedSceneReference,
      });
      storeClipSnapshot(shot.id, snapshot);
      onCreateTask(request, snapshot);
      onNotify(`${shot.title}：${snapshot.message || '独立视频任务已创建'}`);
      return snapshot;
    } catch (error) {
      const message = error instanceof Error ? error.message : '本镜视频提交失败';
      const uncertain = isUncertainVideoFailure(error, submitted);
      const snapshot: TaskSnapshot<MediaTaskResult> = {
        taskId: uid(uncertain ? 'video-uncertain' : 'video-failed'), operation: 'image-to-video',
        status: uncertain ? 'awaiting_provider' : 'failed', progress: 0, source: 'gateway',
        message: uncertain ? `${message}；本镜是否受理尚未确认，已停止后续镜头，请核对任务后再操作。` : message,
        error: message, createdAt: request.createdAt, updatedAt: new Date().toISOString(),
      };
      storeClipSnapshot(shot.id, snapshot);
      onCreateTask(request, snapshot);
      onNotify(snapshot.message!);
      return snapshot;
    } finally { videoSubmissionLock.current.delete(shot.id); setVideoBusyShot(null); }
  };

  const submitImageToVideo = async (promptOverride?: string) => {
    if (batchVideoLock.current || !storyboard?.shots.length) return;
    const missing = storyboard.shots.find(shot => !shotImageFor(shot.id));
    if (missing) { onNotify(`请先为「${missing.title}」选择分镜图片`); return; }
    batchVideoLock.current = true;
    setBatchVideoBusy(true);
    try {
      for (const shot of storyboard.shots) {
        if (!componentAlive.current) break;
        const existing = clipTasksRef.current[shot.id];
        if (existing?.status === 'awaiting_provider') { onNotify('有镜头的受理状态待确认，本批次已停止，未重复提交。'); break; }
        if (!canSubmitClip(existing)) continue;
        const snapshot = await generateShotVideo(shot, promptOverride);
        if (!snapshot || snapshot.status === 'failed' || snapshot.status === 'awaiting_provider') { onNotify('已停止本批次，后续镜头未提交。可检查失败镜头后继续。'); break; }
        while (componentAlive.current && ['queued', 'running'].includes(clipTasksRef.current[shot.id]?.status || '')) {
          await new Promise(resolve => window.setTimeout(resolve, 1000));
        }
        if (clipTasksRef.current[shot.id]?.status !== 'succeeded') { onNotify('当前镜头未完成，已停止本批次，后续镜头未提交。'); break; }
      }
    } finally { batchVideoLock.current = false; if (componentAlive.current) setBatchVideoBusy(false); }
  };

  const assembleShotVideos = async () => {
    if (!storyboard?.shots.length || busy === 'video') return;
    if (storyboard.shots.length > 120 || storyboard.totalDurationSeconds > 1800) { onNotify('合成支持 1 到 120 个镜头，总时长最多 30 分钟。'); return; }
    if (videoTask?.status === 'succeeded' && !assemblyNeedsRefresh) { onNotify('当前版本已合成，结果已保留。'); return; }
    const missing = storyboard.shots.find(shot => !clipMediaUrl(clipTasksRef.current[shot.id]));
    if (missing) { onNotify(`请先完成「${missing.title}」的独立视频`); return; }
    setBusy('video');
    try {
      const clips = await Promise.all(storyboard.shots.map(async (shot, index) => {
        const url = clipMediaUrl(clipTasksRef.current[shot.id])!;
        const response = await fetch(url);
        if (!response.ok) throw new Error(`无法读取镜头 ${index + 1} 的视频文件`);
        return { file: await response.blob(), fileName: `shot-${index + 1}.mp4`, trimSeconds: shot.durationSeconds };
      }));
      const snapshot = await api.assembleVideoClips({ clips, aspectRatio: storyboard.aspectRatio, name: storyboard.title, ...assemblyOptions });
      setVideoTask(snapshot);
      setAssemblyNeedsRefresh(false);
      onCreateTask({ id: uid('assembly'), mode: 'video', prompt: storyboard.shots.map((shot, index) => `镜头${index + 1} ${shot.title}：保留${shot.durationSeconds}秒`).join('\n').slice(0, 4000), model: '本机 FFmpeg 合成', ratio: storyboard.aspectRatio, duration: storyboard.totalDurationSeconds, quality, count: 1, referenceIds: [], createdAt: new Date().toISOString(), workflowAssembly: { workflowId, shotIds: storyboard.shots.map(shot => shot.id) } }, snapshot);
      onNotify(snapshot.message || '逐镜视频已裁剪合成');
    } catch (error) {
      const message = error instanceof Error ? error.message : '视频合成失败，已保留每镜结果';
      const now = new Date().toISOString();
      setVideoTask({ taskId: uid('assembly-failed'), operation: 'image-to-video', status: 'failed', progress: 0, source: 'gateway', message, error: message, createdAt: now, updatedAt: now });
      onNotify(message);
    } finally { setBusy(null); }
  };

  const workflowStepState = (workflowStep: WorkflowStep): 'idle' | 'working' | 'completed' | 'error' => {
    if (workflowStep === 'screenplay') {
      if (busy === 'screenplay') return 'working';
      return screenplay ? 'completed' : 'idle';
    }
    if (workflowStep === 'storyboard') {
      // 分镜步纯文本，完成判据=分镜已生成；生图与视频分别在后两步。
      if (busy === 'storyboard') return 'working';
      return storyboard?.shots.length ? 'completed' : 'idle';
    }
    if (workflowStep === 'image') {
      if (batchImageBusy || imageBusyShot) return 'working';
      if (storyboard?.shots.some(shot => imageErrors[shot.id] || shotTaskFor(shot.id)?.status === 'failed')) return 'error';
      const required = storyboard?.shots.map(shot => shot.id);
      return required?.length && required.every(id => Boolean(shotImageFor(id))) ? 'completed' : 'idle';
    }
    if (workflowStep === 'video') {
      if (videoBusyShot || batchVideoBusy || Object.values(clipTasks).some(isActiveClip)) return 'working';
      if (Object.values(clipTasks).some(task => task.status === 'failed')) return 'error';
      const required = storyboard?.shots.map(shot => shot.id);
      return required?.length && required.every(id => Boolean(shotClipUrlFor(id))) ? 'completed' : 'idle';
    }
    if (busy === 'video' || ['queued', 'running'].includes(videoTask?.status || '')) return 'working';
    if (videoTask?.status === 'failed') return 'error';
    if (videoTask?.status === 'succeeded' && !assemblyNeedsRefresh) return 'completed';
    return 'idle';
  };
  const activeWorkflowStepState = workflowStepState(step);
  const shots = storyboard?.shots ?? [];
  const requiredShotCount = shots.length;
  const readyClipCount = shots.filter(shot => Boolean(shotClipUrlFor(shot.id))).length;
  const allClipsReady = requiredShotCount > 0 && readyClipCount === requiredShotCount;
  const generatedSeconds = storyboard?.shots.reduce((total, shot) => total + clipGenerationSeconds(shot.durationSeconds), 0) || 0;
  const videoControlsBusy = Boolean(busy || videoBusyShot || batchVideoBusy);
  const hasUncertainClip = storyboard?.shots.some(shot => clipTasks[shot.id]?.status === 'awaiting_provider');
  const pendingClipCount = storyboard?.shots.filter(shot => canSubmitClip(clipTasks[shot.id])).length || 0;

  const readyImages = shots.filter(shot => Boolean(shotImageFor(shot.id))).length;
  const allImagesReady = requiredShotCount > 0 && readyImages === requiredShotCount;
  const selectedShot = shots.find(shot => shot.id === expandedShotId);
  const canvasExampleActive = step === 'video' && showCanvasExample;
  const finalVideo = assemblyNeedsRefresh ? undefined : videoTask?.result?.media?.find(media => media.mediaType === 'video');
  const pendingGeneratedSeconds = shots.filter(shot => canSubmitClip(clipTasks[shot.id])).reduce((seconds, shot) => seconds + clipGenerationSeconds(shot.durationSeconds), 0);
  const selectedResolution = quality === '超清' ? '1080p' : quality === '高清' ? /minimax|h3/i.test(videoModel) ? '768p' : '720p' : '480p';
  const priceLabel = videoModelCatalog.find(model => model.id === videoModel)?.priceLabel;
  const unitPrice = priceLabel?.split(' · ').find(price => price.startsWith(selectedResolution + ' '))
    ?.match(/\$([\d.]+)\/秒/)?.[1];
  const pendingCost = unitPrice && pendingGeneratedSeconds ? '$' + (Number(unitPrice) * pendingGeneratedSeconds).toFixed(2) : undefined;
  const updateAssemblyOptions = (changes: Partial<typeof assemblyOptions>) => {
    setAssemblyOptions(current => ({ ...current, ...changes }));
    setAssemblyNeedsRefresh(true);
  };
  const sceneAsset = imageAssets.find(asset => asset.id === sharedSceneAssetId);
  const stageLabel: Record<WorkflowStep, string> = {
    screenplay: '生剧本', storyboard: '看分镜', image: '生视频', video: '生视频',
    'image-video': '生视频', export: '生视频',
  };
  const navSteps = ['screenplay', 'storyboard', 'video'] as const;
  const changeStep = (next: WorkflowStep) => {
    if (next !== 'video' && dreaminaCanvasId) selectDreaminaCanvas(false);
    if (next !== 'video') setShowCanvasExample(false);
    setStep(next === 'image' || next === 'image-video' || next === 'export' ? 'video' : next);
    setDetailsOpen(false);
    setExpandedShotId(null);
  };
  const switchCanvasExample = (show: boolean) => {
    if (dreaminaCanvasId) selectDreaminaCanvas(false);
    setShowCanvasExample(show);
    setDetailsOpen(false);
    setExpandedShotId(null);
    if (!show && openCanvasExample) {
      const url = new URL(window.location.href);
      url.searchParams.delete('sample');
      window.history.replaceState(window.history.state, '', url);
    }
  };
  const openDetails = (shotId: string | null = null, firstFrame = false) => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !detailsRef.current?.contains(active)) {
      detailsTriggerRef.current = active;
    }
    setExpandedShotId(shotId);
    setEditingFirstFrame(firstFrame);
    setDetailsOpen(true);
  };
  const closeDetails = () => {
    setDetailsOpen(false);
    const trigger = detailsTriggerRef.current;
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    else stepsRef.current?.querySelector<HTMLElement>('[aria-current="step"]')?.focus({ preventScroll: true });
  };
  const updateTargetDuration = (value: string) => {
    const duration = Number(value);
    if (!Number.isFinite(duration) || duration < 10) return;
    updateForm({ duration });
  };
  const durationMenu = <SelectMenu className="screenplay-select-menu" label="目标时长" value={String(form.duration)} onChange={updateTargetDuration} options={[...new Set([10, 15, 30, 45, 60, 90, 120, 180, 240, 300, 600, 900, 1200, 1800, form.duration])].sort((a, b) => a - b).map(value => ({ value: String(value), label: value < 60 ? value + ' 秒' : Number((value / 60).toFixed(1)) + ' 分钟（' + value + ' 秒）' }))}/>;
  const refSettings = shots.length ? <SharedSceneReferenceControls
    shots={shots} imageAssets={imageAssets} assetId={sharedSceneAssetId} selectedShotIds={sharedSceneShotIds}
    candidateCount={sceneCandidates.length} analysisBusy={sceneAnalysisBusy} analysisSummary={sceneAnalysisSummary} analysisConfidence={sceneAnalysisConfidence} analysisError={sceneAnalysisError}
    textModel={textModel} onAnalyze={() => void analyzeSceneReferences()}
    onAssetChange={id => { clearSceneAnalysis(); setSharedSceneAssetId(id); if (!id) setSharedSceneShotIds([]); }}
    onShotToggle={id => { clearSceneAnalysis(); setSharedSceneShotIds(current => current.includes(id) ? current.filter(shotId => shotId !== id) : [...current, id]); }}
  /> : null;
  const videoPromptFor = (shot: StoryboardDraft['shots'][number]) => clipPromptByShot[shot.id] ?? buildShotVideoPrompt(
    shot, videoPrompt, motionByShot[shot.id] || shot.cameraMovement, sharedSceneShotIds.includes(shot.id) && Boolean(sharedSceneAssetId),
  );
  const shotPromptLibrary = shots.length > 0
    ? <VideoShotPromptLibrary shots={shots} imagePrompt={imagePromptFor} videoPrompt={videoPromptFor}
        onShotChange={setPromptShotId} onNotify={onNotify}/>
    : undefined;
  const shotPrompt = selectedShot && videoPromptFor(selectedShot);
  const selectedImageTask = selectedShot ? shotTaskFor(selectedShot.id) : undefined;
  const selectedClipTask = selectedShot ? clipTasks[selectedShot.id] : undefined;
  const selectedSavedClip = selectedShot ? (restoredTaskRecord?.request.mode === 'video' && restoredTaskRecord.request.workflowShotId === selectedShot.id
    ? restoredTaskRecord : savedShotVideoTasks(tasks.filter(task => !task.isSample && (task.request.workflowClip?.workflowId === workflowId || restoredLegacyTasks.current && !task.request.workflowClip?.workflowId))).find(task => task.request.workflowShotId === selectedShot.id)) : undefined;
  const detailButton = <button className="quiet-button video-simple-detail-trigger" type="button" aria-controls="video-edit-details" aria-expanded={detailsOpen} onClick={() => detailsOpen ? closeDetails() : openDetails()}><Icon name="settings" size={15}/>编辑详情</button>;
  const busyLabel = busy === 'screenplay' ? '正在生成故事稿…'
    : busy === 'storyboard' ? '正在把故事拆成分镜…'
      : busy === 'video' ? '正在读取历史合成…' : undefined;
  const canvasModel = (): WorkflowCanvasModel | undefined => {
    if (!renderCanvas || step !== 'video' || !draftRestored) return undefined;
    if (dreaminaCanvasId) return dreaminaCanvas ? {
      id: `dreamina-${dreaminaCanvas.source.projectId}`, title: dreaminaCanvas.source.name,
      stage: 'video', stageLabel: '即梦创作', nodes: [], edges: [], actions: [],
      initialGraph: dreaminaCanvas.graph, mediaLayout: true, manualCreation: true, videoModel,
      summary: `${dreaminaCanvas.source.name} · ${dreaminaCanvas.graph.nodes.length} 个节点`,
      projectAction: { label: '返回当前创作', run: () => selectDreaminaCanvas(false) },
    } : undefined;
    if (canvasExampleActive) return {
      id: 'reference-yard', title: REFERENCE_CANVAS_TITLE, stage: 'video', stageLabel: '生视频',
      nodes: [], edges: [], actions: [], mediaLayout: true, editableExample: true,
      summary: REFERENCE_CANVAS_TITLE,
      projectAction: shots.length
        ? { label: '返回当前创作', run: () => switchCanvasExample(false) }
        : { label: '返回看分镜', run: () => { switchCanvasExample(false); changeStep('storyboard'); } },
    };
    return {
      id: `video-${workflowId}`, title: screenplay?.title || '视频创作', stage: step, stageLabel: stageLabel[step],
      busyLabel, mediaLayout: true, manualCreation: true, videoModel,
      nodes: [], edges: [], actions: [], promptLibrary: shotPromptLibrary,
      projectAction: { label: '打开合成画布示例', run: () => selectDreaminaCanvas(true), disabled: requestBusy || dreaminaLoading },
    };
  };
  const workflowCanvas = canvasModel();

  return <>
    {sampleRecord && <VideoWorkflowSampleArchive key={`${sampleRecord.version}-${sampleOpening.stage}-${sampleOpening.shot || ''}`} record={sampleRecord} assets={assets} onClose={closeSampleWorkflow}
      openingStage={sampleOpening.stage} openingShot={sampleOpening.shot} renderCanvas={renderCanvas}
      canFork={draftRestored && !requestBusy} onFork={() => switchVideoDraft(forkSampleVideoDraft(sampleRecord, uid('workflow')))} />}
    <section className="video-workflow video-workflow-simple" aria-label="视频制作流程" data-workflow-canvas={workflowCanvas?.stage} hidden={Boolean(sampleRecord)}>
    {busyLabel && !workflowCanvas && <SphereLoader caption={busyLabel} />}
    <VideoWorkflowSample onLoad={loadSampleWorkflow} />
    <div className="video-workflow-draft-actions">
      <button className="quiet-button" type="button" disabled={!draftRestored || requestBusy || dreaminaLoading}
        aria-pressed={Boolean(dreaminaCanvasId)} onClick={() => selectDreaminaCanvas(!dreaminaCanvasId)}>
        <Icon name="canvas" size={15}/>{dreaminaCanvasId ? '返回当前创作' : '打开合成画布示例'}
      </button>
      {archivedDraft && archivedDraft.workflowId !== workflowId && archivedDraft.workflowId !== previousDraft?.workflowId
        && <FlowButton direction="back" variant="quiet" disabled={requestBusy}
          onClick={() => switchVideoDraft(archivedDraft)}>恢复升级前草稿</FlowButton>}
      {previousDraft && previousDraft.workflowId !== workflowId && <FlowButton direction="back" variant="quiet" disabled={requestBusy}
        onClick={() => switchVideoDraft(previousDraft)}>恢复上一份草稿</FlowButton>}
      <button className="quiet-button" type="button" disabled={!draftRestored || requestBusy || !hasDraftContent && step === 'screenplay' && !dreaminaCanvasId} onClick={startNewCreation}>
        <Icon name="plus" size={15}/>新建创作
      </button>
    </div>
    <nav ref={stepsRef} className="video-workflow-steps" aria-label="视频创作步骤" data-liquid-appearance="primary" data-liquid-motion="fluid" data-selection-state={activeWorkflowStepState}>
      <span ref={stepsFallbackRef} className="ui-nav-drop" aria-hidden="true" hidden />
      {navSteps.map(id => {
        const state = workflowStepState(id);
        return <button key={id} type="button" className={step === id ? 'active' : ''} aria-current={step === id ? 'step' : undefined} data-nav-state={state} onClick={() => changeStep(id)}>
          {state === 'completed' && step !== id && <span aria-hidden="true"><Icon name="check" size={13}/></span>}
          <strong>{stageLabel[id]}</strong>
        </button>;
      })}
    </nav>
    <div className="video-simple-layout">
      <div key={workflowCanvas ? workflowId : step} className="video-simple-stage">
        {dreaminaCanvasId && dreaminaLoading && <SphereLoader caption="正在载入…" word="载入中" />}
        {dreaminaCanvasId && dreaminaError && <div className="video-simple-heading" role="alert"><p>{dreaminaError}</p><button className="quiet-button" type="button" onClick={() => setDreaminaRetry(value => value + 1)}>重新读取</button></div>}
        {dreaminaCanvasId && dreaminaCanvas?.warnings.length ? <details className="workflow-sample-record"><summary>导入记录 · {dreaminaCanvas.warnings.length} 项说明</summary>{dreaminaCanvas.warnings.map((warning, index) => <p key={index}>{warning}</p>)}</details> : null}
        {step === 'screenplay' && <>
          <div className="video-simple-heading">
            <div><h3>生剧本</h3></div>
            <div className="video-simple-actions">
              {screenplay && !screenplayRevealed && <button className="quiet-button" type="button" onClick={() => setScreenplayRevealed(true)}>查看已有剧本</button>}
              {detailButton}{screenplayAction === 'view-storyboard'
              ? <FlowButton disabled={requestBusy} onClick={() => changeStep('storyboard')}>查看分镜</FlowButton>
              : screenplayAction === 'generate-storyboard'
                ? <button className="primary-button" type="button" disabled={requestBusy} onClick={() => void generateStoryboard()}><Icon name="sparkles" size={16}/>{busy === 'storyboard' ? '正在生成分镜…' : '生成分镜'}</button>
                : <button className="primary-button" type="button" disabled={!draftRestored || requestBusy} onClick={() => void generateScreenplay()}><Icon name="sparkles" size={16}/>{busy === 'screenplay' ? '正在生成…' : '生成剧本'}</button>}
            </div>
          </div>
          {sceneCandidates.length > 0 && <VideoReferenceImages images={sceneCandidates} />}
          <div className="screenplay-form-grid video-simple-brief">
            <label><span>创作想法</span><textarea value={form.title} disabled={!draftRestored} onChange={event => updateForm({ title: event.target.value })} placeholder={SCREENPLAY_BRIEF_PLACEHOLDER} maxLength={SCREENPLAY_BRIEF_LIMIT} rows={3}/></label>
            {durationMenu}
          </div>
          {screenplay && screenplayArticleVisible(screenplay, screenplayRevealed) && <ScreenplayChatPanel
            key={workflowId}
            screenplay={screenplay}
            userPrompt={form.title}

          />}
        </>}

        {step === 'storyboard' && <>
          <div className="video-simple-heading">
            <div><h3>看分镜</h3>{shots.length > 0 && <p>{shots.length} 镜 · {storyboard?.totalDurationSeconds} 秒</p>}</div>
            <div className="video-simple-actions">
              {shotPromptLibrary}
              {shots.length > 0
                ? <FlowButton disabled={requestBusy} onClick={() => changeStep('video')}>确认分镜</FlowButton>
                : screenplay
                  ? <button className="primary-button" type="button" disabled={requestBusy} onClick={() => void generateStoryboard()}><Icon name="sparkles" size={16}/>{busy === 'storyboard' ? '正在生成分镜…' : '生成分镜'}</button>
                  : <FlowButton direction="back" disabled={requestBusy} onClick={() => changeStep('screenplay')}>去写故事</FlowButton>}
            </div>
          </div>
          {shots.length ? <TextStoryboard shots={shots} onEditShot={shotId => openDetails(shotId)} />
            : !busyLabel && <p className="video-simple-empty">还没有分镜</p>}
        </>}

        {step === 'video' && <>
          {!workflowCanvas && !dreaminaCanvasId && <div className="video-simple-heading">
            <div><h3>生视频 · 照片与视频</h3>{shots.length > 0 && <p>{`${readyClipCount}/${shots.length} 条视频已完成 · 每镜照片与视频对应 · 预计生成 ${generatedSeconds} 秒`}</p>}</div>
            <div className="video-simple-actions">{detailButton}
              <FlowButton direction="back" variant="quiet" onClick={() => changeStep('storyboard')}>返回看分镜</FlowButton>
            </div>
          </div>}
          {!canvasExampleActive && (!renderCanvas || storyboardOnCanvas) && shots.length > 0 && <div className="video-simple-summary"><span>{videoModel}{pendingGeneratedSeconds ? ' · 剩余 ' + pendingGeneratedSeconds + ' 秒 · ' + (pendingCost ? '预计 ' + pendingCost : '价格待确认') : ''}</span>{hasUncertainClip && <span role="status">有镜头受理待确认，请核对任务记录</span>}</div>}
          {!workflowCanvas && !dreaminaCanvasId && (shots.length ? <VideoCanvas
            phase="video"
            shots={shots}
            imageFor={shotImageFor}
            imageTaskFor={shotTaskFor}
            imageErrorFor={id => imageErrors[id] || ''}
            onRetryUncertain={shot => void generateShotImage(shot, true)}
            clipFor={id => clipTasks[id]}
            clipUrlFor={clipMediaUrl}
            imageBusyShot={imageBusyShot}
            batchImageBusy={batchImageBusy}
            videoBusyShot={videoBusyShot}
            batchVideoBusy={batchVideoBusy}
            videoControlsBusy={videoControlsBusy}
            allImagesReady={allImagesReady}
            allClipsReady={allClipsReady}
            pendingClipCount={pendingClipCount}
            hasUncertainClip={Boolean(hasUncertainClip)}
            onGenerateImage={shot => void generateShotImage(shot)}
            onGenerateVideo={shot => void generateShotVideo(shot, undefined, clipTasks[shot.id]?.status === 'succeeded')}
            onRetryUncertainVideo={shot => void generateShotVideo(shot, undefined, false, true)}
            onBatchImages={() => void generateMissingShotImages()}
            onBatchVideos={() => void submitImageToVideo()}
            onEdit={openDetails}
          /> : <p className="video-simple-empty">生成并确认分镜后，这里会显示每个镜头的首帧和视频节点。</p>)}
        </>}

        {workflowCanvas && renderCanvas?.(workflowCanvas)}

      </div>
      <aside ref={detailsRef} id="video-edit-details" className="video-simple-drawer" hidden={!detailsOpen} aria-label="编辑详情" onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.stopPropagation(); closeDetails(); } }}>
        {detailsOpen && <>
          <div className="video-simple-heading"><h3>{selectedShot?.title || '编辑详情'}</h3><button className="icon-button video-simple-drawer-close" type="button" aria-label="关闭编辑详情" title="关闭编辑详情" onClick={closeDetails}><Icon name="close" size={16}/></button></div>

          {step === 'screenplay' && <>
            <CreatorModelSelector kind="text" localSelection value={textModel} onChange={setTextModel} onNotify={onNotify}/>
            <details className="workflow-sample-record">
              <summary>文物与参考图{referenceIds.length > 0 && ` · 已选 ${referenceIds.length} 项`}</summary>
              <div className="video-reference-strip">
                {storyReferences.map(asset => {
                  const selected = referenceIds.includes(asset.id);
                  return <button key={asset.id} type="button" className={selected ? 'selected' : ''} aria-pressed={selected}
                    aria-label={selected ? `${asset.name}，已选，点击取消` : `${asset.name}，点击加入参考`}
                    title={selected ? `${asset.name}（已选，点击取消）` : `${asset.name}（点击加入参考）`}
                    onClick={() => toggleReference(asset.id)}>
                    <img src={asset.thumbnail || asset.src} alt="" loading="lazy"/>
                    <span>{asset.name}</span>
                    {selected && <i aria-hidden="true"><Icon name="check" size={11}/></i>}
                  </button>;
                })}
              </div>
            </details>
            {screenplayRevealed && screenplay && <button className="quiet-button" type="button" disabled={requestBusy} onClick={() => { if (window.confirm('重新生成故事稿将创建新的制作版本，已有素材仍保存在素材库。继续？')) void generateScreenplay(); }}>重新生成剧本</button>}
          </>}

          {step === 'storyboard' && <>
            {selectedShot && <div className="storyboard-card-fields">
              <label><span>镜头名称</span><input value={selectedShot.title} onChange={event => updateStoryboardShot(selectedShot.id, { title: event.target.value })}/></label>
              <label><span>成片时长（秒）</span><input type="number" min={1} max={60} value={selectedShot.durationSeconds} onChange={event => updateStoryboardShot(selectedShot.id, { durationSeconds: Math.min(60, Math.max(1, Number(event.target.value) || 1)) })}/></label>
              <SelectMenu label="景别" value={selectedShot.shotSize} onChange={value => updateStoryboardShot(selectedShot.id, { shotSize: value as typeof selectedShot.shotSize })} options={shotSizes.map(([value, label]) => ({ value, label }))}/>
              <label><span>画面描述</span><textarea aria-label="画面描述" rows={4} value={selectedShot.visual} onChange={event => updateStoryboardShot(selectedShot.id, { visual: event.target.value })}/></label>
              <label><span>运镜</span><input value={selectedShot.cameraMovement} onChange={event => updateStoryboardShot(selectedShot.id, { cameraMovement: event.target.value })}/></label>
              <label><span>旁白或对白</span><textarea rows={2} value={selectedShot.narration || selectedShot.dialogue} onChange={event => updateStoryboardShot(selectedShot.id, { narration: event.target.value, dialogue: '' })}/></label>
            </div>}
            {screenplay && storyboard && <button className="quiet-button" type="button" disabled={requestBusy} onClick={() => { if (window.confirm('重新拆分会创建一套新分镜，已有素材仍保存在素材库。继续？')) void generateStoryboard(); }}>重新拆分分镜</button>}
          </>}

          {(step === 'image' || (step === 'video' && editingFirstFrame)) && <>
            <CreatorModelSelector kind="image" localSelection value={imageModel} onChange={setImageModel} onNotify={onNotify}/>
            {selectedShot && <div className="storyboard-card-fields">
              <label><span>首帧提示词</span><textarea rows={5} maxLength={4000} value={imagePromptFor(selectedShot)} onChange={event => setImagePromptByShot(current => ({ ...current, [selectedShot.id]: event.target.value }))} /></label>
              <div className="video-reference-picker">
                <div className="video-reference-heading">
                  <div><strong>本镜生图参考</strong><small>点选即加入本镜参考，再点一次取消</small></div>
                  <span>{`已选 ${imageReferenceIdsFor(selectedShot.id).length} 项`}</span>
                </div>
                <div className="video-reference-strip">{[...new Set([...imageReferenceIdsFor(selectedShot.id), ...promptReferenceIds, ...imageAssets.slice(0, 12).map(asset => asset.id)])].map(id => {
                  const asset = imageAssets.find(item => item.id === id);
                  if (!asset) return null;
                  const selected = imageReferenceIdsFor(selectedShot.id).includes(id);
                  return <button key={id} type="button" className={selected ? 'selected' : ''} aria-pressed={selected} disabled={requestBusy || (!selected && imageReferenceIdsFor(selectedShot.id).length >= 8)} onClick={() => setImageReferencesByShot(current => {
                    const refs = current[selectedShot.id] ?? imageReferenceIdsFor(selectedShot.id);
                    return { ...current, [selectedShot.id]: selected ? refs.filter(ref => ref !== id) : [...refs, id] };
                  })}><img src={asset.thumbnail || asset.src} alt="" loading="lazy"/><span>{asset.name}</span>{selected && <i aria-hidden="true"><Icon name="check" size={11}/></i>}</button>;
                })}</div>
                <button type="button" className="quiet-button" onClick={() => setImageReferencesByShot(current => { const next = { ...current }; delete next[selectedShot.id]; return next; })}>改用全片参考</button>
              </div>
              {selectedImageTask && <details className="workflow-sample-record"><summary>查看生图记录</summary><label><span>图片提示词</span><textarea rows={6} readOnly value={selectedImageTask.request.prompt}/></label><p>{selectedImageTask.request.referenceIds.map(id => imageAssets.find(asset => asset.id === id)?.name || id).join('、')}</p></details>}
              {!workflowCanvas && <button className="quiet-button" type="button" disabled={imageBusyShot !== null || batchImageBusy || ['queued', 'running', 'awaiting_api'].includes(selectedImageTask?.status || '')} onClick={() => void generateShotImage(selectedShot)}><Icon name="sparkles" size={15}/>{shotImageFor(selectedShot.id) ? '重做本镜图片' : '生成本镜图片'}</button>}
            </div>}
          </>}

          {step === 'video' && !editingFirstFrame && <>
            {refSettings}
            <CreatorModelSelector kind="video" localSelection value={videoModel} onChange={setVideoModel} onNotify={onNotify}/>
            <SelectMenu className="video-quality-menu" label="清晰度" value={quality} disabled={videoControlsBusy} onChange={setQuality} options={['标准', '高清', '超清'].map(value => ({ value, label: value }))}/>
            {selectedShot ? <div className="image-video-shot-fields">
              <small>生成 {clipGenerationSeconds(selectedShot.durationSeconds)} 秒 · 成片保留 {selectedShot.durationSeconds} 秒</small>
              <SelectMenu className="long-select-menu" label="本镜首帧" value={shotImageFor(selectedShot.id)?.id || ''} disabled={videoControlsBusy || isActiveClip(selectedClipTask)} onChange={value => setImageByShot(current => ({ ...current, [selectedShot.id]: value }))} options={[{ value: '', label: '自动使用本镜生成的首帧' }, ...imageAssets.map(asset => ({ value: asset.id, label: asset.name }))]}/>
              <label><span>动态描述</span><textarea rows={3} value={motionByShot[selectedShot.id] ?? selectedShot.cameraMovement} disabled={videoControlsBusy || isActiveClip(selectedClipTask)} onChange={event => { setMotionByShot(current => ({ ...current, [selectedShot.id]: event.target.value })); setClipPromptByShot(current => { const next = { ...current }; delete next[selectedShot.id]; return next; }); }}/></label>
              <label><span>视频提示词</span><textarea rows={6} maxLength={4000} value={shotPrompt} readOnly={videoControlsBusy || isActiveClip(selectedClipTask)} onChange={event => setClipPromptByShot(current => ({ ...current, [selectedShot.id]: event.target.value }))}/></label>
              {selectedSavedClip && <details className="workflow-sample-record"><summary>查看实际提交记录</summary><p>{selectedSavedClip.request.model}</p><textarea rows={6} readOnly value={selectedSavedClip.request.prompt}/></details>}
              {!workflowCanvas && <button type="button" className="quiet-button" disabled={videoControlsBusy || !shotImageFor(selectedShot.id) || isActiveClip(selectedClipTask)} onClick={() => void generateShotVideo(selectedShot, undefined, selectedClipTask?.status === 'succeeded')}><Icon name="play" size={15}/>{selectedClipTask?.status === 'succeeded' ? '重新生成本镜（重新计费）' : '生成本镜视频'}</button>}
              {!workflowCanvas && selectedClipTask?.status === 'awaiting_provider' && <button type="button" className="quiet-button" disabled={videoControlsBusy || !shotImageFor(selectedShot.id)} onClick={() => void generateShotVideo(selectedShot, undefined, false, true)}><Icon name="play" size={15}/>确认原任务未受理后重生成</button>}
            </div> : <div className="video-global-prompt"><label><span>整片风格与连续性</span><textarea rows={4} maxLength={4000} value={videoPrompt} onChange={event => setVideoPrompt(event.target.value)}/></label></div>}
          </>}

          {(step === 'storyboard' || step === 'image' || step === 'video') && selectedShot && <details className="workflow-sample-record">
            <summary>AI 改描述或融合参考图</summary>
            <PromptAssistPanel key={step + selectedShot.id + editingFirstFrame}
              prompt={step === 'storyboard' ? selectedShot.visual : (step === 'image' || editingFirstFrame) ? imagePromptFor(selectedShot) : shotPrompt || ''}
              context={(selectedShot.title + ' · ' + cultureContext).slice(0, 400)}
              mode={step === 'video' && !editingFirstFrame ? 'video' : 'image'} references={promptReferenceSummaries} referenceImages={promptReferenceAssets}
              model={textModel} api={api}
              onApply={prompt => step === 'storyboard'
                ? updateStoryboardShot(selectedShot.id, { visual: prompt })
                : step === 'image' || editingFirstFrame
                  ? setImagePromptByShot(current => ({ ...current, [selectedShot.id]: prompt }))
                  : setClipPromptByShot(current => ({ ...current, [selectedShot.id]: prompt }))}
              onWorkingChange={setPromptFusionBusy} onNotify={onNotify}
            />
          </details>}


        </>}
      </aside>
    </div>
    </section>
  </>;
}
