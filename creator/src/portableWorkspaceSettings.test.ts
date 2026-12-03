import { describe, expect, it } from 'vitest';
import { AGENT_DRAFT_STORAGE_KEY, readPortableWorkspaceSettings, restorePortableWorkspaceSettings, SUBJECT_LIBRARY_STORAGE_KEY, VIDEO_SUBTITLE_STORAGE_PREFIX } from './portableWorkspaceSettings';
import { VIDEO_WORKFLOW_DRAFT_KEY } from './videoWorkflowDraft';

const agentDraft = {
  brief: '给馆藏做一条 10 秒短片', title: '馆藏短片', skillId: 'narrative', ratio: '9:16', approved: true,
  shots: [{ id: 'shot-1', title: '开场', prompt: '第一镜提示词', duration: 3, camera: '固定', voiceover: '', referenceIds: ['asset-1'], submitted: false }],
  messages: [{ id: 'message-1', role: 'user', content: '尽量还原馆藏外观。' }],
};
const subjects = [{ id: 'subject-1', name: '文物原型', assetId: 'asset-1', description: '保留原有釉色' }];
const subtitleKey = `${VIDEO_SUBTITLE_STORAGE_PREFIX}video-1`;
const subtitles = { 'shot-1': '手动编辑的字幕' };

function makeStorage(initial: Record<string, unknown> = {}) {
  const entries = new Map(Object.entries(initial).map(([key, value]) => [key, JSON.stringify(value)]));
  return {
    get length() { return entries.size; },
    key: (index: number) => [...entries.keys()][index] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
}

describe('portable Creator settings', () => {
  it('round-trips subject library, Agent draft and per-workflow subtitles through a clean storage origin', () => {
    const source = makeStorage({
      [AGENT_DRAFT_STORAGE_KEY]: { ...agentDraft, unusedSetting: 'ignored' },
      [SUBJECT_LIBRARY_STORAGE_KEY]: subjects,
      [subtitleKey]: subtitles,
      'unrelated-session': { value: 'ignored' },
    });
    const workspaceSettings = readPortableWorkspaceSettings(source);
    expect(workspaceSettings).toEqual({ subjects, agentDraft, subtitles: { 'video-1': subtitles } });
    const receiver = makeStorage();
    restorePortableWorkspaceSettings(JSON.parse(JSON.stringify({ workspaceSettings })), receiver);
    expect(readPortableWorkspaceSettings(receiver)).toEqual(workspaceSettings);
    expect(receiver.getItem('unrelated-session')).toBeNull();
  });

  it('validates workspace settings before updating video drafts and leaves older imports compatible', () => {
    const receiver = makeStorage({ [VIDEO_WORKFLOW_DRAFT_KEY]: { preserve: true }, [subtitleKey]: subtitles });
    restorePortableWorkspaceSettings({ version: 1 }, receiver);
    expect(receiver.getItem(subtitleKey)).toBe(JSON.stringify(subtitles));
    expect(() => restorePortableWorkspaceSettings({ videoWorkflowDrafts: {}, workspaceSettings: { subtitles: { 'video-1': { 'shot-1': 42 } } } }, receiver)).toThrow('字幕资料格式无效');
    expect(receiver.getItem(VIDEO_WORKFLOW_DRAFT_KEY)).toBe(JSON.stringify({ preserve: true }));
    expect(receiver.getItem(subtitleKey)).toBe(JSON.stringify(subtitles));
  });
});
