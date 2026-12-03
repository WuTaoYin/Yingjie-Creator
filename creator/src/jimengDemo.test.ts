import { describe, expect, it } from 'vitest';
import {
  JM_DEMO_ASSETS, canConnectNodes, demoGraph, edgeMidOf, edgePathOf, fitViewOf, makeNode, nodesBounds, zoomAtOf,
} from './jimengDemo';

describe('即梦画布演示种子图', () => {
  const { nodes, edges } = demoGraph();

  it('两条提示词→静帧→成片链与组图、待生成节点齐全', () => {
    const ids = nodes.map(node => node.id);
    expect(ids).toEqual(expect.arrayContaining(['jm_t1', 'jm_i1', 'jm_v1', 'jm_t2', 'jm_i2', 'jm_v2', 'jm_g1', 'jm_e1']));
    const chain = (from: string, to: string) => edges.some(edge => edge.from === from && edge.to === to);
    expect(chain('jm_t1', 'jm_i1')).toBe(true);
    expect(chain('jm_i1', 'jm_v1')).toBe(true);
    expect(chain('jm_t2', 'jm_i2')).toBe(true);
    expect(chain('jm_i2', 'jm_v2')).toBe(true);
    const group = nodes.find(node => node.id === 'jm_g1');
    expect(group?.items).toHaveLength(4);
    const empty = nodes.find(node => node.id === 'jm_e1');
    expect(empty?.status).toBe('idle');
    expect(empty?.prompt).toContain('产品结构');
  });

  it('所有连线端点都存在，素材路径指向合成示例目录', () => {
    const ids = new Set(nodes.map(node => node.id));
    for (const edge of edges) {
      expect(ids.has(edge.from)).toBe(true);
      expect(ids.has(edge.to)).toBe(true);
    }
    for (const path of Object.values(JM_DEMO_ASSETS)) expect(path.startsWith('/samples/demo-')).toBe(true);
    const media = nodes.filter(node => node.src).map(node => node.src);
    for (const src of media) expect(Object.values(JM_DEMO_ASSETS)).toContain(src);
  });

  it('合成媒体节点带来源标签且可预览', () => {
    for (const id of ['jm_i1', 'jm_i2', 'jm_v1', 'jm_v2']) {
      const node = nodes.find(item => item.id === id);
      expect(node?.status).toBe('done');
      expect(node?.tag).toBe('合成素材');
    }
  });
});

describe('即梦画布几何 helpers', () => {
  it('fitViewOf 缩放落在可读区间且视图居中', () => {
    const { nodes } = demoGraph();
    const view = fitViewOf(nodes, 1200, 700);
    expect(view.zoom).toBeGreaterThanOrEqual(0.2);
    expect(view.zoom).toBeLessThanOrEqual(1.1);
    const bounds = nodesBounds(nodes);
    const centerX = view.x + ((bounds.minX + bounds.maxX) / 2) * view.zoom;
    expect(Math.abs(centerX - 600)).toBeLessThan(2);
  });

  it('zoomAtOf 保持光标下的世界坐标不动', () => {
    const view = { x: 40, y: 20, zoom: 0.8 };
    const next = zoomAtOf(view, 1.2, 300, 200);
    const worldX = (300 - view.x) / view.zoom;
    const worldY = (200 - view.y) / view.zoom;
    expect(next.x + worldX * next.zoom).toBeCloseTo(300, 6);
    expect(next.y + worldY * next.zoom).toBeCloseTo(200, 6);
  });

  it('连线从源右缘到目标左缘，中点落在两节点之间', () => {
    const from = makeNode('image', 0, 0, { id: 'a' });
    const to = makeNode('video', 500, 40, { id: 'b' });
    const path = edgePathOf(from, to);
    expect(path.startsWith(`M ${from.w} ${from.h / 2}`)).toBe(true);
    expect(path.endsWith(`${to.x} ${to.y + to.h / 2}`)).toBe(true);
    const mid = edgeMidOf(from, to);
    expect(mid.x).toBeGreaterThan(from.w);
    expect(mid.x).toBeLessThan(to.x);
  });

  it('允许新连接并阻止重复连接、反向成环', () => {
    const edges = [{ id: 'a-b', from: 'a', to: 'b' }, { id: 'b-c', from: 'b', to: 'c' }];
    expect(canConnectNodes(edges, 'c', 'd')).toBe(true);
    expect(canConnectNodes(edges, 'a', 'b')).toBe(false);
    expect(canConnectNodes(edges, 'c', 'a')).toBe(false);
    expect(canConnectNodes(edges, 'a', 'a')).toBe(false);
  });
});
