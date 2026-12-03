import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Asset, GenerationTask } from '../types';
import { actionRequiresSource, continueImagePrompt, hasImageActionCue, limitImagePrompt, resolveImageAgentAction } from '../imageAgent';
import type { ImageAgentAction, ImageAgentMode, ImageAgentPlanner } from '../imageAgent';
import type { CreatorApi, ImageFileInput } from '../services/creatorApi';
import { Icon } from './Icon';
import SelectMenu from './SelectMenu';
import './image-agent.css';

declare global {
  interface Window {
    __workbenchLiquidMount?: (nav: HTMLElement, fallback: HTMLElement | null) => { destroy: () => void } | void;
  }
}

export interface ImageAgentRunInput {
  action: ImageAgentAction;
  prompt: string;
  brief?: string;
  sourceAsset?: Asset;
  sourceImage?: ImageFileInput;
  extraReferences?: ImageFileInput[];
  mask?: Blob;
  outputWidth?: number;
  outputHeight?: number;
  ratio: string;
  quality: string;
  count: number;
}

interface ImageAgentComposerProps {
  assets: Asset[];
  initialSourceId: string;
  initialPrompt?: string;
  draftId?: string;
  candidateInfo?: (input: { prompt: string; brief?: string; sourceAsset?: Asset }) => { local: boolean } | undefined;
  resetSignal?: number;
  legacyDefaultSourceId?: string;
  restoreTask?: GenerationTask;
  textModel: string;
  api: CreatorApi;
  imageApiConfigured?: boolean;
  textApiConfigured?: boolean;
  editApiConfigured: boolean;
  planner?: ImageAgentPlanner;
  ratio?: string;
  quality?: string;
  count?: number;
  onOutputChange?: (value: { ratio: string; quality: string; count: number }) => void;
  working: boolean;
  onPromptChange: (prompt: string, action: ImageAgentAction) => void;
  onImportFiles: (files: File[]) => Promise<Asset[]>;
  onOpenSettings: () => void;
  onRun: (input: ImageAgentRunInput) => Promise<void>;
  onWorkingChange: (working: boolean) => void;
  onNotify: (message: string) => void;
}

type ChatMessage = { id: number; role: 'user' | 'assistant'; text: string };
type Review = { action: ImageAgentAction; prompt: string; sourceAssetId: string; note: string };
type SavedImageAgentSession = { mode: ImageAgentMode; sourceAssetId: string; sourceSelected?: boolean; extraReferenceIds?: string[]; message?: string; review: Review | null; messages: ChatMessage[]; ratio: string; quality: string; count: number };
const IMAGE_AGENT_SESSION_KEY = 'creator.image-agent.session.v1';
const EMPTY_CHAT = [{ id: 0, role: 'assistant' as const, text: '描述你想做的图片。可以连续补充要求，我会保留当前方案并整理成可编辑步骤。' }];
const MODE_OPTIONS: Array<{ value: ImageAgentMode; label: string }> = [
  { value: 'auto', label: '自动识别' }, { value: 'generate', label: '生成图片' },
  { value: 'edit', label: '修图' }, { value: 'inpaint', label: '局部重绘' }, { value: 'outpaint', label: '扩图' },
];

function readImageAgentSession(key = IMAGE_AGENT_SESSION_KEY): SavedImageAgentSession | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || 'null') as Partial<SavedImageAgentSession> | null;
    if (!value || typeof value !== 'object') return null;
    const modeIsValid = MODE_OPTIONS.some(option => option.value === value.mode);
    const actionIsValid = (action: unknown): action is ImageAgentAction => ['generate', 'edit', 'inpaint', 'outpaint'].includes(String(action));
    const review = value.review && actionIsValid(value.review.action)
      && typeof value.review.prompt === 'string'
      && typeof value.review.sourceAssetId === 'string'
      && typeof value.review.note === 'string'
      ? value.review as Review
      : null;
    const messages = Array.isArray(value.messages)
      ? value.messages.filter((item): item is ChatMessage => Boolean(item && (item.role === 'assistant' || item.role === 'user') && typeof item.text === 'string' && typeof item.id === 'number')).slice(-16)
      : [];
    return {
      mode: modeIsValid ? value.mode as ImageAgentMode : 'auto',
      sourceAssetId: typeof value.sourceAssetId === 'string' ? value.sourceAssetId : '',
      sourceSelected: typeof value.sourceSelected === 'boolean' ? value.sourceSelected : undefined,
      extraReferenceIds: Array.isArray(value.extraReferenceIds) ? value.extraReferenceIds.filter(id => typeof id === 'string').slice(0, 7) : undefined,
      message: typeof value.message === 'string' ? value.message : undefined,
      review,
      messages: messages.length ? messages : EMPTY_CHAT,
      ratio: typeof value.ratio === 'string' && /^\d+:\d+$/.test(value.ratio) ? value.ratio : '1:1',
      quality: typeof value.quality === 'string' ? value.quality : '标准',
      count: Number.isInteger(value.count) && Number(value.count) >= 1 && Number(value.count) <= 4 ? Number(value.count) : 1,
    };
  } catch { return null; }
}

function imageFileName(asset: Asset) { return `${asset.name.replace(/[\\/:*?"<>|]/g, '_') || 'image'}.png`; }

function imageSessionFromTask(task: GenerationTask, assets: Asset[]): SavedImageAgentSession {
  const { request } = task;
  const action = request.edit?.mode ?? (request.mode === 'inpaint' || request.mode === 'outpaint' ? request.mode : 'generate');
  const sourceAssetId = request.edit?.sourceAssetId ?? request.referenceIds.find(id => assets.some(asset => asset.id === id && asset.type === 'image')) ?? '';
  return {
    mode: action, sourceAssetId, sourceSelected: true, review: { action, sourceAssetId, prompt: request.prompt, note: `还原自任务记录 · ${request.model}` },
    extraReferenceIds: action === 'generate' ? request.referenceIds.filter(id => id !== sourceAssetId).slice(0, 7) : [],
    messages: [], ratio: request.ratio, quality: request.quality, count: request.count,
  };
}

async function imageFile(asset: Asset): Promise<ImageFileInput> {
  const response = await fetch(asset.src);
  if (!response.ok) throw new Error(`无法读取底图：${asset.name}`);
  return { assetId: asset.id, file: await response.blob(), fileName: imageFileName(asset) };
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('读取底图失败'));
    image.src = src;
  });
}

async function makeOutpaintInput(asset: Asset): Promise<{ sourceImage: ImageFileInput; mask: Blob; width: number; height: number }> {
  const image = await loadImage(asset.src);
  const width = Math.min(4096, Math.ceil(image.naturalWidth * 1.5));
  const height = Math.min(4096, Math.ceil(image.naturalHeight * 1.5));
  const x = Math.floor((width - image.naturalWidth) / 2);
  const y = Math.floor((height - image.naturalHeight) / 2);
  const imageCanvas = document.createElement('canvas');
  imageCanvas.width = width; imageCanvas.height = height;
  const imageContext = imageCanvas.getContext('2d');
  if (!imageContext) throw new Error('无法准备扩图底图');
  imageContext.drawImage(image, x, y);
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = width; maskCanvas.height = height;
  const maskContext = maskCanvas.getContext('2d');
  if (!maskContext) throw new Error('无法准备扩图蒙版');
  maskContext.fillStyle = '#fff'; maskContext.fillRect(0, 0, width, height);
  maskContext.clearRect(x, y, image.naturalWidth, image.naturalHeight);
  const [imageBlob, mask] = await Promise.all([
    new Promise<Blob>((resolve, reject) => imageCanvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('扩图底图导出失败')), 'image/png')),
    new Promise<Blob>((resolve, reject) => maskCanvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('扩图蒙版导出失败')), 'image/png')),
  ]);
  return { sourceImage: { assetId: asset.id, file: imageBlob, fileName: `${asset.id}-outpaint.png` }, mask, width, height };
}

function MaskPainter({ asset, brushSize, onMaskChange }: { asset: Asset; brushSize: number; onMaskChange: (mask: Blob | null) => void }) {
  const imageCanvas = useRef<HTMLCanvasElement>(null);
  const maskCanvas = useRef<HTMLCanvasElement>(null);
  const painting = useRef(false);
  const previousPoint = useRef<{ x: number; y: number } | null>(null);
  const [ready, setReady] = useState(false);
  const [painted, setPainted] = useState(false);
  const [stageRatio, setStageRatio] = useState('4 / 3');

  useEffect(() => {
    let active = true;
    setReady(false); setPainted(false); onMaskChange(null);
    loadImage(asset.src).then(image => {
      if (!active) return;
      setStageRatio(`${image.naturalWidth} / ${image.naturalHeight}`);
      for (const canvas of [imageCanvas.current, maskCanvas.current]) {
        if (!canvas) continue;
        canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      }
      const mask = maskCanvas.current?.getContext('2d');
      if (mask && maskCanvas.current) { mask.fillStyle = '#fff'; mask.fillRect(0, 0, maskCanvas.current.width, maskCanvas.current.height); }
      setReady(true);
    }).catch(() => onMaskChange(null));
    return () => { active = false; };
  }, [asset.id, asset.src, onMaskChange]);

  const point = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    const bounds = canvas.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) * canvas.width / bounds.width, y: (event.clientY - bounds.top) * canvas.height / bounds.height };
  };
  const draw = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!painting.current) return;
    const selected = imageCanvas.current?.getContext('2d');
    const mask = maskCanvas.current?.getContext('2d');
    if (!selected || !mask) return;
    const canvas = event.currentTarget;
    const pos = point(event);
    const rect = canvas.getBoundingClientRect();
    const width = brushSize * canvas.width / rect.width;
    const previous = previousPoint.current || pos;
    for (const context of [selected, mask]) {
      context.lineWidth = width; context.lineCap = 'round'; context.lineJoin = 'round';
      context.beginPath(); context.moveTo(previous.x, previous.y); context.lineTo(pos.x, pos.y); context.stroke();
    }
    previousPoint.current = pos;
    setPainted(true);
  };
  const start = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!ready) return;
    painting.current = true; event.currentTarget.setPointerCapture(event.pointerId);
    const selected = imageCanvas.current?.getContext('2d');
    const mask = maskCanvas.current?.getContext('2d');
    if (!selected || !mask) return;
    const pos = point(event); const rect = event.currentTarget.getBoundingClientRect();
    const width = brushSize * event.currentTarget.width / rect.width;
    previousPoint.current = pos;
    selected.globalCompositeOperation = 'source-over'; selected.strokeStyle = 'rgba(255,88,74,.55)';
    mask.globalCompositeOperation = 'destination-out'; mask.strokeStyle = '#000';
    for (const context of [selected, mask]) {
      context.lineWidth = width; context.lineCap = 'round'; context.lineJoin = 'round';
      context.beginPath(); context.moveTo(pos.x, pos.y); context.lineTo(pos.x + .01, pos.y + .01); context.stroke();
    }
    setPainted(true);
  };
  const finish = () => {
    painting.current = false; previousPoint.current = null;
    maskCanvas.current?.toBlob(blob => onMaskChange(blob), 'image/png');
  };
  const clear = () => {
    const selected = imageCanvas.current?.getContext('2d'); const mask = maskCanvas.current?.getContext('2d');
    if (!selected || !mask || !maskCanvas.current) return;
    selected.clearRect(0, 0, selected.canvas.width, selected.canvas.height);
    mask.clearRect(0, 0, mask.canvas.width, mask.canvas.height);
    mask.fillStyle = '#fff'; mask.fillRect(0, 0, mask.canvas.width, mask.canvas.height);
    setPainted(false); onMaskChange(null);
  };

  return <div className="image-agent-mask-editor">
    <div className="image-agent-mask-stage" style={{ aspectRatio: stageRatio }}>
      <img src={asset.src} alt={`${asset.name}局部重绘底图`} />
      <canvas ref={maskCanvas} className="image-agent-mask-data" aria-hidden="true" />
      <canvas ref={imageCanvas} className="image-agent-mask-paint" onPointerDown={start} onPointerMove={draw} onPointerUp={finish} onPointerCancel={finish} aria-label="涂抹需要重绘的区域" />
      {!ready && <span className="image-agent-mask-loading">正在准备蒙版…</span>}
      {painted && <button type="button" className="image-agent-mask-clear" onClick={clear}><Icon name="refresh" size={13} />清除选区</button>}
    </div>
  </div>;
}

export default function ImageAgentComposer({ assets, initialSourceId, initialPrompt, draftId, candidateInfo, resetSignal, legacyDefaultSourceId, restoreTask, textModel, api, imageApiConfigured = false, textApiConfigured = Boolean(textModel), editApiConfigured, planner, ratio, quality, count, onOutputChange, working, onPromptChange, onImportFiles, onOpenSettings, onRun, onWorkingChange, onNotify }: ImageAgentComposerProps) {
  const sessionKey = restoreTask ? `creator.image-agent.restored.v1.${restoreTask.id}` : draftId ? `creator.image-agent.draft.v1.${draftId}` : IMAGE_AGENT_SESSION_KEY;
  const [restoredSession] = useState(() => readImageAgentSession(sessionKey) ?? (restoreTask ? imageSessionFromTask(restoreTask, assets) : null));
  const [mode, setMode] = useState<ImageAgentMode>(restoredSession?.mode ?? 'auto');
  const [message, setMessage] = useState(restoredSession?.message ?? '');
  const [sourceAssetId, setSourceAssetId] = useState(() => {
    if (!restoredSession) return initialSourceId;
    const legacyAutoSource = restoredSession.sourceSelected === undefined && restoredSession.sourceAssetId === legacyDefaultSourceId
      && !restoredSession.review && !restoredSession.messages.some(item => item.role === 'user') && !restoredSession.message?.trim();
    return legacyAutoSource ? initialSourceId : restoredSession.sourceAssetId;
  });
  const [review, setReview] = useState<Review | null>(() => initialPrompt && (!restoredSession?.review || restoredSession.review.action === 'generate')
    ? { action: 'generate', prompt: initialPrompt, sourceAssetId: restoredSession?.sourceAssetId || initialSourceId, note: '载入创作记录 · 可继续修改' }
    : restoredSession?.review ?? null);
  const [extraReferenceIds, setExtraReferenceIds] = useState(restoredSession?.extraReferenceIds ?? []);
  const [mask, setMask] = useState<Blob | null>(null);
  const [brushSize, setBrushSize] = useState(36);
  const [thinking, setThinking] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(restoredSession?.messages ?? EMPTY_CHAT);
  const [localRatio, setLocalRatio] = useState(restoredSession?.ratio ?? '1:1');
  const [localQuality, setLocalQuality] = useState(restoredSession?.quality ?? '标准');
  const [localCount, setLocalCount] = useState(restoredSession?.count ?? 1);
  const [operationState, setOperationState] = useState<'idle' | 'working' | 'completed' | 'error'>('idle');
  const sourceAssets = useMemo(() => assets.filter(asset => asset.type === 'image'), [assets]);
  const selectedSource = sourceAssets.find(asset => asset.id === sourceAssetId);
  const extraReferences = extraReferenceIds.flatMap(id => {
    const asset = sourceAssets.find(item => item.id === id && id !== sourceAssetId);
    return asset ? [asset] : [];
  });
  const selectedRatio = ratio ?? localRatio;
  const selectedQuality = quality ?? localQuality;
  const selectedCount = count ?? localCount;
  const sequence = useRef(Math.max(1, ...(restoredSession?.messages.map(item => item.id + 1) ?? [])));
  const initialSourceIdRef = useRef(initialSourceId);
  const resetSignalRef = useRef(resetSignal);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const modesRef = useRef<HTMLDivElement>(null);
  const modesFallbackRef = useRef<HTMLSpanElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const currentPlan = review && resolveImageAgentAction(review.action, review.prompt);
  const brief = [...messages].reverse().find(item => item.role === 'user')?.text;
  const candidates = review?.action === 'generate' ? candidateInfo?.({ prompt: review.prompt, brief, sourceAsset: selectedSource }) : undefined;
  const canGenerate = imageApiConfigured || candidates?.local;
  const needsSource = currentPlan?.requiresSource ?? mode !== 'generate';
  const needsMask = review?.action === 'inpaint';
  const busy = thinking || working;

  useLayoutEffect(() => {
    const modes = modesRef.current;
    if (!modes) return;
    const liquid = window.__workbenchLiquidMount?.(modes, modesFallbackRef.current);
    return () => liquid?.destroy();
  }, []);

  useLayoutEffect(() => {
    const modes = modesRef.current;
    const fallback = modesFallbackRef.current;
    if (!modes || !fallback) return;
    const updateFallback = () => {
      const active = modes.querySelector<HTMLElement>('button[aria-pressed="true"]');
      if (!active) return;
      const modeRect = modes.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      fallback.style.width = `${activeRect.width}px`;
      fallback.style.height = `${activeRect.height}px`;
      fallback.style.transform = `translate(${activeRect.left - modeRect.left}px, ${activeRect.top - modeRect.top}px)`;
      fallback.hidden = false;
    };
    const frame = requestAnimationFrame(updateFallback);
    const resize = new ResizeObserver(updateFallback);
    resize.observe(modes);
    modes.querySelectorAll('button').forEach(button => resize.observe(button));
    modes.addEventListener('scroll', updateFallback, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      modes.removeEventListener('scroll', updateFallback);
    };
  }, [mode]);

  useEffect(() => { if (sourceAssetId && !sourceAssets.some(asset => asset.id === sourceAssetId)) setSourceAssetId(''); }, [sourceAssets, sourceAssetId]);
  useEffect(() => {
    if (initialSourceId === initialSourceIdRef.current) return;
    initialSourceIdRef.current = initialSourceId;
    if (!initialSourceId || initialSourceId === sourceAssetId || !sourceAssets.some(asset => asset.id === initialSourceId)) return;
    setSourceAssetId(initialSourceId);
    setReview(current => current && current.action !== 'generate' ? { ...current, sourceAssetId: initialSourceId } : current);
    setMask(null);
  }, [initialSourceId, sourceAssetId, sourceAssets]);
  useEffect(() => {
    if (resetSignal === undefined || resetSignal === resetSignalRef.current) return;
    resetSignalRef.current = resetSignal;
    const nextSource = initialSourceId && sourceAssets.some(asset => asset.id === initialSourceId) ? initialSourceId : '';
    setSourceAssetId(nextSource);
    setExtraReferenceIds([]);
    setReview(null);
    setMask(null);
    setMode('auto');
    setMessage('');
    setOperationState('idle');
    setThinking(false);
    setMessages([{ ...EMPTY_CHAT[0], id: sequence.current++ }]);
    try { sessionStorage.removeItem(sessionKey); } catch { /* Keep in-memory reset when storage is unavailable. */ }
  }, [initialSourceId, resetSignal, sessionKey, sourceAssets]);
  useEffect(() => {
    try {
      sessionStorage.setItem(sessionKey, JSON.stringify({
        mode, sourceAssetId, sourceSelected: true, extraReferenceIds, message, review, messages, ratio: selectedRatio, quality: selectedQuality, count: selectedCount,
      } satisfies SavedImageAgentSession));
    } catch { /* Keep the in-memory draft when browser storage is unavailable. */ }
  }, [sessionKey, mode, sourceAssetId, extraReferenceIds, message, review, messages, selectedRatio, selectedQuality, selectedCount]);
  useEffect(() => { onWorkingChange(busy); }, [busy, onWorkingChange]);
  useEffect(() => () => onWorkingChange(false), [onWorkingChange]);

  const addMessage = (role: ChatMessage['role'], text: string) => setMessages(current => [...current, { id: sequence.current++, role, text }].slice(-16));

  const updateOutput = (next: Partial<{ ratio: string; quality: string; count: number }>) => {
    const value = { ratio: next.ratio ?? selectedRatio, quality: next.quality ?? selectedQuality, count: next.count ?? selectedCount };
    setLocalRatio(value.ratio); setLocalQuality(value.quality); setLocalCount(value.count);
    onOutputChange?.(value);
  };

  const startNewConversation = () => {
    setSourceAssetId('');
    setExtraReferenceIds([]);
    setMode('auto'); setOperationState('idle'); setMessage(''); setReview(null); setMask(null);
    setMessages([{ ...EMPTY_CHAT[0], id: sequence.current++ }]);
    try { sessionStorage.removeItem(sessionKey); } catch { /* Keep the in-memory draft when browser storage is unavailable. */ }
    inputRef.current?.focus();
  };

  const understand = async () => {
    const text = message.trim();
    if (!text || busy) return;
    const action = mode === 'auto' && review && !hasImageActionCue(text)
      ? review.action
      : resolveImageAgentAction(mode, text).action;
    const plan = resolveImageAgentAction(action, text);
    if (plan.requiresSource && !selectedSource) { setOperationState('error'); onNotify('先导入或选择一张底图'); return; }
    addMessage('user', text);
    setMessage(''); setThinking(true);
    setOperationState('working');
    if (review && review.action !== plan.action) setMask(null);
    try {
      const source = selectedSource;
      const previousPrompt = review?.prompt || '';
      const conversation = [...messages, { id: sequence.current, role: 'user' as const, text }].map(item => ({ role: item.role, content: item.text }));
      const localPrompt = continueImagePrompt(previousPrompt, text);
      const planningInput = { message: text, action: plan.action, previousPrompt, referenceName: source?.name, referenceTags: source?.tags.slice(0, 12), conversation };
      const draft = planner
        ? await planner(planningInput)
        : textApiConfigured && textModel
          ? await api.optimizePrompt({
            mode: 'image', prompt: localPrompt,
            context: `图片创作 Agent 连续对话。执行操作：${plan.label}。参考素材：${source?.name || '无'}。对话：${conversation.map(turn => `${turn.role === 'user' ? '用户' : '助手'}：${turn.content}`).join('\n')}`,
            references: source ? [{ name: source.name, tags: source.tags.slice(0, 12) }] : [], model: textModel,
          }).then(value => ({ prompt: value.suggestedPrompt, note: `${textModel} · 文本方案，图片生成仍待 API` }))
          : { prompt: localPrompt, note: '本地需求草稿 · 未调用文本模型或图片生成 API' };
      const newReview = { action: plan.action, prompt: limitImagePrompt(draft.prompt), sourceAssetId: selectedSource?.id || '', note: draft.note };
      setReview(newReview); onPromptChange(newReview.prompt, newReview.action);
      setOperationState('completed');
      addMessage('assistant', `${review ? '已按补充要求更新' : '已整理'}「${plan.label}」方案。检查操作、参考图、描述和输出参数后，再保存任务。${plan.requiresMask ? '请先在底图上涂出要修改的区域。' : ''}`);
    } catch (error) {
      setOperationState('error');
      addMessage('assistant', error instanceof Error ? `需求整理失败：${error.message}` : '需求整理失败，请重试。');
    } finally { setThinking(false); }
  };

  const execute = async () => {
    if (!review || busy) return;
    if (!review.prompt.trim()) { setOperationState('error'); onNotify('先补全生成描述'); return; }
    if (review.action === 'inpaint' && !mask) { setOperationState('error'); onNotify('请先在底图上涂抹需要重绘的区域'); return; }
    const source = sourceAssets.find(asset => asset.id === review.sourceAssetId);
    if (actionRequiresSource(review.action) && !source) { setOperationState('error'); onNotify('底图已不存在，请重新选择'); return; }
    setThinking(true);
    setOperationState('working');
    try {
      let sourceImage: ImageFileInput | undefined;
      let finalMask = mask || undefined;
      let outputWidth = source?.width || 1024;
      let outputHeight = source?.height || 1024;
      if (source && review.action === 'outpaint') {
        const prepared = await makeOutpaintInput(source);
        sourceImage = prepared.sourceImage; finalMask = prepared.mask;
        outputWidth = prepared.width; outputHeight = prepared.height;
      } else if (source && !candidates?.local) sourceImage = await imageFile(source);
      const additionalImages = review.action === 'generate' && !candidates?.local ? await Promise.all(extraReferences.map(imageFile)) : undefined;
      await onRun({ action: review.action, prompt: review.prompt, brief, sourceAsset: source, sourceImage, extraReferences: additionalImages, mask: finalMask, outputWidth, outputHeight, ratio: selectedRatio, quality: selectedQuality, count: candidates ? 3 : selectedCount });
      setOperationState('completed');
      addMessage('assistant', candidates ? '候选图任务已保存，可在「候选定稿」查看。' : `${review.action === 'inpaint' ? '局部重绘' : review.action === 'outpaint' ? '扩图' : review.action === 'edit' ? '修图' : '图片生成'}任务已保存。`);
    } catch (error) {
      setOperationState('error');
      const detail = error instanceof Error ? error.message : '图片任务提交失败';
      addMessage('assistant', `任务没有提交成功：${detail}`);
      onNotify(detail);
    } finally { setThinking(false); }
  };

  const setSource = (value: string) => {
    setSourceAssetId(value);
    setReview(current => current ? { ...current, sourceAssetId: value } : current);
    setMask(null);
  };

  return <section className="image-agent" aria-label="图片创作 Agent">
    <header className="image-agent-heading">
      <div className="image-agent-heading-copy"><span className="image-agent-mark"><Icon name="sparkles" size={16} /></span><div><strong>图片创作 Agent</strong><small>连续对话 · 可编辑步骤 · 确认后保存任务</small></div></div>
      <div className="image-agent-heading-actions"><span className="image-agent-runtime"><i />{textApiConfigured && textModel ? '文本模型已连接' : '本地规划'}</span><button type="button" className="image-agent-new-chat" onClick={startNewConversation} disabled={busy} title="新建对话" aria-label="新建对话"><Icon name="plus" size={15} /></button></div>
    </header>
    <div className="image-agent-mode-row">
      <div ref={modesRef} className="image-agent-modes" role="group" aria-label="图片操作模式">
        <span ref={modesFallbackRef} className="ui-nav-drop" aria-hidden="true" hidden />
        {MODE_OPTIONS.map(option => {
          const selected = mode === option.value;
          const navState = !selected ? 'idle' : busy ? 'working' : operationState;
          return <button key={option.value} type="button" className={selected ? 'selected' : ''} aria-pressed={selected} data-nav-state={navState} disabled={busy} onClick={() => { setMode(option.value); setOperationState('idle'); if (option.value !== 'auto') { const action = option.value as ImageAgentAction; setReview(current => current ? { ...current, action, sourceAssetId: current.sourceAssetId || selectedSource?.id || '' } : current); } setMask(null); }}>{option.label}</button>;
        })}
      </div>
    </div>
    <div className="image-agent-conversation" aria-live="polite">
      {messages.map(item => <div className={`image-agent-message ${item.role}`} key={item.id}>{item.role === 'assistant' && <Icon name="sparkles" size={13} />}<p>{item.text}</p></div>)}
      {messages.length === 1 && !review && <div className="image-agent-starters" aria-label="示例需求">{['设计一张青玉香器的产品图', '把参考图背景扩展为夜色山水', '把左上角选区重绘为一枝梅花'].map(example => <button key={example} type="button" onClick={() => { setMessage(example); inputRef.current?.focus(); }}>{example}</button>)}</div>}
      {thinking && <div className="image-agent-thinking"><span />正在整理当前方案…</div>}
    </div>
    <div className="image-agent-composer">
      {(selectedSource || sourceAssets.length > 0 || needsSource || review) && <div className="image-agent-source-row">
        <SelectMenu label="参考图" value={selectedSource?.id || ''} options={[{ value: '', label: '不使用参考图' }, ...sourceAssets.map(asset => ({ value: asset.id, label: asset.name }))]} onChange={setSource} disabled={busy} className="image-agent-source-select" />
        <button type="button" className="image-agent-import-button" onClick={() => fileInputRef.current?.click()} disabled={busy}><Icon name="upload" size={13} />添加图片</button>
        <input ref={fileInputRef} type="file" accept="image/*" className="sr-only" onChange={async event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (!file) return; const added = await onImportFiles([file]); const imported = added.find(asset => asset.type === 'image'); if (imported) setSource(imported.id); }} />
      </div>}
      <label className="sr-only" htmlFor="image-agent-message">描述要生成或修改的图片</label>
      <textarea ref={inputRef} id="image-agent-message" value={message} onChange={event => setMessage(event.target.value)} rows={3} maxLength={4000} placeholder="描述画面，或继续补充上一版要求，例如：主体保持不变，把背景改成冷色夜景。" disabled={busy} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void understand(); } }} />
      <div className="image-agent-input-footer"><span>{message.length}/4000 · Ctrl+Enter 整理方案</span><button type="button" className="primary-button" disabled={!message.trim() || busy} onClick={() => void understand()}><Icon name={thinking ? 'clock' : 'send'} size={15} />{thinking ? '整理中…' : review ? '继续修改' : '整理方案'}</button></div>
    </div>
    {review && <section className="image-agent-review" aria-label="可编辑执行方案">
      <div className="image-agent-review-heading"><div><span>执行方案</span><strong>草稿 · 可编辑</strong></div><small>检查完成后保存任务</small></div>
      <div className="image-agent-steps">
        <label className="image-agent-step"><span><b>01</b>操作方式</span><select value={review.action} disabled={busy} onChange={event => { const action = event.target.value as ImageAgentAction; setReview(current => current ? { ...current, action, sourceAssetId: current.sourceAssetId || selectedSource?.id || '' } : current); setMask(null); }}>{MODE_OPTIONS.filter(option => option.value !== 'auto').map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        <div className="image-agent-step image-agent-step-reference"><span><b>02</b>参考素材</span>{selectedSource ? <div className="image-agent-source-preview"><img src={selectedSource.thumbnail || selectedSource.src} alt="" /><span>{selectedSource.name}</span></div> : review.action === 'generate' ? <small>主参考图选填</small> : <small className="image-agent-missing-source">需要添加一张底图</small>}
          {review.action === 'generate' && extraReferences.map(asset => <button key={asset.id} type="button" className="quiet-button image-agent-import-button" disabled={busy}
            aria-label={`移除参考图 ${asset.name}`} onClick={() => setExtraReferenceIds(current => current.filter(id => id !== asset.id))}>{asset.name}<Icon name="close" size={13} /></button>)}
        </div>
        <label className="image-agent-step image-agent-step-prompt"><span><b>03</b>画面描述</span><textarea value={review.prompt} maxLength={4000} rows={4} onChange={event => { const next = event.target.value; setReview(current => current ? { ...current, prompt: next } : current); onPromptChange(next, review.action); }} /></label>
        <div className="image-agent-step image-agent-step-output"><span><b>04</b>输出规格</span><div className="image-agent-output-controls">
          <label>比例<select aria-label="画面比例" value={selectedRatio} disabled={busy} onChange={event => updateOutput({ ratio: event.target.value })}>{['1:1', '16:9', '9:16', '4:3', '3:4', '21:9'].map(value => <option key={value}>{value}</option>)}</select></label>
          <label>清晰度<select aria-label="清晰度" value={selectedQuality} disabled={busy} onChange={event => updateOutput({ quality: event.target.value })}>{['标准', '高清', '超清'].map(value => <option key={value}>{value}</option>)}</select></label>
          <label>数量<select aria-label="生成数量" value={candidates ? 3 : selectedCount} disabled={busy || Boolean(candidates)} onChange={event => updateOutput({ count: Number(event.target.value) })}>{[1, 2, 3, 4].map(value => <option key={value} value={value}>{value} 张</option>)}</select></label>
        </div></div>
      </div>
      {needsMask && selectedSource && <><div className="image-agent-brush-controls"><label>笔刷 <input type="range" min="12" max="120" step="4" value={brushSize} onChange={event => setBrushSize(Number(event.target.value))} aria-label="笔刷大小" /></label><span>{mask ? '已标记重绘范围' : '在底图上涂抹需要修改的区域'}</span></div><MaskPainter key={selectedSource.id} asset={selectedSource} brushSize={brushSize} onMaskChange={setMask} /></>}
      <div className="image-agent-review-footer"><small>{review.note}</small><div className="image-agent-review-actions">
        {review.action !== 'generate' && !editApiConfigured
          ? <button type="button" className="primary-button" onClick={onOpenSettings}><Icon name="settings" size={15} />配置图片编辑 API</button>
          : review.action === 'generate' && !canGenerate
            ? <button type="button" className="primary-button" onClick={onOpenSettings}><Icon name="settings" size={15} />配置图片 API</button>
          : <button type="button" className="primary-button" disabled={busy || review.action === 'inpaint' && !mask || actionRequiresSource(review.action) && !selectedSource} onClick={() => void execute()}><Icon name={working ? 'clock' : 'sparkles'} size={15} />{working ? '保存中…' : candidates ? '确认并生成候选图' : `确认并${MODE_OPTIONS.find(option => option.value === review.action)?.label}`}</button>}
      </div></div>
    </section>}
    <footer className="image-agent-capability"><span className={canGenerate ? 'connected' : ''}><i />{candidates?.local ? '本地候选素材可用' : imageApiConfigured ? '图片服务已连接' : '图片 API 未连接 · 配置后可提交生成'}</span>{!canGenerate && <button type="button" onClick={onOpenSettings}>接口设置</button>}</footer>
  </section>;
}
