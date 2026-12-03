import { parseLiveVideoWorkflowDraft, VIDEO_WORKFLOW_DRAFT_KEY, VIDEO_WORKFLOW_PREVIOUS_DRAFT_KEY, type VideoWorkflowDraft } from './videoWorkflowDraft';

export interface PortableVideoDrafts {
  current?: VideoWorkflowDraft;
  previous?: VideoWorkflowDraft;
}

export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type DraftStorageEntry = { key: string; raw: string | null };

const draftKeys = {
  current: VIDEO_WORKFLOW_DRAFT_KEY,
  previous: VIDEO_WORKFLOW_PREVIOUS_DRAFT_KEY,
} as const;

const draftSlots = ['current', 'previous'] as const;

function hasTextFields<T extends object>(value: T, keys: ReadonlyArray<keyof T>): boolean {
  return Boolean(value) && keys.every(key => typeof value[key] === 'string');
}

function parsePortableDraft(raw: string | null): VideoWorkflowDraft | null {
  const draft = parseLiveVideoWorkflowDraft(raw);
  if (!draft) return null;
  const { form, screenplay, storyboard } = draft;
  if (!hasTextFields(form, ['title', 'culture', 'product', 'audience', 'style', 'requiredDetails', 'avoidDetails'])
    || !Number.isFinite(form.duration)
    || !['douyin', 'xiaohongshu', 'bilibili', 'wechat', 'other'].includes(form.platform)) return null;
  if (screenplay && (!hasTextFields(screenplay, ['title', 'logline', 'provenance'])
    || !Number.isFinite(screenplay.totalDurationSeconds)
    || !screenplay.scenes.every(scene => hasTextFields(scene, ['id', 'title', 'location', 'action', 'dialogue', 'narration'])
      && Number.isFinite(scene.durationSeconds)))) return null;
  if (storyboard && (!hasTextFields(storyboard, ['title', 'aspectRatio', 'provenance'])
    || !Number.isFinite(storyboard.totalDurationSeconds)
    || !storyboard.shots.every(shot => hasTextFields(shot, ['id', 'title', 'shotSize', 'visual', 'cameraMovement', 'dialogue', 'narration'])
      && Array.isArray(shot.referenceAssetIds) && shot.referenceAssetIds.every(id => typeof id === 'string')))) return null;
  return draft;
}

export function readPortableVideoDrafts(storage?: DraftStorage): PortableVideoDrafts | undefined {
  try {
    const source = storage ?? globalThis.localStorage;
    if (!source) return undefined;
    const drafts: PortableVideoDrafts = {};
    for (const slot of draftSlots) {
      const draft = parsePortableDraft(source.getItem(draftKeys[slot]));
      if (draft) drafts[slot] = draft;
    }
    return drafts;
  } catch { return undefined; }
}

export function portableVideoDraftEntries(workspace: unknown): DraftStorageEntry[] {
  if (!workspace || typeof workspace !== 'object' || !Object.hasOwn(workspace, 'videoWorkflowDrafts')) return [];
  const drafts = (workspace as { videoWorkflowDrafts?: unknown }).videoWorkflowDrafts;
  if (!drafts || typeof drafts !== 'object' || Array.isArray(drafts)) throw new Error('视频草稿格式无效');

  return draftSlots.map(slot => {
    const raw = Object.hasOwn(drafts, slot) ? JSON.stringify((drafts as Partial<PortableVideoDrafts>)[slot]) : null;
    if (raw !== null && !parsePortableDraft(raw ?? null)) throw new Error('视频草稿格式无效');
    return { key: draftKeys[slot], raw: raw ?? null };
  });
}

export function writeDraftStorageEntries(imported: DraftStorageEntry[], storage?: DraftStorage): void {
  if (!imported.length) return;
  const target = storage ?? globalThis.localStorage;
  const original = imported.map(({ key }) => ({ key, raw: target.getItem(key) }));
  const write = ({ key, raw }: DraftStorageEntry) => {
    if (raw === null) target.removeItem(key);
    else target.setItem(key, raw);
  };
  try {
    imported.forEach(write);
  } catch (error) {
    for (const entry of original) {
      try { write(entry); } catch { /* Preserve the original storage error. */ }
    }
    throw error;
  }
}

export function restorePortableVideoDrafts(workspace: unknown, storage?: DraftStorage): void {
  writeDraftStorageEntries(portableVideoDraftEntries(workspace), storage);
}
