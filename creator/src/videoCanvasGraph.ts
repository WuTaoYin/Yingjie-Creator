/** 即梦式无限画布的纯逻辑：节点链路布局、缩放/平移数学、连线路径。 */
export interface CanvasShot { id: string; title: string; durationSeconds: number; visual: string }
export type CanvasNodeKind = 'prompt' | 'image' | 'video';
export interface CanvasNode { id: string; kind: CanvasNodeKind; shotId: string; index: number; x: number; y: number; w: number; h: number }
export interface CanvasEdge { id: string; from: string; to: string }
export interface CanvasView { x: number; y: number; zoom: number }
export interface NodeOffset { dx: number; dy: number }

export const CANVAS_COLUMNS: Record<CanvasNodeKind, number> = { prompt: 0, image: 400, video: 800 };
export const CANVAS_NODE_SIZE: Record<CanvasNodeKind, { w: number; h: number }> = {
  prompt: { w: 320, h: 230 },
  image: { w: 320, h: 250 },
  video: { w: 320, h: 250 },
};
export const CANVAS_ROW_GAP = 300;
export const CANVAS_ZOOM_MIN = 0.05;
export const CANVAS_ZOOM_MAX = 2.5;

/** 每镜三节点：分镜提示词 → 分镜图 → 视频，横向链路、纵向按镜号排布。 */
export function buildCanvasGraph(shots: CanvasShot[]): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];
  shots.forEach((shot, index) => {
    (['prompt', 'image', 'video'] as const).forEach(kind => {
      nodes.push({
        id: `${shot.id}:${kind}`, kind, shotId: shot.id, index,
        x: CANVAS_COLUMNS[kind], y: index * CANVAS_ROW_GAP, ...CANVAS_NODE_SIZE[kind],
      });
    });
    edges.push({ id: `${shot.id}:prompt-image`, from: `${shot.id}:prompt`, to: `${shot.id}:image` });
    edges.push({ id: `${shot.id}:image-video`, from: `${shot.id}:image`, to: `${shot.id}:video` });
  });
  return { nodes, edges };
}

export function clampZoom(zoom: number): number {
  return Math.min(CANVAS_ZOOM_MAX, Math.max(CANVAS_ZOOM_MIN, zoom));
}

/** 以屏幕上 (px, py) 为锚点缩放：锚点下的世界坐标保持不动。 */
export function zoomAt(view: CanvasView, nextZoom: number, px: number, py: number): CanvasView {
  const zoom = clampZoom(nextZoom);
  const worldX = (px - view.x) / view.zoom;
  const worldY = (py - view.y) / view.zoom;
  return { zoom, x: px - worldX * zoom, y: py - worldY * zoom };
}

export function graphBounds(nodes: CanvasNode[]): { minX: number; minY: number; maxX: number; maxY: number } {
  if (!nodes.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return {
    minX: Math.min(...nodes.map(node => node.x)),
    minY: Math.min(...nodes.map(node => node.y)),
    maxX: Math.max(...nodes.map(node => node.x + node.w)),
    maxY: Math.max(...nodes.map(node => node.y + node.h)),
  };
}

/** 适配视图：全部节点居中放入视口。 */
export function fitView(nodes: CanvasNode[], viewportWidth: number, viewportHeight: number, padding = 48): CanvasView {
  if (!nodes.length || viewportWidth <= 0 || viewportHeight <= 0) return { x: 0, y: 0, zoom: 1 };
  const bounds = graphBounds(nodes);
  const width = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxY - bounds.minY);
  const zoom = clampZoom(Math.min((viewportWidth - padding * 2) / width, (viewportHeight - padding * 2) / height));
  return {
    zoom,
    x: (viewportWidth - width * zoom) / 2 - bounds.minX * zoom,
    y: (viewportHeight - height * zoom) / 2 - bounds.minY * zoom,
  };
}

/** 开屏默认视图：适配宽度且上限 100%，顶对齐第一行，保证节点文字可读（全景缩略交给 fitView）。 */
export function initialView(nodes: CanvasNode[], viewportWidth: number, padding = 48): CanvasView {
  if (!nodes.length || viewportWidth <= 0) return { x: 0, y: 0, zoom: 1 };
  const bounds = graphBounds(nodes);
  const width = Math.max(1, bounds.maxX - bounds.minX);
  const zoom = clampZoom(Math.min(1, (viewportWidth - padding * 2) / width));
  return {
    zoom,
    x: (viewportWidth - width * zoom) / 2 - bounds.minX * zoom,
    y: padding - bounds.minY * zoom,
  };
}

/** 三阶贝塞尔连线：从源节点右缘中点到目标节点左缘中点。 */
export function edgePath(from: CanvasNode, to: CanvasNode, offsets: Record<string, NodeOffset> = {}): string {
  const fromOffset = offsets[from.id] ?? { dx: 0, dy: 0 };
  const toOffset = offsets[to.id] ?? { dx: 0, dy: 0 };
  const x1 = from.x + fromOffset.dx + from.w;
  const y1 = from.y + fromOffset.dy + from.h / 2;
  const x2 = to.x + toOffset.dx;
  const y2 = to.y + toOffset.dy + to.h / 2;
  const midX = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
}