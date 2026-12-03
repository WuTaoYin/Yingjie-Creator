import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEventHandler, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Asset, GenerationRequest, GenerationTask } from '../types';
import type { CreatorApi, MediaTaskResult, TaskSnapshot } from '../services/creatorApi';
import type { WorkflowCanvasAction, WorkflowCanvasModel } from '../workflowCanvas';
import { Icon } from './Icon';
import { imageSubmissionFailure, imageTaskWithSnapshot, newImageRequestId, pendingImageSnapshot, rememberImageSubmission } from '../imageTaskRecovery';
import { DEFAULT_WORKFLOW_VIDEO_MODEL } from '../videoWorkflowCanvas';
import { duplicateCanvasNode } from '../jimengCanvasNodeActions';
import {
  JM_CARD_CHROME, JM_MOTIONS, JM_NODE_SIZE, JM_TOOLBOX_PRESETS, canConnectNodes, demoGraph, edgeMidOf, edgePathOf, fitViewOf, makeNode, nodesBounds,
  organizeNodes, zoomAtOf, type JmEdge, type JmNode, type JmNodeKind, type JmView,
} from '../jimengDemo';
import { referenceCanvasGraph, upgradeReferenceCanvas } from '../jimengReferenceCanvas';
import { canvasVideoFrame } from '../canvasVideoFrame';
import { dreaminaOutputPatch } from '../dreaminaCanvasImport';
import { fitShotVideoPrompt } from '../shotVideoWorkflow';
import './jimeng-canvas.css';
import './jimeng-reference-canvas.css';

interface JimengCanvasProps {
  api: CreatorApi;
  imageModel: string;
  imageConfigured: boolean;
  assets: Asset[];
  tasks: GenerationTask[];
  onRecordTask: (request: GenerationRequest, snapshot?: TaskSnapshot<MediaTaskResult>) => void | Promise<void>;
  onImportFiles: (files: File[]) => Promise<Asset[]>;
  onNotify: (message: string) => void;
  onExit: () => void;
  embedded?: boolean;
  workflow?: WorkflowCanvasModel;
  settingsPanel?: { open: boolean; onOpenChange: (open: boolean) => void; content: ReactNode };
}

type NodePositions = Record<string, { x: number; y: number }>;
type CanvasPoint = { x: number; y: number };
type PortWire = { nodeId: string; side: 'l' | 'r'; pointerId: number; clientX: number; clientY: number; point: CanvasPoint; moved: boolean };
type CanvasHistory = { nodes: JmNode[]; edges: JmEdge[]; positions: NodePositions; managedOverrides?: Record<string, Partial<JmNode>> };
type ToolboxEntry = { name: string; nodes: JmNode[]; edges: JmEdge[] };

function readCanvasLayout(key: string): CanvasHistory | null {
  try {
    const layout = JSON.parse(localStorage.getItem(key) ?? 'null') as CanvasHistory | null;
    return layout && Array.isArray(layout.nodes) && Array.isArray(layout.edges) && layout.positions ? layout : null;
  } catch {
    return null;
  }
}

async function sourceBlob(src: string): Promise<Blob> {
  const response = await fetch(src);
  if (!response.ok) throw new Error('无法读取参考素材，请重新添加');
  return response.blob();
}

type DragState =
  | { type: 'pan'; pointerId: number; startX: number; startY: number; viewX: number; viewY: number; nextViewX?: number; nextViewY?: number; moved: boolean; suppressClick?: boolean }
  | { type: 'node'; id: string; pointerId: number; startX: number; startY: number; nodeX: number; nodeY: number; nextX?: number; nextY?: number; moved: boolean; suppressMediaClick?: boolean };

const RATIOS = ['16:9', '9:16', '4:3', '3:4', '1:1'];
const RESOLUTIONS = ['720P', '1K', '2K'];
const VIDEO_RESOLUTIONS = ['480P', '720P', '1080P', '2K', '4K'];
const DEFAULT_VIDEO_RESOLUTION = '4K';
const DURATIONS = [5, 10];
const MEDIA_OVERSCAN = 160;
const NODE_OVERSCAN = 520;
const FRAME_ACTIONS = [
  { position: 'first', label: '截取首帧' },
  { position: 'current', label: '截取当前帧' },
  { position: 'last', label: '截取尾帧' },
] as const;
const VISUAL_PRESETS = [
  { label: '相机', icon: 'video', options: ['35mm 自然透视', '低机位略仰', '平视中景'] },
  { label: '配色', icon: 'sliders', options: ['暖棕土色', '低饱和中性色', '暖光冷影'] },
  { label: '风格', icon: 'image', options: ['历史纪实·实拍质感', '自然光电影感', '细腻材质写实'] },
];
const IMAGE_GROUPS: { name: string; items: string[] }[] = [
  { name: '角色设定', items: ['角色三视图', '角色特写图'] },
  { name: '表情与面部', items: ['人像质感', '妆容调节', '表情调节'] },
  { name: '视角与构图', items: ['720°全景图', '镜头', '打光'] },
  { name: '画面编辑', items: ['裁剪', '标注', '局部重绘', '旋转', '扩图'] },
  { name: '超分与提取', items: ['超分', '图层分离', '解析', '抠图'] },
  { name: '九宫格', items: ['表情九宫格', '多机位九宫格', '剧情推演四宫格'] },
  { name: '宫格切分', items: ['按行列拆成独立图片'] },
];
const VIDEO_GROUPS: { name: string; items: string[]; wired?: string[] }[] = [
  { name: '素材拆解', items: ['抽帧', '解析', '拉片'], wired: ['抽帧'] },
  { name: '画面优化', items: ['提升画质', '智能抠像', '光效', '去字幕', '智能识别字幕'] },
  { name: '音频编辑', items: ['音频分离'] },
  { name: '基础剪辑', items: ['截取', '裁剪', '旋转', '倒放', '倍速'] },
  { name: '片段创作', items: ['片段重拍', '向后延长'] },
  { name: '专业剪辑', items: ['去剪映编辑', '在多轨编辑器中打开'] },
];
const CREATE_ITEMS: { kind: JmNodeKind | 'asset' | 'upload' | 'disabled'; label: string; icon: string }[] = [
  { kind: 'text', label: '文本', icon: 'text' },
  { kind: 'image', label: '图片', icon: 'image' },
  { kind: 'video', label: '视频', icon: 'video' },
  { kind: 'disabled', label: '音频', icon: 'sliders' },
  { kind: 'disabled', label: '时间线', icon: 'layers' },
  { kind: 'disabled', label: '元素', icon: 'grid' },
  { kind: 'disabled', label: '3D导演台', icon: 'scan' },
  { kind: 'asset', label: '从资产库选择', icon: 'folder' },
  { kind: 'upload', label: '从本地上传', icon: 'upload' },
];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '生成失败，请稍后重试';
}
function kindIcon(kind: JmNodeKind): string {
  return kind === 'text' ? 'text' : kind === 'image' ? 'image' : kind === 'video' ? 'video' : 'grid';
}
function referenceToken(node: JmNode): string {
  return `@${node.title.split(' · ')[0]}`;
}
function fmtSec(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(Math.floor(safe % 60)).padStart(2, '0')}`;
}

function JmRowSelect({ ariaLabel, value, options, onChange, onOpen, placeholder }: {
  ariaLabel: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  onOpen?: () => void;
  placeholder?: string;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({ visibility: 'hidden' });
  const selected = options.includes(value) ? value : undefined;
  const label = selected ?? placeholder ?? options[0] ?? value;

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      const path = event.composedPath();
      if (!path.includes(triggerRef.current!) && !path.includes(menuRef.current!)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside, true);
    return () => document.removeEventListener('pointerdown', closeOutside, true);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = Math.max(rect.width + 28, 118);
      const maxHeight = Math.min(260, window.innerHeight * .48);
      const opensAbove = window.innerHeight - rect.bottom < maxHeight + 12 && rect.top > window.innerHeight - rect.bottom;
      setMenuStyle({
        position: 'fixed',
        zIndex: 1200,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        width,
        top: opensAbove ? 'auto' : rect.bottom + 6,
        bottom: opensAbove ? window.innerHeight - rect.top + 6 : 'auto',
        maxHeight,
      });
    };
    position();
    window.addEventListener('resize', position);
    document.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      document.removeEventListener('scroll', position, true);
    };
  }, [open]);

  return <>
    <button
      ref={triggerRef}
      type="button"
      className="jm-row-select-trigger"
      role="combobox"
      aria-label={ariaLabel}
      aria-haspopup="listbox"
      aria-expanded={open}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => {
        event.stopPropagation();
        if (open) setOpen(false);
        else { onOpen?.(); setOpen(true); }
      }}
    >
      <span>{label}</span><Icon name="chevronDown" size={11} />
    </button>
    {open && createPortal(
      <div className="jm-row-select-menu" ref={menuRef} style={menuStyle} role="listbox" aria-label={ariaLabel} onPointerDown={event => event.stopPropagation()}>
        {options.map(option => <button
          key={option}
          type="button"
          role="option"
          aria-selected={option === selected}
          className={option === selected ? 'is-selected' : ''}
          onClick={event => { event.stopPropagation(); onChange(option); setOpen(false); }}
        >
          <span>{option}</span>{option === selected && <Icon name="check" size={13} />}
        </button>)}
      </div>,
      document.body,
    )}
  </>;
}

function JmPromptTextarea({
  value, label, placeholder, className, maxLength, readOnly, dataPrompt, onCommit, onDraftChange, onFocus, onKeyDown,
}: {
  value: string;
  label: string;
  placeholder: string;
  className?: string;
  maxLength?: number;
  readOnly?: boolean;
  dataPrompt?: string;
  onCommit: (value: string) => void;
  onDraftChange?: (value: string, selectionStart: number) => void;
  onFocus?: () => void;
  onKeyDown?: KeyboardEventHandler<HTMLTextAreaElement>;
}) {
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(draft);
  const commitRef = useRef(onCommit);
  const changeRef = useRef(onDraftChange);
  draftRef.current = draft;
  commitRef.current = onCommit;
  changeRef.current = onDraftChange;

  useEffect(() => {
    if (draftRef.current !== value) {
      draftRef.current = value;
      setDraft(value);
    }
  }, [value]);

  useEffect(() => {
    if (readOnly || draft === value) return;
    const timer = window.setTimeout(() => commitRef.current(draftRef.current), 260);
    return () => window.clearTimeout(timer);
  }, [draft, readOnly, value]);

  return <textarea
    data-jm-prompt={dataPrompt}
    aria-label={label}
    className={className}
    maxLength={maxLength}
    readOnly={readOnly}
    value={draft}
    placeholder={placeholder}
    onFocus={onFocus}
    onBlur={() => { if (!readOnly) commitRef.current(draftRef.current); }}
    onChange={event => {
      const next = event.currentTarget.value;
      const cursor = event.currentTarget.selectionStart;
      draftRef.current = next;
      setDraft(next);
      changeRef.current?.(next, cursor);
    }}
    onKeyDown={onKeyDown}
  />;
}

/** 官方视频节点播放条：播放/暂停 + 当前/总时长 + 静音（不用浏览器原生 controls）。 */
function JmVideo({ node, cover = false, onSelect, onPreview, onMediaClick }: { node: JmNode; cover?: boolean; onSelect: () => void; onPreview: () => void; onMediaClick: (event: React.MouseEvent) => boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const poster = node.poster;
  const toggle = () => {
    const video = ref.current;
    if (!video) return;
    onSelect();
    if (video.paused) void video.play().catch(() => {});
    else video.pause();
  };
  const preview = () => {
    ref.current?.pause();
    onSelect();
    onPreview();
  };
  return (
    <div className={`jm-video-wrap ${playing ? 'is-playing' : 'is-paused'}`}>
      <video
        ref={ref} data-jm-video={node.id} className="jm-media" src={node.src} poster={poster} playsInline preload={node.origin ? 'none' : 'metadata'}
        onTimeUpdate={event => setTime(event.currentTarget.currentTime)}
        onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onClick={event => { if (onMediaClick(event)) return; preview(); }}
        onDoubleClick={event => { event.preventDefault(); event.stopPropagation(); }}
      />
      <button type="button" data-jm-ui className="jm-video-preview-btn" aria-label={`放大观看：${node.title}`} title="放大观看（也可双击视频）" onClick={preview}><Icon name="expand" size={15} /></button>
      {cover && !playing && <button type="button" data-jm-ui className="jm-video-cover-play" aria-label={`播放 ${node.title}`} onClick={toggle}><Icon name="play" size={15} /></button>}
      <div className="jm-player-bar" data-jm-ui>
        <button type="button" title={playing ? '暂停' : '播放'} onClick={toggle}><Icon name={playing ? 'pause' : 'play'} size={12} /></button>
        <span>{fmtSec(time)} / {fmtSec(duration || node.duration || 0)}</span>
        <button type="button" title={muted ? '取消静音' : '静音'} onClick={() => { const video = ref.current; if (!video) return; video.muted = !video.muted; setMuted(video.muted); }}><Icon name={muted ? 'volumeOff' : 'volume'} size={12} /></button>
      </div>
    </div>
  );
}

/** 即梦画布 1:1 前端复刻（对照官方《即梦短剧画布使用手册》与即梦/Dreamina 公开界面）：
 *  顶栏(项目名+列表/画布+风格库/默认比例/分享/积分/头像)、左四 icon rail(资产库/列表/角色库/生成历史)、
 *  资产库面板、中央点阵画布(双击创建菜单)、节点=标题行+内容框(左右圆端口)+顶部分组工具栏+底部提示词卡
 *  (参考/风格/模型/比例/分辨率/时长/全参考/运镜/消耗/发送)、底部中节点工具栏(+/工具箱/教程/快捷键/指针)、
 *  底部左视图控制区(重置/隐藏边/整理/缩放/适配/小地图)、底部右 Agent 入口、小地图、搜索、生成历史、工具箱。
 *  底色沿用本应用 tokens；生成对接现有网关，未对接能力置灰。 */
const JM_KIND_LABEL: Record<string, string> = { all: '全部', image: '图片', video: '视频', text: '文本', preset: '预设', mine: '个人' };

/* 过滤胶囊组＝主导航同款液态玻璃：共享 liquid-nav.js 挂载＋可见水滴胶囊（water off 稳定态，与样图同配方） */
function JmLiquidChips<K extends string>({ kinds, value, onChange, label }: { kinds: readonly K[]; value: K; onChange: (kind: K) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const dropRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const nav = ref.current;
    if (!nav) return;
    nav.dataset.water = 'off';
    const liquid = window.__workbenchLiquidMount?.(nav, dropRef.current);
    return () => liquid?.destroy();
  }, []);
  return (
    <div ref={ref} className="jm-chips explore-tabs" role="group" aria-label={label} data-liquid-appearance="primary" data-liquid-motion="fluid" data-selection-state="completed">
      <span ref={dropRef} className="ui-nav-drop" aria-hidden="true" hidden />
      {kinds.map(kind => (
        <button key={kind} type="button" aria-pressed={value === kind} data-nav-state={value === kind ? 'completed' : 'idle'} onClick={() => onChange(kind)}>{JM_KIND_LABEL[kind] ?? kind}</button>
      ))}
    </div>
  );
}

export default function JimengCanvas(props: JimengCanvasProps) {
  const workflow = props.workflow;
  const referenceCanvas = Boolean(workflow?.mediaLayout);
  const editableExample = Boolean(workflow?.editableExample);
  const manualCreation = Boolean(workflow?.manualCreation);
  const importedCanvas = Boolean(workflow?.initialGraph?.nodes.some(node => node.origin?.provider === 'dreamina'));
  const [modelCatalog, setModelCatalog] = useState<Partial<Record<'image' | 'video', string[]>>>({});
  const modelCatalogLoading = useRef(new Set<'image' | 'video'>());
  const loadNodeModels = async (kind: 'image' | 'video') => {
    if (modelCatalog[kind] || modelCatalogLoading.current.has(kind)) return;
    modelCatalogLoading.current.add(kind);
    try {
      const response = await fetch(`/api/creator/models/${kind}`, { credentials: 'same-origin' });
      if (!response.ok) throw new Error();
      const { models } = await response.json() as { models: { id: string }[] };
      setModelCatalog(current => ({ ...current, [kind]: models.map(model => model.id) }));
    } catch {
      props.onNotify('无法读取模型列表，可继续使用当前模型');
    } finally { modelCatalogLoading.current.delete(kind); }
  };
  const markerId = useId();
  const storageKey = `creator-canvas-layout-v1:${workflow?.id ?? 'free'}`;
  const [seed] = useState(() => {
    const saved = readCanvasLayout(storageKey);
    if (saved) return editableExample ? { ...saved, ...upgradeReferenceCanvas(saved) } : saved;
    return {
      ...(workflow?.initialGraph ?? (editableExample ? referenceCanvasGraph() : { nodes: [], edges: [] })),
      positions: {}, managedOverrides: {},
    };
  });
  const [localNodes, setNodes] = useState<JmNode[]>(seed.nodes);
  const [localEdges, setEdges] = useState<JmEdge[]>(seed.edges);
  const [positions, setPositions] = useState<NodePositions>(seed.positions);
  const [managedOverrides, setManagedOverrides] = useState<Record<string, Partial<JmNode>>>(seed.managedOverrides ?? {});
  const managedIds = useMemo(() => new Set(workflow?.nodes.map(node => node.id)), [workflow?.nodes]);
  const nodes = useMemo(() => {
    const assets = new Map(props.assets.map(asset => [asset.id, asset]));
    const tasks = new Map(props.tasks.map(task => [task.id, task]));
    const local = localNodes.map(node => {
      const task = node.taskId ? tasks.get(node.taskId) : undefined;
      const assetId = task?.assetIds[0] ?? node.assetId;
      const asset = assetId ? assets.get(assetId) : undefined;
      if (!task) return asset ? { ...node, src: asset.src, poster: asset.thumbnail } : node;
      const status = task.status === 'succeeded' ? 'done' : ['failed', 'cancelled'].includes(task.status) ? 'failed'
        : task.status === 'awaiting_api' ? 'awaiting' : 'running';
      return { ...node, src: asset?.src ?? node.src, poster: asset?.thumbnail ?? node.poster, assetId,
        status, progress: task.progress, error: task.error, tag: status === 'done' ? 'AI 生成' : node.tag } satisfies JmNode;
    });
    return workflow ? [...workflow.nodes.map(node => ({ ...node, ...managedOverrides[node.id], ...(positions[node.id] ? positions[node.id] : {}) })), ...local] : local;
  }, [workflow?.nodes, positions, managedOverrides, localNodes, props.assets, props.tasks]);
  const nodesById = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);
  const edges = useMemo(() => {
    if (!workflow) return localEdges;
    const visibleIds = new Set(nodes.map(node => node.id));
    return [...workflow.edges, ...localEdges].filter(edge => visibleIds.has(edge.from) && visibleIds.has(edge.to));
  }, [workflow?.edges, localEdges, nodes]);
  const [view, setView] = useState<JmView>({ x: 0, y: 0, zoom: 0.8 });
  const [fullscreen, setFullscreen] = useState(false);
  const fullscreenRef = useRef(false);
  fullscreenRef.current = fullscreen;
  const framedFullscreenRef = useRef(false);
  const embeddedViewRef = useRef<JmView | null>(null);
  const [glideOn, setGlideOn] = useState(false);
  const glide = (next: JmView | ((current: JmView) => JmView)) => {
    setGlideOn(true);
    setView(next);
    timersRef.current.push(window.setTimeout(() => setGlideOn(false), 220));
  };
  const [selectedId, setSelectedId] = useState<string | null>(() => workflow || referenceCanvas ? null : new URLSearchParams(window.location.search).get('jmselect'));
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const [projectName, setProjectName] = useState('我的无限画布');
  const [defaultRatio, setDefaultRatio] = useState('16:9');
  const [pointerMode, setPointerMode] = useState<'select' | 'hand'>('select');
  const [spacePanning, setSpacePanning] = useState(false);
  const [hideEdges, setHideEdges] = useState(false);
  const [minimapOpen, setMinimapOpen] = useState(false);
  const [assetOpen, setAssetOpen] = useState(!workflow && !referenceCanvas);
  const [assetView, setAssetView] = useState<'grid' | 'list'>('grid');
  const [assetQuery, setAssetQuery] = useState('');
  const [assetKind, setAssetKind] = useState<'all' | 'image' | 'video' | 'text'>('all');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyKind, setHistoryKind] = useState<'all' | 'image' | 'video'>('all');
  const [toolboxOpen, setToolboxOpen] = useState(false);
  const [toolboxTab, setToolboxTab] = useState<'preset' | 'mine'>('preset');
  const [listOpen, setListOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [createMenu, setCreateMenu] = useState<{ anchor: CanvasPoint; world: CanvasPoint } | null>(null);
  const [portMenu, setPortMenu] = useState<{ nodeId: string; side: 'l' | 'r'; x: number; y: number } | null>(null);
  const [wireDrag, setWireDrag] = useState<PortWire | null>(null);
  const [edgeMenu, setEdgeMenu] = useState<{ fromId: string; x: number; y: number } | null>(null);
  const [nodeMenu, setNodeMenu] = useState<{ nodeId: string; x: number; y: number; createAnchor: CanvasPoint } | null>(null);
  const [footMenu, setFootMenu] = useState<string | null>(null);
  const [groupMenu, setGroupMenu] = useState<{ nodeId: string; group: string } | null>(null);
  const [motionFor, setMotionFor] = useState<string | null>(null);
  const [expandId, setExpandId] = useState<string | null>(null);
  const previewDialogRef = useRef<HTMLDialogElement>(null);
  const [expandedPromptId, setExpandedPromptId] = useState<string | null>(null);
  const [mention, setMention] = useState<{ nodeId: string; index: number } | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [personalBoxes, setPersonalBoxes] = useState<ToolboxEntry[]>(() => {
    try { return JSON.parse(localStorage.getItem('creator-canvas-toolbox-v1') ?? '[]'); } catch { return []; }
  });
  const railRef = useRef<HTMLElement>(null);
  const railDropRef = useRef<HTMLSpanElement>(null);
  const railActive = historyOpen ? 'history' : listOpen ? 'list' : assetOpen ? 'assets' : null;
  useEffect(() => {
    const nav = railRef.current;
    if (!nav) return;
    nav.dataset.water = 'off';
    const liquid = window.__workbenchLiquidMount?.(nav, railDropRef.current);
    return () => liquid?.destroy();
  }, []);
  useLayoutEffect(() => {
    const nav = railRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    const fallback = railDropRef.current;
    if (!nav || !fallback) return;
    if (!active) { fallback.hidden = true; return; }
    const update = () => {
      const rect = active.getBoundingClientRect();
      const base = nav.getBoundingClientRect();
      fallback.style.width = `${rect.width}px`;
      fallback.style.height = `${rect.height}px`;
      fallback.style.transform = `translate(${rect.left - base.left - nav.clientLeft}px, ${rect.top - base.top - nav.clientTop}px)`;
      fallback.hidden = false;
    };
    const frame = requestAnimationFrame(update);
    const resize = new ResizeObserver(update);
    resize.observe(nav);
    resize.observe(active);
    return () => { cancelAnimationFrame(frame); resize.disconnect(); };
  }, [railActive]);
  const rootRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const createMenuRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const pointerMoveFrameRef = useRef<number | null>(null);
  const pendingPointerMoveRef = useRef<{ pointerId: number; clientX: number; clientY: number } | null>(null);
  const suppressedMediaClickRef = useRef(new Map<string, number>());
  const copiedNodeRef = useRef<JmNode | null>(null);
  const pasteCountRef = useRef(0);
  const duplicateNodeActionRef = useRef<(id: string, offset?: number) => void>(() => {});
  const copyNodeActionRef = useRef<(id: string) => boolean>(() => false);
  const pasteNodeActionRef = useRef<(at?: CanvasPoint) => boolean>(() => false);
  const deleteNodeActionRef = useRef<(id: string) => void>(() => {});
  const wireDragRef = useRef<PortWire | null>(null);
  const timersRef = useRef<number[]>([]);
  const layoutSaveTimerRef = useRef<number | null>(null);
  const persistLayoutRef = useRef<() => void>(() => {});
  const uploadRef = useRef<HTMLInputElement>(null);
  const uploadTarget = useRef<string | null>(null);
  const submittedNodes = useRef(new Set<string>());
  const capturingFrames = useRef(new Set<string>());
  const pastRef = useRef<CanvasHistory[]>([]);
  const futureRef = useRef<CanvasHistory[]>([]);
  const stateRef = useRef<CanvasHistory>({ nodes: localNodes, edges: localEdges, positions, managedOverrides });
  stateRef.current = { nodes: localNodes, edges: localEdges, positions, managedOverrides };
  persistLayoutRef.current = () => {
    try {
      const current = stateRef.current;
      const savedNodes = current.nodes.map(node => node.src?.startsWith('blob:') ? { ...node, src: undefined } : node);
      localStorage.setItem(storageKey, JSON.stringify({ nodes: savedNodes, edges: current.edges, positions: current.positions, managedOverrides: current.managedOverrides }));
    } catch { /* Local browser storage may be unavailable. */ }
  };
  useEffect(() => {
    if (layoutSaveTimerRef.current !== null) window.clearTimeout(layoutSaveTimerRef.current);
    layoutSaveTimerRef.current = window.setTimeout(() => {
      layoutSaveTimerRef.current = null;
      persistLayoutRef.current();
    }, 320);
    return () => {
      if (layoutSaveTimerRef.current !== null) {
        window.clearTimeout(layoutSaveTimerRef.current);
        layoutSaveTimerRef.current = null;
      }
    };
  }, [storageKey, localNodes, localEdges, positions, managedOverrides]);
  useEffect(() => {
    const flushLayout = () => {
      if (layoutSaveTimerRef.current !== null) {
        window.clearTimeout(layoutSaveTimerRef.current);
        layoutSaveTimerRef.current = null;
      }
      persistLayoutRef.current();
    };
    window.addEventListener('pagehide', flushLayout);
    return () => window.removeEventListener('pagehide', flushLayout);
  }, []);
  const pushHistory = () => {
    pastRef.current.push(stateRef.current);
    if (pastRef.current.length > 60) pastRef.current.shift();
    futureRef.current = [];
  };
  const undo = () => {
    const prev = pastRef.current.pop();
    if (!prev) { props.onNotify('没有可撤销的操作'); return; }
    futureRef.current.push(stateRef.current);
    setNodes(prev.nodes); setEdges(prev.edges); setPositions(prev.positions); setManagedOverrides(prev.managedOverrides ?? {});
  };
  const redo = () => {
    const next = futureRef.current.pop();
    if (!next) { props.onNotify('没有可重做的操作'); return; }
    pastRef.current.push(stateRef.current);
    setNodes(next.nodes); setEdges(next.edges); setPositions(next.positions); setManagedOverrides(next.managedOverrides ?? {});
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key === 'Escape' && fullscreenRef.current && !event.defaultPrevented
        && (target === document.body || rootRef.current?.contains(target))) {
        setFullscreen(false);
        return;
      }
      if (workflow && !rootRef.current?.contains(target) && !target.closest('.jm-node-context-menu')) return;
      if (event.code === 'Space' && !event.repeat
        && !target.closest('input, textarea, select, [contenteditable="true"], button, [role="button"]')) {
        event.preventDefault();
        setSpacePanning(true);
      }
      if (event.key === 'Escape') {
        setNodeMenu(null); setCreateMenu(null); setPortMenu(null); setEdgeMenu(null); setFootMenu(null); setGroupMenu(null); setMotionFor(null); setExpandId(null);
        setExpandedPromptId(null);
        if (referenceCanvas) setSelectedId(null);
        return;
      }
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
      const insideCanvas = Boolean(rootRef.current?.contains(target) || target.closest('.jm-node-context-menu'));
      if (insideCanvas && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
        const selectedNodeId = selectedIdRef.current;
        if (!selectedNodeId) return;
        event.preventDefault();
        duplicateNodeActionRef.current(selectedNodeId);
        return;
      }
      if (insideCanvas && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
        const selectedNodeId = selectedIdRef.current;
        if (selectedNodeId && copyNodeActionRef.current(selectedNodeId)) event.preventDefault();
        return;
      }
      if (insideCanvas && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v' && copiedNodeRef.current) {
        event.preventDefault();
        pasteNodeActionRef.current();
        return;
      }
      if (insideCanvas && (event.key === 'Delete' || event.key === 'Backspace')) {
        const selectedNodeId = selectedIdRef.current;
        if (!selectedNodeId) return;
        event.preventDefault();
        deleteNodeActionRef.current(selectedNodeId);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') setSpacePanning(false);
    };
    const onBlur = () => setSpacePanning(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    timersRef.current.forEach(id => window.clearTimeout(id));
    if (pointerMoveFrameRef.current !== null) window.cancelAnimationFrame(pointerMoveFrameRef.current);
    if (layoutSaveTimerRef.current !== null) window.clearTimeout(layoutSaveTimerRef.current);
  }, []);
  useLayoutEffect(() => {
    const viewport = containerRef.current;
    const menu = createMenuRef.current;
    if (!createMenu || !viewport || !menu) return;
    const { x, y } = createMenu.anchor;
    const position = () => {
      menu.style.left = `${Math.max(8, Math.min(x, viewport.clientWidth - menu.offsetWidth - 8))}px`;
      menu.style.top = `${Math.max(8, Math.min(y, viewport.clientHeight - menu.offsetHeight - 8))}px`;
    };
    position();
    const resize = new ResizeObserver(position);
    resize.observe(viewport);
    resize.observe(menu);
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.contains(event.target)) setCreateMenu(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCreateMenu(null);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      resize.disconnect();
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [createMenu]);
  const selected = selectedId ? nodesById.get(selectedId) ?? null : null;
  const relatedEdges = new Set(edges.filter(edge => edge.from === selectedId || edge.to === selectedId).map(edge => edge.id));
  const relatedNodes = new Set(edges.filter(edge => relatedEdges.has(edge.id)).flatMap(edge => [edge.from, edge.to]));
  const inspectorExpanded = Boolean(selected && selected.id === expandedPromptId);
  const inspectorWidth = Math.max(0, Math.min(inspectorExpanded ? 900 : importedCanvas ? 420 : 690,
    importedCanvas && !inspectorExpanded ? viewportSize.width * .44 : viewportSize.width - 24));
  const inspectorHeight = Math.max(0, Math.min(inspectorExpanded ? 500 : 372, viewportSize.height - 112, viewportSize.height * .57));
  const inspectorStyle: CSSProperties = selected ? {
    width: inspectorWidth,
    left: importedCanvas
      ? Math.max(12, viewportSize.width - inspectorWidth - 12)
      : Math.max(12, Math.min(viewportSize.width - inspectorWidth - 12,
        view.x + selected.x * view.zoom - 96)),
    top: importedCanvas
      ? 58
      : Math.max(58, Math.min(viewportSize.height - inspectorHeight - 54,
        view.y + (selected.y + selected.h) * view.zoom + 12)),
    maxHeight: inspectorHeight,
  } : {};
  const bounds = useMemo(() => nodesBounds(nodes), [nodes]);
  const workflowNodesKey = workflow?.nodes.map(node => node.id).join('|');
  const patch = (id: string, next: Partial<JmNode>) => {
    if (managedIds.has(id)) {
      if (next.prompt !== undefined) workflow?.nodePrompts?.[id]?.change(next.prompt);
      if (next.x !== undefined && next.y !== undefined) {
        const position = { x: next.x, y: next.y };
        setPositions(current => ({ ...current, [id]: position }));
      }
      setManagedOverrides(current => ({ ...current, [id]: { ...current[id], ...next } }));
      return;
    }
    setNodes(current => current.map(node => node.id === id ? { ...node, ...next } : node));
  };

  const fitMedia = (width: number, height: number, items = nodes) =>
    fitViewOf(items, width, height - 52, width < 540 ? 14 : 30, importedCanvas ? 0.02 : 0.1);
  const toggleFullscreen = () => {
    if (!fullscreen) embeddedViewRef.current = view;
    setFullscreen(!fullscreen);
  };
  const fit = () => {
    const element = containerRef.current;
    if (!element) return;
    if (referenceCanvas) {
      setSelectedId(null);
      setPortMenu(null);
      setGroupMenu(null);
      setExpandedPromptId(null);
      setMention(null);
    }
    glide(referenceCanvas ? fitMedia(element.clientWidth, element.clientHeight) : fitViewOf(nodes, element.clientWidth, element.clientHeight - (workflow ? 45 : 0)));
  };
  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => {
      const { clientWidth: width, clientHeight: height } = element;
      setViewportSize(current => current.width === width && current.height === height ? current : { width, height });
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(element);
    return () => resize.disconnect();
  }, [fullscreen]);
  useLayoutEffect(() => {
    const element = containerRef.current;
    const { width, height } = viewportSize;
    if (!element || !width || !height || width !== element.clientWidth || height !== element.clientHeight) return;
    if (fullscreen !== framedFullscreenRef.current) {
      framedFullscreenRef.current = fullscreen;
      setView(!fullscreen && embeddedViewRef.current
        ? embeddedViewRef.current
        : fitMedia(width, height));
      return;
    }
    if (!referenceCanvas) return;
    const group = new Set<string>();
    if (workflow?.focusId) {
      group.add(workflow.focusId);
      for (let level = 0; level < 2; level += 1) {
        const upstream = edges.filter(edge => group.has(edge.to)).map(edge => edge.from);
        for (const id of upstream) group.add(id);
      }
    }
    const focusNodes = nodes.filter(node => group.has(node.id));
    setView(fitMedia(width, height, focusNodes.length ? focusNodes : nodes));
    if (!fullscreen) setSelectedId(null);
    // Do not recenter while a title, result, or node position is being edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreen, referenceCanvas, viewportSize.width, viewportSize.height, workflow?.focusId, workflowNodesKey]);
  useLayoutEffect(() => {
    if (!referenceCanvas || !selected || selected.kind === 'group' || !viewportSize.height) return;
    const { x, y, w, h } = selected;
    setView(current => {
      const left = current.x + x * current.zoom;
      const top = current.y + y * current.zoom;
      const dx = left < 24 ? 24 - left : Math.min(0, viewportSize.width - 24 - left - w * current.zoom);
      const bottomLimit = importedCanvas ? viewportSize.height - 24 : viewportSize.height - inspectorHeight - 68;
      const dy = Math.max(61 - top, Math.min(0, bottomLimit - top - h * current.zoom));
      return dx || dy ? { ...current, x: current.x + dx, y: current.y + dy } : current;
    });
    // Frame the card when selection changes while letting the user pan and zoom freely afterward.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [referenceCanvas, selectedId, inspectorExpanded, viewportSize.width, viewportSize.height, inspectorHeight]);
  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element || referenceCanvas) return;
    if (workflow) {
      const guidedNodes = nodes.filter(node => managedIds.has(node.id));
      const focus = guidedNodes.find(node => node.id === workflow.focusId);
      if (focus) {
        const zoom = Math.max(.18, Math.min(.95, (element.clientWidth - 44) / focus.w, (element.clientHeight - 114) / focus.h));
        setView({ zoom, x: element.clientWidth / 2 - (focus.x + focus.w / 2) * zoom, y: (element.clientHeight - 52) / 2 - (focus.y + focus.h / 2) * zoom });
      } else {
        setView(fitViewOf(guidedNodes, element.clientWidth, element.clientHeight - 52));
      }
      setSelectedId(null);
      return;
    }
    // 以可读比例停在创作链上；全景用「适合屏幕」。
    const zoom = 0.6;
    setView({ zoom, x: element.clientWidth / 2 - 1000 * zoom, y: element.clientHeight / 2 - 400 * zoom });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [referenceCanvas, workflow?.stage, workflow?.focusId, workflowNodesKey]);
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest('.jm-create-menu--viewport, .jm-reference-inspector, .jm-reference-tools')) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      setView(current => zoomAtOf(current, current.zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12), event.clientX - rect.left, event.clientY - rect.top, importedCanvas ? 0.02 : 0.15));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);
  const zoomBy = (factor: number) => {
    const element = containerRef.current;
    if (element) glide(current => zoomAtOf(current, current.zoom * factor, element.clientWidth / 2, element.clientHeight / 2, importedCanvas ? 0.02 : 0.15));
  };
  const viewportPoint = (event: React.MouseEvent): CanvasPoint => {
    const rect = containerRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const openCreateMenu = (anchor: CanvasPoint) => {
    setNodeMenu(null); setPortMenu(null); setEdgeMenu(null); setFootMenu(null); setGroupMenu(null); setMotionFor(null);
    setCreateMenu({ anchor, world: { x: (anchor.x - view.x) / view.zoom, y: (anchor.y - view.y) / view.zoom } });
  };
  const openNodeMenu = (event: React.MouseEvent<HTMLDivElement>, node: JmNode) => {
    const editor = event.target instanceof Element ? event.target.closest('textarea, input, [contenteditable="true"]') : null;
    if (editor && !(node.kind === 'text' && editor.matches('textarea.jm-text-body'))) return;
    event.preventDefault();
    event.stopPropagation();
    const menuWidth = 236;
    const menuHeight = 500;
    setSelectedId(node.id);
    setCreateMenu(null); setPortMenu(null); setEdgeMenu(null); setFootMenu(null); setGroupMenu(null); setMotionFor(null);
    setNodeMenu({
      nodeId: node.id,
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 8)),
      createAnchor: viewportPoint(event),
    });
  };
  const centerWorld = () => {
    const element = containerRef.current;
    if (!element) return { x: 300, y: 200 };
    return { x: (element.clientWidth / 2 - view.x) / view.zoom, y: (element.clientHeight / 2 - view.y) / view.zoom };
  };
  const centerOn = (node: JmNode) => {
    const element = containerRef.current;
    if (!element) return;
    glide(current => {
      // The prompt inspector overlays the canvas; reserving its full height here
      // shrinks imported Dreamina nodes to thumbnail size. Frame the selected card
      // against the actual viewport, then let the inspector sit below it.
      const readableZoom = Math.max(.45, Math.min(.9, (element.clientWidth - (importedCanvas ? inspectorWidth + 40 : 80)) / node.w,
        (element.clientHeight - 100) / node.h));
      const zoom = importedCanvas && current.zoom < .35 ? readableZoom : current.zoom;
      const focusCenterX = importedCanvas ? Math.max(40, (element.clientWidth - inspectorWidth - 32) / 2) : element.clientWidth / 2;
      return { zoom, x: focusCenterX - (node.x + node.w / 2) * zoom,
        y: element.clientHeight / 2 - (node.y + node.h / 2) * zoom };
    });
    setSelectedId(node.id);
  };
  const openPortMenu = (node: JmNode, side: 'l' | 'r') => {
    setSelectedId(node.id);
    setCreateMenu(null);
    setPortMenu({ nodeId: node.id, side, x: side === 'l' ? node.x - 14 : node.x + node.w + 14, y: node.y + node.h / 2 });
  };
  const addNode = (kind: JmNodeKind, at?: { x: number; y: number }, init: Partial<JmNode> = {}) => {
    pushHistory();
    const point = at ?? centerWorld();
    const node = makeNode(kind, point.x - 180, point.y - 140, { ratio: defaultRatio, resolution: kind === 'video' ? DEFAULT_VIDEO_RESOLUTION : '1K', duration: 5, ...init });
    setNodes(current => [...current, node]);
    setSelectedId(node.id);
    return node;
  };
  const connect = (from: string, to: string, record = true) => {
    if (!canConnectNodes(edges, from, to)) return false;
    if (record) pushHistory();
    setEdges(current => [...current, { id: crypto.randomUUID(), from, to }]);
    return true;
  };
  const upstreamImages = (id: string) => edges.filter(edge => edge.to === id).map(edge => nodesById.get(edge.from)).filter((node): node is JmNode => Boolean(node && node.kind === 'image' && node.src));
  const worldPoint = (clientX: number, clientY: number): CanvasPoint => {
    const rect = containerRef.current?.getBoundingClientRect();
    return rect ? { x: (clientX - rect.left - view.x) / view.zoom, y: (clientY - rect.top - view.y) / view.zoom } : { x: 0, y: 0 };
  };
  const beginPortWire = (event: React.PointerEvent<HTMLButtonElement>, node: JmNode, side: 'l' | 'r') => {
    event.preventDefault();
    event.stopPropagation();
    const next: PortWire = {
      nodeId: node.id, side, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY,
      point: { x: side === 'r' ? node.x + node.w : node.x, y: node.y + node.h / 2 }, moved: false,
    };
    wireDragRef.current = next;
    setWireDrag(next);
    setPortMenu(null);
    setSelectedId(node.id);
    containerRef.current?.setPointerCapture(event.pointerId);
  };
  const createVideoFromWorkflowNode = (sourceId: string, afterCreate: () => void) => {
    const source = nodesById.get(sourceId);
    if (!source?.src) { props.onNotify('图片结果还没有准备好，暂时不能接视频'); return; }
    const video = addNode('video', { x: source.x + source.w + 150, y: source.y }, {
      title: `视频 · ${source.title}`,
      prompt: '保留主体外形与材质，镜头缓慢推进，光线自然变化，动作连贯，画面稳定。',
      model: DEFAULT_WORKFLOW_VIDEO_MODEL,
      ratio: source.ratio ?? defaultRatio,
      resolution: DEFAULT_VIDEO_RESOLUTION, duration: 5, status: 'idle', tag: '由图片节点接入',
    });
    connect(source.id, video.id);
    const element = containerRef.current;
    if (element) glide(fitViewOf([...nodes, video], element.clientWidth, element.clientHeight - 52));
    setSelectedId(video.id);
    afterCreate();
    props.onNotify('已在当前画布接入视频节点，可继续编辑后生成');
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.button !== 1) return;
    const target = event.target as HTMLElement;
    const nodeElement = target.closest<HTMLElement>('[data-jm-node]');
    const nodeId = nodeElement?.dataset.jmNode;
    const dragHandle = Boolean(target.closest('[data-jm-drag-handle]'));
    const mediaElement = target.closest<HTMLElement>('.jm-image-preview, .jm-video-wrap > video');
    const isEditable = Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
    const isHandPan = pointerMode === 'hand' || spacePanning || event.button === 1;
    if (isEditable) return;
    const interactive = target.closest('button, a, input, select, textarea, video, [data-jm-ui]');

    // Pan gestures may start on a node's content/media/title, while functional controls
    // continue to receive their normal clicks and keyboard input.
    if (isHandPan) {
      if (interactive && (!nodeId || (!dragHandle && !mediaElement))) return;
      event.preventDefault();
    } else {
      // In select mode, the title is an explicit drag handle. Media and the non-control
      // card surface remain draggable, but menus, ports and form controls are not.
      if (interactive && !dragHandle && !mediaElement) return;
      if (!nodeId && interactive) return;
    }

    event.currentTarget.focus({ preventScroll: true });
    setCreateMenu(null); setPortMenu(null); setGroupMenu(null); setMotionFor(null); setEdgeMenu(null); setFootMenu(null); setNodeMenu(null);
    if (nodeId && !isHandPan) {
      const node = nodesById.get(nodeId);
      if (!node) return;
      dragRef.current = { type: 'node', id: nodeId, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
        nodeX: node.x, nodeY: node.y, moved: false, suppressMediaClick: Boolean(mediaElement) };
    } else {
      dragRef.current = { type: 'pan', pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
        viewX: view.x, viewY: view.y, moved: false, suppressClick: isHandPan && Boolean(mediaElement) };
    }
    // Keep a media surface as the click target until movement crosses the drag
    // threshold. Capturing immediately retargets a plain click to the viewport,
    // so image/video previews never receive it.
    if (!mediaElement) {
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* detached viewport */ }
    }
  };
  const applyImportedCanvasPan = (x: number, y: number) => {
    const world = containerRef.current?.querySelector<HTMLElement>('.jm-world');
    if (!world) return;
    world.style.transform = `translate(${x}px, ${y}px) scale(${view.zoom})`;
    world.style.setProperty('--jm-title-scale', String(Math.min(2.2, 1 / view.zoom)));
  };
  const applyImportedNodePosition = (id: string, x: number, y: number) => {
    const viewport = containerRef.current;
    if (!viewport) return;
    const nodeElement = Array.from(viewport.querySelectorAll<HTMLElement>('[data-jm-node]')).find(element => element.dataset.jmNode === id);
    if (nodeElement) { nodeElement.style.left = `${x}px`; nodeElement.style.top = `${y}px`; }
    const moved = nodesById.get(id);
    if (!moved) return;
    const currentNode = { ...moved, x, y };
    viewport.querySelectorAll<SVGPathElement>('.jm-edges path[data-jm-edge-from]').forEach(path => {
      const fromId = path.dataset.jmEdgeFrom;
      const toId = path.dataset.jmEdgeTo;
      if (fromId !== id && toId !== id) return;
      const from = fromId === id ? currentNode : fromId ? nodesById.get(fromId) : undefined;
      const to = toId === id ? currentNode : toId ? nodesById.get(toId) : undefined;
      if (from && to) path.setAttribute('d', edgePathOf(from, to));
    });
    viewport.querySelectorAll<HTMLButtonElement>('.jm-edge-plus[data-jm-edge-mid-from]').forEach(button => {
      const fromId = button.dataset.jmEdgeMidFrom;
      const toId = button.dataset.jmEdgeMidTo;
      if (fromId !== id && toId !== id) return;
      const from = fromId === id ? currentNode : fromId ? nodesById.get(fromId) : undefined;
      const to = toId === id ? currentNode : toId ? nodesById.get(toId) : undefined;
      if (!from || !to) return;
      const mid = edgeMidOf(from, to);
      button.style.left = `${mid.x}px`;
      button.style.top = `${mid.y}px`;
    });
  };
  const processPointerMove = (pointerId: number, clientX: number, clientY: number) => {
    const wire = wireDragRef.current;
    if (wire && wire.pointerId === pointerId) {
      const next = {
        ...wire,
        point: worldPoint(clientX, clientY),
        moved: wire.moved || Math.hypot(clientX - wire.clientX, clientY - wire.clientY) > 6,
      };
      wireDragRef.current = next;
      setWireDrag(next);
      return;
    }
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== pointerId) return;
    const dx = clientX - drag.startX; const dy = clientY - drag.startY;
    if (!drag.moved) {
      if (Math.abs(dx) + Math.abs(dy) <= 4) return;
      if (drag.type === 'node') pushHistory();
      drag.moved = true;
      // A real media drag now needs pointer capture so it can continue outside
      // the node while a click without movement remains a normal preview click.
      if (drag.type === 'node' && drag.suppressMediaClick) {
        try { containerRef.current?.setPointerCapture(pointerId); } catch { /* detached viewport */ }
      }
    }
    if (drag.type === 'pan') {
      drag.nextViewX = drag.viewX + dx;
      drag.nextViewY = drag.viewY + dy;
      if (importedCanvas) applyImportedCanvasPan(drag.nextViewX, drag.nextViewY);
      else setView(current => ({ ...current, x: drag.nextViewX!, y: drag.nextViewY! }));
    } else {
      drag.nextX = drag.nodeX + dx / view.zoom;
      drag.nextY = drag.nodeY + dy / view.zoom;
      if (importedCanvas) applyImportedNodePosition(drag.id, drag.nextX, drag.nextY);
      else patch(drag.id, { x: drag.nextX, y: drag.nextY });
    }
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    pendingPointerMoveRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
    if (pointerMoveFrameRef.current !== null) return;
    pointerMoveFrameRef.current = window.requestAnimationFrame(() => {
      pointerMoveFrameRef.current = null;
      const pending = pendingPointerMoveRef.current;
      pendingPointerMoveRef.current = null;
      if (pending) processPointerMove(pending.pointerId, pending.clientX, pending.clientY);
    });
  };
  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const pendingMove = pendingPointerMoveRef.current;
    if (pendingMove?.pointerId === event.pointerId) {
      if (pointerMoveFrameRef.current !== null) window.cancelAnimationFrame(pointerMoveFrameRef.current);
      pointerMoveFrameRef.current = null;
      pendingPointerMoveRef.current = null;
      processPointerMove(event.pointerId, event.clientX, event.clientY);
    }
    const wire = wireDragRef.current;
    if (wire && wire.pointerId === event.pointerId) {
      wireDragRef.current = null;
      setWireDrag(null);
      dragRef.current = null;
      const moved = wire.moved || Math.hypot(event.clientX - wire.clientX, event.clientY - wire.clientY) > 6;
      if (!moved) {
        const node = nodesById.get(wire.nodeId);
        if (node) openPortMenu(node, wire.side);
        return;
      }
      const targetPort = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLButtonElement>('.jm-port');
      const targetNodeId = targetPort?.closest<HTMLElement>('[data-jm-node]')?.dataset.jmNode;
      const targetSide = targetPort?.classList.contains('is-left') ? 'l' : targetPort?.classList.contains('is-right') ? 'r' : undefined;
      if (targetNodeId && targetNodeId !== wire.nodeId && targetSide && targetSide !== wire.side) {
        const from = wire.side === 'r' ? wire.nodeId : targetNodeId;
        const to = wire.side === 'l' ? wire.nodeId : targetNodeId;
        if (connect(from, to)) setSelectedId(to);
        else props.onNotify('这条连线会重复连接或形成循环，请换一个节点');
      }
      return;
    }
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.type === 'node' && drag.moved && importedCanvas && drag.nextX !== undefined && drag.nextY !== undefined) {
      patch(drag.id, { x: drag.nextX, y: drag.nextY });
    }
    if (drag.type === 'pan' && drag.moved && importedCanvas && drag.nextViewX !== undefined && drag.nextViewY !== undefined) {
      setView(current => ({ ...current, x: drag.nextViewX!, y: drag.nextViewY! }));
    }
    if (drag.moved && drag.type === 'node' && drag.suppressMediaClick) {
      suppressedMediaClickRef.current.set(drag.id, Date.now() + 500);
    }
    if (drag.moved && drag.type === 'pan' && drag.suppressClick) {
      const targetNodeId = (event.target as HTMLElement).closest<HTMLElement>('[data-jm-node]')?.dataset.jmNode;
      if (targetNodeId) {
        suppressedMediaClickRef.current.set(targetNodeId, Date.now() + 500);
      }
    }
    if (drag.type === 'node') {
      const node = nodesById.get(drag.id);
      if (node && !drag.moved && importedCanvas && view.zoom < .35) centerOn(node);
      else setSelectedId(drag.id);
    }
    if (drag && !drag.moved && drag.type === 'pan') setSelectedId(null);
  };
  const consumeSuppressedMediaClick = (nodeId: string, event: React.MouseEvent) => {
    const expiresAt = suppressedMediaClickRef.current.get(nodeId);
    if (event.detail === 0 || expiresAt === undefined) return false;
    suppressedMediaClickRef.current.delete(nodeId);
    if (expiresAt < Date.now()) return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  };
  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-jm-node], [data-jm-ui], button, input, textarea, select, video')) return;
    openCreateMenu(viewportPoint(event));
  };
  const onCanvasContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    if ((event.target as Element).closest('[data-jm-ui], [data-jm-node]')) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    setSelectedId(null);
    openCreateMenu(viewportPoint(event));
  };

  const canSubmitNode = (node: JmNode) => !managedIds.has(node.id) && !node.consistencyReference && !submittedNodes.current.has(node.id)
    && node.status !== 'running' && node.status !== 'awaiting';
  const recordMedia = async (nodeId: string, request: GenerationRequest, snapshot: TaskSnapshot<MediaTaskResult>) => {
    patch(nodeId, { taskId: request.id, src: snapshot.result?.media?.[0]?.url, assetId: undefined });
    await props.onRecordTask(request, snapshot);
  };
  const runImage = async (node: JmNode) => {
    if (!canSubmitNode(node)) return;
    const prompt = node.prompt ?? '';
    if (!prompt.trim()) { props.onNotify('先填写提示词再提交生成'); return; }
    if (!props.imageConfigured) { props.onNotify('先到「接口设置」连接图片生成 API，再在画布提交生成'); return; }
    if (node.origin?.model && node.model === node.origin.model) {
      void loadNodeModels('image');
      props.onNotify(`已保留即梦原模型 ${node.origin.model}，请在模型菜单选择当前接口的模型后再生成`);
      return;
    }
    const model = node.model || props.imageModel || 'gpt-image-2.5';
    const refs = upstreamImages(node.id).slice(0, 8);
    const request: GenerationRequest = {
      id: `task_${node.id}_${Date.now().toString(36)}`, requestId: newImageRequestId(), mode: 'image', prompt, model, ratio: node.ratio ?? defaultRatio,
      duration: 0, quality: node.resolution ?? '1K', count: 1, referenceIds: refs.flatMap(ref => ref.assetId ? [ref.assetId] : []), createdAt: new Date().toISOString(),
    };
    submittedNodes.current.add(node.id);
    patch(node.id, { status: 'running', progress: 0, error: undefined, model, taskId: undefined });
    let submissionStarted = false;
    try {
      const referenceImages = await Promise.all(refs.map(async ref => ({ assetId: ref.assetId, file: await sourceBlob(ref.src!), fileName: `${ref.title}.jpg` })));
      rememberImageSubmission(imageTaskWithSnapshot(request, pendingImageSnapshot(request)));
      patch(node.id, { taskId: request.id });
      submissionStarted = true;
      const snapshot = await props.api.generateImage({ requestId: request.requestId, prompt, referenceImages, aspectRatio: request.ratio, quality: request.quality, count: 1, model });
      await recordMedia(node.id, request, snapshot);
    } catch (error) {
      await recordMedia(node.id, request, imageSubmissionFailure(request, error, submissionStarted));
    } finally { submittedNodes.current.delete(node.id); }
  };
  const runVideo = async (node: JmNode) => {
    if (!canSubmitNode(node)) return;
    if (!node.prompt?.trim()) { props.onNotify('先填写镜头内容与动作，再生成视频'); return; }
    const directReferences = upstreamImages(node.id);
    const source = directReferences.find(reference => !reference.consistencyReference);
    if (!source) { props.onNotify('先等待已连接的首帧图片完成，再生成视频'); return; }
    if (node.origin?.model && node.model === node.origin.model) {
      void loadNodeModels('video');
      props.onNotify(`已保留即梦原模型 ${node.origin.model}，请在模型菜单选择当前接口的模型后再生成`);
      return;
    }
    const carriedContinuity = upstreamImages(source.id).filter(reference => reference.consistencyReference);
    const ordered = [source, ...directReferences.filter(reference => reference !== source), ...carriedContinuity];
    const references = ordered.filter((reference, index) => ordered.findIndex(candidate =>
      (candidate.continuityReferenceId ?? candidate.assetId ?? candidate.id)
        === (reference.continuityReferenceId ?? reference.assetId ?? reference.id)) === index);
    if (references.length > 14) { props.onNotify('一个视频节点最多连接 14 张参考图'); return; }
    const model = node.model || workflow?.videoModel || DEFAULT_WORKFLOW_VIDEO_MODEL;
    const referenceGuide = references.length > 1
      ? `参考素材按上传顺序：${references.map((ref, index) => `参考图 ${index + 1} 对应 ${referenceToken(ref)}（${ref.title}）`).join('，')}。`
      : '';
    const continuityGuide = !node.prompt.includes('【固定参考画面要求】')
      ? references.filter(reference => reference.consistencyReference && reference.prompt?.trim())
        .map(reference => `${reference.title}：${reference.prompt}`).join('\n')
      : '';
    const prompt = [node.prompt, referenceGuide, continuityGuide].filter(Boolean).join('\n\n');
    const { prompt: boundedPrompt, motion, truncated } = fitShotVideoPrompt(prompt, node.motion || '固定镜头');
    const resolution = node.resolution?.toLowerCase() || '720p';
    const quality = resolution === '480p' ? 'standard' : resolution === '720p' ? 'high' : 'ultra';
    const request: GenerationRequest = {
      id: `task_${node.id}_${Date.now().toString(36)}`, mode: 'video', prompt: boundedPrompt, model, ratio: node.ratio ?? defaultRatio,
      duration: node.duration ?? 5, quality: resolution, count: 1,
      referenceIds: references.map(ref => ref.assetId ?? ref.id), createdAt: new Date().toISOString(),
    };
    if (truncated) props.onNotify('提示词较长，已按接口限制截取提交内容，画布原稿已保留。');
    submittedNodes.current.add(node.id);
    patch(node.id, { status: 'running', progress: 0, error: undefined, model, taskId: undefined });
    try {
      const images = await Promise.all(references.map(async (ref, index) => {
        const file = await sourceBlob(ref.src!);
        const extension = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
        return { assetId: ref.assetId, file, fileName: `reference-${index + 1}.${extension}` };
      }));
      const shot = { id: node.id, title: node.title, durationSeconds: request.duration, shotSize: 'medium' as const, visual: boundedPrompt,
        cameraMovement: motion, dialogue: '', narration: '', referenceAssetIds: request.referenceIds };
      const options = { aspectRatio: request.ratio, quality, model: request.model };
      const snapshot = await props.api.generateVideoFromImages(images.length === 1
        ? { ...options, shots: [{ shot, image: images[0] }] }
        : { ...options, shots: [{ shot }], referenceImages: images });
      await recordMedia(node.id, request, snapshot);
    } catch (error) { patch(node.id, { status: 'failed', error: errorMessage(error) }); }
    finally { submittedNodes.current.delete(node.id); }
  };
  const runImageFromText = (node: JmNode) => {
    if (!node.prompt?.trim()) { props.onNotify('先填写提示词再生成图片'); return; }
    if (!props.imageConfigured) {
      props.onNotify('先到「接口设置」连接图片生成 API，再提交画布任务');
      return;
    }
    const image = addNode('image', { x: node.x + node.w + 340, y: node.y + 140 }, {
      title: `首帧 · ${node.title}`,
      prompt: node.prompt,
      ratio: node.ratio ?? defaultRatio,
      resolution: '1K',
      status: 'idle',
      tag: '由文本生成',
    });
    connect(node.id, image.id, false);
    if (referenceCanvas) centerOn(image);
    void runImage(image);
  };
  const send = (node: JmNode) => {
    if (node.kind === 'image') void runImage(node);
    else if (node.kind === 'video') void runVideo(node);
    else runImageFromText(node);
  };
  const polish = async (node: JmNode) => {
    try {
      const draft = await props.api.optimizePrompt({ mode: node.kind === 'video' ? 'video' : 'image', prompt: node.prompt ?? '', context: '无限画布节点扩写与重写', references: [] });
      patch(node.id, { prompt: draft.suggestedPrompt });
      props.onNotify('已扩写与重写（对接 prompt-optimization）');
    } catch (error) { props.onNotify(errorMessage(error)); }
  };
  const captureFrame = async (node: JmNode, position: 'current' | 'first' | 'last' = 'current'): Promise<JmNode | undefined> => {
    const video = rootRef.current?.querySelector<HTMLVideoElement>(`[data-jm-video="${CSS.escape(node.id)}"]`);
    if (!video?.src) { props.onNotify('先为节点载入视频'); return undefined; }
    if (capturingFrames.current.has(node.id)) return undefined;
    capturingFrames.current.add(node.id);
    try {
      const blob = await canvasVideoFrame(video, position);
      const label = position === 'first' ? '首帧' : position === 'last' ? '尾帧' : '当前帧';
      const title = `${node.title}_${label}`;
      const [asset] = await props.onImportFiles([new File([blob], `${title}.jpg`, { type: 'image/jpeg' })]);
      if (!asset) return undefined;
      const existing = position === 'current' ? undefined : nodes.find(item => item.kind === 'image'
        && edges.some(edge => edge.from === node.id && edge.to === item.id)
        && (item.frameKind === position || item.title === title));
      const frameData: Partial<JmNode> = { title, assetId: asset.id, src: asset.src, ratio: node.ratio, tag: label, status: 'done',
        frameKind: position === 'current' ? undefined : position };
      if (existing) {
        pushHistory();
        patch(existing.id, frameData);
        setSelectedId(existing.id);
        props.onNotify(`${label}已更新，可连接到下一镜`);
        return { ...existing, ...frameData };
      } else {
        const usedRows = edges.filter(edge => edge.from === node.id && nodes.some(item => item.id === edge.to && item.kind === 'image')).length;
        const frame = addNode('image', { x: node.x + node.w + 330, y: node.y + 140 + usedRows * 350 }, frameData);
        connect(node.id, frame.id, false);
        centerOn(frame);
        props.onNotify(`${label}已提取，可连接到下一镜`);
        return frame;
      }
    } catch (error) { props.onNotify(errorMessage(error)); return undefined; }
    finally { capturingFrames.current.delete(node.id); }
  };
  const createNextShotFromTail = async (node: JmNode) => {
    const frame = await captureFrame(node, 'last');
    if (!frame) return;
    const basePrompt = [
      node.prompt,
      `镜5｜以${frame.title}作为首帧，承接上一镜尾帧。保持主体、场景、机位、光线、色温和材质连续，动作从尾帧自然继续。`,
    ].filter(Boolean).join('\n\n');
    const text = nodes.find(item => item.kind === 'text' && item.title.startsWith('镜5')) ?? addNode('text', {
      x: frame.x + frame.w + 170, y: frame.y - 20,
    }, { title: '镜5 提示词', prompt: basePrompt, status: 'done' });
    const video = nodes.find(item => item.kind === 'video' && item.title.includes('镜5')) ?? addNode('video', {
      x: text.x + text.w + 170, y: text.y,
    }, {
      title: '视频 · 镜5', prompt: basePrompt, model: node.model || workflow?.videoModel || DEFAULT_WORKFLOW_VIDEO_MODEL,
      ratio: node.ratio ?? defaultRatio, resolution: node.resolution ?? DEFAULT_VIDEO_RESOLUTION, duration: node.duration ?? 5,
      status: 'idle', tag: '由尾帧接入',
    });
    if (!edges.some(edge => edge.from === frame.id && edge.to === text.id)) connect(frame.id, text.id, false);
    if (!edges.some(edge => edge.from === text.id && edge.to === video.id)) connect(text.id, video.id, false);
    if (!edges.some(edge => edge.from === frame.id && edge.to === video.id)) connect(frame.id, video.id, false);
    centerOn(video);
    props.onNotify('已建立镜5：尾帧 → 提示词 → 视频，可修改提示词后提交生成');
  };
  const downloadNode = async (node: JmNode) => {
    if (!node.src) { props.onNotify('该节点还没有可下载的媒体'); return; }
    try {
      const blob = await (await fetch(node.src)).blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      const extension = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || (node.kind === 'video' ? 'mp4' : 'png');
      anchor.href = url; anchor.download = `${node.title}.${extension}`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { props.onNotify(errorMessage(error)); }
  };
  const removeNode = (id: string) => {
    if (managedIds.has(id)) return;
    pushHistory();
    setNodes(current => current.filter(node => node.id !== id));
    setEdges(current => current.filter(edge => edge.from !== id && edge.to !== id));
    if (selectedIdRef.current === id) setSelectedId(null);
  };
  const duplicateNode = (id: string, offset = 36) => {
    const source = nodesById.get(id);
    if (!source || managedIds.has(id)) return;
    pushHistory();
    const copy = duplicateCanvasNode(source, crypto.randomUUID(), offset);
    setNodes(current => [...current, copy]);
    setSelectedId(copy.id);
    setNodeMenu(null);
    props.onNotify('已复制节点副本');
  };
  const copyNode = (id: string) => {
    const source = nodesById.get(id);
    if (!source || managedIds.has(id)) return false;
    copiedNodeRef.current = { ...source, items: source.items?.map(item => ({ ...item })) };
    pasteCountRef.current = 0;
    props.onNotify('节点已复制，可在画布中粘贴');
    return true;
  };
  const pasteNode = (at?: CanvasPoint) => {
    const source = copiedNodeRef.current;
    if (!source || managedIds.has(source.id)) return false;
    pasteCountRef.current += 1;
    pushHistory();
    const copy = duplicateCanvasNode(source, crypto.randomUUID(), 36 * pasteCountRef.current);
    if (at) {
      copy.x = at.x - copy.w / 2;
      copy.y = at.y - copy.h / 2;
    }
    setNodes(current => [...current, copy]);
    setSelectedId(copy.id);
    setNodeMenu(null);
    setCreateMenu(null);
    props.onNotify('已粘贴节点');
    return true;
  };
  duplicateNodeActionRef.current = duplicateNode;
  copyNodeActionRef.current = copyNode;
  pasteNodeActionRef.current = pasteNode;
  deleteNodeActionRef.current = removeNode;
  const copyCanvasLink = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('view', 'jmcanvas');
    url.searchParams.delete('jmproject');
    url.searchParams.delete('sample');
    try {
      await navigator.clipboard.writeText(url.href);
      props.onNotify('画布链接已复制');
    } catch {
      props.onNotify('无法复制画布链接');
    }
  };
  const openUpload = (target?: string) => {
    uploadTarget.current = target ?? null;
    uploadRef.current?.click();
  };
  const addMediaFiles = async (files: File[], target?: JmNode, label = '本地上传') => {
    const imported = await props.onImportFiles(files);
    imported.forEach((asset, index) => {
      const at = target ? { x: target.x - 350, y: target.y + target.h / 2 + index * 64 } : undefined;
      const node = addNode(asset.type, at, { title: asset.name, assetId: asset.id, src: asset.src, tag: label, status: 'done' });
      if (target && asset.type === 'image') connect(node.id, target.id, false);
    });
    if (target && imported.length) setSelectedId(target.id);
  };
  const onUpload = async (files: File[]) => {
    const target = uploadTarget.current ? nodesById.get(uploadTarget.current) : undefined;
    uploadTarget.current = null;
    if (files.length) await addMediaFiles(files, target);
  };
  const focusNodePrompt = (node: JmNode) => {
    setSelectedId(node.id);
    window.requestAnimationFrame(() => {
      const id = CSS.escape(node.id);
      rootRef.current?.querySelector<HTMLTextAreaElement>(
        `[data-jm-prompt="${id}"]:not([readonly]), [data-jm-text="${id}"]`,
      )?.focus({ preventScroll: true });
    });
  };
  const copyNodePrompt = async (node: JmNode) => {
    try {
      await navigator.clipboard.writeText(workflow?.nodePrompts?.[node.id]?.value ?? node.prompt ?? '');
      props.onNotify('提示词已复制');
    } catch { props.onNotify('无法访问剪贴板，请选中提示词后复制'); }
  };
  const onCanvasPaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const insideEditor = Boolean(target.closest('textarea, input, [contenteditable="true"]'));
    const mediaTarget = selected && (selected.kind === 'image' || selected.kind === 'video') && !managedIds.has(selected.id) ? selected : undefined;
    const files = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/') || file.type.startsWith('video/'));
    if (files.length && (!insideEditor || (mediaTarget && target.dataset.jmPrompt === mediaTarget.id && files.some(file => file.type.startsWith('image/'))))) {
      event.preventDefault();
      setCreateMenu(null); setNodeMenu(null);
      void addMediaFiles(files, mediaTarget, '剪贴板');
      return;
    }
    if (insideEditor) return;
    const prompt = event.clipboardData.getData('text/plain');
    if (!prompt.trim()) return;
    event.preventDefault();
    setCreateMenu(null); setNodeMenu(null);
    const editableNode = selected && selected.kind !== 'group' && (!managedIds.has(selected.id) || workflow?.nodePrompts?.[selected.id]);
    if (!editableNode) {
      addNode('text', undefined, { prompt });
      return;
    }
    const currentPrompt = workflow?.nodePrompts?.[selected.id]?.value ?? selected.prompt ?? '';
    const nextPrompt = [currentPrompt, prompt].filter(Boolean).join('\n');
    if (selected.kind !== 'text' && nextPrompt.length > 4000) {
      props.onNotify('粘贴后将超过 4000 字，请精简后再粘贴');
      return;
    }
    pushHistory();
    patch(selected.id, { prompt: nextPrompt });
    focusNodePrompt(selected);
  };
  const addFromAsset = (asset: Asset) => {
    addNode(asset.type, undefined, { title: asset.name, assetId: asset.id, src: asset.src, poster: asset.thumbnail, tag: '资产库', status: 'done' });
    props.onNotify('已从资产库添加到画布');
  };
  const applyRich = (node: JmNode, mark: string) => {
    const area = document.querySelector(`[data-jm-text="${node.id}"]`) as HTMLTextAreaElement | null;
    const value = node.prompt ?? '';
    if (!area) { patch(node.id, { prompt: value + mark }); return; }
    const { selectionStart: s, selectionEnd: e } = area;
    const sel = value.slice(s, e) || '文本';
    const wrap = mark === 'H1' ? `# ${sel}` : mark === 'H2' ? `## ${sel}` : mark === 'H3' ? `### ${sel}` : mark === '99' ? `> ${sel}` : mark === '—' ? `\n---\n${sel}` : mark === 'B' ? `**${sel}**` : mark === 'I' ? `*${sel}*` : mark === 'U' ? `__${sel}__` : mark === 'S' ? `~~${sel}~~` : sel;
    patch(node.id, { prompt: value.slice(0, s) + wrap + value.slice(e) });
  };
  const saveBox = () => {
    if (!selected) return;
    const ids = new Set([selected.id, ...edges.filter(edge => edge.from === selected.id).map(edge => edge.to)]);
    // Templates carry the prompt and controls. Live task IDs and results belong to the original canvas.
    const templates = nodes.filter(node => ids.has(node.id)).map(({ taskId, src, poster, progress, error, tag, ...node }) => ({
      ...node, status: 'idle' as const,
    }));
    const next = [...personalBoxes, {
      name: selected.title,
      nodes: templates,
      edges: edges.filter(edge => ids.has(edge.from) && ids.has(edge.to)),
    }];
    try {
      localStorage.setItem('creator-canvas-toolbox-v1', JSON.stringify(next));
      setPersonalBoxes(next);
      props.onNotify(`已保存「${selected.title}」的提示词和连线`);
    } catch { props.onNotify('浏览器存储空间不足，工具箱未保存'); }
  };
  const applyBox = (box: ToolboxEntry) => {
    const center = centerWorld();
    const original = nodesBounds(box.nodes);
    const ids = new Map<string, string>();
    const copies = box.nodes.map(node => {
      const id = crypto.randomUUID();
      ids.set(node.id, id);
      return {
        ...node, id,
        x: center.x + node.x - (original.minX + original.maxX) / 2,
        y: center.y + node.y - (original.minY + original.maxY) / 2,
      };
    });
    const copiedEdges = box.edges.map(edge => ({ id: crypto.randomUUID(), from: ids.get(edge.from)!, to: ids.get(edge.to)! }));
    pushHistory();
    setNodes(current => [...current, ...copies]);
    setEdges(current => [...current, ...copiedEdges]);
    setSelectedId(copies[0]?.id ?? null);
    setToolboxOpen(false);
  };
  const applyPreset = (name: string) => {
    if (name !== '角色设定与一键多视图') { props.onNotify('该预设需要即梦侧能力，暂未对接'); return; }
    const at = centerWorld();
    const text = addNode('text', { x: at.x - 300, y: at.y }, { title: '角色设定' });
    const image = addNode('image', { x: at.x + 100, y: at.y }, { title: '三视图', ratio: '4:3' });
    connect(text.id, image.id);
    setToolboxOpen(false);
    props.onNotify('已应用预设：文本设定→三视图图片节点链');
  };

  const assetRows = props.assets.filter(asset => (assetKind === 'all' || asset.type === assetKind) && (!assetQuery || asset.name.includes(assetQuery)));
  const taskRows = props.tasks.filter(task => (historyKind === 'all' || task.request.mode === historyKind));
  const searchRows = searchQuery ? nodes.filter(node => node.title.includes(searchQuery) || (node.prompt ?? '').includes(searchQuery)) : [];
  const expanded = expandId ? nodesById.get(expandId) ?? null : null;
  useLayoutEffect(() => {
    const dialog = previewDialogRef.current;
    if (expanded && dialog && !dialog.open) {
      rootRef.current?.querySelectorAll<HTMLVideoElement>('video[data-jm-video]').forEach(video => video.pause());
      dialog.showModal();
    }
    if (!expanded && dialog?.open) dialog.close();
  }, [expanded?.id]);
  const workflowActions = (actions: WorkflowCanvasAction[], nodeId?: string) => actions.map(action => (
    <button key={action.label} type="button" className={action.primary ? 'jm-workflow-primary' : 'jm-workflow-secondary'}
      disabled={action.disabled} onClick={() => action.kind === 'image-to-video' && nodeId ? createVideoFromWorkflowNode(nodeId, action.run) : action.run()}>{action.label}</button>
  ));

  const workflowPrompt = (node: JmNode) => {
    const prompt = workflow?.nodePrompts?.[node.id];
    if (!prompt) return null;
    return <div className="jm-prompt-card jm-workflow-prompt" data-jm-ui>
      <label><span>{node.title}</span><textarea aria-label="编辑提示词" value={prompt.value} placeholder={prompt.placeholder || '输入本节点的提示词'} onChange={event => prompt.change(event.target.value)} /></label>
      <div className="jm-workflow-prompt-tools">
        <button type="button" className="jm-workflow-secondary" disabled={!prompt.value.trim()} onClick={() => void polish({ ...node, prompt: prompt.value })}>扩写与重写</button>
        <button type="button" className="jm-link-btn" aria-label="关闭提示词" title="关闭提示词" onClick={() => setSelectedId(null)}><Icon name="close" size={14} /></button>
      </div>
    </div>;
  };

  const insertReference = (node: JmNode, reference: JmNode) => {
    const field = rootRef.current?.querySelector<HTMLTextAreaElement>(`[data-jm-prompt="${CSS.escape(node.id)}"]`);
    const value = workflow?.nodePrompts?.[node.id]?.value ?? node.prompt ?? '';
    const mentionStart = mention?.nodeId === node.id && value[mention.index] === '@' ? mention.index : undefined;
    const start = mentionStart ?? field?.selectionStart ?? value.length;
    const end = mentionStart !== undefined ? start + 1 : field?.selectionEnd ?? start;
    const token = `${start && !/\s/.test(value[start - 1]) ? ' ' : ''}${referenceToken(reference)} `;
    if (value.length - (end - start) + token.length > 4000) { props.onNotify('提示词已达到 4000 字'); return; }
    patch(node.id, { prompt: value.slice(0, start) + token + value.slice(end) });
    setMention(null);
    requestAnimationFrame(() => {
      field?.focus({ preventScroll: true });
      field?.setSelectionRange(start + token.length, start + token.length);
    });
  };
  const renderPortMenu = () => {
    if (!portMenu) return null;
    const base = nodesById.get(portMenu.nodeId);
    if (!base) return null;
    const upstream = portMenu.side === 'l';
    const existing = nodes.filter(node => node.id !== base.id && node.kind !== 'group'
      && canConnectNodes(edges, upstream ? node.id : base.id, upstream ? base.id : node.id));
    const style: CSSProperties = referenceCanvas ? {
      left: Math.max(8, Math.min(viewportSize.width - 252, view.x + portMenu.x * view.zoom)),
      top: Math.max(8, Math.min(viewportSize.height - 330, view.y + portMenu.y * view.zoom)),
    } : { left: portMenu.x, top: portMenu.y };
    return <div className={`jm-create-menu jm-port-menu${referenceCanvas ? ' jm-create-menu--viewport' : ''}`} data-jm-ui style={style}>
      <small>{upstream ? '添加上游节点' : '添加下游节点'}</small>
      {existing.length > 0 ? <div className="jm-connect-list" aria-label="连接已有节点">
        {existing.map(node => <button key={node.id} type="button" className="jm-connect-option" title={`连接 ${node.title}`} onClick={() => {
          const connected = upstream ? connect(node.id, base.id) : connect(base.id, node.id);
          setPortMenu(null);
          if (connected) setSelectedId(base.id);
        }}>
          <span className="jm-connect-thumb">{node.src && node.kind === 'image' ? <img src={node.src} alt="" /> : <Icon name={kindIcon(node.kind)} size={14} />}</span>
          <span className="jm-connect-label"><strong>{node.title}</strong><small>{node.kind === 'text' ? '文本节点' : node.kind === 'video' ? '视频节点' : '图片节点'}</small></span>
        </button>)}
      </div> : <p className="jm-connect-empty">画布里还没有其他可连接节点</p>}
      <small>新建并自动连接</small>
      {(['text', 'image', 'video'] as const).map(kind => (
        <button key={kind} type="button" onClick={() => {
          const at = upstream ? { x: base.x - 460, y: base.y + base.h / 2 } : { x: base.x + base.w + 205, y: base.y + base.h / 2 };
          const node = addNode(kind, at);
          if (upstream) connect(node.id, base.id, false); else connect(base.id, node.id, false);
          setPortMenu(null);
          if (referenceCanvas) centerOn(node);
        }}><Icon name={kindIcon(kind)} size={13} />{JM_KIND_LABEL[kind]}</button>
      ))}
    </div>;
  };
  const promptCard = (node: JmNode) => {
    const controlled = managedIds.has(node.id);
    const managedPrompt = workflow?.nodePrompts?.[node.id];
    const managedActions = workflow?.nodeActions?.[node.id] ?? [];
    const prompt = managedPrompt?.value ?? node.prompt ?? '';
    const refs = node.kind !== 'text' ? upstreamImages(node.id) : [];
    const modelKind = node.kind === 'video' ? 'video' : 'image';
    const defaultModel = modelKind === 'video' ? workflow?.videoModel || DEFAULT_WORKFLOW_VIDEO_MODEL : props.imageModel || 'gpt-image-2.5';
    return <div className="jm-prompt-card" data-jm-ui>
      {referenceCanvas && node.kind !== 'text' && (!controlled || managedPrompt) && <div className="jm-reference-presets">
        {VISUAL_PRESETS.map(preset => (
          <label key={preset.label} className="jm-reference-preset">
            <Icon name={preset.icon} size={17} />
            <JmRowSelect ariaLabel={preset.label} value="" placeholder={preset.label} options={preset.options} onChange={value => {
              const next = [prompt, `${preset.label}：${value}。`].filter(Boolean).join('\n');
              if (next.length <= 4000) patch(node.id, { prompt: next });
              else props.onNotify('提示词已达到 4000 字');
            }} />
          </label>
        ))}
        {node.kind === 'video' && !controlled && <label className="jm-reference-preset">
          <Icon name="video" size={17} />
          <JmRowSelect ariaLabel="运镜" value={node.motion || ''} placeholder="运镜"
            options={[...new Set([...(node.motion ? [node.motion] : []), ...JM_MOTIONS])]}
            onChange={motion => patch(node.id, { motion })} />
        </label>}
      </div>}
      <div className="jm-prompt-top">
        {referenceCanvas && <div className="jm-ref-chips" aria-label="参考图片">
          {refs.map((ref, index) => (
            <span key={ref.id} className="jm-ref-chip">
              <button type="button" className="jm-ref-pick" aria-label={`引用 ${ref.title}`} title={ref.title} disabled={controlled && !managedPrompt} onClick={() => insertReference(node, ref)}>
                <img src={ref.poster || ref.src} alt="" decoding="async" /><span className="jm-ref-number">{index + 1}</span>
              </button>
              {!controlled && <button type="button" aria-label={`移除参考 ${ref.title}`} title="移除参考连线" onClick={() => {
                pushHistory();
                setEdges(current => current.filter(edge => !(edge.from === ref.id && edge.to === node.id)));
              }}><Icon name="close" size={10} /></button>}
            </span>
          ))}
          {node.kind !== 'text' && <button type="button" className="jm-square-btn" title="连接画布中的其他节点" aria-label="连接画布中的其他节点" onClick={() => openPortMenu(node, 'l')}><Icon name="plus" size={19} /></button>}
        </div>}
        {!referenceCanvas && node.kind !== 'text' && <button type="button" className="jm-square-btn" title="连接画布中的其他节点" aria-label="连接画布中的其他节点" onClick={() => openPortMenu(node, 'l')}><Icon name="plus" size={14} /></button>}
        {prompt.trim() && <button type="button" className="jm-link-btn" title="复制提示词" aria-label="复制提示词" onClick={() => void copyNodePrompt(node)}><Icon name="copy" size={13} /></button>}
        <button type="button" className="jm-expand-btn" title={expandedPromptId === node.id ? '缩回提示词' : '放大提示词编辑'} onClick={() => {
          if (referenceCanvas) setExpandedPromptId(id => id === node.id ? null : node.id);
          else setExpandId(node.id);
        }}><Icon name="expand" size={13} /></button>
      </div>
      {!referenceCanvas && refs.length > 0 && (
        <div className="jm-ref-chips">
          {refs.map(ref => (
            <span key={ref.id} className="jm-ref-chip">
              <img src={ref.poster || ref.src} alt="" decoding="async" />
              <span>{ref.title}</span>
              <button type="button" title="移除参考连线" onClick={() => { pushHistory(); setEdges(current => current.filter(edge => !(edge.from === ref.id && edge.to === node.id))); }}><Icon name="close" size={10} /></button>
            </span>
          ))}
        </div>
      )}
      <JmPromptTextarea
        dataPrompt={node.id}
        label="节点提示词"
        maxLength={4000}
        readOnly={controlled && !managedPrompt}
        value={prompt}
        placeholder={node.kind === 'text' ? '输入或粘贴文字' : node.kind === 'video' ? '输入或粘贴视频提示词，@ 引用素材' : '输入或粘贴图片提示词，@ 引用素材'}
        onCommit={value => patch(node.id, { prompt: value })}
        onDraftChange={(value, selectionStart) => {
          if (referenceCanvas) setMention(refs.length && value[selectionStart - 1] === '@' ? { nodeId: node.id, index: selectionStart - 1 } : null);
        }}
        onKeyDown={event => {
          if (mention?.nodeId === node.id && event.key === 'Escape') {
            event.stopPropagation();
            setMention(null);
          }
        }}
      />
      {node.origin && <small className="jm-source-note">即梦创作记录{node.origin.model ? ` · 原模型 ${node.origin.model}` : ''}</small>}
      {(node.origin?.outputs?.length ?? 0) > 1 && <div className="jm-prompt-row jm-history-outputs">
        <span className="jm-source-note">历史产物</span>
        <JmRowSelect ariaLabel="历史版本"
          value={`第 ${Math.max(0, node.origin!.outputs!.findIndex(item => item.resourceId === node.origin!.selectedResourceId)) + 1} 版`}
          options={node.origin!.outputs!.map((_item, index) => `第 ${index + 1} 版`)}
          onChange={value => {
            const index = node.origin!.outputs!.findIndex((_item, at) => `第 ${at + 1} 版` === value);
            const result = dreaminaOutputPatch(node, node.origin!.outputs![index]?.resourceId ?? '');
            if (result) { pushHistory(); patch(node.id, result); }
          }} />
      </div>}
      {referenceCanvas && mention?.nodeId === node.id && refs.length > 0 && <div className="jm-mention-menu" role="group" aria-label="选择要引用的图片">
        {refs.map((ref, index) => <button key={ref.id} type="button" onClick={() => insertReference(node, ref)}>
          <span>{index + 1}</span>{ref.title}
        </button>)}
      </div>}
      <div className="jm-prompt-row">
        {!referenceCanvas && <button type="button" className="jm-row-btn" title="添加参考" onClick={() => openUpload(node.id)}><Icon name="plus" size={13} /></button>}
        {!referenceCanvas && <button type="button" className="jm-row-btn" title="引用上游节点" onClick={() => {
          const ups = edges.filter(edge => edge.to === node.id).map(edge => nodesById.get(edge.from)).filter(Boolean) as JmNode[];
          if (!ups.length) { props.onNotify('先用左侧圆端口连接上游节点，再 @ 引用'); return; }
          patch(node.id, { prompt: `${node.prompt ?? ''}${ups.map(up => ` @${up.title}`).join('')}` });
        }}><Icon name="more" size={13} /></button>}
        {node.kind !== 'text' && (!controlled || referenceCanvas) && <>
          {!referenceCanvas && <button type="button" className="jm-row-btn is-disabled" disabled title="未对接：全局风格库"><Icon name="wand" size={13} />风格<Icon name="chevronDown" size={11} /></button>}
          <JmRowSelect
            ariaLabel="模型"
            value={node.model || defaultModel}
            options={[...new Set([node.model || defaultModel, defaultModel, ...(modelCatalog[modelKind] ?? [])])]}
            onOpen={manualCreation ? () => void loadNodeModels(modelKind) : undefined}
            onChange={model => patch(node.id, { model })}
          />
          <JmRowSelect ariaLabel="比例" value={node.ratio ?? defaultRatio} options={RATIOS} onChange={ratio => patch(node.id, { ratio })} />
          <JmRowSelect
            ariaLabel="分辨率"
            value={node.origin ? node.resolution ?? (node.kind === 'video' ? DEFAULT_VIDEO_RESOLUTION : '1K') : node.kind === 'video' && !VIDEO_RESOLUTIONS.includes(node.resolution ?? '') ? DEFAULT_VIDEO_RESOLUTION : node.resolution ?? (node.kind === 'video' ? DEFAULT_VIDEO_RESOLUTION : '1K')}
            options={node.origin ? [...new Set([...(node.resolution ? [node.resolution] : []), ...(node.kind === 'video' ? VIDEO_RESOLUTIONS : RESOLUTIONS)])] : node.kind === 'video' ? VIDEO_RESOLUTIONS : RESOLUTIONS}
            onChange={resolution => patch(node.id, { resolution })}
          />
          {node.kind === 'video' && <>
            <JmRowSelect ariaLabel="时长" value={String(node.duration ?? 5)} options={[...new Set([...(node.duration ? [String(node.duration)] : []), ...DURATIONS.map(String)])]} onChange={duration => patch(node.id, { duration: Number(duration) })} />
            {referenceCanvas
              ? <span className="jm-reference-mode">{refs.length > 1 ? '多图参考' : editableExample ? '首帧参考' : '单图参考'}</span>
              : <button type="button" className="jm-row-btn" title="运镜库" onClick={() => setMotionFor(id => id === node.id ? null : node.id)}><Icon name="video" size={13} />{node.motion ?? '运镜'}<Icon name="chevronDown" size={11} /></button>}
          </>}
        </>}
        {controlled && !referenceCanvas && node.model && <span className="jm-reference-mode">{node.model}</span>}
        {controlled && !referenceCanvas && node.ratio && <span className="jm-reference-mode">{node.ratio}</span>}
        {referenceCanvas && refs.length > 0 && (!controlled || managedPrompt) && <select className="jm-row-select" aria-label="@ 引用参考图" value="" onChange={event => {
          const ref = refs.find(item => item.id === event.target.value);
          if (ref) insertReference(node, ref);
        }}>
          <option value="" disabled>@</option>
          {refs.map(ref => <option key={ref.id} value={ref.id}>{ref.title}</option>)}
        </select>}
        {(!controlled || managedPrompt) && <button type="button" className="jm-row-btn" title="扩写与重写（对接 prompt-optimization）" onClick={() => void polish(node)}><Icon name="wand" size={13} /></button>}
        {controlled ? workflowActions(managedActions, node.id)
          : <button type="button" className="jm-send" title={node.kind === 'text' ? '由此提示词生成图片' : '提交生成'}
            aria-label={node.kind === 'text' ? '生成图片' : '提交生成'} disabled={!canSubmitNode(node)} onClick={() => send(node)}><Icon name="arrowUp" size={14} /></button>}
      </div>
      {motionFor === node.id && (
        <div className="jm-motion-pop">
          <strong>运镜库</strong>
          <div className="jm-motion-grid">
            {JM_MOTIONS.map(motion => (
              <button key={motion} type="button" className={node.motion === motion ? 'is-on' : ''} onClick={() => { patch(node.id, { motion }); setMotionFor(null); }}>{motion}</button>
            ))}
          </div>
        </div>
      )}
    </div>;
  };

  const nodeToolbar = (node: JmNode) => (
    <div className="jm-node-toolbar" data-jm-ui>
      {node.kind === 'text' ? !managedIds.has(node.id) && <>
        <span className="jm-swatch" aria-hidden="true" />
        {['H1', 'H2', 'H3', '99', '—', 'B', 'I', 'U', 'S'].map(mark => (
          <button key={mark} type="button" className="jm-rich-btn" onClick={() => applyRich(node, mark)}>{mark}</button>
        ))}
        {!manualCreation && <button type="button" className="jm-rich-btn is-disabled" disabled title="未对接：插入链接"><Icon name="link" size={13} /></button>}
        <button type="button" className="jm-rich-btn" onClick={() => patch(node.id, { prompt: (node.prompt ?? '').replace(/[#>*_~—-]{1,3}/g, '') })}>清除</button>
      </> : node.kind === 'image' ? !manualCreation && IMAGE_GROUPS.map(group => (
        <span key={group.name} className="jm-group-wrap">
          <button type="button" className="jm-group-btn" onClick={() => setGroupMenu(menu => menu?.nodeId === node.id && menu.group === group.name ? null : { nodeId: node.id, group: group.name })}>
            <Icon name="sliders" size={13} />{group.name}<Icon name="chevronDown" size={11} />
          </button>
          {groupMenu?.nodeId === node.id && groupMenu.group === group.name && (
            <span className="jm-group-menu">
              {group.items.map(item => <button key={item} type="button" disabled title="未对接：需要即梦侧编辑能力">{item}</button>)}
            </span>
          )}
        </span>
      )) : [...(node.kind === 'video' ? [{ name: '抽帧', items: FRAME_ACTIONS.map(action => action.label), wired: FRAME_ACTIONS.map(action => action.label) }] : []),
        ...VIDEO_GROUPS.filter(group => !manualCreation && (!referenceCanvas || group.name !== '素材拆解'))].map(group => (
        <span key={group.name} className="jm-group-wrap">
          <button type="button" className="jm-group-btn" onClick={() => setGroupMenu(menu => menu?.nodeId === node.id && menu.group === group.name ? null : { nodeId: node.id, group: group.name })}>
            <Icon name="sliders" size={13} />{group.name}<Icon name="chevronDown" size={11} />
          </button>
          {groupMenu?.nodeId === node.id && groupMenu.group === group.name && (
            <span className="jm-group-menu">
              {group.items.map(item => (
                <button key={item} type="button" disabled={!group.wired?.includes(item) || !node.src} title={group.wired?.includes(item) ? '保存为下游图片节点' : '未对接：需要即梦侧编辑能力'} onClick={() => {
                  if (!group.wired?.includes(item)) return;
                  void captureFrame(node, FRAME_ACTIONS.find(action => action.label === item)?.position);
                  setGroupMenu(null);
                }}>{item}</button>
              ))}
            </span>
          )}
        </span>
      ))}
      {node.kind === 'video' && !managedIds.has(node.id) && <button type="button" className="jm-group-btn" title="截取尾帧并建立镜5节点" onClick={() => void createNextShotFromTail(node)}><Icon name="image" size={13} />生成镜5</button>}
      <button type="button" className="jm-group-btn" onClick={saveBox}>添加到工具箱</button>
      <button type="button" className="jm-group-btn" title="下载" disabled={!node.src} onClick={() => void downloadNode(node)}><Icon name="download" size={13} /></button>
      <button type="button" className="jm-group-btn" title="放大编辑" onClick={() => setExpandId(node.id)}><Icon name="expand" size={13} /></button>
      {!managedIds.has(node.id) && <button type="button" className="jm-group-btn jm-node-delete-btn" title="删除节点" aria-label={`删除节点：${node.title}`} onClick={() => removeNode(node.id)}><Icon name="trash" size={13} /></button>}
    </div>
  );

  const showNodeImages = (node: JmNode) => {
    const { x, y, zoom } = view;
    const left = x + node.x * zoom;
    const top = y + node.y * zoom;
    const { width, height } = viewportSize;
    return width > 0 && height > 0
      && left < width + MEDIA_OVERSCAN && left + node.w * zoom > -MEDIA_OVERSCAN
      && top < height + MEDIA_OVERSCAN && top + node.h * zoom > -MEDIA_OVERSCAN;
  };
  const overviewCanvas = importedCanvas && view.zoom < .16;

  const visibleNodes = useMemo(() => {
    if (nodes.length < 80 || viewportSize.width <= 0 || viewportSize.height <= 0 || view.zoom <= 0) return nodes;
    const margin = NODE_OVERSCAN / view.zoom;
    const left = -view.x / view.zoom - margin;
    const top = -view.y / view.zoom - margin;
    const right = (viewportSize.width - view.x) / view.zoom + margin;
    const bottom = (viewportSize.height - view.y) / view.zoom + margin;
    const activeId = dragRef.current?.type === 'node' ? dragRef.current.id : null;
    return nodes.filter(node => node.id === selectedId || node.id === activeId
      || (node.x + node.w >= left && node.x <= right && node.y + node.h >= top && node.y <= bottom));
  }, [nodes, viewportSize.width, viewportSize.height, view.x, view.y, view.zoom, selectedId]);
  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map(node => node.id)), [visibleNodes]);
  const visibleEdges = useMemo(() => edges.filter(edge => visibleNodeIds.has(edge.from) || visibleNodeIds.has(edge.to)), [edges, visibleNodeIds]);

  const renderNode = (node: JmNode, index = 0) => (
    <div key={node.id} className={`jm-node kind-${node.kind}${selectedId === node.id ? ' is-selected' : ''}${relatedNodes.has(node.id) ? ' is-linked' : ''}`} data-jm-node={node.id} style={{ left: node.x, top: node.y, width: node.w, animationDelay: `${Math.min(index, 12) * 45}ms` }} onContextMenu={event => openNodeMenu(event, node)}>
      {!referenceCanvas && selectedId === node.id && nodeToolbar(node)}
      <div className="jm-card">
      {selectedId === node.id && (['tl', 'tr', 'bl', 'br'] as const).map(pos => <span key={pos} className={`jm-handle is-${pos}`} aria-hidden="true" />)}
      <button type="button" className="jm-port is-left" data-jm-ui title="拖入上游节点，或点击选择" aria-label="连接上游节点" onPointerDown={event => beginPortWire(event, node, 'l')} onClick={event => { if (event.detail === 0) openPortMenu(node, 'l'); }}>+</button>
      <button type="button" className="jm-port is-right" data-jm-ui title="拖出连线，或点击选择下游节点" aria-label="连接下游节点" onPointerDown={event => beginPortWire(event, node, 'r')} onClick={event => { if (event.detail === 0) openPortMenu(node, 'r'); }}>+</button>
      <div className="jm-node-head">
        <button type="button" className="jm-node-name" data-jm-ui data-jm-drag-handle aria-pressed={selectedId === node.id} onClick={() => {
          if (importedCanvas && view.zoom < .35) centerOn(node);
          else setSelectedId(node.id);
        }}>
          <Icon name={kindIcon(node.kind)} size={14} />{node.title}
        </button>
        <button type="button" className="jm-link-btn" data-jm-ui title="复制节点引用" onClick={() => { void navigator.clipboard?.writeText(`@${node.title}`); props.onNotify('节点引用已复制'); }}><Icon name="link" size={12} /></button>
      </div>
      <div className="jm-frame" style={{ height: node.h - JM_CARD_CHROME }}>
        {node.kind === 'text' ? (
          managedIds.has(node.id) ? (
            <div className="jm-workflow-text" onDoubleClick={() => setExpandId(node.id)}>{node.prompt || '等待创作'}</div>
          ) : overviewCanvas ? (
            <div className="jm-overview-placeholder"><Icon name="text" size={16} /><span>文本</span></div>
          ) : (
            <JmPromptTextarea dataPrompt={node.id} className="jm-text-body" label="文本节点内容" value={node.prompt ?? ''} placeholder="输入或粘贴文字" onFocus={() => setSelectedId(node.id)} onCommit={value => patch(node.id, { prompt: value })} />
          )
        ) : node.kind === 'group' ? (
          overviewCanvas ? <div className="jm-overview-placeholder"><Icon name="grid" size={16} /><span>{node.items?.length ?? 0} 个素材</span></div> : <div className="jm-group-grid">
            {(node.items ?? []).map(item => (
              <figure key={item.src}>
                <span className="jm-mini-head"><Icon name="image" size={11} />{item.label}</span>
                {showNodeImages(node) && <img src={item.src} alt={item.label} decoding="async" />}
                <span className="jm-mini-foot">{item.label}<small>合成素材</small></span>
              </figure>
            ))}
          </div>
        ) : node.src ? (
          node.kind === 'video' ? (
            overviewCanvas ? <button type="button" className="jm-overview-media" data-jm-ui aria-label={`放大观看：${node.title}`} onClick={() => { setSelectedId(node.id); setExpandId(node.id); }}>
              {node.poster ? <img className="jm-media jm-overview-thumb" src={node.poster} alt={node.title} loading="lazy" decoding="async" /> : <Icon name="video" size={19} />}
            </button>
              : <JmVideo node={node} cover={referenceCanvas} onSelect={() => { if (referenceCanvas) setSelectedId(node.id); }} onPreview={() => setExpandId(node.id)} onMediaClick={event => consumeSuppressedMediaClick(node.id, event)} />
          ) : <button type="button" className="jm-image-preview" data-jm-ui aria-label={`查看大图：${node.title}`}
            onClick={event => { if (consumeSuppressedMediaClick(node.id, event)) return; setSelectedId(node.id); setExpandId(node.id); }}
            onDoubleClick={event => { event.preventDefault(); event.stopPropagation(); }}>
            {overviewCanvas
              ? <img className="jm-media jm-overview-thumb" src={node.poster || node.src} alt={node.title} loading="lazy" decoding="async" draggable={false} />
              : showNodeImages(node) && <img className="jm-media" src={node.poster || node.src} alt={node.title} decoding="async" draggable={false} />}
          </button>
        ) : managedIds.has(node.id) ? (
          <div className="jm-workflow-placeholder"><Icon name={kindIcon(node.kind)} size={26} /><span>{node.tag || '待生成'}</span></div>
        ) : overviewCanvas ? (
          <div className="jm-overview-placeholder"><Icon name={kindIcon(node.kind)} size={16} /><span>{node.status === 'done' ? '已完成' : '待生成'}</span></div>
        ) : node.kind === 'video' && (referenceCanvas || manualCreation) ? (
          <div className="jm-workflow-placeholder"><Icon name="image" size={26} /><span>连接图片节点作为首帧</span></div>
        ) : (
          <div className="jm-empty-body">
            <div className="jm-empty-actions">
              <button type="button" data-jm-ui onClick={() => openUpload(node.id)}><Icon name="upload" size={13} />上传</button>
              <button type="button" data-jm-ui onClick={() => setAssetOpen(true)}><Icon name="folder" size={13} />素材库</button>
            </div>
            <small>试试：</small>
            {node.kind === 'image' ? !node.consistencyReference && <>
              <button type="button" data-jm-ui className="jm-try-btn" onClick={() => focusNodePrompt(node)}><Icon name="text" size={12} />文生图</button>
              <button type="button" data-jm-ui className="jm-try-btn" disabled={!upstreamImages(node.id).length} title={upstreamImages(node.id).length ? '以上游图为参考生成' : '先连接上游图片节点'} onClick={() => void runImage(node)}><Icon name="image" size={12} />图生图</button>
              {!manualCreation && <button type="button" data-jm-ui className="jm-try-btn is-disabled" disabled title="未对接：局部重绘"><Icon name="brush" size={12} />局部重绘</button>}
            </> : <>
              <button type="button" data-jm-ui className="jm-try-btn" disabled={!upstreamImages(node.id).some(reference => !reference.consistencyReference)} title="先连接上游图片节点" onClick={() => void runVideo(node)}><Icon name="video" size={12} />图生视频</button>
              {!manualCreation && <>
                <button type="button" data-jm-ui className="jm-try-btn is-disabled" disabled title="未对接：首尾帧">首尾帧生成</button>
                <button type="button" data-jm-ui className="jm-try-btn is-disabled" disabled title="未对接：参考视频复刻">参考复刻</button>
              </>}
            </>}
          </div>
        )}
        {node.tag && node.src && <span className="jm-media-tag">{node.tag}</span>}
        {(node.status === 'running' || node.status === 'awaiting') && (
          <div className="jm-busy"><span className="jm-spinner" /><small>{node.status === 'awaiting' ? '受理待确认' : `生成中 ${Math.round(node.progress ?? 0)}%`}</small><span className="jm-busy-bar" style={{ width: `${Math.round(node.progress ?? 0)}%` }} /></div>
        )}
      </div>
      {node.kind !== 'group' && (
        <div className="jm-node-foot">
          <span>{node.title}</span>
          <small>{node.tag ?? (node.status === 'done' ? 'AI生成' : node.status === 'idle' ? '待生成' : node.status === 'running' ? '生成中' : node.status)}</small>
          <span className="jm-foot-more-wrap">
            <button type="button" className="jm-link-btn" data-jm-ui title="节点操作" onClick={() => setFootMenu(id => id === node.id ? null : node.id)}><Icon name="more" size={13} /></button>
            {!managedIds.has(node.id) && <button type="button" className="jm-link-btn jm-node-delete-btn" data-jm-ui title="删除节点" aria-label={`删除节点：${node.title}`} onClick={() => removeNode(node.id)}><Icon name="trash" size={13} /></button>}
            {footMenu === node.id && (
              <span className="jm-group-menu jm-foot-menu">
                <button type="button" disabled={!node.src} onClick={() => { void downloadNode(node); setFootMenu(null); }}>下载</button>
                <button type="button" onClick={() => { setExpandId(node.id); setFootMenu(null); }}>放大编辑</button>
              </span>
            )}
          </span>
        </div>
      )}
      </div>
      {node.error && <div className="jm-node-error" role="status">{node.error}</div>}
      {!referenceCanvas && !!workflow?.nodeActions?.[node.id]?.length && <div className="jm-workflow-node-actions" data-jm-ui>{workflowActions(workflow.nodeActions[node.id], node.id)}</div>}
      {!referenceCanvas && !managedIds.has(node.id) && node.kind !== 'group' && selectedId === node.id && promptCard(node)}
    </div>
  );

  const surface = (
    <div className={`jm-root${workflow ? ' jm-root--workflow' : ''}${props.embedded ? ' jm-root--embedded' : ''}${referenceCanvas ? ' jm-root--reference' : ''}${fullscreen ? ' jm-root--fullscreen' : ''}`}
      ref={rootRef} aria-label={workflow ? `${workflow.title}画布` : '无限画布'}>
      <header className="jm-topbar">
        <div className="jm-topbar-left">
          {!workflow && <button type="button" className="jm-link-btn" title="返回工作台" onClick={props.onExit}><Icon name="arrowLeft" size={16} /></button>}
          <Icon name="canvas" size={17} />
          {workflow
            ? <strong className="jm-workflow-stage">{workflow.stageLabel}</strong>
            : <input className="jm-project-name" data-jm-ui value={projectName} onChange={event => setProjectName(event.target.value)} aria-label="项目名" />}
          {workflow?.summary && <span className="jm-workflow-summary">{workflow.summary}</span>}
          {!workflow && <div className="jm-tabs" data-jm-ui>
            <button type="button" className={listOpen ? 'is-on' : ''} onClick={() => setListOpen(open => !open)}><Icon name="grid" size={13} />列表</button>
            <button type="button" className={!listOpen ? 'is-on' : ''} onClick={() => setListOpen(false)}><Icon name="canvas" size={13} />画布</button>
          </div>}
        </div>
        <div className="jm-topbar-right" data-jm-ui>
          {!workflow && <>
          {!nodes.length && <button type="button" className="jm-top-btn" onClick={() => {
            pushHistory();
            const example = demoGraph();
            setNodes(example.nodes);
            setEdges(example.edges);
            setAssetOpen(false);
          }}><Icon name="canvas" size={13} />打开合成画布示例</button>}
          <button type="button" className="jm-top-btn is-disabled" disabled title="未对接：全局风格库"><Icon name="wand" size={13} />风格库<Icon name="chevronDown" size={11} /></button>
          <select className="jm-top-select" value={defaultRatio} onChange={event => setDefaultRatio(event.target.value)} aria-label="默认比例">
            {RATIOS.map(ratio => <option key={ratio} value={ratio}>默认比例 {ratio}</option>)}
          </select>
          <button type="button" className="jm-top-btn" onClick={() => void copyCanvasLink()}><Icon name="link" size={13} />分享</button>
          <span className={`jm-credit${props.imageConfigured ? ' is-on' : ''}`}>✦ {props.imageConfigured ? '网关已连接' : '未连接图片 API'}</span>
          <span className="jm-avatar" aria-hidden="true">映</span>
          </>}
          {workflow?.projectAction && <button type="button" className="jm-top-btn jm-workflow-example-toggle" aria-label={workflow.projectAction.label} title={workflow.projectAction.label} disabled={workflow.projectAction.disabled} onClick={workflow.projectAction.run}>
            <Icon name="canvas" size={13} /><span>{workflow.projectAction.label}</span>
          </button>}
          <button type="button" className={`jm-top-btn${searchOpen ? ' is-on' : ''}`} title="搜索节点" aria-label="搜索节点" onClick={() => setSearchOpen(open => !open)}><Icon name="search" size={14} /></button>
          {workflow?.onDetails && <button type="button" className="jm-top-btn" aria-controls="video-edit-details" onClick={workflow.onDetails}><Icon name="settings" size={14} />编辑详情</button>}
          {props.settingsPanel && <button type="button" className={`jm-top-btn${props.settingsPanel.open ? ' is-on' : ''}`} aria-expanded={props.settingsPanel.open}
            onClick={() => props.settingsPanel?.onOpenChange(!props.settingsPanel.open)}><Icon name="sliders" size={14} />自由生图</button>}
          {workflow?.promptLibrary}
          {workflow && <button type="button" className="jm-top-btn jm-fullscreen-toggle" onClick={toggleFullscreen}
            aria-label={fullscreen ? '退出全屏' : '全屏画布'} title={fullscreen ? '退出全屏 (Esc)' : '全屏画布'}>
            <Icon name={fullscreen ? 'close' : 'fullscreen'} size={15} /><span>{fullscreen ? '退出全屏' : '全屏画布'}</span>
          </button>}
        </div>
        {searchOpen && (
          <div className="jm-search-pop" data-jm-ui>
            <input autoFocus value={searchQuery} placeholder="输入节点名称或文本内容" onChange={event => setSearchQuery(event.target.value)} />
            {searchRows.map(node => (
              <button key={node.id} type="button" onClick={() => { centerOn(node); setSearchOpen(false); }}>
                <Icon name={kindIcon(node.kind)} size={13} />{node.title}<small>{node.kind}</small>
              </button>
            ))}
            {searchQuery && !searchRows.length && <p>没有匹配节点</p>}
          </div>
        )}
      </header>

      <div className="jm-body">
        <nav ref={railRef} className="jm-rail ui-primary-nav" aria-label="画布导航" data-liquid-axis="vertical" data-liquid-motion="fluid" data-selection-state="completed">
          <span className="ui-nav-glass" aria-hidden="true" />
          <span ref={railDropRef} className="ui-nav-drop" aria-hidden="true" hidden />
          <div className="jm-rail-track">
            <button type="button" className="ui-nav-link" aria-current={railActive === 'assets' ? 'page' : undefined} data-nav-state={railActive === 'assets' ? 'completed' : 'idle'} title="资产库" onClick={() => setAssetOpen(open => !open)}><Icon name="folder" size={16} /></button>
            <button type="button" className="ui-nav-link" aria-current={railActive === 'list' ? 'page' : undefined} data-nav-state={railActive === 'list' ? 'completed' : 'idle'} title="列表" onClick={() => setListOpen(open => !open)}><Icon name="video" size={16} /></button>
            {!manualCreation && <button type="button" className="ui-nav-link" title="AI 角色库（未对接）" disabled><Icon name="home" size={16} /></button>}
            <button type="button" className="ui-nav-link" aria-current={railActive === 'history' ? 'page' : undefined} data-nav-state={railActive === 'history' ? 'completed' : 'idle'} title="生成历史" onClick={() => setHistoryOpen(open => !open)}><Icon name="clock" size={16} /></button>
          </div>
        </nav>

        {assetOpen && (
          <aside className="jm-assets" data-jm-ui>
            <div className="jm-assets-head">
              <strong>资产库</strong>
              <span className="jm-assets-views">
                <button type="button" className={assetView === 'list' ? 'is-on' : ''} title="列表视图" onClick={() => setAssetView('list')}><Icon name="menu" size={13} /></button>
                <button type="button" className={assetView === 'grid' ? 'is-on' : ''} title="宫格视图" onClick={() => setAssetView('grid')}><Icon name="grid" size={13} /></button>
              </span>
              <span className="jm-assets-count">{props.assets.length}</span>
            </div>
            <input className="jm-assets-search" value={assetQuery} placeholder="搜索资产库" onChange={event => setAssetQuery(event.target.value)} />
            <JmLiquidChips kinds={['all', 'image', 'video', 'text'] as const} value={assetKind} onChange={setAssetKind} label="资产类型" />
            <div className={assetView === 'grid' ? 'jm-assets-grid' : 'jm-assets-list'}>
              {assetRows.map(asset => assetView === 'grid' ? (
                <button key={asset.id} type="button" className="jm-asset-card" onClick={() => addFromAsset(asset)}>
                  {asset.type === 'image' ? <img src={asset.thumbnail || asset.src} alt="" loading="lazy" decoding="async" /> : <span className="jm-asset-video"><Icon name="video" size={18} /></span>}
                  <span>{asset.name}</span>
                </button>
              ) : (
                <button key={asset.id} type="button" onClick={() => addFromAsset(asset)}>
                  {asset.type === 'image' ? <img src={asset.thumbnail || asset.src} alt="" loading="lazy" decoding="async" /> : <span className="jm-asset-icon"><Icon name={asset.type === 'video' ? 'video' : 'text'} size={14} /></span>}
                  <span>{asset.name}</span>
                </button>
              ))}
              {!assetRows.length && <p className="jm-assets-empty">没有匹配资产</p>}
            </div>
            <button type="button" className="jm-assets-collapse" onClick={() => setAssetOpen(false)}><Icon name="chevronLeft" size={13} />收起资产库</button>
          </aside>
        )}

        {historyOpen && (
          <aside className="jm-history" data-jm-ui>
            <div className="jm-assets-head"><strong>生成历史</strong><button type="button" className="jm-link-btn" onClick={() => setHistoryOpen(false)}><Icon name="close" size={13} /></button></div>
            <JmLiquidChips kinds={['all', 'image', 'video'] as const} value={historyKind} onChange={setHistoryKind} label="历史类型" />
            <div className="jm-assets-list">
              {taskRows.map(task => (
                <button key={task.id} type="button" onClick={() => {
                  const asset = props.assets.find(item => item.id === task.assetIds[0]);
                  if (asset) addFromAsset(asset);
                  else props.onNotify('该任务结果未保存在素材库，无法重新添加到画布');
                }}>
                  <span className="jm-asset-icon"><Icon name={task.request.mode === 'video' ? 'video' : 'image'} size={14} /></span>
                  <span>{task.request.prompt.slice(0, 22)}<small>{task.request.mode} · {task.status} · {task.createdAt.slice(5, 16).replace('T', ' ')}</small></span>
                </button>
              ))}
              {!taskRows.length && <p className="jm-assets-empty">还没有生成任务</p>}
            </div>
          </aside>
        )}

        <div
          ref={containerRef}
          className={`jm-viewport${pointerMode === 'hand' || spacePanning ? ' is-hand' : ''}`}
          data-testid="jm-canvas"
          tabIndex={0}
          aria-label="画布区域"
          onPaste={onCanvasPaste}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={event => {
            if (wireDragRef.current?.pointerId === event.pointerId) { wireDragRef.current = null; setWireDrag(null); }
            const cancelledDrag = dragRef.current;
            if (cancelledDrag?.pointerId === event.pointerId) {
              if (importedCanvas && cancelledDrag.type === 'node') applyImportedNodePosition(cancelledDrag.id, cancelledDrag.nodeX, cancelledDrag.nodeY);
              if (importedCanvas && cancelledDrag.type === 'pan') applyImportedCanvasPan(cancelledDrag.viewX, cancelledDrag.viewY);
              dragRef.current = null;
            }
            if (pendingPointerMoveRef.current?.pointerId === event.pointerId) {
              pendingPointerMoveRef.current = null;
              if (pointerMoveFrameRef.current !== null) window.cancelAnimationFrame(pointerMoveFrameRef.current);
              pointerMoveFrameRef.current = null;
            }
          }}
          onDoubleClick={onDoubleClick}
          onContextMenu={onCanvasContextMenu}
        >
          <div className={`jm-world${glideOn ? ' is-glide' : ''}`} style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
            ...(referenceCanvas ? { '--jm-title-scale': Math.min(2.2, 1 / view.zoom) } : {}),
          } as CSSProperties}>
            {!hideEdges && (
              <svg className="jm-edges" width={bounds.maxX + 600} height={bounds.maxY + 600} aria-hidden="true">
                {referenceCanvas && <defs>
                  <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">
                    <polygon points="0,0 10,5 0,10" fill="var(--accent)" />
                  </marker>
                </defs>}
                {visibleEdges.map(edge => {
                  const from = nodesById.get(edge.from);
                  const to = nodesById.get(edge.to);
                  if (!from || !to) return null;
                  const flowing = from.status === 'running' || to.status === 'running' || to.status === 'awaiting';
                  const related = relatedEdges.has(edge.id);
                  return <path key={edge.id} className={`${flowing ? 'is-flow' : ''}${related ? ' is-related' : ''}`}
                    data-jm-edge-from={from.id} data-jm-edge-to={to.id}
                    d={edgePathOf(from, to)} markerEnd={referenceCanvas ? `url(#${markerId})` : undefined} />;
                })}
                {wireDrag && (() => {
                  const node = nodesById.get(wireDrag.nodeId);
                  if (!node) return null;
                  const anchor = { x: wireDrag.side === 'r' ? node.x + node.w : node.x, y: node.y + node.h / 2 };
                  const from = wireDrag.side === 'r' ? anchor : wireDrag.point;
                  const to = wireDrag.side === 'r' ? wireDrag.point : anchor;
                  const dx = Math.max(48, Math.abs(to.x - from.x) / 2);
                  return <path className="jm-edge-preview" d={`M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`} />;
                })()}
              </svg>
            )}
            {visibleNodes.map((node, index) => renderNode(node, index))}
            {!hideEdges && visibleEdges.map(edge => {
              const from = nodesById.get(edge.from);
              const to = nodesById.get(edge.to);
              if (!from || !to) return null;
              const mid = edgeMidOf(from, to);
              return (
                <button key={`mid_${edge.id}`} type="button" className={`jm-edge-plus${relatedEdges.has(edge.id) ? ' is-related' : ''}`} data-jm-ui data-jm-edge-mid-from={from.id} data-jm-edge-mid-to={to.id} style={{ left: mid.x, top: mid.y }} title="沿连线添加节点" onClick={() => setEdgeMenu({ fromId: from.id, x: mid.x + 16, y: mid.y })}>+</button>
              );
            })}
            {edgeMenu && (
              <div className="jm-create-menu" data-jm-ui style={{ left: edgeMenu.x, top: edgeMenu.y }}>
                <small>沿连线添加节点</small>
                {(['text', 'image', 'video'] as JmNodeKind[]).map(kind => (
                  <button key={kind} type="button" onClick={() => {
                    const base = nodesById.get(edgeMenu.fromId)!;
                    const node = addNode(kind, { x: base.x + base.w + 160, y: base.y + base.h / 2 });
                    connect(base.id, node.id, false);
                    setEdgeMenu(null);
                  }}><Icon name={kindIcon(kind)} size={13} />{kind === 'text' ? '文本' : kind === 'image' ? '图片' : '视频'}</button>
                ))}
              </div>
            )}
            {!referenceCanvas && renderPortMenu()}
            {!nodes.length && !workflow && (
              <div className="jm-start" data-jm-ui>
                <strong>选择起点，开始创作</strong>
                <div className="jm-start-grid">
                  {CREATE_ITEMS.filter(item => item.kind !== 'asset' && item.kind !== 'upload').map(item => (
                    <button key={item.label} type="button" disabled={item.kind === 'disabled'} onClick={() => item.kind !== 'disabled' && addNode(item.kind as JmNodeKind)}>
                      <Icon name={item.icon} size={15} />{item.label}
                    </button>
                  ))}
                </div>
                <small>右键或双击空白画布 创建节点</small>
              </div>
            )}
          </div>
          {referenceCanvas && renderPortMenu()}
          {referenceCanvas && selected && <>
            <div className="jm-reference-tools">{nodeToolbar(selected)}</div>
            {selected.kind !== 'group' && (!managedIds.has(selected.id) || workflow?.nodePrompts?.[selected.id] || workflow?.nodeActions?.[selected.id]?.length)
              && <section key={selected.id} className={`jm-reference-inspector${inspectorExpanded ? ' is-expanded' : ''}`} aria-label={`${selected.title}提示词`} data-jm-ui style={inspectorStyle}>
              {promptCard(selected)}
            </section>}
          </>}
          {createMenu && (
            <div ref={createMenuRef} className="jm-create-menu jm-create-menu--viewport" role="group" aria-label="创建节点" data-jm-ui onContextMenu={event => event.preventDefault()}>
              <small aria-hidden="true">创建节点</small>
              {copiedNodeRef.current && <button type="button" onClick={() => { pasteNode(createMenu.world); }}><Icon name="copy" size={13} />粘贴</button>}
              {CREATE_ITEMS.filter(item => !manualCreation || item.kind !== 'disabled').map(item => (
                <button key={item.label} type="button" disabled={item.kind === 'disabled'} title={item.kind === 'disabled' ? '未对接：需要即梦侧能力' : undefined} onClick={() => {
                  if (item.kind === 'asset') setAssetOpen(true);
                  else if (item.kind === 'upload') openUpload();
                  else if (item.kind !== 'disabled') addNode(item.kind, createMenu.world);
                  setCreateMenu(null);
                }}><Icon name={item.icon} size={13} />{item.label}</button>
              ))}
            </div>
          )}
          {workflow?.busyLabel && <div className="jm-workflow-status" role="status"><span className="jm-spinner" aria-hidden="true" />{workflow.busyLabel}</div>}
        </div>
        {!referenceCanvas && selected && managedIds.has(selected.id) && workflowPrompt(selected)}
        {props.settingsPanel && <aside className="jm-settings-panel image-advanced-tools" hidden={!props.settingsPanel.open} aria-label="自由生图与接口参数" data-jm-ui>
          <div className="jm-assets-head">
            <strong>自由生图与接口参数</strong>
            <button type="button" className="jm-link-btn" aria-label="收起自由生图" onClick={() => props.settingsPanel?.onOpenChange(false)}><Icon name="close" size={15} /></button>
          </div>
          {props.settingsPanel.content}
        </aside>}

        {listOpen && (
          <div className="jm-list-overlay" data-jm-ui>
            <div className="jm-list-card">
              <div className="jm-assets-head"><strong>列表 · {nodes.length} 节点</strong><button type="button" className="jm-link-btn" onClick={() => setListOpen(false)}><Icon name="close" size={13} /></button></div>
              <table>
                <thead><tr><th>名称</th><th>类型</th><th>状态</th><th>模型</th><th>比例</th></tr></thead>
                <tbody>
                  {nodes.map(node => (
                    <tr key={node.id} onClick={() => { centerOn(node); setListOpen(false); }}>
                      <td>{node.title}</td><td>{node.kind}</td><td>{node.status}</td><td>{node.model ?? '—'}</td><td>{node.ratio ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {nodeMenu && (() => {
          const contextNode = nodesById.get(nodeMenu.nodeId);
          if (!contextNode) return null;
          const actions = workflow?.nodeActions?.[contextNode.id] ?? [];
          const hasPrompt = Boolean((workflow?.nodePrompts?.[contextNode.id]?.value ?? contextNode.prompt)?.trim());
          const localMedia = !managedIds.has(contextNode.id) && (contextNode.kind === 'image' || contextNode.kind === 'video');
          const canEditPrompt = contextNode.kind !== 'group' && (!managedIds.has(contextNode.id) || Boolean(workflow?.nodePrompts?.[contextNode.id]));
          const hasVideoSource = contextNode.kind !== 'video' || upstreamImages(contextNode.id).some(reference => !reference.consistencyReference);
          const runAndClose = (run: () => void) => { setNodeMenu(null); run(); };
          return createPortal(<div className="jm-node-context-menu" role="menu" aria-label={`${contextNode.title}节点操作`} data-jm-ui style={{ left: nodeMenu.x, top: nodeMenu.y, maxHeight: window.innerHeight - nodeMenu.y - 8 }} onContextMenu={event => event.preventDefault()}>
            <div className="jm-node-context-head"><strong>{contextNode.title}</strong><small>{contextNode.kind === 'text' ? '文本节点' : contextNode.kind === 'image' ? '图片节点' : contextNode.kind === 'video' ? '视频节点' : '组图节点'}</small></div>
            {actions.length > 0 && <div className="jm-node-context-section">
              {actions.map(action => <button key={action.label} type="button" role="menuitem" disabled={action.disabled} onClick={() => runAndClose(action.run)}><Icon name={action.primary ? 'play' : 'settings'} size={14}/>{action.label}</button>)}
            </div>}
            <div className="jm-node-context-section">
              {canEditPrompt && <button type="button" role="menuitem" onClick={() => runAndClose(() => focusNodePrompt(contextNode))}><Icon name="text" size={14}/>编辑提示词</button>}
              {hasPrompt && <button type="button" role="menuitem" onClick={() => runAndClose(() => void copyNodePrompt(contextNode))}><Icon name="copy" size={14}/>复制提示词</button>}
              {!managedIds.has(contextNode.id) && <>
                <button type="button" role="menuitem" onClick={() => runAndClose(() => { copyNode(contextNode.id); })}><Icon name="copy" size={14}/>复制节点</button>
                <button type="button" role="menuitem" onClick={() => runAndClose(() => duplicateNode(contextNode.id))}><Icon name="copy" size={14}/>复制副本</button>
              </>}
              {localMedia && <button type="button" role="menuitem" onClick={() => runAndClose(() => openUpload(contextNode.id))}><Icon name="plus" size={14}/>添加参考素材</button>}
              <button type="button" role="menuitem" onClick={() => { setNodeMenu(null); setExpandId(contextNode.id); }}><Icon name="expand" size={14}/>放大编辑</button>
              {canEditPrompt && <button type="button" role="menuitem" disabled={!hasPrompt} onClick={() => runAndClose(() => void polish(contextNode))}><Icon name="wand" size={14}/>扩写与重写</button>}
              {localMedia && <button type="button" role="menuitem" disabled={!hasPrompt || !hasVideoSource || !canSubmitNode(contextNode)} onClick={() => runAndClose(() => send(contextNode))}><Icon name={contextNode.kind === 'video' ? 'video' : 'image'} size={14}/>{contextNode.kind === 'video' ? '生成视频' : '生成图片'}</button>}
            </div>
            <div className="jm-node-context-section">
              <button type="button" role="menuitem" onClick={() => openCreateMenu(nodeMenu.createAnchor)}><Icon name="plus" size={14}/>创建节点</button>
              {(!referenceCanvas || !managedIds.has(contextNode.id)) && <button type="button" role="menuitem" onClick={() => runAndClose(() => setPortMenu({ nodeId: contextNode.id, side: 'l', x: contextNode.x - 14, y: contextNode.y + contextNode.h / 2 }))}><Icon name="arrowLeft" size={14}/>添加上游节点</button>}
              <button type="button" role="menuitem" onClick={() => runAndClose(() => setPortMenu({ nodeId: contextNode.id, side: 'r', x: contextNode.x + contextNode.w + 14, y: contextNode.y + contextNode.h / 2 }))}><Icon name="arrowRight" size={14}/>添加下游节点</button>
              <button type="button" role="menuitem" onClick={() => runAndClose(() => { void navigator.clipboard?.writeText(`@${contextNode.title}`); props.onNotify('节点引用已复制'); })}><Icon name="link" size={14}/>复制节点引用</button>
              <button type="button" role="menuitem" disabled={!contextNode.src} onClick={() => runAndClose(() => void downloadNode(contextNode))}><Icon name="download" size={14}/>下载当前素材</button>
              {referenceCanvas && contextNode.kind === 'video' && <button type="button" role="menuitem" disabled={!contextNode.src}
                onClick={() => runAndClose(() => void captureFrame(contextNode, 'last'))}><Icon name="image" size={14} />截取尾帧</button>}
              {!managedIds.has(contextNode.id) && <button type="button" role="menuitem" className="is-danger" onClick={() => runAndClose(() => removeNode(contextNode.id))}><Icon name="trash" size={14}/>删除节点</button>}
            </div>
          </div>, document.body);
        })()}

        {expanded && (
          <dialog ref={previewDialogRef} className="jm-media-preview-dialog" data-jm-ui aria-label={`${expanded.title}预览`} aria-modal="true"
            onClose={() => setExpandId(null)}
            onCancel={event => { event.preventDefault(); setExpandId(null); }}
            onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}
            onClick={event => { if (event.target === event.currentTarget) setExpandId(null); }}>
            <div className="jm-media-preview-content" onClick={event => event.stopPropagation()}>
              <div className="jm-assets-head"><strong>{expanded.title}</strong><button type="button" className="jm-link-btn" autoFocus aria-label="关闭预览" title="关闭预览" onClick={() => setExpandId(null)}><Icon name="close" size={17} /></button></div>
              {expanded.kind === 'text' || !expanded.src
                ? managedIds.has(expanded.id) ? <div className="jm-workflow-expanded-text">{expanded.prompt}</div> : <textarea value={expanded.prompt ?? ''} onChange={event => patch(expanded.id, { prompt: event.target.value })} />
                : expanded.kind === 'video'
                  ? <video key={expanded.src} src={expanded.src} poster={expanded.poster} aria-label={`${expanded.title}视频预览`} controls playsInline preload="metadata" />
                  : <img src={expanded.src} alt={expanded.title} />}
            </div>
          </dialog>
        )}

        {toolboxOpen && (
          <div className="jm-list-overlay" data-jm-ui onClick={() => setToolboxOpen(false)}>
            <div className="jm-toolbox-card" onClick={event => event.stopPropagation()}>
              <div className="jm-assets-head"><strong>工具箱</strong><button type="button" className="jm-link-btn" onClick={() => setToolboxOpen(false)}><Icon name="close" size={13} /></button></div>
              <JmLiquidChips kinds={['preset', 'mine']} value={toolboxTab} onChange={setToolboxTab} label="工具箱分类" />
              <div className="jm-toolbox-grid">
                {toolboxTab === 'preset' ? JM_TOOLBOX_PRESETS.filter(preset => !manualCreation || preset.wired).map(preset => (
                  <button key={preset.name} type="button" disabled={!preset.wired} title={preset.wired ? preset.note : `未对接：${preset.note}`} onClick={() => applyPreset(preset.name)}>
                    <Icon name={preset.wired ? 'layers' : 'lock'} size={16} />
                    <span>{preset.name}</span>
                    <small>{preset.wired ? '可应用' : '未对接'}</small>
                  </button>
                )) : personalBoxes.length ? personalBoxes.map((box, index) => (
                  <button key={index} type="button" onClick={() => applyBox(box)}>
                    <Icon name="folder" size={16} /><span>{box.name}</span><small>{box.nodes.length} 节点</small>
                  </button>
                )) : <p className="jm-assets-empty">选中节点后点工具栏「添加到工具箱」保存</p>}
              </div>
            </div>
          </div>
        )}

        <div className="jm-view-cluster" data-jm-ui style={{ left: (assetOpen && !workflow ? 356 : 56) + 16 }}>
          <button type="button" className="jm-help-circle" title="教程" onClick={() => setTutorialOpen(open => !open)}><Icon name="info" size={14} /></button>
          <div className="jm-cluster">
            <button type="button" title="重置：回到全局视角" onClick={fit}><Icon name="rotate" size={13} /></button>
            <button type="button" className={hideEdges ? 'is-on' : ''} title="隐藏边：隐藏连线" onClick={() => setHideEdges(hidden => !hidden)}><Icon name="link" size={13} /></button>
            <button type="button" title="整理画布" onClick={() => {
              pushHistory();
              setNodes(current => organizeNodes(current, edges));
              setPositions({});
              if (workflow && containerRef.current) {
                const element = containerRef.current;
                glide(fitViewOf(workflow.nodes, element.clientWidth, element.clientHeight - 52));
              }
            }}><Icon name="grid" size={13} /></button>
            <button type="button" title="撤销 Ctrl+Z" onClick={undo}><Icon name="undo" size={13} /></button>
            <button type="button" title="重做 Ctrl+Shift+Z" onClick={redo}><Icon name="redo" size={13} /></button>
            <button type="button" title="缩小" onClick={() => zoomBy(1 / 1.2)}><Icon name="zoomOut" size={13} /></button>
            <span>{Math.round(view.zoom * 100)}%</span>
            <button type="button" title="放大" onClick={() => zoomBy(1.2)}><Icon name="zoomIn" size={13} /></button>
            <button type="button" title="适合屏幕" onClick={fit}><Icon name="fullscreen" size={13} /></button>
            <button type="button" className={minimapOpen ? 'is-on' : ''} title="画布小地图" onClick={() => setMinimapOpen(open => !open)}><Icon name="canvas" size={13} /></button>
          </div>
          {tutorialOpen && (
            <div className="jm-pop">
              <strong>画布教程</strong>
              <p>布局对照官方《即梦短剧画布使用手册》：项目与资产 / 中央画布区 / 节点工具栏 / 全局设置 / 视图控制区。</p>
              <p>节点 = 标题行 + 内容框（左右圆端口连线）+ 顶部工具栏 + 底部提示词卡。右键或双击空白画布创建节点。</p>
              <p>官方手册：jimeng.jianying.com/tutorials/drama-studio/canvas</p>
            </div>
          )}
          {keysOpen && (
            <div className="jm-pop">
              <strong>画布快捷键</strong>
              <p>滚轮 缩放 · 空白拖拽 / 指针模式 平移 · 节点拖拽 移动</p>
              <p>右键或双击空白画布 创建节点 · 点节点 选中 · Delete 删除选中（按钮）</p>
              <p>整理画布 Shift+Ctrl+F（按钮等效）</p>
            </div>
          )}
        </div>

        <div className="jm-node-bar" data-jm-ui style={!workflow ? { left: `calc(${assetOpen ? 356 : 56}px + (100% - ${assetOpen ? 356 : 56}px) / 2)` } : undefined}>
          <button type="button" className="jm-bar-plus" title="添加节点" onClick={() => {
            const viewport = containerRef.current;
            if (viewport) openCreateMenu({ x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 });
          }}><Icon name="plus" size={16} /></button>
          <button type="button" title="工具箱" onClick={() => setToolboxOpen(true)}><Icon name="layers" size={15} /></button>
          <button type="button" title="查看教程" onClick={() => { setTutorialOpen(open => !open); setKeysOpen(false); }}><Icon name="home" size={15} /></button>
          <button type="button" title="查看快捷键" onClick={() => { setKeysOpen(open => !open); setTutorialOpen(false); }}><Icon name="grid" size={15} /></button>
          <button type="button" className={pointerMode === 'hand' ? 'is-on' : ''} title="调整指针：选择 / 抓手" onClick={() => setPointerMode(mode => mode === 'select' ? 'hand' : 'select')}><Icon name={pointerMode === 'select' ? 'cursor' : 'hand'} size={15} /></button>
        </div>

        {!!workflow?.actions.length && <div className="jm-workflow-actions" data-jm-ui>{workflowActions(workflow.actions)}</div>}

        <div className="jm-corner-right" data-jm-ui>
          {minimapOpen && (
            <svg
              className="jm-minimap"
              viewBox={`${bounds.minX - 40} ${bounds.minY - 40} ${bounds.maxX - bounds.minX + 80} ${bounds.maxY - bounds.minY + 80}`}
              onClick={event => {
                const rect = (event.target as SVGElement).closest('svg')!.getBoundingClientRect();
                const wx = bounds.minX - 40 + ((event.clientX - rect.left) / rect.width) * (bounds.maxX - bounds.minX + 80);
                const wy = bounds.minY - 40 + ((event.clientY - rect.top) / rect.height) * (bounds.maxY - bounds.minY + 80);
                const element = containerRef.current!;
                glide(current => ({ ...current, x: element.clientWidth / 2 - wx * current.zoom, y: element.clientHeight / 2 - wy * current.zoom }));
              }}
            >
              {nodes.map(node => <rect key={node.id} x={node.x} y={node.y} width={node.w} height={node.h + 120} rx={12} className={node.id === selectedId ? 'is-on' : ''} />)}
              <rect
                x={(0 - view.x) / view.zoom} y={(0 - view.y) / view.zoom}
                width={(containerRef.current?.clientWidth ?? 800) / view.zoom} height={(containerRef.current?.clientHeight ?? 600) / view.zoom}
                className="jm-minimap-view"
              />
            </svg>
          )}
          {!manualCreation && <button type="button" className="jm-agent-btn" title="创作 Agent（未对接）" aria-label="创作 Agent（未对接）" disabled><Icon name="sparkles" size={16} /></button>}
        </div>

        <input ref={uploadRef} type="file" accept="image/*,video/*" multiple hidden onChange={event => { void onUpload(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
      </div>
    </div>
  );
  if (fullscreen || (!workflow && !props.embedded)) {
    return createPortal(surface, document.body);
  }
  return surface;
}
