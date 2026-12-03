import { describe, expect, it, vi } from 'vitest';
import { EXAMPLE_CANVAS_PROJECT_ID, dreaminaOutputPatch, importDreaminaCanvas, isDreaminaProjectId, loadDreaminaCanvas, parseDreaminaSnapshot, type DreaminaCanvasSnapshot } from './dreaminaCanvasImport';

const local = `/imports/dreamina/${EXAMPLE_CANVAS_PROJECT_ID}/media/`;
const source: DreaminaCanvasSnapshot['source'] = {
  provider: 'dreamina', projectId: EXAMPLE_CANVAS_PROJECT_ID, name: '合成测试画布',
  webUrl: `https://example.test/canvas/${EXAMPLE_CANVAS_PROJECT_ID}`, exportedAt: '2026-11-29T12:00:00Z', draftVersion: 77,
};

describe('即梦画布迁移', () => {
  it('只允许 URL 选择 UUID 格式的本地画布项目', () => {
    expect(isDreaminaProjectId(EXAMPLE_CANVAS_PROJECT_ID)).toBe(true);
    expect(isDreaminaProjectId('7d7b2341-8079-4dcf-bb27-c27233e94776')).toBe(true);
    expect(isDreaminaProjectId('../private')).toBe(false);
    expect(isDreaminaProjectId(null)).toBe(false);
  });

  it('保留真实坐标、参数和来源身份，恢复媒体及上游连线', () => {
    const snapshot: DreaminaCanvasSnapshot = { version: 1, source, nodes: [
      { nodeId: 'node_a', type: 'image', title: '大黄三视图', status: 'success',
        layout: { x: -100, y: 40, width: 569, height: 320 },
        resources: [{ resourceId: 'image-a', type: 'image', status: 'success' }],
        localResources: [{ resourceId: 'image-a', type: 'image', status: 'success', src: `${local}image-a.png` }] },
      { nodeId: 'node_b', type: 'video', title: '镜26', status: 'success', upstreamNodeIds: ['node_a'],
        layout: { x: 620, y: 40, width: 569, height: 320 },
        generation: { mode: 'm2v', model: 'seedance_2.5', prompt: '让{{node:node_a}}向前跑', ratio: '16:9', resolution: '720p', durationSeconds: 4,
          references: [{ kind: 'node', id: 'node_a', type: 'image' }] },
        resources: [{ resourceId: 'video-b', type: 'video', status: 'success' }],
        localResources: [{ resourceId: 'video-b', type: 'video', status: 'success', src: `${local}video-b.mp4`, poster: `${local}video-b.jpg` }] },
    ] };
    const imported = importDreaminaCanvas(snapshot);
    expect(imported.graph.nodes).toHaveLength(2);
    expect(imported.graph.nodes[0]).toMatchObject({ id: 'node_a', x: -100, y: 40, w: 569, src: `${local}image-a.png`, status: 'done' });
    expect(imported.graph.nodes[1]).toMatchObject({ id: 'node_b', kind: 'video', prompt: '让@大黄三视图向前跑', model: 'seedance_2.5', duration: 4,
      src: `${local}video-b.mp4`, poster: `${local}video-b.jpg`, origin: { nodeId: 'node_b', originalPrompt: '让{{node:node_a}}向前跑', projectId: source.projectId } });
    expect(imported.graph.edges).toEqual([{ id: 'dreamina:node_a=>node_b', from: 'node_a', to: 'node_b' }]);
    expect(imported.warnings).toEqual([]);
  });

  it('未生成的视频保留提示词和可编辑待生成状态，不擅自生成', () => {
    const { graph } = importDreaminaCanvas({ version: 1, source, nodes: [{ nodeId: 'node_idle', type: 'video', title: '待制作', status: 'empty', generation: { mode: 'm2v', prompt: '大黄回头' } }] });
    expect(graph.nodes[0]).toMatchObject({ status: 'idle', prompt: '大黄回头' });
    expect(graph.nodes[0].src).toBeUndefined();
  });

  it('保留同节点的全部历史产物，切换时解除后续任务覆盖并保持提示词', () => {
    const { graph } = importDreaminaCanvas({ version: 1, source, nodes: [{
      nodeId: 'node_versions', type: 'image', title: '首帧历史', status: 'success',
      generation: { mode: 'i2i', prompt: '收纳器位于桌面中央' },
      localResources: [
        { resourceId: 'version_a', type: 'image', status: 'success', src: `${local}a.png`, poster: `${local}a.thumb.jpg` },
        { resourceId: 'version_b', type: 'image', status: 'success', src: `${local}b.png`, poster: `${local}b.thumb.jpg` },
      ],
    }] });
    const node = graph.nodes[0];
    expect(node.origin?.outputs).toHaveLength(2);
    expect(node.origin?.selectedResourceId).toBe('version_a');
    const switched = { ...node, ...dreaminaOutputPatch({ ...node, taskId: 'local-new-task', assetId: 'new-result' }, 'version_b') };
    expect(switched).toMatchObject({ src: `${local}b.png`, poster: `${local}b.thumb.jpg`, prompt: '收纳器位于桌面中央', origin: { selectedResourceId: 'version_b' } });
    expect(switched.taskId).toBeUndefined();
    expect(switched.assetId).toBeUndefined();
    expect(dreaminaOutputPatch(node, 'missing')).toBeUndefined();
  });

  it('拒绝短期远程地址及目录越界，媒体缺失时保留记录', () => {
    const { graph, warnings } = importDreaminaCanvas({ version: 1, source, nodes: [
      { nodeId: 'node_unsafe', type: 'image', status: 'success', localResources: [{ resourceId: 'a', type: 'image', status: 'success', src: 'https://example.test/image.png?token=secret' }] },
      { nodeId: 'node_path', type: 'image', status: 'success', localResources: [{ resourceId: 'b', type: 'image', status: 'success', src: `${local}../secret.png` }] },
    ] });
    expect(graph.nodes.every(node => !node.src)).toBe(true);
    expect(warnings).toHaveLength(2);
  });

  it('父组相对坐标转换为画布坐标，特殊节点保留文字记录', () => {
    const { graph, warnings } = importDreaminaCanvas({ version: 1, source, nodes: [
      { nodeId: 'group_a', type: 'element', title: '角色', layout: { x: 1000, y: 500, width: 500, height: 400 } },
      { nodeId: 'child', type: 'text', text: '角色说明', parentNodeId: 'group_a', layout: { x: 20, y: 30, width: 300, height: 200 } },
    ] });
    expect(graph.nodes[1]).toMatchObject({ x: 1020, y: 530, prompt: '角色说明' });
    expect(warnings).toHaveLength(1);
  });

  it('拒绝重复节点身份避免覆盖另一张创作', () => {
    expect(() => parseDreaminaSnapshot({ version: 1, source, nodes: [{ nodeId: 'same', type: 'image' }, { nodeId: 'same', type: 'image' }] })).toThrow('格式无效');
  });

  it('找不到本地快照时给出可执行的恢复提示，而不是误报素材仍在导入', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    try {
      await expect(loadDreaminaCanvas()).rejects.toThrow('找不到这份即梦画布文件');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
