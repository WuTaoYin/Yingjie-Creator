import { describe, expect, it } from 'vitest';
import { CANVAS_LAYOUT_STORAGE_PREFIX, portableCanvasLayoutEntries, readPortableCanvasLayouts } from './portableCanvasLayouts';
import { restorePortableWorkspaceSettings, VIDEO_SUBTITLE_STORAGE_PREFIX } from './portableWorkspaceSettings';

const project = '7d7b2341-8079-4dcf-bb27-c27233e94776';
const canvasKey = `${CANVAS_LAYOUT_STORAGE_PREFIX}dreamina-${project}`;
const snapshot = {
  nodes: [
    { id: 'node_image', kind: 'image', title: '青年首帧', prompt: '基于 @人物图 保持面容', status: 'done', x: -100, y: 50, w: 568, h: 394,
      src: `/imports/dreamina/${project}/media/image.png`,
      origin: { provider: 'dreamina', projectId: project, nodeId: 'node_image', resourceIds: ['resource_1'],
        originalPrompt: '基于 {{node:node_person}} 保持面容', model: 'seedream_5.5', mode: 'i2i', references: [{ kind: 'node', id: 'node_person', title: '人物图', type: 'image' }],
        selectedResourceId: 'resource_1', outputs: [{ resourceId: 'resource_1', type: 'image', src: `/imports/dreamina/${project}/media/image.png` }] } },
    { id: 'node_video', kind: 'video', title: '镜26', prompt: '张开双臂', status: 'done', x: 700, y: 50, w: 568, h: 394,
      src: 'blob:https://old-origin/video', assetId: 'asset-video-26', poster: `/imports/dreamina/${project}/media/poster.jpg` },
  ],
  edges: [{ id: 'dreamina:node_image=>node_video', from: 'node_image', to: 'node_video' }],
  positions: { node_image: { x: -100, y: 50 } }, managedOverrides: {},
};

function makeStorage(initial: Record<string, string> = {}) {
  const entries = new Map(Object.entries(initial));
  return {
    get length() { return entries.size; },
    key: (index: number) => [...entries.keys()][index] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
}

describe('portable infinite canvas layouts', () => {
  it('round-trips editable Dreamina nodes, lines, coordinates and source identities without stale object URLs', () => {
    const sender = makeStorage({ [canvasKey]: JSON.stringify(snapshot), 'unrelated-secret': 'do not copy',
      'creator-dreamina-canvas-selection-v1': project });
    const canvasLayouts = readPortableCanvasLayouts(sender)!;
    expect(canvasLayouts.layouts[`dreamina-${project}`].nodes[0].origin).toEqual(snapshot.nodes[0].origin);
    expect(canvasLayouts.layouts[`dreamina-${project}`].nodes[1].src).toBeUndefined();
    expect(canvasLayouts.layouts[`dreamina-${project}`].nodes[1].assetId).toBe('asset-video-26');
    const receiver = makeStorage();
    restorePortableWorkspaceSettings(JSON.parse(JSON.stringify({ canvasLayouts })), receiver);
    expect(readPortableCanvasLayouts(receiver)).toEqual(canvasLayouts);
    expect(receiver.getItem('unrelated-secret')).toBeNull();
    expect(receiver.getItem('creator-dreamina-canvas-selection-v1')).toBe(project);
  });

  it('rejects malformed backup identities, traversal and active URL schemes before writing other settings', () => {
    const subtitleKey = `${VIDEO_SUBTITLE_STORAGE_PREFIX}video-1`;
    const receiver = makeStorage({ [subtitleKey]: '{"shot":"keep"}' });
    const withSource = (src: string) => ({ canvasLayouts: { version: 1, layouts: { imported: {
      ...snapshot, nodes: [{ ...snapshot.nodes[0], src }],
    } } }, workspaceSettings: { subtitles: { 'video-1': { shot: 'overwritten' } } } });
    for (const src of ['javascript:alert(1)', '/imports/dreamina/../private.png', '/imports/dreamina/%2e%2e/private.png', '//evil.example/media.png']) {
      expect(() => restorePortableWorkspaceSettings(withSource(src), receiver)).toThrow();
      expect(receiver.getItem(subtitleKey)).toBe('{"shot":"keep"}');
    }
    const poisoned = JSON.parse('{"canvasLayouts":{"version":1,"layouts":{"__proto__":{}}}}');
    expect(() => portableCanvasLayoutEntries(poisoned)).toThrow('身份');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('keeps old imports and existing canvases intact and ignores broken local layouts on export', () => {
    const receiver = makeStorage({ [canvasKey]: JSON.stringify(snapshot), [`${CANVAS_LAYOUT_STORAGE_PREFIX}broken`]: '{', unrelated: '{}' });
    restorePortableWorkspaceSettings({ version: 1 }, receiver);
    expect(receiver.getItem(canvasKey)).toBe(JSON.stringify(snapshot));
    expect(Object.keys(readPortableCanvasLayouts(receiver)!.layouts)).toEqual([`dreamina-${project}`]);
  });

  it('restores all earlier writes when browser storage refuses a canvas entry', () => {
    const receiver = makeStorage({ [canvasKey]: JSON.stringify(snapshot), 'creator-dreamina-canvas-selection-v1': 'old' });
    const canvasLayouts = readPortableCanvasLayouts(receiver)!;
    canvasLayouts.selectedDreaminaProjectId = project;
    const setItem = receiver.setItem;
    let failed = false;
    receiver.setItem = (key, value) => {
      if (key === 'creator-dreamina-canvas-selection-v1' && !failed) { failed = true; throw new Error('quota'); }
      setItem(key, value);
    };
    expect(() => restorePortableWorkspaceSettings({ canvasLayouts }, receiver)).toThrow('quota');
    expect(receiver.getItem(canvasKey)).toBe(JSON.stringify(snapshot));
    expect(receiver.getItem('creator-dreamina-canvas-selection-v1')).toBe('old');
  });
});
