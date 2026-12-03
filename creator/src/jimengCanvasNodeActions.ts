import type { JmNode } from './jimengDemo';

/** Make an isolated, local copy of a node without carrying a live task or imported-canvas identity. */
export function duplicateCanvasNode(source: JmNode, id: string, offset = 36): JmNode {
  const copy: JmNode = {
    ...source,
    id,
    title: `${source.title} 副本`,
    x: source.x + offset,
    y: source.y + offset,
    status: source.src ? 'done' : 'idle',
    items: source.items?.map(item => ({ ...item })),
  };
  delete copy.taskId;
  delete copy.progress;
  delete copy.error;
  delete copy.origin;
  delete copy.continuityReferenceId;
  return copy;
}
