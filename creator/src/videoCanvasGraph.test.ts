import { describe, expect, it } from 'vitest';
import { buildCanvasGraph, clampZoom, edgePath, fitView, graphBounds, initialView, zoomAt } from './videoCanvasGraph';

const shots = Array.from({ length: 21 }, (_, index) => ({
  id: `shot-${index + 1}`, title: `镜${index + 1}`, durationSeconds: 5, visual: '画面描述',
}));

describe('videoCanvasGraph', () => {
  it('builds three-node chains per shot', () => {
    const { nodes, edges } = buildCanvasGraph(shots);
    expect(nodes).toHaveLength(63);
    expect(edges).toHaveLength(42);
    expect(nodes.filter(node => node.kind === 'prompt')).toHaveLength(21);
    const first = nodes[0];
    expect(first.id).toBe('shot-1:prompt');
    expect(nodes[1].x).toBeGreaterThan(first.x);
    expect(nodes[3].y).toBeGreaterThan(first.y);
  });

  it('clamps zoom and keeps the cursor anchor fixed', () => {
    expect(clampZoom(9)).toBe(2.5);
    expect(clampZoom(0.01)).toBe(0.05);
    const view = { x: 10, y: 20, zoom: 1 };
    const next = zoomAt(view, 2, 100, 200);
    expect(next.zoom).toBe(2);
    expect((100 - next.x) / next.zoom).toBeCloseTo((100 - view.x) / view.zoom);
    expect((200 - next.y) / next.zoom).toBeCloseTo((200 - view.y) / view.zoom);
  });

  it('fits all nodes inside the viewport', () => {
    const { nodes } = buildCanvasGraph(shots);
    const view = fitView(nodes, 900, 560);
    const bounds = graphBounds(nodes);
    expect(view.zoom).toBeGreaterThanOrEqual(0.05);
    expect(bounds.minX * view.zoom + view.x).toBeGreaterThanOrEqual(0);
    expect(bounds.maxX * view.zoom + view.x).toBeLessThanOrEqual(900);
    expect(bounds.maxY * view.zoom + view.y).toBeLessThanOrEqual(560);
  });

  it('opens at readable width-fit zoom capped at 100%', () => {
    const { nodes } = buildCanvasGraph(shots);
    const view = initialView(nodes, 967);
    const bounds = graphBounds(nodes);
    expect(view.zoom).toBeLessThanOrEqual(1);
    expect(view.zoom).toBeGreaterThan(0.5);
    expect(bounds.minY * view.zoom + view.y).toBeCloseTo(48);
    expect(bounds.maxX * view.zoom + view.x).toBeLessThanOrEqual(967);
    expect(initialView(nodes, 4000).zoom).toBe(1);
  });

  it('draws bezier edges between node anchors', () => {
    const { nodes } = buildCanvasGraph(shots.slice(0, 1));
    const path = edgePath(nodes[0], nodes[1]);
    expect(path).toMatch(/^M 320 115 C/);
    expect(path).toContain('400 125');
    const moved = edgePath(nodes[0], nodes[1], { [nodes[0].id]: { dx: 10, dy: 0 } });
    expect(moved).toMatch(/^M 330 115/);
  });
});