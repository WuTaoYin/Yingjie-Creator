import { JM_DEMO_ASSETS, makeNode, type JmEdge, type JmNode } from './jimengDemo';

export const REFERENCE_CANVAS_TITLE = '产品参考合成示例';
export const REFERENCE_CANVAS_VIDEO_ID = 'demo-reference-video';

type ReferenceGraph = { nodes: JmNode[]; edges: JmEdge[] };

export function referenceCanvasGraph(): ReferenceGraph {
  const references = ['产品外观', '备用配色', '画面背景'].map((title, index) => makeNode('image', 60, 60 + 450 * index, {
    id: 'demo-reference-' + index, title, src: '/samples/demo-' + (index + 1) + '.png', status: 'done', tag: '合成素材',
  }));
  const image = makeNode('image', 640, 510, {
    id: 'demo-reference-frame', title: '替换为生成的首帧', src: JM_DEMO_ASSETS.stillGate,
    prompt: '沿用参考图的产品比例、主色和构图。', status: 'done', tag: '合成素材',
  });
  const video = makeNode('video', 1210, 510, {
    id: REFERENCE_CANVAS_VIDEO_ID, title: '视频预览', src: JM_DEMO_ASSETS.clipYard, poster: image.src,
    prompt: '沿首帧的构图缓慢推近，保留环境光向和主体结构。', status: 'done', tag: '合成素材', duration: 4, ratio: '16:9',
  });
  return {
    nodes: [...references, image, video],
    edges: [...references.map(({ id }) => ({ id: id + '-frame', from: id, to: image.id })),
      { id: 'demo-frame-video', from: image.id, to: video.id }],
  };
}

export function upgradeReferenceCanvas(graph: ReferenceGraph): ReferenceGraph {
  const normalize = (src?: string) => src?.startsWith('samples/') ? '/' + src : src;
  return { ...graph, nodes: graph.nodes.map(node => ({
    ...node, src: normalize(node.src), poster: normalize(node.poster),
    items: node.items?.map(item => ({ ...item, src: normalize(item.src) || item.src })),
  })) };
}
