import type { JmEdge, JmNode } from './jimengDemo';
import { type DraftStorageEntry } from './portableVideoDrafts';

export const CANVAS_LAYOUT_STORAGE_PREFIX = 'creator-canvas-layout-v1:';
const DREAMINA_SELECTION_KEY = 'creator-dreamina-canvas-selection-v1';
const MAX_LAYOUTS = 64;
const MAX_NODES = 2000;
const MAX_EDGES = 20000;

export interface PortableCanvasLayout {
  nodes: JmNode[];
  edges: JmEdge[];
  positions: Record<string, { x: number; y: number }>;
  managedOverrides?: Record<string, Partial<JmNode>>;
}
export interface PortableCanvasLayouts {
  version: 1;
  layouts: Record<string, PortableCanvasLayout>;
  selectedDreaminaProjectId?: string;
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}
function identity(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_.:=>-]{1,240}$/.test(value)
    && !['__proto__', 'constructor', 'prototype'].includes(value);
}
function finite(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value); }
function source(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new Error('画布媒体地址格式无效');
  // Browser object URLs belong to one document; assetId restores their durable files.
  if (value.startsWith('blob:')) return undefined;
  if (value.startsWith('idb://') && identity(value.slice(6))) return value;
  if (/^data:(?:image|video)\/[a-z0-9.+-]+;base64,[a-zA-Z0-9+/=\r\n]*$/i.test(value)) return value;
  if (!/^\/(?:samples\/|imports\/dreamina\/|api\/creator\/)/.test(value) || /[?#\\]/.test(value)) {
    throw new Error('画布媒体地址格式无效');
  }
  try {
    const decoded = decodeURIComponent(value);
    if (/[\\?#]/.test(decoded) || decoded.split('/').some(segment => segment === '.' || segment === '..')) throw new Error();
    return value;
  } catch { throw new Error('画布媒体地址格式无效'); }
}

function nodeFields(value: unknown, complete: boolean): Partial<JmNode> {
  if (!record(value)) throw new Error('画布节点格式无效');
  const output: Record<string, unknown> = {};
  if (complete && (!identity(value.id) || !['text', 'image', 'video', 'group'].includes(String(value.kind))
    || !['idle', 'running', 'awaiting', 'done', 'failed'].includes(String(value.status))
    || !['x', 'y', 'w', 'h'].every(field => finite(value[field]))
    || Number(value.w) <= 0 || Number(value.h) <= 0 || typeof value.title !== 'string')) throw new Error('画布节点格式无效');
  for (const field of ['id', 'assetId', 'taskId', 'continuityReferenceId'] as const) {
    if (value[field] === undefined) continue;
    if (!identity(value[field])) throw new Error('画布节点身份格式无效');
    output[field] = value[field];
  }
  for (const field of ['title', 'prompt', 'tag', 'error', 'ratio', 'model', 'resolution', 'motion'] as const) {
    if (value[field] === undefined) continue;
    if (typeof value[field] !== 'string' || value[field].length > 100000) throw new Error('画布节点文字格式无效');
    output[field] = value[field];
  }
  for (const field of ['x', 'y', 'w', 'h', 'duration', 'progress'] as const) {
    if (value[field] === undefined) continue;
    if (!finite(value[field])) throw new Error('画布节点尺寸格式无效');
    output[field] = value[field];
  }
  for (const [field, allowed] of [['kind', ['text', 'image', 'video', 'group']], ['status', ['idle', 'running', 'awaiting', 'done', 'failed']], ['frameKind', ['first', 'last']]] as const) {
    if (value[field] === undefined) continue;
    if (!(allowed as readonly unknown[]).includes(value[field])) throw new Error('画布节点类型格式无效');
    output[field] = value[field];
  }
  for (const field of ['consistencyReference', 'favorite'] as const) {
    if (value[field] === undefined) continue;
    if (typeof value[field] !== 'boolean') throw new Error('画布节点状态格式无效');
    output[field] = value[field];
  }
  for (const field of ['src', 'poster'] as const) {
    const parsed = source(value[field]);
    if (parsed !== undefined) output[field] = parsed;
  }
  if (value.items !== undefined) {
    if (!Array.isArray(value.items) || value.items.length > MAX_NODES) throw new Error('画布组图格式无效');
    output.items = value.items.flatMap(item => {
      if (!record(item) || typeof item.label !== 'string') throw new Error('画布组图格式无效');
      const src = source(item.src);
      return src ? [{ src, label: item.label }] : [];
    });
  }
  if (value.origin !== undefined) {
    const origin = value.origin;
    if (!record(origin) || origin.provider !== 'dreamina' || !identity(origin.projectId) || !identity(origin.nodeId)
      || !Array.isArray(origin.resourceIds) || !origin.resourceIds.every(identity)) throw new Error('即梦画布来源格式无效');
    const sanitized: Record<string, unknown> = { provider: 'dreamina', projectId: origin.projectId, nodeId: origin.nodeId, resourceIds: [...origin.resourceIds] };
    for (const field of ['originalPrompt', 'model', 'mode', 'parentNodeId']) {
      if (origin[field] === undefined) continue;
      if (typeof origin[field] !== 'string' || origin[field].length > 100000) throw new Error('即梦画布来源格式无效');
      sanitized[field] = origin[field];
    }
    if (origin.references !== undefined) {
      if (!Array.isArray(origin.references) || origin.references.length > MAX_NODES) throw new Error('即梦画布引用格式无效');
      sanitized.references = origin.references.map(reference => {
        if (!record(reference) || typeof reference.kind !== 'string') throw new Error('即梦画布引用格式无效');
        const fields: Record<string, string> = { kind: reference.kind };
        for (const field of ['id', 'type', 'title']) {
          if (reference[field] === undefined) continue;
          if (typeof reference[field] !== 'string') throw new Error('即梦画布引用格式无效');
          fields[field] = reference[field];
        }
        return fields;
      });
    }
    if (origin.outputs !== undefined) {
      if (!Array.isArray(origin.outputs) || origin.outputs.length > MAX_NODES) throw new Error('即梦历史版本格式无效');
      sanitized.outputs = origin.outputs.map(item => {
        if (!record(item) || !identity(item.resourceId) || !['image', 'video'].includes(String(item.type))) throw new Error('即梦历史版本格式无效');
        const src = source(item.src);
        if (!src) throw new Error('即梦历史版本媒体缺失');
        return { resourceId: item.resourceId, type: item.type, src, poster: source(item.poster) };
      });
    }
    if (origin.selectedResourceId !== undefined) {
      if (!identity(origin.selectedResourceId)) throw new Error('即梦历史版本身份格式无效');
      sanitized.selectedResourceId = origin.selectedResourceId;
    }
    output.origin = sanitized;
  }
  return output as Partial<JmNode>;
}

function layout(value: unknown): PortableCanvasLayout {
  if (!record(value) || !Array.isArray(value.nodes) || value.nodes.length > MAX_NODES
    || !Array.isArray(value.edges) || value.edges.length > MAX_EDGES || !record(value.positions)) throw new Error('画布布局格式无效');
  const nodes = value.nodes.map(node => nodeFields(node, true) as JmNode);
  if (new Set(nodes.map(node => node.id)).size !== nodes.length) throw new Error('画布节点身份重复');
  const edges = value.edges.map((edge): JmEdge => {
    if (!record(edge) || !identity(edge.id) || !identity(edge.from) || !identity(edge.to)) throw new Error('画布连线格式无效');
    return { id: edge.id, from: edge.from, to: edge.to };
  });
  const positions = Object.fromEntries(Object.entries(value.positions).map(([id, position]) => {
    if (!identity(id) || !record(position) || !finite(position.x) || !finite(position.y)) throw new Error('画布位置格式无效');
    return [id, { x: position.x, y: position.y }];
  }));
  let managedOverrides: PortableCanvasLayout['managedOverrides'];
  if (value.managedOverrides !== undefined) {
    if (!record(value.managedOverrides)) throw new Error('画布修改格式无效');
    managedOverrides = Object.fromEntries(Object.entries(value.managedOverrides).map(([id, patch]) => {
      if (!identity(id)) throw new Error('画布修改身份格式无效');
      return [id, nodeFields(patch, false)];
    }));
  }
  return { nodes, edges, positions, ...(managedOverrides ? { managedOverrides } : {}) };
}

export function readPortableCanvasLayouts(storage?: Pick<Storage, 'getItem' | 'key' | 'length'>): PortableCanvasLayouts | undefined {
  try {
    const target = storage ?? globalThis.localStorage;
    if (!target) return undefined;
    const entries: Array<[string, PortableCanvasLayout]> = [];
    for (let index = 0; index < target.length && entries.length < MAX_LAYOUTS; index += 1) {
      const key = target.key(index);
      if (!key?.startsWith(CANVAS_LAYOUT_STORAGE_PREFIX)) continue;
      const id = key.slice(CANVAS_LAYOUT_STORAGE_PREFIX.length);
      if (!identity(id)) continue;
      try { entries.push([id, layout(JSON.parse(target.getItem(key) ?? 'null'))]); } catch { /* Ignore damaged unrelated layouts. */ }
    }
    if (!entries.length) return undefined;
    const selected = target.getItem(DREAMINA_SELECTION_KEY);
    return { version: 1, layouts: Object.fromEntries(entries),
      ...(selected && /^[a-f0-9-]{36}$/.test(selected) ? { selectedDreaminaProjectId: selected } : {}) };
  } catch { return undefined; }
}

export function portableCanvasLayoutEntries(workspace: unknown): DraftStorageEntry[] {
  if (!record(workspace) || !Object.hasOwn(workspace, 'canvasLayouts')) return [];
  const saved = workspace.canvasLayouts;
  if (!record(saved) || saved.version !== 1 || !record(saved.layouts) || Object.keys(saved.layouts).length > MAX_LAYOUTS) throw new Error('画布备份格式无效');
  const entries = Object.entries(saved.layouts).map(([id, value]) => {
    if (!identity(id)) throw new Error('画布备份身份格式无效');
    return { key: `${CANVAS_LAYOUT_STORAGE_PREFIX}${id}`, raw: JSON.stringify(layout(value)) };
  });
  if (saved.selectedDreaminaProjectId !== undefined) {
    if (typeof saved.selectedDreaminaProjectId !== 'string' || !/^[a-f0-9-]{36}$/.test(saved.selectedDreaminaProjectId)) throw new Error('即梦画布选择格式无效');
    entries.push({ key: DREAMINA_SELECTION_KEY, raw: saved.selectedDreaminaProjectId });
  }
  return entries;
}
