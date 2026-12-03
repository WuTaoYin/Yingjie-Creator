/** 即梦式无限画布（复刻前端）的数据模型、几何 helpers 与合成示例。
 *  底色/主题沿用本应用 tokens（ui-system.css），布局与交互对照即梦公开界面复刻。 */

export type JmNodeKind = 'text' | 'image' | 'video' | 'group';
export type JmNodeStatus = 'idle' | 'running' | 'awaiting' | 'done' | 'failed';

export interface JmNode {
  id: string;
  kind: JmNodeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  prompt?: string;
  src?: string;
  poster?: string;
  assetId?: string;
  /** 媒体来源标签：合成素材 / AI生成 等，显示在媒体左上角。 */
  tag?: string;
  status: JmNodeStatus;
  progress?: number;
  error?: string;
  taskId?: string;
  ratio?: string;
  model?: string;
  resolution?: string;
  duration?: number;
  motion?: string;
  frameKind?: 'first' | 'last';
  consistencyReference?: boolean;
  continuityReferenceId?: string;
  favorite?: boolean;
  items?: { src: string; label: string }[];
  /** Public source identities and generation settings retained by imported canvases. */
  origin?: {
    provider: 'dreamina'; projectId: string; nodeId: string; resourceIds: string[];
    originalPrompt?: string; model?: string; mode?: string; parentNodeId?: string;
    references?: { kind: string; id?: string; type?: string; title?: string }[];
    selectedResourceId?: string;
    outputs?: { resourceId: string; type: 'image' | 'video'; src: string; poster?: string }[];
  };
}

export interface JmEdge {
  id: string;
  from: string;
  to: string;
}

export function canConnectNodes(edges: JmEdge[], from: string, to: string): boolean {
  if (from === to || edges.some(edge => edge.from === from && edge.to === to)) return false;
  const visited = new Set<string>();
  const pending = [to];
  while (pending.length) {
    const current = pending.pop()!;
    if (current === from) return false;
    if (visited.has(current)) continue;
    visited.add(current);
    edges.filter(edge => edge.from === current).forEach(edge => pending.push(edge.to));
  }
  return true;
}

export interface JmView {
  x: number;
  y: number;
  zoom: number;
}

const sampleClip = '/samples/demo-product.mp4';
export const JM_DEMO_ASSETS = {
  clipGate: sampleClip, clipShot5: sampleClip, clipYard: sampleClip,
  stillGate: '/samples/demo-1.png', stillShot5: '/samples/demo-2.png',
  stillTablet: '/samples/demo-1.png', stillPlay: '/samples/demo-2.png',
  stillPet: '/samples/demo-3.png', stillCarry: '/samples/demo-3.png', stillBelly: '/samples/demo-4.png',
} as const;

export const JM_NODE_SIZE: Record<JmNodeKind, { w: number; h: number }> = {
  text: { w: 340, h: 294 },
  image: { w: 440, h: 322 },
  video: { w: 440, h: 322 },
  group: { w: 520, h: 470 },
};
/** 节点外卡 chrome 高度（标题行+底名行+内边距），媒体区 = h - JM_CARD_CHROME。 */
export const JM_CARD_CHROME = 74;

export function makeNode(kind: JmNodeKind, x: number, y: number, patch: Partial<JmNode> = {}): JmNode {
  const size = JM_NODE_SIZE[kind];
  return {
    id: patch.id ?? `jm_${kind}_${Math.random().toString(36).slice(2, 8)}`,
    kind, x, y, w: size.w, h: size.h,
    title: patch.title ?? (kind === 'text' ? '文本' : kind === 'image' ? '图片' : kind === 'video' ? '视频' : '组图'),
    status: 'idle',
    ...patch,
  };
}

/** Two independent examples illustrate canvas connections and local media. */
export function demoGraph(): { nodes: JmNode[]; edges: JmEdge[] } {
  const prompts = [
    '展示绿色收纳器。主体居中，保留圆角和开口，使用柔和侧光。',
    '展示蓝色配色方案。保持与原型相同的比例和构图。',
  ];
  const nodes = prompts.flatMap((prompt, index) => {
    const id = index + 1;
    const y = 60 + index * 560;
    return [
      makeNode('text', 60, y, { id: 'jm_t' + id, title: '提示词 ' + id, prompt }),
      makeNode('image', 560, y, { id: 'jm_i' + id, title: '合成静帧 ' + id, prompt,
        src: index === 0 ? JM_DEMO_ASSETS.stillGate : JM_DEMO_ASSETS.stillPet, tag: '合成素材', status: 'done', ratio: '16:9' }),
      makeNode('video', 1060, y, { id: 'jm_v' + id, title: '视频节点 ' + id, prompt,
        src: sampleClip, poster: JM_DEMO_ASSETS.stillGate, tag: '合成素材', status: 'done', ratio: '16:9' }),
    ];
  });
  nodes.push(makeNode('group', 1620, 60, {
    id: 'jm_g1', title: '配色参考', status: 'done', items: [
      { src: JM_DEMO_ASSETS.stillTablet, label: '松绿' }, { src: JM_DEMO_ASSETS.stillPlay, label: '陶橙' },
      { src: JM_DEMO_ASSETS.stillCarry, label: '湖蓝' }, { src: JM_DEMO_ASSETS.stillBelly, label: '淡紫' },
    ],
  }));
  nodes.push(makeNode('image', 1620, 620, {
    id: 'jm_e1', title: '待生成', ratio: '4:3', prompt: '保持产品结构，尝试新的材料和配色。',
  }));
  const edges = prompts.flatMap((_, index) => {
    const id = index + 1;
    return [
      { id: 'jm_e_t' + id + '_i' + id, from: 'jm_t' + id, to: 'jm_i' + id },
      { id: 'jm_e_i' + id + '_v' + id, from: 'jm_i' + id, to: 'jm_v' + id },
    ];
  });
  return { nodes, edges };
}

export function nodesBounds(nodes: JmNode[]): { minX: number; minY: number; maxX: number; maxY: number } {
  if (!nodes.length) return { minX: 0, minY: 0, maxX: 800, maxY: 600 };
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const node of nodes) {
    minX = Math.min(minX, node.x); minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + node.w); maxY = Math.max(maxY, node.y + node.h);
  }
  return { minX, minY, maxX, maxY };
}

export function fitViewOf(nodes: JmNode[], width: number, height: number, pad = 70, minZoom = 0.2): JmView {
  const bounds = nodesBounds(nodes);
  const zoom = Math.min(1.1, Math.max(minZoom, Math.min((width - pad * 2) / (bounds.maxX - bounds.minX), (height - pad * 2) / (bounds.maxY - bounds.minY))));
  return {
    zoom,
    x: (width - (bounds.maxX - bounds.minX) * zoom) / 2 - bounds.minX * zoom,
    y: (height - (bounds.maxY - bounds.minY) * zoom) / 2 - bounds.minY * zoom,
  };
}

export function zoomAtOf(view: JmView, nextZoom: number, cx: number, cy: number, minZoom = 0.15): JmView {
  const zoom = Math.min(2.5, Math.max(minZoom, nextZoom));
  const scale = zoom / view.zoom;
  return { zoom, x: cx - (cx - view.x) * scale, y: cy - (cy - view.y) * scale };
}

/** 贝塞尔连线：从源节点右缘中点到目标节点左缘中点。 */
export function edgePathOf(from: JmNode, to: JmNode): string {
  const x1 = from.x + from.w; const y1 = from.y + from.h / 2;
  const x2 = to.x; const y2 = to.y + to.h / 2;
  const dx = Math.max(48, Math.abs(x2 - x1) / 2);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function edgeMidOf(from: JmNode, to: JmNode): { x: number; y: number } {
  return { x: (from.x + from.w + to.x) / 2, y: (from.y + from.h / 2 + to.y + to.h / 2) / 2 };
}

/** 即梦运镜库（官方手册·视频节点·运镜）。 */
export const JM_MOTIONS = [
  '固定镜头', '镜头上摇', '镜头下摇', '镜头左摇', '镜头右摇', '镜头上升',
  '镜头下降', '镜头左移', '镜头右移', '镜头前推', '镜头后移', '变焦推进',
] as const;

/** 即梦工具箱预设（官方手册·2.3）；wired=true 表示本副本可搭建节点结构。 */
export const JM_TOOLBOX_PRESETS: { name: string; wired: boolean; note: string }[] = [
  { name: '角色换装', wired: false, note: '需要角色母图与换装提示词节点组' },
  { name: '场景设定与一键多机位', wired: false, note: '需要场景多机位生成能力' },
  { name: '局部重拍', wired: false, note: '需要即梦侧局部重绘能力' },
  { name: '场景氛围切换', wired: false, note: '需要即梦侧氛围编辑能力' },
  { name: '角色设定与一键多视图', wired: true, note: '文本设定→三视图图片节点链' },
  { name: '480P一键超分', wired: false, note: '需要即梦侧超分能力' },
];

/** 整理画布：按 文本→图片→视频→组图 列排布，链内同行。 */
export function organizeNodes(nodes: JmNode[], edges: JmEdge[]): JmNode[] {
  const columnOf: Record<JmNodeKind, number> = { text: 0, image: 1, video: 2, group: 3 };
  const rowById = new Map<string, number>();
  let row = 0;
  const roots = nodes.filter(node => !edges.some(edge => edge.to === node.id));
  const visit = (id: string, depth: number) => {
    if (rowById.has(id)) return;
    rowById.set(id, depth === 0 ? row++ : rowById.get(edges.find(edge => edge.to === id)?.from ?? '') ?? row++);
    edges.filter(edge => edge.from === id).forEach(edge => visit(edge.to, depth + 1));
  };
  roots.forEach(root => visit(root.id, 0));
  nodes.forEach(node => { if (!rowById.has(node.id)) rowById.set(node.id, row++); });
  return nodes.map(node => ({
    ...node,
    x: 80 + columnOf[node.kind] * 560,
    y: 60 + (rowById.get(node.id) ?? 0) * 560,
  }));
}
