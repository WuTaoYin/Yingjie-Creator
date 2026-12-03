import { describe, expect, it } from 'vitest';
import { readPortableVideoDrafts, restorePortableVideoDrafts } from './portableVideoDrafts';
import { defaultScreenplayForm } from './scriptComposer';
import { parseLiveVideoWorkflowDraft, parseVideoWorkflowDraft, restoreEditableVideoWorkflowDraft, VIDEO_WORKFLOW_DRAFT_KEY, VIDEO_WORKFLOW_PREVIOUS_DRAFT_KEY, type VideoWorkflowDraft } from './videoWorkflowDraft';
import { createSampleEditableDraft } from './videoWorkflowSample';

function draftFixture(): VideoWorkflowDraft {
  const shots = [3, 3, 4].map((durationSeconds, index) => ({
    id: `shot-${index + 1}`, title: `镜头 ${index + 1}`, durationSeconds,
    shotSize: 'medium' as const, visual: `同一木案上的青玉香器，景别 ${index + 1}`,
    cameraMovement: '沿同一轴线缓慢推进', dialogue: '', narration: '',
    referenceAssetIds: [`image-${index + 1}`, 'shared-scene'],
  }));
  return {
    version: 1, workflowId: 'jade-workflow', step: 'image', isSample: false,
    form: { ...defaultScreenplayForm, title: '玉琮桌面香器', duration: 10 },
    screenplay: null,
    storyboard: { title: '玉琮桌面香器', aspectRatio: '9:16', shots, totalDurationSeconds: 10, provenance: 'gateway' },
    imageByShot: { 'shot-1': 'image-1', 'shot-2': 'image-2', 'shot-3': 'image-3' },
    motionByShot: { 'shot-1': '微推', 'shot-2': '固定机位', 'shot-3': '小幅后拉' },
    clipPromptByShot: { 'shot-1': '第一镜人工修订稿', 'shot-2': '第二镜待生成的完整提示词', 'shot-3': '第三镜待生成的完整提示词' },
    sharedSceneAssetId: 'shared-scene', sharedSceneShotIds: ['shot-1', 'shot-2', 'shot-3'],
    sceneAnalysisSummary: '同一桌面、墙面与左上柔光', sceneAnalysisConfidence: 0.94,
    videoPrompt: '三镜保持同一主体和场景，只改变景别及细微运镜。',
    quality: '标准', textModel: 'text-model', imageModel: 'image-model', videoModel: 'seedance2.0-a',
  };
}

describe('editable video workflow draft restoration', () => {
  it('skips legacy loaded samples while keeping real blank drafts and chosen references', () => {
    const draft = { ...draftFixture(), screenplay: null, storyboard: null, selectedReferenceIds: ['sample-han-green-glazed-dog'] };
    expect(parseLiveVideoWorkflowDraft(JSON.stringify(draft))).toEqual({ ...draft, step: 'video' });
    expect(parseLiveVideoWorkflowDraft(JSON.stringify(createSampleEditableDraft()))).toBeNull();
    expect(parseLiveVideoWorkflowDraft(JSON.stringify({ ...draft, workflowId: 'sample-legacy' }))).toBeNull();
  });
  it('restores the legacy export step as the new video step after refresh', () => {
    const draft: VideoWorkflowDraft = { ...draftFixture(), step: 'export' };

    expect(parseVideoWorkflowDraft(JSON.stringify(draft))).toEqual({ ...draft, step: 'video' });
  });

  it('restores editable shots and strips obsolete fixed media flags', () => {
    const draft = { ...draftFixture(), step: 'video' as const };
    expect(parseVideoWorkflowDraft(JSON.stringify({
      ...draft, fixedDogWorkflow: true, fixedDogVideoMaterialIds: ['shot-1', 'shot-2'],
    }))).toEqual(draft);
  });

  it('persists explicit canvas imports while accepting legacy drafts without an import choice', () => {
    const draft = draftFixture();
    expect(parseVideoWorkflowDraft(JSON.stringify(draft))?.storyboardOnCanvas).toBeUndefined();
    expect(parseVideoWorkflowDraft(JSON.stringify({ ...draft, storyboardOnCanvas: true }))?.storyboardOnCanvas).toBe(true);
    expect(parseVideoWorkflowDraft(JSON.stringify({ ...draft, storyboardOnCanvas: 'true' }))).toBeNull();
  });

  it('migrates legacy image steps to the combined image and video step', () => {
    const draft: VideoWorkflowDraft = { ...draftFixture(), step: 'image-video' };

    expect(parseVideoWorkflowDraft(JSON.stringify(draft))).toEqual({ ...draft, step: 'video' });
  });

  it('retains all three shots independently of how many provider tasks have been submitted', () => {
    const draft = draftFixture();
    // Task persistence may contain only shot-1; the editable draft is the complete timeline.
    const submittedShotIds = ['shot-1'];
    const restored = parseVideoWorkflowDraft(JSON.stringify(draft))!;

    expect(restored.storyboard?.shots.map(shot => shot.id)).toEqual(['shot-1', 'shot-2', 'shot-3']);
    expect(restored.storyboard?.shots.map(shot => shot.durationSeconds)).toEqual([3, 3, 4]);
    expect(restored.storyboard?.totalDurationSeconds).toBe(10);
    expect(restored.storyboard?.shots.filter(shot => !submittedShotIds.includes(shot.id))).toHaveLength(2);
    expect(restored.imageByShot).toEqual(draft.imageByShot);
    expect(restored.sharedSceneShotIds).toEqual(['shot-1', 'shot-2', 'shot-3']);
  });

  it('preserves editable per-shot prompts, motion and model choices exactly', () => {
    const draft = draftFixture();
    draft.clipPromptByShot['shot-2'] = '保留第二镜构图。\n人工修改：细烟更慢，不改变香器回纹。';
    const restored = parseVideoWorkflowDraft(JSON.stringify(draft))!;

    expect(restored.clipPromptByShot).toEqual(draft.clipPromptByShot);
    expect(restored.motionByShot).toEqual(draft.motionByShot);
    expect(restored.videoPrompt).toBe(draft.videoPrompt);
    expect(restored.videoModel).toBe('seedance2.0-a');
    expect(restored.sceneAnalysisSummary).toBe(draft.sceneAnalysisSummary);
    restored.clipPromptByShot['shot-2'] = '恢复后继续人工编辑';
    expect(restored.clipPromptByShot['shot-2']).toBe('恢复后继续人工编辑');
  });

  it.each([40, 60])('keeps all %i draft shots even when only the first shot has a provider task', count => {
    const draft = draftFixture();
    const template = draft.storyboard!.shots[0];
    const shots = Array.from({ length: count }, (_, index) => ({ ...template, id: `long-shot-${index + 1}`, title: `镜头${index + 1}`, durationSeconds: 3, referenceAssetIds: [`image-${index + 1}`, 'shared-scene'] }));
    draft.storyboard = { ...draft.storyboard!, shots, totalDurationSeconds: count * 3 };
    draft.form.duration = count * 3;
    draft.imageByShot = Object.fromEntries(shots.map((shot, index) => [shot.id, `image-${index + 1}`]));
    draft.motionByShot = Object.fromEntries(shots.map(shot => [shot.id, `${shot.title}人工运镜`]));
    draft.clipPromptByShot = Object.fromEntries(shots.map(shot => [shot.id, `${shot.title}完整人工提示词` ]));
    draft.sharedSceneShotIds = shots.map(shot => shot.id);
    const restored = parseVideoWorkflowDraft(JSON.stringify(draft))!;
    expect(restored.storyboard?.shots).toHaveLength(count);
    expect(restored.storyboard?.shots.filter(shot => shot.id !== 'long-shot-1')).toHaveLength(count - 1);
    expect(restored.storyboard?.shots.at(-1)?.referenceAssetIds).toEqual([`image-${count}`, 'shared-scene']);
    expect(restored.imageByShot).toEqual(draft.imageByShot);
    expect(restored.motionByShot).toEqual(draft.motionByShot);
    expect(restored.clipPromptByShot).toEqual(draft.clipPromptByShot);
    expect(restored.sharedSceneShotIds).toHaveLength(count);
  });

  it('preserves sample edits on refresh while its source version stays the same', () => {
    const source = createSampleEditableDraft();
    const edited = structuredClone(source);
    const shotId = edited.storyboard!.shots[0].id;
    edited.clipPromptByShot[shotId] = '人工修改后的完整提示词';
    edited.imageByShot[shotId] = 'manually-selected-image';
    edited.motionByShot[shotId] = '人工运镜：不推动，只做焦点变化';
    edited.videoPrompt = '人工全片设定';
    edited.storyboard!.shots[0].visual = '人工修订画面描述';
    edited.sharedSceneShotIds = [shotId];
    edited.form.product = '人工调整文创产品方向';
    const parsed = parseVideoWorkflowDraft(JSON.stringify(edited))!;
    expect(restoreEditableVideoWorkflowDraft(parsed, source)).toEqual(edited);
    const { sampleRevision: _legacy, ...legacyEdited } = edited;
    expect(restoreEditableVideoWorkflowDraft(legacyEdited, source)).toEqual(edited);
  });

  it('loads new sample content only after the public sample source version changes', () => {
    const source = createSampleEditableDraft();
    const edited = { ...source, step: 'storyboard' as const, videoPrompt: '旧版人工提示词' };
    const next = { ...source, sampleRevision: `${source.sampleRevision}-v2`, workflowId: 'sample-v2', videoPrompt: '新版本样板设定' };
    expect(restoreEditableVideoWorkflowDraft(edited, next)).toEqual({ ...next, step: 'storyboard' });
    const ordinary = { ...edited, isSample: false };
    expect(restoreEditableVideoWorkflowDraft(ordinary, next)).toBe(ordinary);
  });

  it('keeps the sample marker so the component can load the latest public sample record', () => {
    const draft = draftFixture();
    draft.isSample = true;
    draft.workflowId = 'scene-consistency-sample';

    expect(parseVideoWorkflowDraft(JSON.stringify(draft))).toMatchObject({ isSample: true, workflowId: 'scene-consistency-sample', step: 'video' });
    expect(parseVideoWorkflowDraft(JSON.stringify({ ...draft, isSample: false }))?.isSample).toBe(false);
  });

  it('rejects invalid JSON, unsupported versions and old incomplete draft formats', () => {
    const draft = draftFixture();
    const { clipPromptByShot: _oldMissingPrompts, ...oldDraft } = draft;
    for (const raw of [null, '', '{broken', 'null', '[]', '{}', JSON.stringify(oldDraft), JSON.stringify({ ...draft, version: 2 }), JSON.stringify({ ...draft, step: 'unknown' })]) {
      expect(parseVideoWorkflowDraft(raw), String(raw)).toBeNull();
    }
  });

  it('rejects malformed shot data and invalid editable field maps', () => {
    const draft = draftFixture();
    const malformed = [
      { ...draft, storyboard: { ...draft.storyboard, shots: {} } },
      { ...draft, storyboard: { ...draft.storyboard, shots: [{ id: 123, durationSeconds: 3 }] } },
      { ...draft, storyboard: { ...draft.storyboard, shots: [{ id: 'shot-1', durationSeconds: '3' }] } },
      { ...draft, imageByShot: 'image-1' },
      { ...draft, motionByShot: ['微推'] },
      { ...draft, clipPromptByShot: '人工稿' },
      { ...draft, sharedSceneShotIds: 'shot-1' },
      { ...draft, isSample: 'yes' },
    ];
    for (const value of malformed) expect(parseVideoWorkflowDraft(JSON.stringify(value)), JSON.stringify(value)).toBeNull();
  });
});

describe('portable video workflow drafts', () => {
  function draftStorage(entries: Record<string, string> = {}) {
    const records = new Map(Object.entries(entries));
    return {
      getItem: (key: string) => records.get(key) ?? null,
      setItem: (key: string, value: string) => { records.set(key, value); },
      removeItem: (key: string) => { records.delete(key); },
    };
  }

  it('round-trips both drafts with all editable prompts and chosen references', () => {
    const current = { ...draftFixture(), step: 'video' as const, selectedReferenceIds: ['sample-relic'], imageReferencesByShot: { 'shot-1': ['shared-scene'] } };
    const previous = { ...draftFixture(), step: 'video' as const, workflowId: 'older-project', videoPrompt: '过去工作流的原始提示词。' };
    const source = draftStorage({
      [VIDEO_WORKFLOW_DRAFT_KEY]: JSON.stringify(current),
      [VIDEO_WORKFLOW_PREVIOUS_DRAFT_KEY]: JSON.stringify(previous),
      'unrelated-key': 'ignored',
    });
    const exported = { videoWorkflowDrafts: readPortableVideoDrafts(source) };
    const restored = draftStorage();
    restorePortableVideoDrafts(JSON.parse(JSON.stringify(exported)), restored);
    expect(readPortableVideoDrafts(restored)).toEqual({ current, previous });
    expect(restored.getItem('unrelated-key')).toBeNull();
  });

  it('leaves drafts intact on old workspace imports and rejects malformed drafts before writing', () => {
    const draft = { ...draftFixture(), step: 'video' as const };
    const restored = draftStorage({ [VIDEO_WORKFLOW_DRAFT_KEY]: JSON.stringify(draft) });
    restorePortableVideoDrafts({ version: 1 }, restored);
    expect(readPortableVideoDrafts(restored)).toEqual({ current: draft });
    const malformedPrevious = { ...draft, storyboard: { ...draft.storyboard, shots: [{ id: 'shot-1', durationSeconds: 3, narration: null }] } };
    expect(() => restorePortableVideoDrafts({ videoWorkflowDrafts: { current: { ...draft, videoPrompt: 'new' }, previous: malformedPrevious } }, restored)).toThrow('视频草稿格式无效');
    expect(readPortableVideoDrafts(restored)).toEqual({ current: draft });
    restorePortableVideoDrafts({ videoWorkflowDrafts: {} }, restored);
    expect(readPortableVideoDrafts(restored)).toEqual({});
  });
});
