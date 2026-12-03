import { describe, expect, it } from 'vitest';
import { referenceCanvasGraph, REFERENCE_CANVAS_VIDEO_ID, upgradeReferenceCanvas } from './jimengReferenceCanvas';

describe('synthetic reference canvas', () => {
  it('connects three image inputs through the first frame to the video', () => {
    const { nodes, edges } = referenceCanvasGraph();
    const video = nodes.find(node => node.id === REFERENCE_CANVAS_VIDEO_ID);
    const frame = edges.find(edge => edge.to === video?.id)?.from;
    expect(video).toMatchObject({ kind: 'video', src: '/samples/demo-product.mp4' });
    expect(edges.filter(edge => edge.to === frame)).toHaveLength(3);
  });
  it('keeps saved links and custom data while making sample paths absolute', () => {
    const graph = referenceCanvasGraph();
    graph.nodes[0] = { ...graph.nodes[0], title: '用户参考图', src: 'samples/demo-2.png' };
    const restored = upgradeReferenceCanvas(graph);
    expect(restored.nodes[0]).toMatchObject({ title: '用户参考图', src: '/samples/demo-2.png' });
    expect(restored.edges).toEqual(graph.edges);
    expect(upgradeReferenceCanvas(restored)).toEqual(restored);
  });
});
