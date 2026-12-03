import type { AgentDraft, AgentMessage, AgentShot } from './agentStoryboard';
import { MAX_AGENT_SHOTS } from './agentStoryboard';
import { AGENT_SKILLS } from './agentSkills';
import { portableVideoDraftEntries, writeDraftStorageEntries, type DraftStorage, type DraftStorageEntry } from './portableVideoDrafts';
import type { AgentSkillId } from './types';
import { portableCanvasLayoutEntries } from './portableCanvasLayouts';

export const SUBJECT_LIBRARY_STORAGE_KEY = 'yingjie-subjects-v1';
export const AGENT_DRAFT_STORAGE_KEY = 'yingjie-agent-draft-v1';
export const VIDEO_SUBTITLE_STORAGE_PREFIX = 'creator-video-subtitles-v1:';

export interface Subject {
  id: string;
  name: string;
  assetId: string;
  description: string;
}

export interface PortableWorkspaceSettings {
  subjects?: Subject[];
  agentDraft?: AgentDraft;
  subtitles?: Record<string, Record<string, string>>;
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function identity(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 200;
}

function subject(value: unknown): Subject | null {
  if (!record(value)) return null;
  const { id, name, assetId, description } = value;
  return identity(id) && identity(assetId) && typeof name === 'string' && typeof description === 'string'
    ? { id, name, assetId, description } : null;
}

function agentShot(value: unknown): AgentShot | null {
  if (!record(value)) return null;
  const { id, title, prompt, duration, camera, voiceover, referenceIds, submitted } = value;
  return identity(id) && typeof title === 'string' && typeof prompt === 'string' && typeof camera === 'string'
    && typeof voiceover === 'string' && typeof duration === 'number' && Number.isFinite(duration)
    && Array.isArray(referenceIds) && referenceIds.every(identity) && typeof submitted === 'boolean'
    ? { id, title, prompt, duration, camera, voiceover, referenceIds, submitted } : null;
}

function agentMessage(value: unknown): AgentMessage | null {
  if (!record(value)) return null;
  const { id, role, content } = value;
  return identity(id) && (role === 'user' || role === 'assistant') && typeof content === 'string' ? { id, role, content } : null;
}

function agentDraft(value: unknown): AgentDraft | null {
  if (!record(value)) return null;
  const { brief, title, approved, ratio, skillId } = value;
  if (typeof brief !== 'string' || typeof title !== 'string' || typeof approved !== 'boolean' || typeof ratio !== 'string'
    || !AGENT_SKILLS.some(skill => skill.id === skillId) || !Array.isArray(value.shots) || value.shots.length > MAX_AGENT_SHOTS
    || !Array.isArray(value.messages)) return null;
  const shots = value.shots.map(agentShot);
  const messages = value.messages.map(agentMessage);
  return shots.every(shot => shot !== null) && messages.every(message => message !== null)
    ? { brief, title, approved, ratio, skillId: skillId as AgentSkillId, shots, messages } : null;
}

function subtitleEdits(value: unknown): value is Record<string, string> {
  return record(value) && Object.entries(value).every(([id, edit]) => identity(id) && typeof edit === 'string');
}

function storedValue(storage: Pick<Storage, 'getItem'>, key: string): unknown {
  try { return JSON.parse(storage.getItem(key) ?? 'null'); } catch { return null; }
}

export function readPortableWorkspaceSettings(storage?: Pick<Storage, 'getItem' | 'key' | 'length'>): PortableWorkspaceSettings | undefined {
  try {
    const source = storage ?? globalThis.localStorage;
    if (!source) return undefined;
    const settings: PortableWorkspaceSettings = {};
    const subjects = storedValue(source, SUBJECT_LIBRARY_STORAGE_KEY);
    if (Array.isArray(subjects)) settings.subjects = subjects.map(subject).filter(item => item !== null);
    const agent = agentDraft(storedValue(source, AGENT_DRAFT_STORAGE_KEY));
    if (agent) settings.agentDraft = agent;
    const subtitles: Array<readonly [string, Record<string, string>]> = [];
    for (let index = 0; index < source.length; index += 1) {
      const key = source.key(index);
      if (!key?.startsWith(VIDEO_SUBTITLE_STORAGE_PREFIX)) continue;
      const workflowId = key.slice(VIDEO_SUBTITLE_STORAGE_PREFIX.length);
      const edits = storedValue(source, key);
      if (identity(workflowId) && subtitleEdits(edits)) subtitles.push([workflowId, edits]);
    }
    if (subtitles.length > 0) settings.subtitles = Object.fromEntries(subtitles);
    return Object.keys(settings).length ? settings : undefined;
  } catch { return undefined; }
}

export function readStoredAgentSkill(): AgentSkillId | undefined {
  try { return agentDraft(storedValue(globalThis.localStorage, AGENT_DRAFT_STORAGE_KEY))?.skillId; }
  catch { return undefined; }
}

function portableWorkspaceEntries(workspace: unknown): DraftStorageEntry[] {
  if (!record(workspace) || !Object.hasOwn(workspace, 'workspaceSettings')) return [];
  const settings = workspace.workspaceSettings;
  if (!record(settings)) throw new Error('工作区设置格式无效');
  const entries: DraftStorageEntry[] = [];
  if (Object.hasOwn(settings, 'subjects')) {
    const subjects = Array.isArray(settings.subjects) ? settings.subjects.map(subject) : null;
    if (!subjects || subjects.some(item => item === null)) throw new Error('主体资料格式无效');
    entries.push({ key: SUBJECT_LIBRARY_STORAGE_KEY, raw: JSON.stringify(subjects) });
  }
  if (Object.hasOwn(settings, 'agentDraft')) {
    const agent = agentDraft(settings.agentDraft);
    if (!agent) throw new Error('创作 Agent 草稿格式无效');
    entries.push({ key: AGENT_DRAFT_STORAGE_KEY, raw: JSON.stringify(agent) });
  }
  if (Object.hasOwn(settings, 'subtitles')) {
    if (!record(settings.subtitles)) throw new Error('字幕资料格式无效');
    for (const [workflowId, edits] of Object.entries(settings.subtitles)) {
      if (!identity(workflowId) || !subtitleEdits(edits)) throw new Error('字幕资料格式无效');
      entries.push({ key: `${VIDEO_SUBTITLE_STORAGE_PREFIX}${workflowId}`, raw: JSON.stringify(edits) });
    }
  }
  return entries;
}

export function restorePortableWorkspaceSettings(workspace: unknown, storage?: DraftStorage): void {
  writeDraftStorageEntries([...portableVideoDraftEntries(workspace), ...portableWorkspaceEntries(workspace), ...portableCanvasLayoutEntries(workspace)], storage);
}
