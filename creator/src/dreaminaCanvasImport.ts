import { JM_CARD_CHROME, JM_NODE_SIZE, makeNode, type JmEdge, type JmNode, type JmNodeKind } from './jimengDemo';

export const EXAMPLE_CANVAS_PROJECT_ID = '00000000-0000-4000-8000-000000000001';
export const EXAMPLE_CANVAS_MANIFEST = `/imports/dreamina/${EXAMPLE_CANVAS_PROJECT_ID}/canvas.json`;
export const DREAMINA_CANVAS_SELECTION_KEY = 'creator-dreamina-canvas-selection-v1';

/** Keep URL-selected imports constrained to UUID-like project folders under public/imports. */
export function isDreaminaProjectId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value);
}

export interface DreaminaLocalResource {
  resourceId: string;
  type: string;
  status: string;
  src?: string;
  poster?: string;
  sha256?: string;
  size?: number;
}

export interface DreaminaSnapshotNode {
  nodeId: string;
  type: string;
  title?: string;
  text?: string;
  description?: string;
  status?: string;
  parentNodeId?: string;
  upstreamNodeIds?: string[];
  downstreamNodeIds?: string[];
  layout?: { x: number; y: number; width: number; height: number; zIndex?: number };
  generation?: {
    mode: string; prompt?: string; model?: string; ratio?: string; resolution?: string; durationSeconds?: number;
    references?: { kind: string; id?: string; type?: string; title?: string }[];
  };
  resources?: { resourceId: string; type: string; status: string; image?: { width?: number; height?: number }; video?: { width?: number; height?: number; durationSeconds?: number } }[];
  localResources?: DreaminaLocalResource[];
}

export interface DreaminaCanvasSnapshot {
  version: 1;
  source: { provider: 'dreamina'; projectId: string; name: string; webUrl: string; exportedAt: string; draftVersion: number };
  nodes: DreaminaSnapshotNode[];
  warnings?: string[];
  summary?: Record<string, number>;
}

export interface ImportedDreaminaCanvas {
  source: DreaminaCanvasSnapshot['source'];
  graph: { nodes: JmNode[]; edges: JmEdge[] };
  warnings: string[];
}

/** Snapshot media must be local durable copies, never expiring signed URLs. */
function localMediaPath(value: unknown, projectId: string): string | undefined {
  if (typeof value !== 'string' || !value.startsWith(`/imports/dreamina/${projectId}/`) || /[?#\\]/.test(value)) return undefined;
  try {
    return decodeURIComponent(value).split('/').some(segment => segment === '.' || segment === '..') ? undefined : value;
  } catch { return undefined; }
}

export function parseDreaminaSnapshot(value: unknown): DreaminaCanvasSnapshot {
  if (!value || typeof value !== 'object') throw new Error('即梦画布文件格式无效');
  const snapshot = value as DreaminaCanvasSnapshot;
  if (snapshot.version !== 1 || snapshot.source?.provider !== 'dreamina'
    || !/^[a-f0-9-]{36}$/.test(snapshot.source.projectId) || typeof snapshot.source.name !== 'string'
    || !Array.isArray(snapshot.nodes) || snapshot.nodes.some(node => !node || typeof node.nodeId !== 'string' || typeof node.type !== 'string')
    || new Set(snapshot.nodes.map(node => node.nodeId)).size !== snapshot.nodes.length) throw new Error('即梦画布文件格式无效');
  return snapshot;
}

export function importDreaminaCanvas(value: unknown): ImportedDreaminaCanvas {
  const snapshot = parseDreaminaSnapshot(value);
  const { projectId } = snapshot.source;
  const originals = new Map(snapshot.nodes.map(node => [node.nodeId, node]));
  const warnings = [...(snapshot.warnings ?? [])];
  const titles = new Map(snapshot.nodes.map(node => [node.nodeId, node.title || node.nodeId]));
  const coordinate = (node: DreaminaSnapshotNode, seen = new Set<string>()): { x: number; y: number } => {
    const x = Number.isFinite(node.layout?.x) ? node.layout!.x : 0;
    const y = Number.isFinite(node.layout?.y) ? node.layout!.y : 0;
    const parent = node.parentNodeId && originals.get(node.parentNodeId);
    if (!parent || seen.has(node.nodeId)) return { x, y };
    const at = coordinate(parent, new Set([...seen, node.nodeId]));
    return { x: at.x + x, y: at.y + y };
  };
  const nodes = snapshot.nodes.map((source, index): JmNode => {
    const supported = source.type === 'image' || source.type === 'video' || source.type === 'text';
    const kind: JmNodeKind = supported ? source.type as JmNodeKind : 'text';
    const generation = source.generation;
    const outputs = (source.localResources ?? []).flatMap(item => {
      const src = localMediaPath(item.src, projectId);
      return item.status === 'success' && item.type === kind && (kind === 'image' || kind === 'video') && src
        ? [{ resourceId: item.resourceId, type: kind, src, poster: localMediaPath(item.poster, projectId) }] : [];
    });
    const resource = outputs[0];
    const src = localMediaPath(resource?.src, projectId);
    const originalPrompt = generation?.prompt || source.text || source.description || '';
    const prompt = originalPrompt.replace(/\{\{node:([^}]+)\}\}/g, (_match, id: string) => `@${titles.get(id) || id}`);
    const hasLayout = source.layout && Number.isFinite(source.layout.x) && Number.isFinite(source.layout.y);
    const at = hasLayout ? coordinate(source) : { x: (index % 4) * 640, y: Math.floor(index / 4) * 500 };
    if (!supported) warnings.push(`「${source.title || source.nodeId}」的 ${source.type} 类型已保留为文字节点`);
    if (source.status === 'success' && kind !== 'text' && !src) warnings.push(`「${source.title || source.nodeId}」的媒体暂未下载，已保留提示词和连线`);
    const media = source.resources?.find(item => item.resourceId === resource?.resourceId);
    return makeNode(kind, at.x, at.y, {
      id: source.nodeId, title: source.title || `${kind === 'text' ? '文本' : kind === 'image' ? '图片' : '视频'} ${index + 1}`,
      prompt, src, poster: localMediaPath(resource?.poster, projectId),
      w: Number.isFinite(source.layout?.width) && source.layout!.width > 0 ? source.layout!.width : JM_NODE_SIZE[kind].w,
      h: Number.isFinite(source.layout?.height) && source.layout!.height > 0 ? Math.max(JM_CARD_CHROME + 80, source.layout!.height + JM_CARD_CHROME) : JM_NODE_SIZE[kind].h,
      status: kind === 'text' || src ? 'done' : source.status === 'failed' || source.status === 'canceled' ? 'failed' : 'idle',
      tag: '即梦创作', ratio: generation?.ratio, model: generation?.model, resolution: generation?.resolution,
      duration: generation?.durationSeconds ?? media?.video?.durationSeconds,
      origin: {
        provider: 'dreamina', projectId, nodeId: source.nodeId,
        resourceIds: (source.resources ?? []).map(item => item.resourceId), originalPrompt,
        model: generation?.model, mode: generation?.mode, parentNodeId: source.parentNodeId,
        references: generation?.references?.map(({ kind: refKind, id, type, title }) => ({ kind: refKind, id, type, title })),
        selectedResourceId: resource?.resourceId, outputs,
      },
    });
  });
  const ids = new Set(nodes.map(node => node.id));
  const edgeKeys = new Set<string>();
  const edges: JmEdge[] = [];
  for (const node of snapshot.nodes) {
    const upstream = [...(node.generation?.references ?? []).filter(ref => ref.kind === 'node' && ref.id).map(ref => ref.id!), ...(node.upstreamNodeIds ?? [])];
    for (const from of upstream) {
      const key = `${from}=>${node.nodeId}`;
      if (from === node.nodeId || !ids.has(from) || edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      edges.push({ id: `dreamina:${key}`, from, to: node.nodeId });
    }
  }
  return { source: snapshot.source, graph: { nodes, edges }, warnings };
}

/** Selecting an earlier output detaches any newer local task without losing it from task history. */
export function dreaminaOutputPatch(node: JmNode, resourceId: string): Partial<JmNode> | undefined {
  const output = node.origin?.outputs?.find(item => item.resourceId === resourceId && item.type === node.kind);
  if (!output || !node.origin) return undefined;
  return {
    src: output.src, poster: output.poster, taskId: undefined, assetId: undefined,
    status: 'done', progress: 100, error: undefined, tag: '即梦创作',
    origin: { ...node.origin, selectedResourceId: resourceId },
  };
}

export async function loadDreaminaCanvas(projectId = EXAMPLE_CANVAS_PROJECT_ID, signal?: AbortSignal): Promise<ImportedDreaminaCanvas> {
  if (!isDreaminaProjectId(projectId)) throw new Error('即梦画布项目编号无效');
  const response = await fetch(`/imports/dreamina/${projectId}/canvas.json`, { signal, cache: 'no-cache' });
  if (!response.ok) throw new Error(response.status === 404
    ? '找不到这份即梦画布文件。请确认当前运行的是包含该画布资源的映界版本，再点击“重新读取”。'
    : '无法读取即梦画布，请检查服务后重试');
  return importDreaminaCanvas(await response.json());
}

/** Open the bundled canvas example. */
export const loadExampleCanvas = (signal?: AbortSignal) => loadDreaminaCanvas(EXAMPLE_CANVAS_PROJECT_ID, signal);
