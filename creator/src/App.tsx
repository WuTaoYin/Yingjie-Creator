import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AgentPanel from './components/AgentPanel';
import CreatorSettings from './components/CreatorSettings';
import CreatorModelSelector from './components/CreatorModelSelector';
import './components/creator-pages.css';
import CanvasEditor from './components/CanvasEditor';
import JimengCanvas from './components/JimengCanvas';
import type { RenderWorkflowCanvas } from './workflowCanvas';
import { ExploreGallery, SubjectLibrary, ToolDirectory, toolSkill } from './components/CreatorPages';
import { Icon } from './components/Icon';
import LiquidNavigation from './components/LiquidNavigation';
import RelicWall from './components/RelicWall';
import ResearchDesignCard from './components/ResearchDesignCard';
import PromptKeywordPicker from './components/PromptKeywordPicker';
import PromptAssistPanel from './components/PromptAssistPanel';
import ImageAgentComposer from './components/ImageAgentComposer';
import CulturalProductWorkflow, { type CulturalProductRun } from './components/CulturalProductWorkflow';
import CrochetDesignSample from './components/CrochetDesignSample';
import { crochetDesignSample, crochetLiveCreation } from './crochetDesignSample';
import { culturalProductImages, culturalProductPrompt, culturalProductTasks, culturalProductTaskStage, defaultCulturalProduct, LEGACY_DEFAULT_IMAGE_RELIC, productFromDirection, restoreCulturalProduct } from './culturalProductWorkflow';
import { rasterMime, validateRefinedFile } from './culturalProductHandoff';
import SelectMenu from './components/SelectMenu';
import { buildImageDesignPrompt, imageStyleOptions, productDesignOptions } from './imageDesign';
import { StudioWorkspace } from './components/StudioWorkspace';
import VideoWorkflow from './components/VideoWorkflow';
import { getAgentSkill } from './agentSkills';
import { createAwaitingTask, migrateLegacyPortfolioAssets, validateGenerationRequest, validateStudioImport } from './requests';
import { createSampleAssets, sampleSpecs, updateSampleAssets } from './samples';
import { deleteAssetFile, loadStudioState, portableState, readStoredAgentSkill, restorePortableWorkspaceSettings, saveStudioState, storeAssetFile } from './storage';
import type { CreatorAction } from './components/CreatorPages';
import type { AgentSkillId, Asset, CanvasLayer, CanvasProject, CulturalProductDraft, CulturalProductStage, EditIntent, GenerationRequest, GenerationTask, StudioState } from './types';
import { continueImagePrompt, type ImageAgentAction, type ImageAgentPlanner } from './imageAgent';
import { uid } from './types';
import { getRecentTaskResultTransition, isConfirmedProviderWork, resolveLiquidNavigationState } from './navigationState';
import { createSraiCreatorApi } from './services/sraiCreatorApi';
import type { ImageFileInput, MediaTaskResult, TaskSnapshot } from './services/creatorApi';
import { acknowledgeImageSubmissions, imageSubmissionFailure, imageTaskWithSnapshot, matchingPendingImage, newImageRequestId, pendingImageSnapshot, readImageSubmissionJournal, rememberImageSubmission, restoreImageSubmissions, shouldPollImageTask, taskStatusLabel } from './imageTaskRecovery';
import { composeResearchImagePrompt, fetchResearchDesignBrief, importResearchDesignBrief, researchBinding, designBriefIdFromSearch } from './researchDesign';
import type { ResearchDesignBrief } from './researchDesign';
import type { PointerEvent as ReactPointerEvent, SetStateAction } from 'react';

type View = 'explore' | 'video' | 'image' | 'tools' | 'canvas' | 'jmcanvas' | 'shortDrama' | 'motion' | 'marketing' | 'assets' | 'subjects' | 'agent' | 'tasks' | 'settings';
type Dialog = { kind: 'references' | 'project' | 'asset' | 'task' | 'import'; id?: string } | null;
const relicIds = new Set(sampleSpecs.map(spec => spec.id));
const noReferences: string[] = [];

function initialState(): StudioState {
  const now = new Date().toISOString();
  const assets: Asset[] = createSampleAssets(now);
  const project: CanvasProject = { id: 'project-main', name: '未命名画布', layers: [], viewport: { x: 0, y: 0, zoom: 1 }, updatedAt: now };
  return { version: 1, assets, projects: [project], tasks: [], activeProjectId: project.id, connection: { gatewayUrl: '', enabled: false }, culturalProduct: defaultCulturalProduct() };
}

async function importStudioSnapshot(input: unknown): Promise<StudioState> {
  const parsed = migrateLegacyPortfolioAssets(input);
  if (!validateStudioImport(parsed)) throw new Error('项目文件格式无效或版本不兼容');
  const assets = await Promise.all(parsed.assets.map(async asset => {
    if (!asset.src.startsWith('data:')) return asset;
    const file = await (await fetch(asset.src)).blob();
    return { ...asset, src: await storeAssetFile(asset.id, file) };
  }));
  const byId = new Map(assets.map(asset => [asset.id, asset]));
  const projects = parsed.projects.map(project => ({
    ...project, layers: project.layers.map(layer => ({
      ...layer, src: (layer.assetId ? byId.get(layer.assetId)?.src : undefined) ?? layer.src,
    })),
  }));
  const tasks = parsed.tasks.map(task => {
    const edit = task.request.edit;
    return edit ? { ...task, request: { ...task.request, edit: { ...edit, source: byId.get(edit.sourceAssetId)?.src ?? edit.source } } } : task;
  });
  restorePortableWorkspaceSettings(parsed);
  const { videoWorkflowDrafts: _drafts, workspaceSettings: _settings, canvasLayouts: _canvasLayouts, ...state } = parsed as Awaited<ReturnType<typeof portableState>>;
  return updateSampleAssets({ ...state, assets, projects, tasks, culturalProduct: restoreCulturalProduct(state.culturalProduct, tasks, relicIds) });
}

let startupStudio: Promise<StudioState | null> | undefined;
function loadStartupStudio() {
  return startupStudio ??= (async () => {
    const saved = await loadStudioState();
    if (saved) return saved;
    const response = await fetch('/api/creator/desktop-workspace', { cache: 'no-store' });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('无法读取随包工作区');
    const state = await importStudioSnapshot(await response.json());
    await saveStudioState(state);
    return state;
  })();
}

function imageDimensions(src: string, kind: 'image' | 'video'): Promise<{ width: number; height: number }> {
  if (kind === 'image') return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error('无法读取图片尺寸'));
    image.src = src;
  });
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => resolve({ width: video.videoWidth || 0, height: video.videoHeight || 0 });
    video.onerror = () => reject(new Error('无法读取视频信息'));
    video.src = src;
  });
}

function downloadText(name: string, content: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function localTaskStatus(status: TaskSnapshot['status']): GenerationTask['status'] {
  if (status === 'awaiting_provider') return 'awaiting_api';
  if (status === 'succeeded' || status === 'failed') return status;
  if (status === 'queued') return 'queued';
  return 'running';
}

function App() {
  const creatorApi = useMemo(() => createSraiCreatorApi(), []);
  const [researchRunId, setResearchRunId] = useState(() => designBriefIdFromSearch(window.location.search));
  const [researchImporting, setResearchImporting] = useState(false);
  const openImageHistory = useMemo(() => new URLSearchParams(window.location.search).get('creation') === 'crochet-live', []);
  const openVideoHistory = useMemo(() => new URLSearchParams(window.location.search).get('creation') === 'video-sample', []);
  const openVideoCanvasExample = useMemo(() => new URLSearchParams(window.location.search).get('sample') === 'reference-yard', []);
  const [researchBrief, setResearchBrief] = useState<ResearchDesignBrief | null>(null);
  const [researchLoading, setResearchLoading] = useState(Boolean(researchRunId));
  const [researchError, setResearchError] = useState('');
  const [researchRetry, setResearchRetry] = useState(0);
  const [appliedResearch, setAppliedResearch] = useState<ResearchDesignBrief | null>(null);
  const [studio, setStudio] = useState<StudioState>(() => initialState());
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<View>(() => {
    const forced = new URLSearchParams(window.location.search).get('view');
    if (forced === 'jmcanvas') return 'jmcanvas';
    if (forced === 'video') return 'video';
    return researchRunId || openImageHistory ? 'image' : 'video';
  });
  const [videoRestoreTask, setVideoRestoreTask] = useState<GenerationTask>();
  const finishVideoRestore = useCallback(() => setVideoRestoreTask(undefined), []);
  const [restoredProductStage, setRestoredProductStage] = useState<CulturalProductStage>();
  const [activeSkill, setActiveSkill] = useState<AgentSkillId>('storyboard');
  const [agentBrief, setAgentBrief] = useState('');
  const [prompt, setPrompt] = useState('');
  const [imageModel, setImageModel] = useState('');
  const [imageEditConfigured, setImageEditConfigured] = useState(false);
  const [imageApiConfigured, setImageApiConfigured] = useState(false);
  const [textApiConfigured, setTextApiConfigured] = useState(false);
  const productDraft = studio.viewingHistoricalImageDraft ? studio.historicalImageDraft : studio.culturalProduct;
  const imageRestoreTask = studio.tasks.find(task => task.id === studio.restoredImageTaskId);
  const restoredImageModel = studio.restoredImageModel ?? imageRestoreTask?.request.model ?? '';
  const setRestoredImageModel = useCallback((model: string) => setStudio(current => ({ ...current, restoredImageModel: model })), []);
  const selectedImagePrototypeId = productDraft?.relicId ?? '';
  const [imageProduct, setImageProduct] = useState('');
  const [imageStyle, setImageStyle] = useState('');
  const [advancedImageToolsOpen, setAdvancedImageToolsOpen] = useState(false);
  const [imageDraftResetVersion, setImageDraftResetVersion] = useState(0);
  const [productPreparation, setProductPreparation] = useState<{ projectId: string; stage: CulturalProductStage } | null>(null);
  const [productFailure, setProductFailure] = useState<{ projectId: string; stage: CulturalProductStage; message: string } | null>(null);
  const productActionLock = useRef(false);
  const [textModel, setTextModel] = useState('');
  const [ratio, setRatio] = useState('16:9');
  const [duration, setDuration] = useState(5);
  const [quality, setQuality] = useState('标准');
  const [count, setCount] = useState(1);
  const [imageSubmitting, setImageSubmitting] = useState(false);
  const [videoWorkflowWorking, setVideoWorkflowWorking] = useState(false);
  const [promptAssistWorking, setPromptAssistWorking] = useState(false);
  const [recentTaskResult, setRecentTaskResult] = useState<'idle' | 'completed' | 'error'>('idle');
  const [confirmedProviderWork, setConfirmedProviderWork] = useState<Set<string>>(() => new Set());
  const [imageSubmitFeedback, setImageSubmitFeedback] = useState('');
  const references = (studio.viewingHistoricalImageDraft ? studio.historicalImageReferences : studio.imageReferences) ?? noReferences;
  const [videoReferences, setVideoReferences] = useState<string[]>([]);
  const [videoSampleOpen, setVideoSampleOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [assetFilter, setAssetFilter] = useState<'all' | 'image' | 'video' | 'favorites'>('all');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dialogValue, setDialogValue] = useState('');
  const [toast, setToast] = useState('');
  const [fileBusy, setFileBusy] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const briefImportRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const providerPollLock = useRef(new Set<string>());
  const observedTaskStatuses = useRef<Map<string, GenerationTask['status']> | null>(null);
  const navigationResultTimer = useRef<number | undefined>(undefined);
  const imageSubmissionLock = useRef(false);
  const imageAgentRunLock = useRef(false);
  const tasksRef = useRef<GenerationTask[]>([]);
  tasksRef.current = studio.tasks;

  const creationPointerFrame = useRef<number | null>(null);
  const creationPointerPosition = useRef({ x: 50, y: 90, gridX: 0, gridY: 0 });

  const updateCreationBackdrop = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const page = event.currentTarget;
    const workspace = page.closest<HTMLElement>('.workspace');
    if (!workspace) return;
    const bounds = workspace.getBoundingClientRect();
    creationPointerPosition.current = {
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
      gridX: ((event.clientX - bounds.left) / Math.max(bounds.width, 1) - 0.5) * 34,
      gridY: ((event.clientY - bounds.top) / Math.max(bounds.height, 1) - 0.5) * 34,
    };
    if (creationPointerFrame.current !== null) return;
    creationPointerFrame.current = requestAnimationFrame(() => {
      creationPointerFrame.current = null;
      const position = creationPointerPosition.current;
      workspace.style.setProperty('--studio-pointer-x', `${position.x}px`);
      workspace.style.setProperty('--studio-pointer-y', `${position.y}px`);
      workspace.style.setProperty('--studio-grid-x', `${position.gridX}px`);
      workspace.style.setProperty('--studio-grid-y', `${position.gridY}px`);
      workspace.style.setProperty('--studio-pointer-opacity', '1');
    });
  }, []);

  const resetCreationBackdrop = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'touch' && event.type === 'pointerleave') return;
    if (event.type === 'pointerup' && event.pointerType !== 'touch') return;
    const workspace = event.currentTarget.closest<HTMLElement>('.workspace');
    if (!workspace) return;
    if (creationPointerFrame.current !== null) {
      cancelAnimationFrame(creationPointerFrame.current);
      creationPointerFrame.current = null;
    }
    workspace.style.setProperty('--studio-pointer-opacity', '0');
    workspace.style.setProperty('--studio-grid-x', '0px');
    workspace.style.setProperty('--studio-grid-y', '0px');
  }, []);

  useEffect(() => {
    if (view !== 'video' && view !== 'image') return;
    const page = document.querySelector<HTMLElement>('.creation-page');
    if (!page) return;
    const onMove = (event: PointerEvent) => updateCreationBackdrop(event as unknown as ReactPointerEvent<HTMLElement>);
    const onDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch') updateCreationBackdrop(event as unknown as ReactPointerEvent<HTMLElement>);
    };
    const onReset = (event: PointerEvent) => resetCreationBackdrop(event as unknown as ReactPointerEvent<HTMLElement>);
    page.addEventListener('pointermove', onMove);
    page.addEventListener('pointerdown', onDown);
    page.addEventListener('pointerleave', onReset);
    page.addEventListener('pointerup', onReset);
    page.addEventListener('pointercancel', onReset);
    return () => {
      page.removeEventListener('pointermove', onMove);
      page.removeEventListener('pointerdown', onDown);
      page.removeEventListener('pointerleave', onReset);
      page.removeEventListener('pointerup', onReset);
      page.removeEventListener('pointercancel', onReset);
    };
  }, [view, updateCreationBackdrop, resetCreationBackdrop]);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2800);
  }, []);

  const importBrief = async (file?: File) => {
    if (!file || researchImporting) return;
    setResearchImporting(true);
    try {
      const brief = await importResearchDesignBrief(file);
      const url = new URL(window.location.href);
      url.searchParams.set('design_brief', brief.run_id);
      url.searchParams.set('view', 'image');
      window.history.replaceState(window.history.state, '', url);
      setAppliedResearch(null);
      setResearchRunId(brief.run_id);
      setResearchBrief(brief);
      setResearchRetry(value => value + 1);
      setView('image');
      notify('简报已导入，请核对后应用设计方向');
    } catch (error) {
      notify(error instanceof Error ? error.message : '设计简报导入失败');
    } finally {
      setResearchImporting(false);
    }
  };

  const setReferences = useCallback((update: SetStateAction<string[]>) => {
    setStudio(current => {
      const key = current.viewingHistoricalImageDraft ? 'historicalImageReferences' : 'imageReferences';
      return { ...current, [key]: typeof update === 'function' ? update(current[key] ?? noReferences) : update };
    });
  }, []);

  useEffect(() => {
    if (!researchRunId) return;
    const controller = new AbortController();
    let current = true;
    setResearchLoading(true);
    setResearchError('');
    setResearchBrief(null);
    fetchResearchDesignBrief(researchRunId, controller.signal)
      .then(brief => { if (current) setResearchBrief(brief); })
      .catch(error => { if (current && !controller.signal.aborted) setResearchError(error instanceof Error ? error.message : '研究设计资料读取失败，请重试'); })
      .finally(() => { if (current) setResearchLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [researchRunId, researchRetry]);

  useEffect(() => {
    if (view !== 'image' && view !== 'video' && view !== 'jmcanvas') return;
    let active = true;
    fetch('/api/creator/settings', { credentials: 'same-origin' })
      .then(response => response.ok ? response.json() : null)
      .then(value => {
        if (!active || !value) return;
        setImageEditConfigured(Boolean(value.imageEditConfigured));
        setImageApiConfigured(Boolean(value.imageConfigured));
        setTextApiConfigured(Boolean(value.textConfigured));
        if (typeof value.imageModel === 'string') setImageModel(value.imageModel);
        if (typeof value.textModel === 'string') setTextModel(value.textModel);
      })
      .catch(() => {
        if (!active) return;
        setImageEditConfigured(false); setImageApiConfigured(false); setTextApiConfigured(false);
      });
    return () => { active = false; };
  }, [view]);

  const detachResearch = useCallback(() => {
    if (appliedResearch) notify('已解除研究设计方向，当前文物、产品、风格和补充描述保留');
    setAppliedResearch(null);
  }, [appliedResearch, notify]);

  const applyResearchDirection = useCallback(() => {
    if (!researchBrief?.image_prompt.trim() || imageSubmitting) return;
    const direction = researchBrief.direction;
    const prototypeId = studio.assets.some(asset => asset.type === 'image' && asset.id === direction.prototype_id)
      ? direction.prototype_id : selectedImagePrototypeId;
    const product = productDesignOptions.find(item => item.value === direction.product_value)?.value || imageProduct;
    const style = imageStyleOptions.find(item => item.value === direction.style_value)?.value || imageStyle;
    setImageProduct(product);
    setImageStyle(style);
    setStudio(current => ({
      ...current,
      culturalProduct: { ...defaultCulturalProduct(prototypeId), product, style },
    }));
    if (prototypeId) setReferences(current => [prototypeId, ...current.filter(id => id !== prototypeId)].slice(0, 8));
    setPrompt('');
    setAppliedResearch(researchBrief);
    setAdvancedImageToolsOpen(true);
    setResearchError('');
    setImageSubmitFeedback('');
    notify('已应用研究方向，生成前可查看完整设计要求并补充修改');
  }, [researchBrief, imageSubmitting, selectedImagePrototypeId, imageProduct, imageStyle, studio.assets, notify, setReferences]);

  useEffect(() => {
    let alive = true;
    loadStartupStudio().then(saved => {
      if (!alive) return;
      const restored = saved ?? initialState();
      const next = updateSampleAssets(restored);
      next.tasks = restoreImageSubmissions(next.tasks, readImageSubmissionJournal());
      next.culturalProduct = restoreCulturalProduct(next.culturalProduct, next.tasks, relicIds);
      if (!next.historicalImageDraft) next.viewingHistoricalImageDraft = false;
      if (next.tasks.some(task => task.id === next.restoredImageTaskId)) setAdvancedImageToolsOpen(true);
      const draft = next.viewingHistoricalImageDraft ? next.historicalImageDraft! : next.culturalProduct;
      setImageProduct(draft.product);
      setImageStyle(draft.style);
      setActiveSkill(readStoredAgentSkill() ?? 'storyboard');
      setStudio(next);
      setReady(true);
    }).catch(error => {
      if (!alive) return;
      setReady(true);
      notify(`本地项目库不可用：${error instanceof Error ? error.message : '未知错误'}`);
    });
    return () => { alive = false; };
  }, [notify]);

  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => {
      saveStudioState(studio).then(() => acknowledgeImageSubmissions(studio.tasks))
        .catch(error => notify(`自动保存失败：${error instanceof Error ? error.message : '本地空间可能已满'}`));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [studio, ready, notify]);

  const syncProviderTask = useCallback(async (localTaskId: string, snapshot: TaskSnapshot<MediaTaskResult>) => {
    const newAssets: Asset[] = [];
    if (snapshot.result?.media?.length) {
      const syncedAssetIds = new Set(tasksRef.current.find(task => task.id === localTaskId)?.assetIds);
      for (const [index, media] of snapshot.result.media.entries()) {
        // A receipt can expose completed pictures while another output awaits confirmation.
        const id = snapshot.taskId.startsWith('imglocal:') ? `asset-${localTaskId}-output-${index}` : uid('asset');
        if (syncedAssetIds.has(id)) continue;
        try {
          const response = await fetch(media.url);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const file = await response.blob();
          const src = await storeAssetFile(id, file);
          const dimensions = media.mediaType === 'image'
            ? await imageDimensions(src, 'image').catch(() => ({ width: media.width ?? 0, height: media.height ?? 0 }))
            : { width: media.width ?? 0, height: media.height ?? 0 };
          const baseName = media.fileName?.replace(/\.[a-z0-9]+$/i, '') || (media.mediaType === 'image' ? 'SRAI 文创图片' : 'SRAI 文创视频');
          newAssets.push({
            id, name: snapshot.result.media.length > 1 ? `${baseName} ${index + 1}` : baseName,
            type: media.mediaType, src, width: dimensions.width, height: dimensions.height,
            createdAt: new Date().toISOString(), favorite: false, tags: ['AI 生成', 'SRAI'],
          });
        } catch {
          notify('生成已完成，但媒体保存失败，请检查浏览器本地存储空间');
        }
      }
    }
    const status = localTaskStatus(snapshot.status);
    setConfirmedProviderWork(current => {
      const next = new Set(current);
      if (isConfirmedProviderWork(snapshot)) next.add(localTaskId);
      else next.delete(localTaskId);
      return next;
    });
    setStudio(current => ({
      ...current,
      assets: [...newAssets, ...current.assets.filter(asset => !newAssets.some(next => next.id === asset.id))],
      tasks: current.tasks.map(task => task.id === localTaskId ? {
        ...task, status, progress: snapshot.progress, providerTaskId: snapshot.taskId,
        assetIds: [...new Set([...task.assetIds, ...newAssets.map(asset => asset.id)])],
        error: snapshot.error, updatedAt: snapshot.updatedAt,
      } : task),
    }));
    if (snapshot.status === 'succeeded' && newAssets.length) notify(`${newAssets.length} 个生成结果已加入素材库`);
    if (snapshot.status === 'failed') notify(snapshot.error || snapshot.message || '生成任务失败');
  }, [notify]);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    const pollPendingTasks = () => {
      for (const task of tasksRef.current) {
        const shouldPollImage = shouldPollImageTask(task);
        const shouldPollVideo = task.request.mode === 'video'
          && Boolean(task.providerTaskId?.startsWith('vid:'))
          && ['queued', 'running'].includes(task.status);
        if (!shouldPollImage && !shouldPollVideo) continue;
        const providerTaskId = task.providerTaskId!;
        if (providerPollLock.current.has(providerTaskId)) continue;
        providerPollLock.current.add(providerTaskId);
        void creatorApi.getTaskStatus<MediaTaskResult>(providerTaskId)
          .then(snapshot => { if (active) return syncProviderTask(task.id, snapshot); })
          .catch(error => {
            if (!active) return;
            const message = error instanceof Error ? error.message : '生成任务状态读取失败';
            setStudio(current => ({ ...current, tasks: current.tasks.map(item => item.id === task.id ? { ...item, error: message, updatedAt: new Date().toISOString() } : item) }));
            notify(message);
          })
          .finally(() => providerPollLock.current.delete(task.providerTaskId!));
      }
    };
    pollPendingTasks();
    const timer = window.setInterval(pollPendingTasks, 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, [ready, creatorApi, notify, syncProviderTask]);

  const project = useMemo(() => studio.projects.find(item => item.id === studio.activeProjectId) ?? studio.projects[0], [studio]);
  const filteredAssets = useMemo(() => studio.assets.filter(asset => {
    const matchesType = assetFilter === 'all' || (assetFilter === 'favorites' ? asset.favorite : asset.type === assetFilter);
    return matchesType && asset.name.toLowerCase().includes(search.trim().toLowerCase());
  }), [studio.assets, assetFilter, search]);
  const realTasks = useMemo(() => studio.tasks.filter(task => !task.isSample), [studio.tasks]);
  const pendingCount = realTasks.filter(task => ['awaiting_api', 'queued', 'running'].includes(task.status)).length;
  const hasConfirmedProviderWork = realTasks.some(task => confirmedProviderWork.has(task.id)
    && (task.status === 'queued' || task.status === 'running'));
  const workActive = imageSubmitting || videoWorkflowWorking || promptAssistWorking || hasConfirmedProviderWork;
  const liquidState = resolveLiquidNavigationState(workActive, recentTaskResult);

  useEffect(() => {
    if (!ready) return;
    const next = new Map(realTasks.map(task => [task.id, task.status]));
    const result = getRecentTaskResultTransition(observedTaskStatuses.current, realTasks);
    observedTaskStatuses.current = next;
    if (!result) return;
    setRecentTaskResult(result);
    window.clearTimeout(navigationResultTimer.current);
    navigationResultTimer.current = window.setTimeout(() => setRecentTaskResult('idle'), 4000);
  }, [ready, realTasks]);
  const imagePrototype = sampleSpecs.find(sample => sample.id === selectedImagePrototypeId);
  const imageReferenceIds = useMemo(() => [...new Set([selectedImagePrototypeId, ...references].filter(Boolean))].slice(0, 8), [selectedImagePrototypeId, references]);
  const planImageAgentTurn = useCallback<ImageAgentPlanner>(async input => {
    const selectedProduct = productDesignOptions.find(option => option.value === imageProduct);
    const selectedStyle = imageStyleOptions.find(option => option.value === imageStyle);
    const reference = input.referenceName ? { name: input.referenceName, tags: input.referenceTags || [] } : undefined;
    const draft = await creatorApi.optimizePrompt({
      mode: 'image',
      prompt: continueImagePrompt(input.previousPrompt, input.message),
      context: [`映界图片 Agent 连续对话。执行动作：${input.action}。`,
        selectedProduct && `文创产品方向：${selectedProduct.label}。`, selectedStyle && `视觉风格：${selectedStyle.label}。`,
        input.conversation.map(turn => `${turn.role === 'user' ? '用户' : '助手'}：${turn.content}`).join('\n')].filter(Boolean).join(' ').slice(0, 400),
      references: reference ? [reference] : [],
      model: textModel,
    });
    return { prompt: draft.suggestedPrompt, note: `${textModel} · 已整理，可继续修改后再生成` };
  }, [imageProduct, imageStyle, creatorApi, textModel]);

  const openAgent = useCallback((skill: AgentSkillId, brief: string) => {
    setActiveSkill(skill);
    setAgentBrief(brief);
    setView('agent');
  }, []);

  const selectTool = useCallback((action: CreatorAction) => {
    const skill = toolSkill(action);
    if (skill) {
      const target = getAgentSkill(skill).view as View;
      setActiveSkill(skill);
      if (target === 'agent') setAgentBrief('');
      setView(target);
      return;
    }
    setView(action as View);
  }, []);

  const changeProject = useCallback((nextProject: CanvasProject) => {
    setStudio(current => ({ ...current, projects: current.projects.map(item => item.id === nextProject.id ? { ...nextProject, updatedAt: new Date().toISOString() } : item) }));
  }, []);

  const importFiles = useCallback(async (files: File[]): Promise<Asset[]> => {
    const valid = files.filter(file => file.type.startsWith('image/') || file.type.startsWith('video/'));
    if (!valid.length) { notify('请导入图片或视频文件'); return []; }
    setFileBusy(true);
    const added: Asset[] = [];
    try {
      for (const file of valid) {
        if (file.size > 100 * 1024 * 1024) { notify(`${file.name} 超过 100 MB，暂不导入`); continue; }
        const id = uid('asset');
        const type = file.type.startsWith('video/') ? 'video' : 'image';
        const src = await storeAssetFile(id, file);
        try {
          const size = await imageDimensions(src, type);
          added.push({ id, name: file.name.replace(/\.[^.]+$/, ''), type, src, width: size.width, height: size.height, createdAt: new Date().toISOString(), favorite: false, tags: ['本地导入'] });
        } catch (error) {
          await deleteAssetFile(id);
          throw error;
        }
      }
      if (added.length) {
        setStudio(current => ({ ...current, assets: [...added, ...current.assets] }));
        notify(`已导入 ${added.length} 个本地素材`);
      }
      return added;
    } catch (error) {
      notify(error instanceof Error ? error.message : '文件导入失败');
      return added;
    } finally { setFileBusy(false); }
  }, [notify]);

  const addCreatedAsset = useCallback((asset: Asset) => {
    setStudio(current => ({ ...current, assets: [asset, ...current.assets.filter(item => item.id !== asset.id)] }));
    notify('编辑结果已保存到素材库');
  }, [notify]);

  const addToCanvas = useCallback((asset: Asset) => {
    const target = studio.projects.find(item => item.id === studio.activeProjectId) ?? studio.projects[0];
    const sourceWidth = asset.width > 0 ? asset.width : 640;
    const sourceHeight = asset.height > 0 ? asset.height : 360;
    const scale = Math.min(560 / sourceWidth, 420 / sourceHeight, 1);
    const layer: CanvasLayer = { id: uid('layer'), assetId: asset.id, type: asset.type, name: asset.name, src: asset.src, x: 60 + target.layers.length * 24, y: 60 + target.layers.length * 24, width: Math.max(1, Math.round(sourceWidth * scale)), height: Math.max(1, Math.round(sourceHeight * scale)), rotation: 0, opacity: 1, locked: false, visible: true };
    changeProject({ ...target, layers: [...target.layers, layer] });
    setView('canvas');
    notify('已添加到画布');
  }, [studio, changeProject, notify]);

  const addTask = useCallback((request: GenerationRequest) => {
    const validationError = validateGenerationRequest(request);
    if (validationError) { notify(validationError); return; }
    setStudio(current => ({ ...current, tasks: [createAwaitingTask(request), ...current.tasks] }));
    setView('tasks');
    notify('任务已保存，等待接入生成 API');
  }, [notify]);

  const saveWorkflowTask = useCallback(async (request: GenerationRequest, snapshot?: TaskSnapshot<MediaTaskResult>) => {
    const validationError = validateGenerationRequest(request);
    if (validationError) { notify(validationError); return; }
    const localTask = createAwaitingTask(request);
    localTask.status = snapshot ? localTaskStatus(snapshot.status) : 'awaiting_api';
    localTask.progress = snapshot?.progress ?? 0;
    localTask.providerTaskId = snapshot?.source === 'gateway' ? snapshot.taskId : undefined;
    localTask.error = snapshot?.error;
    setStudio(current => ({ ...current, tasks: [localTask, ...current.tasks.filter(task => task.id !== localTask.id)] }));
    if (snapshot?.source === 'gateway') await syncProviderTask(localTask.id, snapshot);
    if (!request.workflowShotId) {
      notify(snapshot?.source === 'gateway'
        ? request.mode === 'image' ? '图片任务已提交，可在任务记录查看进度' : '图生视频已提交，可在任务记录查看进度'
        : request.mode === 'image' ? '图片任务已保存' : '图生视频任务已保存');
    }
  }, [notify, syncProviderTask]);

  const submitPrompt = useCallback(async (promptOverride = prompt, options: { referenceIds?: string[]; plainPrompt?: boolean } = {}) => {
    if (view === 'image' && (imageSubmitting || imageSubmissionLock.current)) return;
    const selectedProduct = productDesignOptions.find(option => option.value === imageProduct) ?? productDesignOptions[0];
    const selectedStyle = imageStyleOptions.find(option => option.value === imageStyle) ?? imageStyleOptions[0];
    const imagePrompt = options.plainPrompt
      ? promptOverride.trim()
      : view === 'image' && appliedResearch
      ? composeResearchImagePrompt(appliedResearch, promptOverride)
      : view === 'image' && imagePrototype
      ? buildImageDesignPrompt(promptOverride, {
        artifactName: imagePrototype.name,
        artifactDescription: imagePrototype.description || `${imagePrototype.date}的${imagePrototype.material}文物`,
        artifactMaterial: imagePrototype.material,
        product: selectedProduct,
        style: selectedStyle,
      })
      : promptOverride.trim();
    const request: GenerationRequest = {
      id: uid('task'), mode: view === 'image' ? 'image' : 'video', prompt: imagePrompt,
      model: view === 'image' ? imageModel || 'SRAI 图片模型' : '待接入视频模型', ratio, duration: view === 'image' ? 0 : duration, quality, count,
      referenceIds: view === 'image' ? options.referenceIds ?? imageReferenceIds : videoReferences, createdAt: new Date().toISOString(),
      imageDesign: view === 'image' && imagePrototype && !options.plainPrompt ? { prototypeId: selectedImagePrototypeId, product: imageProduct, style: imageStyle, direction: promptOverride.trim() } : undefined,
      researchBinding: view === 'image' && appliedResearch ? researchBinding(appliedResearch) : undefined,
    };
    if (view !== 'image') { addTask(request); return; }
    const validationError = validateGenerationRequest(request);
    if (validationError) { setImageSubmitFeedback(validationError); notify(validationError); return; }
    const pending = matchingPendingImage(tasksRef.current, request);
    if (pending) { const message = '相同图片请求仍在处理或受理待确认，请先查看原任务，未重复提交。'; setImageSubmitFeedback(message); notify(message); return; }
    imageSubmissionLock.current = true;
    request.requestId = newImageRequestId();
    let savedRequest = false;
    setImageSubmitFeedback('');
    setImageSubmitting(true);
    try {
      const referenceImages = await Promise.all(request.referenceIds.map(async id => {
        const asset = studio.assets.find(item => item.id === id && item.type === 'image');
        if (!asset) throw new Error('有参考图片已从素材库移除，请重新选择');
        const response = await fetch(asset.src);
        if (!response.ok) throw new Error(`无法读取参考图片：${asset.name}`);
        return { assetId: asset.id, file: await response.blob(), fileName: `${asset.name}.png` };
      }));
      const pendingTask = imageTaskWithSnapshot(request, pendingImageSnapshot(request));
      // The synchronous journal closes the debounce window before IndexedDB autosave.
      rememberImageSubmission(pendingTask);
      savedRequest = true;
      tasksRef.current = [pendingTask, ...tasksRef.current];
      setStudio(current => ({ ...current, tasks: [pendingTask, ...current.tasks.filter(task => task.id !== request.id)] }));
      const snapshot = await creatorApi.generateImage({
        requestId: request.requestId,
        prompt: request.prompt, referenceImages, aspectRatio: request.ratio,
        quality: request.quality === '标准' ? 'standard' : request.quality === '高清' ? 'high' : 'ultra',
        count: request.count, model: imageModel || undefined,
      });
      const localTask = imageTaskWithSnapshot(request, snapshot);
      try { rememberImageSubmission(localTask); } catch { /* The initial request identity is already durable. */ }
      setStudio(current => ({ ...current, tasks: [localTask, ...current.tasks.filter(task => task.id !== request.id)] }));
      setView('tasks');
      if (snapshot.source === 'gateway') void syncProviderTask(localTask.id, snapshot);
      notify(snapshot.message || 'SRAI 图片任务已提交');
    } catch (error) {
      if (savedRequest) {
        const failedSnapshot = imageSubmissionFailure(request, error);
        const preserved = imageTaskWithSnapshot(request, failedSnapshot);
        try { rememberImageSubmission(preserved); } catch { /* The original identity remains in the journal. */ }
        setStudio(current => ({ ...current, tasks: [preserved, ...current.tasks.filter(task => task.id !== request.id)] }));
      }
      const message = error instanceof Error ? error.message : '图片生成任务提交失败';
      const feedback = message.includes('当前图片模型不支持参考图')
        ? `${imageModel || '当前图片模型'} 不支持已选择的参考图。移除参考图后可继续提交，或切换到支持参考图的模型。`
        : message;
      setImageSubmitFeedback(feedback);
      notify(feedback);
    } finally {
      imageSubmissionLock.current = false;
      setImageSubmitting(false);
    }
  }, [view, prompt, ratio, duration, quality, count, videoReferences, imageReferenceIds, imagePrototype, imageProduct, imageStyle, addTask, notify, studio.assets, creatorApi, syncProviderTask, imageModel, imageSubmitting, appliedResearch, selectedImagePrototypeId]);

  const runImageAgent = useCallback(async (input: { action: ImageAgentAction; prompt: string; sourceAsset?: Asset; sourceImage?: ImageFileInput; extraReferences?: ImageFileInput[]; mask?: Blob; outputWidth?: number; outputHeight?: number; ratio: string; quality: string; count: number; culturalProduct?: GenerationRequest['culturalProduct']; model?: string }) => {
    if (imageAgentRunLock.current) throw new Error('上一个图片任务正在提交，请等待任务状态更新后再试');
    imageAgentRunLock.current = true;
    try {
    const source = input.sourceAsset;
    const editing = input.action !== 'generate';
    if (editing && (!source || !input.sourceImage)) throw new Error('编辑任务缺少底图');
    const width = Math.max(1, input.outputWidth || source?.width || 1024);
    const height = Math.max(1, input.outputHeight || source?.height || 1024);
    const request: GenerationRequest = {
      id: uid('task'), mode: input.action === 'inpaint' || input.action === 'outpaint' ? input.action : 'image',
      prompt: input.prompt, model: editing ? '兼容 Images Edits 的图片编辑模型' : input.model || imageModel || 'SRAI 图片模型',
      ratio: editing ? `${width}:${height}` : input.ratio, duration: 0,
      quality: input.quality, count: editing ? 1 : input.count,
      referenceIds: [...(source ? [source.id] : []), ...(input.extraReferences ?? []).flatMap(reference => reference.assetId ? [reference.assetId] : [])], createdAt: new Date().toISOString(),
      culturalProduct: input.culturalProduct,
      edit: editing && source ? { mode: input.action as 'edit' | 'inpaint' | 'outpaint', sourceAssetId: source.id, source: source.src, prompt: input.prompt, outputWidth: width, outputHeight: height } : undefined,
    };
    const validationError = validateGenerationRequest(request);
    if (validationError) throw new Error(validationError);

    if (editing && !imageEditConfigured) throw new Error('先到接口设置中连接图片编辑 API，再执行修图、局部重绘或扩图');
    if (!editing && !imageApiConfigured) throw new Error('先到接口设置中连接图片生成 API，再确认生成');

    if (!editing) {
      const pending = matchingPendingImage(tasksRef.current, request);
      if (pending) throw new Error('原图片任务仍在处理中或受理待确认，请先查看任务记录。');
      request.requestId = newImageRequestId();
      const pendingTask = imageTaskWithSnapshot(request, pendingImageSnapshot(request));
      rememberImageSubmission(pendingTask);
      tasksRef.current = [pendingTask, ...tasksRef.current.filter(task => task.id !== request.id)];
      setStudio(current => ({ ...current, tasks: [pendingTask, ...current.tasks.filter(task => task.id !== request.id)] }));
      let submissionStarted = false;
      try {
        const referenceImages = [...(source && input.sourceImage ? [input.sourceImage] : []), ...(input.extraReferences ?? [])];
        submissionStarted = true;
        const snapshot = await creatorApi.generateImage({
          requestId: request.requestId, prompt: request.prompt, referenceImages,
          aspectRatio: request.ratio, quality: input.quality === '标准' ? 'standard' : input.quality === '高清' ? 'high' : 'ultra',
          count: request.count, model: input.model || imageModel || undefined,
        });
        const task = imageTaskWithSnapshot(request, snapshot);
        rememberImageSubmission(task);
        tasksRef.current = [task, ...tasksRef.current.filter(item => item.id !== task.id)];
        setStudio(current => ({ ...current, tasks: [task, ...current.tasks.filter(item => item.id !== task.id)] }));
        if (snapshot.source === 'gateway') void syncProviderTask(task.id, snapshot);
        notify(snapshot.message || '图片任务已提交');
      } catch (error) {
        const failed = imageTaskWithSnapshot(request, imageSubmissionFailure(request, error, submissionStarted));
        rememberImageSubmission(failed);
        tasksRef.current = [failed, ...tasksRef.current.filter(item => item.id !== failed.id)];
        setStudio(current => ({ ...current, tasks: [failed, ...current.tasks.filter(item => item.id !== failed.id)] }));
        throw error;
      }
      return;
    }

    request.requestId = newImageRequestId();
    const validation = validateGenerationRequest(request);
    if (validation) throw new Error(validation);
    const pendingTask = imageTaskWithSnapshot(request, pendingImageSnapshot(request));
    rememberImageSubmission(pendingTask);
    tasksRef.current = [pendingTask, ...tasksRef.current.filter(task => task.id !== request.id)];
    setStudio(current => ({ ...current, tasks: [pendingTask, ...current.tasks.filter(task => task.id !== request.id)] }));
    let submissionStarted = false;
    try {
      submissionStarted = true;
      const snapshot = await creatorApi.editImage({
        requestId: request.requestId, operation: input.action as 'edit' | 'inpaint' | 'outpaint',
        sourceImage: input.sourceImage!, mask: input.mask, prompt: input.prompt,
        outputWidth: width, outputHeight: height,
      });
      const task = imageTaskWithSnapshot(request, snapshot);
      rememberImageSubmission(task);
      tasksRef.current = [task, ...tasksRef.current.filter(item => item.id !== task.id)];
      setStudio(current => ({ ...current, tasks: [task, ...current.tasks.filter(item => item.id !== task.id)] }));
      if (snapshot.source === 'gateway') void syncProviderTask(task.id, snapshot);
      notify(snapshot.message || '图片编辑任务已提交，Agent 对话保留在当前页面');
    } catch (error) {
      const failed = imageTaskWithSnapshot(request, imageSubmissionFailure(request, error, submissionStarted));
      rememberImageSubmission(failed);
      tasksRef.current = [failed, ...tasksRef.current.filter(item => item.id !== failed.id)];
      setStudio(current => ({ ...current, tasks: [failed, ...current.tasks.filter(item => item.id !== failed.id)] }));
      throw error;
    }
    } finally {
      imageAgentRunLock.current = false;
    }
  }, [imageApiConfigured, imageEditConfigured, imageModel, creatorApi, syncProviderTask, notify, studio.assets]);

  const productRelicId = productDraft?.relicId || '';
  const productRelic = sampleSpecs.find(spec => spec.id === productRelicId);
  const relicAsset = studio.assets.find(asset => asset.id === productRelicId);
  const productLabel = productDesignOptions.find(option => option.value === productDraft?.product)?.label ?? '';
  const styleLabel = imageStyleOptions.find(option => option.value === productDraft?.style)?.label ?? '';
  const crochetArchive = productDraft?.fromCrochetHistory && productDraft.relicId === LEGACY_DEFAULT_IMAGE_RELIC
    ? productDraft.crochetHistoryId === 'live' ? crochetLiveCreation : crochetDesignSample
    : undefined;
  const archivedCandidates = (crochetArchive?.candidates ?? []).flatMap(candidate => candidate.url
    ? [{ id: `history-crochet-${candidate.id}`, name: candidate.title, src: candidate.url, prompt: candidate.prompt }]
    : []);

  const productRun = (stage: Exclude<CulturalProductStage, 'detail'>, turnaroundIds?: readonly string[]): CulturalProductRun => {
    const empty: CulturalProductRun = { status: 'idle', images: [] };
    if (!productDraft || !productRelic) return empty;
    const [latest] = culturalProductTasks(studio.tasks, productDraft, stage, turnaroundIds);
    const images = latest ? culturalProductImages([latest], studio.assets) : [];
    const artwork = stage === 'lineart' ? crochetArchive?.lineArt : undefined;
    const archiveMatches = !latest && artwork?.url && productDraft.selectedId === `history-crochet-${artwork.sourceCandidateId}`
      && (productDraft.feedback?.trim() ?? '') === (crochetArchive?.factoryFeedback?.trim() ?? '');
    const archived = stage === 'ideation' && !latest ? archivedCandidates : archiveMatches && artwork?.url
      ? [{ id: `history-crochet-${artwork.id}`, name: artwork.title, src: artwork.url, prompt: artwork.prompt }] : [];
    const results = [...images, ...archived];
    const basePrompt = culturalProductPrompt(stage, productDraft, productRelic);
    const error = productFailure?.projectId === productDraft.id && productFailure.stage === stage ? productFailure.message : undefined;
    if (productPreparation?.projectId === productDraft.id && productPreparation.stage === stage) {
      return { status: 'running', images: stage === 'ideation' ? [] : results, prompt: basePrompt };
    }
    if (error && (!latest || !['queued', 'running', 'awaiting_api'].includes(latest.status))) {
      return { status: 'failed', images: results, prompt: latest?.request.prompt ?? basePrompt, error };
    }
    if (!latest) return { status: results.length ? 'succeeded' : 'idle', images: results, prompt: archived[0]?.prompt ?? basePrompt };
    const status = latest.status === 'cancelled' || (latest.status === 'succeeded' && !images.length) ? 'failed' : latest.status;
    return { status, images: results, prompt: latest.request.prompt, progress: latest.progress,
      error: latest.error || (status === 'failed' && latest.status === 'succeeded' ? '生成已完成，图片未保存成功。可在任务记录中核对。' : undefined) };
  };
  const ideationRun = productRun('ideation');
  const selectedCandidate = ideationRun.images.find(asset => asset.id === productDraft?.selectedId);
  const turnaroundRun = productRun('turnaround');
  const turnaroundImage = turnaroundRun.images[0];
  const turnaroundIds = turnaroundImage ? [turnaroundImage.id] : [];
  const productRuns = { ideation: ideationRun, turnaround: turnaroundRun, lineart: productRun('lineart', turnaroundIds) };
  const refinedProductFile = productRuns.lineart.images.some(asset => asset.id === productDraft?.refinedFromId)
    ? studio.assets.find(asset => asset.id === productDraft?.refinedId) : undefined;
  const productionArtwork = refinedProductFile ?? productRuns.lineart.images[0];
  const approvedLineArt = productionArtwork?.id === productDraft?.approvedLineArtId ? productionArtwork : undefined;

  const updateProductDraft = (update: (draft: CulturalProductDraft) => CulturalProductDraft) => {
    if (!productDraft) return;
    setStudio(current => {
      const key = current.viewingHistoricalImageDraft ? 'historicalImageDraft' : 'culturalProduct';
      const draft = current[key];
      return draft?.id === productDraft.id ? { ...current, [key]: update(draft) } : current;
    });
  };

  const changeProductDirection = (patch: Partial<Pick<CulturalProductDraft, 'direction' | 'relicId' | 'relicSelected' | 'product' | 'style'>>) => {
    updateProductDraft(draft => {
      if (Object.entries(patch).every(([name, value]) => draft[name as keyof CulturalProductDraft] === value)) return draft;
      if ((!draft.fromCrochetHistory || patch.relicId && patch.relicId !== draft.relicId)
        && tasksRef.current.some(task => task.request.culturalProduct?.projectId === draft.id)) {
        return { ...defaultCulturalProduct(patch.relicId ?? draft.relicId), product: draft.product, style: draft.style, direction: draft.direction, ...patch };
      }
      return { ...draft, ...patch, fromCrochetHistory: patch.relicId !== undefined && patch.relicId !== draft.relicId ? false : draft.fromCrochetHistory };
    });
  };

  const openHistoricalImageDraft = (draft: CulturalProductDraft, stage?: CulturalProductStage, referenceIds: string[] = []) => {
    setAppliedResearch(null);
    setRestoredProductStage(stage);
    setAdvancedImageToolsOpen(false);
    setStudio(current => ({ ...current, restoredImageTaskId: undefined, historicalImageDraft: draft, viewingHistoricalImageDraft: true, historicalImageReferences: referenceIds.slice(0, 8) }));
    setImageProduct(draft.product);
    setImageStyle(draft.style);
    setView('image');
    requestAnimationFrame(() => document.getElementById('cultural-product-workspace')?.scrollIntoView({ block: 'start' }));
  };

  const continueCrochetCreation = (historyId?: CulturalProductDraft['crochetHistoryId']) => {
    if (!ready) return;
    const saved = studio.historicalImageDraft;
    if (saved?.fromCrochetHistory && saved.crochetHistoryId === historyId) {
      openHistoricalImageDraft(saved, undefined, studio.historicalImageReferences);
      return;
    }
    const archive = historyId === 'live' ? crochetLiveCreation : crochetDesignSample;
    const candidate = archive.candidates.find(image => image.id === archive.selectedId);
    openHistoricalImageDraft({ ...defaultCulturalProduct(LEGACY_DEFAULT_IMAGE_RELIC),
      fromCrochetHistory: true, crochetHistoryId: historyId, product: 'yarn-keychain', style: historyId === 'live' ? '' : 'guochao',
      direction: archive.initialBrief ?? `${archive.direction.style}${archive.direction.product}。保留${archive.direction.features}。`,
      selectedId: candidate?.url ? `history-crochet-${candidate.id}` : undefined,
      feedback: archive.factoryFeedback,
      approvedLineArtId: archive.reviewConfirmed && archive.lineArt?.url ? `history-crochet-${archive.lineArt.id}` : undefined,
      shopNotes: archive.productionNotes?.join('\n'),
      prompts: { ideation: candidate?.prompt, lineart: archive.lineArt?.prompt, detail: archive.detail?.prompt },
    }, 'ideation');
  };

  const returnToCurrentImageDraft = () => {
    setRestoredProductStage(undefined);
    setAdvancedImageToolsOpen(false);
    setImageProduct(studio.culturalProduct?.product ?? '');
    setImageStyle(studio.culturalProduct?.style ?? '');
    setStudio(current => ({ ...current, viewingHistoricalImageDraft: false, restoredImageTaskId: undefined }));
  };

  const generateCulturalProduct = async (stage: Exclude<CulturalProductStage, 'detail'>, override?: string) => {
    if (!ready || !productDraft || productActionLock.current) return;
    const { direction } = productDraft;
    const prototype = productRelic;
    if (!prototype) return;
    const currentDraft = stage === 'ideation'
      ? { ...productDraft, direction, product: productDraft.product || productFromDirection(direction) || '', relicId: prototype.id, relicSelected: true, selectedId: undefined, approvedLineArtId: undefined, refinedId: undefined, refinedFromId: undefined }
      : productDraft;
    const chosen = stage === 'ideation' ? undefined : selectedCandidate;
    const asImageAsset = (image: CulturalProductRun['images'][number] | undefined): Asset | undefined =>
      image && (studio.assets.find(asset => asset.id === image.id)
        ?? { ...image, type: 'image', width: 1024, height: 1024, createdAt: '', favorite: false, tags: image.tags ?? ['合成示例'] });
    const source = stage === 'ideation' ? studio.assets.find(asset => asset.id === prototype.id)
      : asImageAsset(stage === 'lineart' ? turnaroundImage : chosen);
    if (!source) return;
    const stageTasks = culturalProductTasks(tasksRef.current, productDraft, stage, turnaroundIds);
    if (stageTasks.some(task => ['queued', 'running', 'awaiting_api'].includes(task.status))) return;
    if (!imageApiConfigured) {
      setProductFailure({ projectId: productDraft.id, stage, message: '请在「接口设置」连接图片生成服务后再试。' });
      return;
    }
    productActionLock.current = true;
    if (stage === 'ideation') updateProductDraft(() => currentDraft);
    setProductPreparation({ projectId: productDraft.id, stage });
    setProductFailure(null);
    try {
      const baseline = culturalProductPrompt(stage, currentDraft, prototype);
      const previous = stage === 'ideation' ? stageTasks[0]?.request : undefined;
      const ratio = previous?.ratio ?? (stage === 'lineart' ? '16:9' : stage === 'turnaround' ? '4:3' : '1:1');
      const quality = previous?.quality ?? '标准';
      const count = stage === 'ideation' ? 3 : 1;
      const culturalProduct: NonNullable<GenerationRequest['culturalProduct']> = {
        projectId: currentDraft.id, stage, draft: currentDraft,
        feedback: stage === 'lineart' ? currentDraft.feedback?.trim() : undefined,
        turnaroundId: stage === 'lineart' ? turnaroundImage?.id : undefined,
      };
      const otherSources = stage === 'lineart' ? [asImageAsset(chosen)]
        : previous?.referenceIds.map(id => studio.assets.find(asset => asset.id === id)) ?? [];
      const references = otherSources.filter((asset): asset is Asset => Boolean(asset && asset.id !== source.id));
      let actual = override?.trim() || baseline;
      if (!culturalProductTasks(studio.tasks, productDraft, 'ideation').length && stage === 'ideation') {
        await saveStudioState(studio);
      }
      const toReferenceFile = async (asset: Asset): Promise<ImageFileInput> => {
        const response = await fetch(asset.src);
        if (!response.ok) throw new Error('读取参考图失败，请重新选择图片。');
        let file = await response.blob();
        const mime = await rasterMime(file);
        if (mime && file.type !== mime) file = file.slice(0, file.size, mime);
        const suffix = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/webp' ? 'webp' : 'png';
        return { assetId: asset.id, file, fileName: `reference.${suffix}` };
      };
      const [sourceImage, extraReferences] = await Promise.all([toReferenceFile(source), Promise.all(references.slice(0, 7).map(toReferenceFile))]);
      if (!override?.trim() && textApiConfigured && textModel) {
        try {
          const proposal = await creatorApi.optimizePrompt({
            mode: 'image', model: textModel, prompt: baseline,
            context: '整理当前文创工作阶段的单条中文生图指令。保留用户要求、参考图约束、制作工艺、应展示的视角及禁止项。仅依据提供的信息，禁止虚构规格、价格和厂家确认。',
            references: [{ name: source.name, tags: [prototype.material, prototype.culture].filter(Boolean) }],
          });
          const suggestion = proposal.suggestedPrompt.trim();
          if (suggestion && suggestion !== baseline && suggestion.length + baseline.length <= 3980) actual = `${baseline}\n\n画面补充：${suggestion}`;
        } catch {
          // The structured prompt still supports submission when the text service is unavailable.
        }
      }
      await runImageAgent({ action: 'generate', prompt: actual, sourceAsset: source, sourceImage, extraReferences,
        ratio, quality, count, culturalProduct });
    } catch (error) {
      setProductFailure({ projectId: productDraft.id, stage, message: error instanceof Error ? error.message : '图片任务提交失败。' });
    } finally {
      productActionLock.current = false;
      setProductPreparation(null);
    }
  };

  const importRefinedProduct = async (file: File) => {
    const lineArtId = productRuns.lineart.images[0]?.id;
    if (!productDraft || !productDraft.selectedId || !lineArtId) return;
    await validateRefinedFile(file);
    const id = uid('asset');
    const src = await storeAssetFile(id, file);
    const dimensions = await imageDimensions(src, 'image').catch(() => ({ width: 0, height: 0 }));
    const asset: Asset = { id, name: file.name, src, type: 'image', ...dimensions,
      createdAt: new Date().toISOString(), favorite: false, tags: ['人工精修稿'] };
    setStudio(current => ({ ...current, assets: [asset, ...current.assets] }));
    updateProductDraft(draft => draft.selectedId === productDraft.selectedId
      ? { ...draft, refinedId: id, refinedFromId: lineArtId, approvedLineArtId: undefined } : draft);
  };

  const submitEdit = useCallback((intent: EditIntent) => {
    const request: GenerationRequest = {
      id: uid('task'), mode: intent.mode === 'edit' ? 'image' : intent.mode, prompt: intent.prompt, model: '待接入模型', ratio: `${intent.outputWidth}:${intent.outputHeight}`,
      duration: 0, quality: '标准', count: 1, referenceIds: [intent.sourceAssetId], createdAt: new Date().toISOString(), edit: intent,
    };
    addTask(request);
  }, [addTask]);

  const toggleFor = (setter: (update: SetStateAction<string[]>) => void, id: string) => setter(current =>
    current.includes(id) ? current.filter(item => item !== id) : current.length >= 8 ? current : [...current, id]);
  const toggleReference = (id: string) => toggleFor(setReferences, id);
  const toggleVideoReference = (id: string) => toggleFor(setVideoReferences, id);

  const addReferenceAsset = useCallback((asset: Asset) => {
    const currentReferences = view === 'video' ? videoReferences : references;
    const updateReferences = view === 'video' ? setVideoReferences : setReferences;
    if (!currentReferences.includes(asset.id) && currentReferences.length >= 8) {
      notify('最多添加 8 张参考图片');
      return;
    }
    setStudio(current => current.assets.some(item => item.id === asset.id)
      ? { ...current, assets: current.assets.map(item => item.id === asset.id ? { ...item, ...asset } : item) }
      : { ...current, assets: [asset, ...current.assets] });
    updateReferences(current => current.includes(asset.id) ? current : [...current, asset.id]);
    notify(`已加入参考：${asset.name}`);
  }, [view, references, videoReferences, setReferences, notify]);

  const selectImagePrototype = (id: string) => {
    detachResearch();
    changeProductDirection({ relicId: id, relicSelected: true });
    requestAnimationFrame(() => document.getElementById('cultural-product-workspace')?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'center',
    }));
  };

  const openProjectDialog = (id?: string) => {
    setDialogValue(id ? studio.projects.find(item => item.id === id)?.name ?? '' : '我的画布');
    setDialog({ kind: 'project', id });
  };

  const confirmDialog = () => {
    if (!dialog) return;
    if (dialog.kind === 'project') {
      const name = dialogValue.trim() || '未命名画布';
      if (dialog.id) setStudio(current => ({ ...current, projects: current.projects.map(item => item.id === dialog.id ? { ...item, name, updatedAt: new Date().toISOString() } : item) }));
      else {
        const created: CanvasProject = { id: uid('project'), name, layers: [], viewport: { x: 0, y: 0, zoom: 1 }, updatedAt: new Date().toISOString() };
        setStudio(current => ({ ...current, projects: [created, ...current.projects], activeProjectId: created.id }));
        setView('canvas');
      }
    } else if (dialog.kind === 'asset' && dialog.id) {
      setStudio(current => ({ ...current, assets: current.assets.map(item => item.id === dialog.id ? { ...item, name: dialogValue.trim() || item.name } : item) }));
    }
    setDialog(null);
  };

  const duplicateProject = (source: CanvasProject) => {
    const clone: CanvasProject = { ...source, id: uid('project'), name: `${source.name} 副本`, layers: source.layers.map(layer => ({ ...layer, id: uid('layer') })), viewport: { ...source.viewport }, updatedAt: new Date().toISOString() };
    setStudio(current => ({ ...current, projects: [clone, ...current.projects], activeProjectId: clone.id }));
    setView('canvas');
    notify('已复制画布项目');
  };

  const removeAsset = async (asset: Asset) => {
    const usedByPendingTask = studio.tasks.some(task => ['awaiting_api', 'queued', 'running'].includes(task.status)
      && (task.request.referenceIds.includes(asset.id) || task.request.edit?.sourceAssetId === asset.id));
    if (usedByPendingTask) {
      notify('该素材仍被待处理任务引用，请保留到任务完成后再删除');
      return;
    }
    setStudio(current => ({
      ...current,
      assets: current.assets.filter(item => item.id !== asset.id),
      projects: current.projects.map(item => ({ ...item, layers: item.layers.filter(layer => layer.assetId !== asset.id) })),
      tasks: current.tasks.map(task => ({ ...task, request: { ...task.request, referenceIds: task.request.referenceIds.filter(id => id !== asset.id) } })),
    }));
    if (!asset.id.startsWith('sample-')) await deleteAssetFile(asset.id).catch(() => undefined);
    notify('素材已删除');
  };

  const exportWorkspace = async () => {
    try {
      const portable = await portableState(studio);
      downloadText('yingjie-studio-project.json', JSON.stringify(portable, null, 2));
      notify('工作区 JSON 已导出');
    } catch (error) { notify(error instanceof Error ? error.message : '导出失败'); }
  };

  const importWorkspace = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 200 * 1024 * 1024) throw new Error('项目文件超过 200 MB，无法导入');
      const parsed: unknown = JSON.parse(await file.text());
      const restored = await importStudioSnapshot(parsed);
      await saveStudioState(restored);
      setStudio(restored);
      const draft = restored.viewingHistoricalImageDraft ? restored.historicalImageDraft : restored.culturalProduct;
      setImageProduct(draft?.product ?? '');
      setImageStyle(draft?.style ?? '');
      setActiveSkill(readStoredAgentSkill() ?? 'storyboard');
      setView('canvas');
      notify('项目已导入');
    } catch (error) { notify(error instanceof Error ? error.message : '项目导入失败'); }
    finally { if (importRef.current) importRef.current.value = ''; }
  };

  const downloadAsset = (asset: Asset) => {
    const anchor = document.createElement('a');
    anchor.href = asset.src;
    anchor.download = `${asset.name}.${asset.type === 'video' ? 'mp4' : 'jpg'}`;
    anchor.click();
  };

  const copyTaskJson = async (task: GenerationTask) => {
    try { await navigator.clipboard.writeText(JSON.stringify(task.request, null, 2)); notify('请求参数已复制'); }
    catch { downloadText(`${task.id}-request.json`, JSON.stringify(task.request, null, 2)); }
  };

  const reuseTask = (task: GenerationTask) => {
    setAppliedResearch(null);
    const { request } = task;
    const image = request.mode !== 'video' && !request.workflowShotId;
    if (!image) {
      setVideoRestoreTask({ ...task });
      setView('video');
      return;
    }
    const link = request.culturalProduct;
    if (link) {
      const existing = [studio.culturalProduct, studio.historicalImageDraft].find(draft => draft?.id === link.projectId);
      const earlier = studio.tasks.find(item => item.request.culturalProduct?.projectId === link.projectId && item.request.culturalProduct.stage === 'ideation');
      const relicId = link.draft?.relicId || existing?.relicId || earlier?.request.referenceIds.find(id => relicIds.has(id)) || request.referenceIds.find(id => relicIds.has(id));
      if (relicId) {
        const draft = link.draft ?? existing ?? { ...defaultCulturalProduct(relicId), id: link.projectId,
          selectedId: link.stage === 'ideation' ? undefined : request.referenceIds[0], feedback: link.feedback, approvedLineArtId: link.lineArtId };
        const stage = culturalProductTaskStage(link);
        openHistoricalImageDraft({ ...draft, prompts: { ...draft.prompts, [stage]: request.prompt.slice(0, 4000) } }, stage);
        return;
      }
    }
    setView(image ? 'image' : 'video');
    setAdvancedImageToolsOpen(image);
    setStudio(current => ({ ...current, viewingHistoricalImageDraft: false, restoredImageTaskId: task.id, restoredImageModel: task.request.model }));
    requestAnimationFrame(() => document.querySelector('.image-advanced-tools')?.scrollIntoView({ block: 'start' }));
  };

  const nav: { group?: string; id: View; label: string; icon: string; count?: number }[] = [
    { group: '工作台', id: 'explore', label: '探索', icon: 'sparkles' },
    { id: 'image', label: '图片生成', icon: 'image' },
    { id: 'video', label: '视频生成', icon: 'video' },
    { id: 'tools', label: 'AI 工具', icon: 'grid' },
    { id: 'canvas', label: '智能画布', icon: 'canvas' },
    { id: 'jmcanvas', label: '无限画布', icon: 'fullscreen' },
    { group: '资产', id: 'subjects', label: '资产和主体', icon: 'layers' },
    { id: 'assets', label: '素材库', icon: 'folder' },
    { group: 'Agent', id: 'agent', label: '创作 Agent', icon: 'sparkles' },
    { group: '管理', id: 'tasks', label: '任务记录', icon: 'clock', count: pendingCount },
    { id: 'settings', label: '接口设置', icon: 'settings' },
  ];

  const canvasProps = {
    api: creatorApi, imageModel, imageConfigured: imageApiConfigured, assets: studio.assets, tasks: studio.tasks,
    onRecordTask: saveWorkflowTask, onImportFiles: importFiles, onNotify: notify, onExit: () => setView('video'),
  };
  const imageAdvancedTools = view === 'image' && ready && <details className="image-advanced-tools" open={advancedImageToolsOpen} onToggle={event => setAdvancedImageToolsOpen(event.currentTarget.open)}>
          <summary>自由生图、修图与模型设置</summary>
          <div className="image-agent-model-strip"><CreatorModelSelector kind="image" value={imageRestoreTask ? restoredImageModel : imageModel} onChange={imageRestoreTask ? setRestoredImageModel : setImageModel} localSelection={Boolean(imageRestoreTask)} onNotify={notify} /><CreatorModelSelector kind="text" value={textModel} onChange={setTextModel} onNotify={notify} /></div>
          <ImageAgentComposer
            key={imageRestoreTask?.id ?? productDraft?.id}
            assets={studio.assets}
            initialSourceId={selectedImagePrototypeId}
            draftId={productDraft?.id}
            resetSignal={imageDraftResetVersion}
            legacyDefaultSourceId={LEGACY_DEFAULT_IMAGE_RELIC}
            restoreTask={imageRestoreTask}
            textModel={textModel}
            api={creatorApi}
            planner={textApiConfigured && textModel ? planImageAgentTurn : undefined}
            imageApiConfigured={imageApiConfigured}
            textApiConfigured={textApiConfigured}
            editApiConfigured={imageEditConfigured}
            working={imageSubmitting || Boolean(productPreparation)}
            onPromptChange={setPrompt}
            onImportFiles={importFiles}
            onOpenSettings={() => setView('settings')}
            onRun={input => runImageAgent({ ...input, model: imageRestoreTask && restoredImageModel ? restoredImageModel : undefined })}
            onWorkingChange={setPromptAssistWorking}
            onNotify={notify}
          />
          <div className="generation-panel">
            <div className="image-design-options" id="image-design-options">
              {imagePrototype && <div className="image-prototype-summary">
                  <img src={relicAsset?.src ?? `/samples/${imagePrototype.file}`} width={44} height={44} alt={imagePrototype.name} />
                  <div><span>当前文物原型</span><strong>{imagePrototype.name}</strong><small>{imagePrototype.date} · {imagePrototype.material}</small></div>
                  <a href={imagePrototype.objectUrl} target="_blank" rel="noreferrer">查看来源</a>
              </div>}
              <div className="image-choice-group" role="group" aria-label="选择文创产品类型">
                <span className="image-choice-label">产品类型</span>
                <div>{productDesignOptions.map(option => <button key={option.value} type="button" className={`image-choice-chip ${imageProduct === option.value ? 'selected' : ''}`} aria-pressed={imageProduct === option.value} onClick={() => { detachResearch(); setImageProduct(option.value); }}>{option.label}</button>)}</div>
              </div>
              <div className="image-choice-group" role="group" aria-label="选择视觉风格">
                <span className="image-choice-label">视觉风格</span>
                <div>{imageStyleOptions.map(option => <button key={option.value} type="button" className={`image-choice-chip ${imageStyle === option.value ? 'selected' : ''}`} aria-pressed={imageStyle === option.value} onClick={() => { detachResearch(); setImageStyle(option.value); }}>{option.label}</button>)}</div>
              </div>
            </div>
            <PromptAssistPanel
              prompt={prompt}
              context="文物文创图片设计"
              mode="image"
              references={imageReferenceIds.flatMap(id => {
                const asset = studio.assets.find(item => item.id === id && item.type === 'image');
                if (!asset) return [];
                const sample = sampleSpecs.find(item => item.id === id);
                const tags = sample
                  ? [sample.category, sample.culture, sample.date, sample.material]
                  : asset.tags.filter(tag => !['示例素材', '文物参考', 'CC0', '本地导入', 'AI 生成', 'SRAI'].includes(tag));
                return [{ name: asset.name, tags: [...new Set(tags.filter(Boolean))] }];
              })}
              referenceImages={imageReferenceIds.flatMap(id => {
                const asset = studio.assets.find(item => item.id === id && item.type === 'image');
                return asset ? [asset] : [];
              })}
              model={textModel}
              api={creatorApi}
              onApply={setPrompt}
              onGenerate={nextPrompt => void submitPrompt(nextPrompt)}
              onWorkingChange={setPromptAssistWorking}
              onNotify={notify}
            />
            <PromptKeywordPicker value={prompt} onChange={setPrompt} />
            <div className="prompt-meta"><div className="reference-strip">
              {imageReferenceIds.map(id => { const asset = studio.assets.find(item => item.id === id); return asset ? <button key={id} className={`reference-chip ${id === selectedImagePrototypeId ? 'prototype-reference-chip' : ''}`} title={id === selectedImagePrototypeId ? `${asset.name}（文物原型，固定参考）` : asset.name} onClick={() => { if (id !== selectedImagePrototypeId) toggleReference(id); }}><img src={asset.src} alt="" /><span>{asset.name}</span>{id !== selectedImagePrototypeId && <Icon name="close" size={13} />}</button> : null; })}
              <button className="add-reference" onClick={() => setDialog({ kind: 'references' })}><Icon name="plus" size={15} />添加参考</button>
            </div><span>{prompt.length}/4000</span></div>
            <div className="generation-controls">
              <SelectMenu label="画面比例" value={ratio} onChange={setRatio} options={['16:9', '9:16', '1:1', '4:3', '3:4'].map(value => ({ value, label: value }))} />
              <SelectMenu label="清晰度" value={quality} onChange={setQuality} options={['标准', '高清', '超清'].map(value => ({ value, label: value }))} />
              <SelectMenu className="count-field" label="数量" value={String(count)} onChange={value => setCount(Number(value))} options={[1, 2, 3, 4].map(value => ({ value: String(value), label: `${value} 个` }))} />
            </div>
            {imageSubmitFeedback && <p className="image-submit-feedback" role="alert">{imageSubmitFeedback}</p>}
            <div className="adapter-note"><Icon name="info" size={14} />图片请求经本机服务端提交，生成结果会保存到素材库。</div>
          </div>
    </details>;
  const renderWorkflowCanvas: RenderWorkflowCanvas = model => (
    <JimengCanvas key={model.id} {...canvasProps} workflow={model} />
  );

  return <div className="app-shell">
    <LiquidNavigation
      items={nav}
      activeId={view}
      state={liquidState}
      ready={ready}
      onNavigate={id => {
        const target = id as View;
        if (target === 'agent' && view !== 'agent') setAgentBrief('');
        setView(target);
      }}
      onNewCanvas={() => openProjectDialog()}
      onExport={exportWorkspace}
      onImport={() => importRef.current?.click()}
      onSettings={() => setView('settings')}
    />
    <main className={`workspace ${view === 'video' || view === 'image' ? 'creation-workspace' : ''}`}>

      <div className={`main-scroll${view === 'canvas' ? '' : view === 'jmcanvas' ? ' jm-scroll' : ' workspace-content-enter'}`} key={view}>
        {view === 'explore' && <ExploreGallery assets={studio.assets} onUse={(nextPrompt, mode, asset) => { setPrompt(nextPrompt); if (asset) (mode === 'image' ? toggleReference : toggleVideoReference)(asset.id); setView(mode); }} />}
        {view === 'tools' && <ToolDirectory onSelect={selectTool} />}
        {view === 'subjects' && <SubjectLibrary assets={studio.assets} onUse={asset => { (asset.type === 'image' ? toggleReference : toggleVideoReference)(asset.id); setView(asset.type === 'image' ? 'image' : 'video'); }} />}
        {(view === 'shortDrama' || view === 'motion' || view === 'marketing') && <StudioWorkspace mode={view} assets={studio.assets} onSubmit={addTask} onOpenAgent={openAgent} onNotify={notify} />}
        {(view === 'video' || view === 'image') && <section className="creation-page">
          <div className={view === 'video' ? 'page-head creation-heading video-creation-heading' : 'page-head creation-heading'}>
            {view === 'video' ? <h1>文创短片</h1> : <h1>文创图片</h1>}
            <button type="button" className="quiet-button" onClick={() => setView('tasks')}><Icon name="clock" size={16} />任务记录{pendingCount > 0 && <b>{pendingCount}</b>}</button>
          </div>
          {view === 'video' && <VideoWorkflow ready={ready} openLiveHistory={openVideoHistory} openCanvasExample={openVideoCanvasExample} restoreTask={videoRestoreTask} onRestoreTaskHandled={finishVideoRestore} assets={studio.assets} tasks={studio.tasks} selectedReferenceIds={videoReferences} onToggleReference={toggleVideoReference} onRestoreReferences={setVideoReferences} onSampleViewChange={setVideoSampleOpen} api={creatorApi} onCreateTask={saveWorkflowTask} onWorkingChange={setVideoWorkflowWorking} onNotify={notify} renderCanvas={renderWorkflowCanvas} />}
          {view === 'image' && researchRunId && <ResearchDesignCard runId={researchRunId} brief={researchBrief} loading={researchLoading} error={researchError} applied={Boolean(appliedResearch)} disabled={!ready || imageSubmitting} onRetry={() => setResearchRetry(value => value + 1)} onApply={applyResearchDirection} onDetach={detachResearch} />}
          {view === 'image' && ready && productDraft && <div id="cultural-product-workspace">
            {(studio.viewingHistoricalImageDraft || imageRestoreTask) && <button className="quiet-button" type="button" onClick={returnToCurrentImageDraft}><Icon name="chevronLeft" size={16} />返回当前创作</button>}
            <CulturalProductWorkflow
              workflowKey={productDraft.id}
              initialStage={restoredProductStage}
              relic={productRelic ? { ...productRelic, src: relicAsset?.src } : null}
              product={productLabel} style={styleLabel} direction={productDraft.direction} runs={productRuns}
              prompts={productDraft.prompts}
              onPromptChange={(stage, prompt) => updateProductDraft(draft => ({ ...draft, prompts: { ...draft.prompts, [stage]: prompt } }))}
              selectedId={productDraft.selectedId ?? null} feedback={productDraft.feedback ?? ''}
              reviewNotes={productDraft.reviewNotes ?? ''}
              onReviewNotesChange={reviewNotes => updateProductDraft(draft => ({ ...draft, reviewNotes }))}
              onDirectionChange={direction => {
                const product = productFromDirection(direction);
                if (product) setImageProduct(product);
                changeProductDirection(product ? { direction, product } : { direction });
              }}
              onSelect={selectedId => {
                if (!productRuns.ideation.images.some(asset => asset.id === selectedId)) return;
                updateProductDraft(draft => draft.selectedId === selectedId ? draft : { ...draft, selectedId, refinedId: undefined, refinedFromId: undefined, approvedLineArtId: undefined });
              }}
              onFeedbackChange={feedback => updateProductDraft(draft => draft.feedback?.trim() === feedback.trim()
                ? { ...draft, feedback } : { ...draft, feedback, refinedId: undefined, refinedFromId: undefined, approvedLineArtId: undefined })}
              onBrowseRelics={() => document.getElementById('relic-wall-title')?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
              onNewDraft={() => {
                detachResearch();
                setImageProduct(''); setImageStyle(''); setRestoredProductStage(undefined);
                setAdvancedImageToolsOpen(false);
                setImageDraftResetVersion(version => version + 1);
                setStudio(current => ({
                  ...current,
                  viewingHistoricalImageDraft: false,
                  restoredImageTaskId: undefined,
                  culturalProduct: defaultCulturalProduct(),
                  imageReferences: [],
                }));
              }}
              onGenerateEffects={override => void generateCulturalProduct('ideation', override)}
              onGenerateTurnaround={override => void generateCulturalProduct('turnaround', override)}
              onGenerateLineArt={override => void generateCulturalProduct('lineart', override)}
              productOptions={productDesignOptions} styleOptions={imageStyleOptions}
              productValue={productDraft.product} styleValue={productDraft.style}
              onProductChange={product => { setImageProduct(product); changeProductDirection({ product }); }}
              onStyleChange={style => { setImageStyle(style); changeProductDirection({ style }); }}
              refinedFile={refinedProductFile} onRefinedFileChange={importRefinedProduct}
              shopNotes={productDraft.shopNotes ?? ''}
              onShopNotesChange={shopNotes => updateProductDraft(draft => ({ ...draft, shopNotes }))}
              reviewConfirmed={Boolean(approvedLineArt)}
              onConfirmReview={() => updateProductDraft(draft => ({ ...draft, approvedLineArtId: productionArtwork?.id }))}
            />
          </div>}
          {view === 'image' && ready && <>
            <CrochetDesignSample sample={crochetLiveCreation} openOnMount={openImageHistory} onContinue={() => continueCrochetCreation('live')} />
            <CrochetDesignSample sample={crochetDesignSample} onContinue={() => continueCrochetCreation()} />
          </>}
          {imageAdvancedTools}
          {view === 'image' && <RelicWall assets={studio.assets} references={imageReferenceIds} onToggleReference={toggleReference} onAddReferenceAsset={addReferenceAsset} selectedRelicId={selectedImagePrototypeId} onSelectRelic={selectImagePrototype} />}
          {view === 'video' && !videoSampleOpen && <RelicWall assets={studio.assets} references={videoReferences} onToggleReference={toggleVideoReference} onAddReferenceAsset={addReferenceAsset} />}
          <div className="task-preview-row"><div><div className="section-heading compact-section-heading"><div><h2>最近任务</h2><p>生成状态自动更新，完成结果保存到本机素材库。</p></div><button className="text-button" onClick={() => setView('tasks')}>查看全部 <Icon name="chevronRight" size={15} /></button></div>{studio.tasks.length ? <TaskList tasks={studio.tasks.slice(0, 3)} assets={studio.assets} onCopy={copyTaskJson} onRemove={id => setStudio(current => ({ ...current, tasks: current.tasks.filter(task => task.id !== id) }))} onReuse={reuseTask} /> : <div className="quiet-empty"><Icon name="clock" size={18} /><span>还没有任务</span><small>提交生成任务后会在此显示状态。</small></div>}</div></div>
        </section>}

        {view === 'canvas' && project && <section className="canvas-page">
          <div className="canvas-header"><div><div className="eyebrow">自由编辑</div><h1>{project.name}</h1><p>{project.layers.length} 个图层 · 自动保存到本地</p></div><div className="canvas-actions"><select className="project-select" value={project.id} onChange={event => setStudio(current => ({ ...current, activeProjectId: event.target.value }))} aria-label="当前画布项目">{studio.projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button className="icon-button" title="重命名画布" aria-label="重命名画布" onClick={() => openProjectDialog(project.id)}><Icon name="text" size={17} /></button><button className="icon-button" title="复制画布" aria-label="复制画布" onClick={() => duplicateProject(project)}><Icon name="copy" size={17} /></button><button className="icon-button" title="导入图片或视频" aria-label="导入图片或视频" onClick={() => uploadRef.current?.click()}><Icon name="upload" size={17} /></button><button className="icon-button" title="导出工作区" aria-label="导出工作区" onClick={exportWorkspace}><Icon name="download" size={17} /></button></div></div>
          <CanvasEditor project={project} assets={studio.assets} onChange={changeProject} onImport={importFiles} onAssetCreated={addCreatedAsset} onEditRequest={submitEdit} onReference={asset => { (asset.type === 'image' ? toggleReference : toggleVideoReference)(asset.id); setView(asset.type === 'image' ? 'image' : 'video'); }} onNotify={notify} />
        </section>}

        {view === 'jmcanvas' && ready && <JimengCanvas {...canvasProps} embedded />}

        {view === 'assets' && <section className="assets-page"><div className="page-head"><div><div className="eyebrow">项目资源</div><h1>素材库</h1><p>{studio.assets.length} 个素材 · 保存在本机浏览器</p></div><button className="primary-button" onClick={() => uploadRef.current?.click()} disabled={fileBusy}><Icon name="upload" size={17} />{fileBusy ? '正在导入…' : '导入素材'}</button></div>
          <div className="asset-toolbar"><div className="asset-tabs" role="tablist"><button className={assetFilter === 'all' ? 'selected' : ''} onClick={() => setAssetFilter('all')}>全部 <span>{studio.assets.length}</span></button><button className={assetFilter === 'image' ? 'selected' : ''} onClick={() => setAssetFilter('image')}>图片</button><button className={assetFilter === 'video' ? 'selected' : ''} onClick={() => setAssetFilter('video')}>视频</button><button className={assetFilter === 'favorites' ? 'selected' : ''} onClick={() => setAssetFilter('favorites')}><Icon name="star" size={14} />收藏</button></div><label className="search-field"><Icon name="search" size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="搜索素材" /></label></div>
          {filteredAssets.length ? <div className="asset-grid">{filteredAssets.map(asset => <AssetCard
            key={asset.id}
            asset={asset}
            onFavorite={() => setStudio(current => {
              const assets = current.assets.map(item => item.id === asset.id ? { ...item, favorite: !item.favorite } : item);
              return { ...current, assets };
            })}
            onAdd={() => addToCanvas(asset)}
            onRename={() => { setDialogValue(asset.name); setDialog({ kind: 'asset', id: asset.id }); }}
            onDelete={() => void removeAsset(asset)}
            onDownload={() => downloadAsset(asset)}
            onReference={() => { (asset.type === 'image' ? toggleReference : toggleVideoReference)(asset.id); setView(asset.type === 'image' ? 'image' : 'video'); }}
          />)}</div> : <EmptyState icon="image" title="没有找到素材" detail="试着更改筛选条件，或导入本地图片和视频。" onAction={() => uploadRef.current?.click()} action="导入素材" />}
          <div className="sample-attribution">馆藏图像：The Met Open Access（CC0）· 仅作创作参考，非模型生成结果。</div>
        </section>}

        {view === 'agent' && <section className="agent-page"><div className="page-head"><div><div className="eyebrow">创作辅助</div><h1>创作 Agent</h1><p>把需求整理成可编辑的分镜计划，并提交为待接入任务。</p></div><span className="local-only-badge"><i />本地模板模式</span></div><AgentPanel assets={studio.assets} activeSkill={activeSkill} onSkillChange={setActiveSkill} initialBrief={agentBrief} onSubmit={addTask} onAddToCanvas={addToCanvas} onNotify={notify} /></section>}

        {view === 'tasks' && <section className="tasks-page"><div className="page-head"><div><div className="eyebrow">生成队列</div><h1>任务记录</h1><p>{studio.tasks.length} 个任务 · 生成结果保存在本机素材库</p></div><button className="quiet-button" onClick={() => setStudio(current => ({ ...current, tasks: current.tasks.filter(task => task.isSample) }))} disabled={!studio.tasks.some(task => !task.isSample)}><Icon name="trash" size={16} />清空记录</button></div>
          {studio.tasks.length ? <TaskList tasks={studio.tasks} assets={studio.assets} onCopy={copyTaskJson} onRemove={id => setStudio(current => ({ ...current, tasks: current.tasks.filter(task => task.id !== id) }))} onReuse={reuseTask} /> : <EmptyState icon="clock" title="还没有任务记录" detail="从视频生成、图片生成、画布编辑或创作 Agent 创建任务后，会在此保留请求信息。" onAction={() => setView('video')} action="开始创作" />}
        </section>}

        {view === 'settings' && <section className="settings-page"><div className="page-head"><div><div className="eyebrow">连接配置</div><h1>接口设置</h1><p>配置图片、视频、文本模型，以及兼容 OpenAI Images Edits 的修图与扩图接口。</p></div><span className="api-state large-api-state"><i />本机服务端</span></div>
          <CreatorSettings onNotify={notify} />
          <div className="settings-block"><div className="settings-block-head"><div><h2>企业设计简报</h2><p>导入企业品牌或内容团队提供的设计简报。</p></div>
            <button type="button" className="quiet-button" disabled={researchImporting} onClick={() => briefImportRef.current?.click()}><Icon name="upload" size={16} />{researchImporting ? '正在导入…' : '导入设计简报 JSON'}</button></div></div>
          <div className="settings-block"><div className="settings-block-head"><div><h2>本地工作区</h2><p>画布、素材、请求参数和分镜计划保存在此浏览器。</p></div><span className="settings-tag">IndexedDB</span></div><div className="storage-actions"><button className="quiet-button" onClick={exportWorkspace}><Icon name="download" size={16} />导出项目 JSON</button><button className="quiet-button" onClick={() => importRef.current?.click()}><Icon name="upload" size={16} />导入项目 JSON</button></div></div>
          <div className="settings-block"><div className="settings-block-head"><div><h2>请求预览</h2><p>可在任务记录中复制单个任务参数。</p></div></div><pre className="contract-preview">{JSON.stringify({ id: 'task_xxx', mode: 'video', prompt: '...', model: '待接入模型', ratio: '16:9', duration: 5, quality: '标准', count: 1, referenceIds: [] }, null, 2)}</pre></div>
        </section>}
      </div>
      <footer className="workspace-footer"><span>映界创作工作台</span><span>生成服务由本机网关转发 · 密钥保存在本机私密目录</span></footer>
    </main>

    <input ref={uploadRef} className="visually-hidden" type="file" accept="image/*,video/*" multiple onChange={event => { void importFiles(Array.from(event.target.files ?? [])); event.currentTarget.value = ''; }} />
    <input ref={importRef} className="visually-hidden" type="file" accept="application/json,.json" onChange={event => void importWorkspace(event.target.files?.[0])} />
    <input ref={briefImportRef} className="visually-hidden" type="file" accept="application/json,.json" aria-label="设计简报 JSON 文件" onChange={event => {
      void importBrief(event.currentTarget.files?.[0]);
      event.currentTarget.value = '';
    }} />
    {dialog && <div className="dialog-overlay" role="presentation" onMouseDown={event => { if (event.currentTarget === event.target) setDialog(null); }}>
      <div className={`dialog ${dialog.kind === 'references' ? 'reference-dialog' : ''}`} role="dialog" aria-modal="true" aria-labelledby="dialog-title">
        <div className="dialog-header"><div><h2 id="dialog-title">{dialog.kind === 'references' ? '选择参考素材' : dialog.kind === 'project' ? (dialog.id ? '重命名画布' : '新建画布') : dialog.kind === 'asset' ? '重命名素材' : '任务详情'}</h2>{dialog.kind === 'references' && <p>最多选择 8 个参考素材</p>}</div><button className="icon-button" aria-label="关闭" onClick={() => setDialog(null)}><Icon name="close" size={18} /></button></div>
        {dialog.kind === 'references' ? <><div className="reference-picker">{studio.assets.map(asset => <button key={asset.id} className={`picker-asset ${references.includes(asset.id) ? 'chosen' : ''}`} onClick={() => toggleReference(asset.id)}><img src={asset.src} alt="" /><span>{asset.name}</span><i>{references.includes(asset.id) && <Icon name="check" size={13} />}</i></button>)}</div><div className="modal-actions"><button className="quiet-button" onClick={() => setDialog(null)}>取消</button><button className="primary-button" onClick={() => setDialog(null)}>完成 · {references.length}</button></div></> : dialog.kind === 'task' && dialog.id ? <TaskDetail task={studio.tasks.find(task => task.id === dialog.id)} /> : <><label className="field dialog-field"><span>名称</span><input autoFocus value={dialogValue} maxLength={80} onChange={event => setDialogValue(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') confirmDialog(); }} /></label><div className="modal-actions"><button className="quiet-button" onClick={() => setDialog(null)}>取消</button><button className="primary-button" onClick={confirmDialog}>保存</button></div></>}
      </div>
    </div>}
    <div className="toast-stack" role="status">{toast && <div className="toast" key={toast}><Icon name="info" size={16} />{toast}</div>}</div>
    {!ready && view !== 'jmcanvas' && <div className="loading-indicator"><span />读取本地工作区…</div>}
  </div>;
}

function EmptyState({ icon, title, detail, action, onAction }: { icon: string; title: string; detail: string; action: string; onAction: () => void }) {
  return <div className="empty-state"><div className="empty-icon"><Icon name={icon} size={22} /></div><h2>{title}</h2><p>{detail}</p><button className="quiet-button" onClick={onAction}>{action} <Icon name="chevronRight" size={15} /></button></div>;
}

function AssetCard({ asset, onFavorite, onAdd, onRename, onDelete, onDownload, onReference }: { asset: Asset; onFavorite: () => void; onAdd: () => void; onRename: () => void; onDelete: () => void; onDownload: () => void; onReference: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return <article className="asset-card">
    <button className="asset-preview" onClick={onReference} title="加入创作参考">
      {asset.type === 'image' ? <img src={asset.src} alt={asset.name} loading="lazy" /> : <video src={asset.src} poster={asset.thumbnail} muted preload="metadata" />}
      {asset.type === 'video' && <span className="video-play"><Icon name="play" size={17} /></span>}
    </button>
    <div className="asset-card-info">
      <div><strong title={asset.name}>{asset.name}</strong><span>{asset.type === 'video' ? '视频' : '图片'} · {asset.width} × {asset.height}</span></div>
      <div className="asset-card-actions">
        <button className={`icon-button mini-icon ${asset.favorite ? 'is-favorite' : ''}`} title={asset.favorite ? '取消收藏' : '收藏'} aria-label={asset.favorite ? '取消收藏' : '收藏'} onClick={onFavorite}><Icon name="star" size={16} /></button>
        <div className="asset-more-wrap">
          <button className="icon-button mini-icon" title="更多" aria-label="更多素材操作" onClick={() => setMenuOpen(value => !value)}><Icon name="more" size={17} /></button>
          {menuOpen && <div className="asset-menu">
            <button onClick={() => { setMenuOpen(false); onAdd(); }}><Icon name="canvas" size={15} />添加到画布</button>
            <button onClick={() => { setMenuOpen(false); onDownload(); }}><Icon name="download" size={15} />下载</button>
            <button onClick={() => { setMenuOpen(false); onRename(); }}><Icon name="text" size={15} />重命名</button>
            <button className="danger-action" onClick={() => { setMenuOpen(false); onDelete(); }}><Icon name="trash" size={15} />删除</button>
          </div>}
        </div>
      </div>
    </div>
    <div className="asset-tag-row">{asset.tags.slice(0, 2).map(tag => <span key={tag}>{tag}</span>)}</div>
  </article>;
}

function TaskList({ tasks, assets, onCopy, onRemove, onReuse }: { tasks: GenerationTask[]; assets: Asset[]; onCopy: (task: GenerationTask) => void; onRemove: (id: string) => void; onReuse: (task: GenerationTask) => void }) {
  return <div className="task-list">{tasks.map(task => <article className="task-row" key={task.id}>
    <div className="task-kind-icon"><Icon name={task.request.mode === 'video' ? 'video' : task.request.mode === 'image' ? 'image' : 'wand'} size={17} /></div>
    <div className="task-summary">
      <div className="task-title-row">
        <strong>{task.request.mode === 'video' ? '视频生成' : task.request.mode === 'image' ? '图片生成' : task.request.mode === 'outpaint' ? '扩图' : '局部重绘'}</strong>
        {task.isSample && <span className="sample-task-badge">合成示例</span>}
        <span className={`task-badge task-status-${task.status}`}><Icon name={task.status === 'succeeded' ? 'check' : task.status === 'failed' ? 'info' : 'clock'} size={13} />{taskStatusLabel(task)}</span>
      </div>
      <p>{task.request.prompt || '编辑任务'}</p>
      {task.request.researchBinding && <p className="task-research-source">设计简报 {task.request.researchBinding.runId} · 版本 {task.request.researchBinding.version} · {task.request.researchBinding.evidenceIds.length} 条依据{task.request.researchBinding.synthetic ? ' · 回测样本' : ''}</p>}
      <div className="task-meta"><span>{task.request.ratio}</span>{task.request.duration > 0 && <span>{task.request.duration} 秒</span>}<span>{task.request.quality}</span><span>{task.request.count} 个</span><span>{new Date(task.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>{task.providerTaskId && <span>{task.providerTaskId.startsWith('imgrequest:') ? '请求' : '上游'} {task.providerTaskId.split(':')[1]}</span>}</div>
      {task.error && <p className="task-error">{task.error}</p>}
      {['queued', 'running'].includes(task.status) && <div className="task-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={task.progress}><span style={{ width: `${task.progress}%` }}/></div>}
      {task.request.referenceIds.length > 0 && <div className="task-references">{task.request.referenceIds.slice(0, 4).map(id => { const asset = assets.find(item => item.id === id); return asset ? <img key={id} title={asset.name} src={asset.src} alt="" /> : null; })}</div>}
      {task.assetIds.length > 0 && <div className="task-references task-results">{task.assetIds.map(id => {
        const asset = assets.find(item => item.id === id);
        return asset ? <a key={id} title={asset.name} href={asset.src} target="_blank" rel="noreferrer">{asset.type === 'video' ? <video src={asset.src} poster={asset.thumbnail} muted preload="metadata" /> : <img src={asset.thumbnail || asset.src} alt={asset.name} />}</a> : null;
      })}</div>}
    </div>
    <div className="task-row-actions">
      <button className="icon-button" title="还原创作" aria-label="还原创作" onClick={() => onReuse(task)}><Icon name="refresh" size={16} /></button>
      <button className="icon-button" title="复制请求" aria-label="复制请求参数" onClick={() => onCopy(task)}><Icon name="copy" size={16} /></button>
      {!task.isSample && <button className="icon-button" title="删除任务" aria-label="删除任务" onClick={() => onRemove(task.id)}><Icon name="trash" size={16} /></button>}
    </div>
  </article>)}</div>;
}

function TaskDetail({ task }: { task?: GenerationTask }) {
  if (!task) return <p className="empty-detail">任务已不存在。</p>;
  return <div className="task-detail"><div className={`task-badge task-status-${task.status}`}><Icon name={task.status === 'succeeded' ? 'check' : 'clock'} size={13} />{taskStatusLabel(task)}</div>{task.error && <p className="task-error">{task.error}</p>}<pre>{JSON.stringify(task.request, null, 2)}</pre><p>{task.providerTaskId ? task.providerTaskId.startsWith('imgrequest:') ? `本机请求编号（正在查询服务端回执）：${task.request.requestId}` : `服务端任务编号：${task.providerTaskId}` : '任务尚未提交到生成服务。'}</p></div>;
}

export default App;
