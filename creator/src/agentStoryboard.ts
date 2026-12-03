import type { AgentSkillId } from './types';

export const MAX_AGENT_SHOTS = 120;
export const MAX_AGENT_DURATION_SECONDS = 1800;

export interface AgentShot {
  id: string; title: string; prompt: string; duration: number; camera: string;
  voiceover: string; referenceIds: string[]; submitted: boolean;
}
export interface AgentMessage { id: string; role: 'user' | 'assistant'; content: string; }
export interface AgentDraft {
  brief: string; title: string; shots: AgentShot[]; messages: AgentMessage[];
  approved: boolean; ratio: string; skillId: AgentSkillId;
}

/** Preserve the complete editable timeline up to the same limit as the video workflow. */
export function parseAgentDraft(value: string | null, initial: AgentDraft): AgentDraft {
  if (!value) return initial;
  try {
    const draft = JSON.parse(value) as Partial<AgentDraft>;
    if (!draft || !Array.isArray(draft.shots) || !Array.isArray(draft.messages)) return initial;
    const shots = draft.shots.filter(shot => shot && typeof shot.id === 'string' && typeof shot.prompt === 'string')
      .slice(0, MAX_AGENT_SHOTS);
    return { ...initial, ...draft, shots, messages: draft.messages.slice(-30) };
  } catch { return initial; }
}

/** A count-only brief uses five seconds per shot; an explicit total is distributed evenly. */
export function planAgentStoryboard(brief: string): { durations: number[]; totalSeconds: number; notice: string } {
  const countMatch = brief.match(/(\d+)\s*(?:个)?\s*(?:镜头|镜)/);
  const requestedCount = countMatch ? Number(countMatch[1]) : undefined;
  const perShotMatch = brief.match(/(?:每(?:个)?(?:镜头|镜)|单镜)(?:时长)?\s*(\d+(?:\.\d+)?)\s*秒/);
  const averageSeconds = Math.min(30, Math.max(1, Number(perShotMatch?.[1] || 5)));
  const totalBrief = perShotMatch ? brief.replace(perShotMatch[0], '') : brief;
  const durationMatch = totalBrief.match(/(\d+(?:\.\d+)?)\s*(秒|s(?:ec(?:onds?)?)?|分钟|min(?:utes?)?)(?![a-z])/i);
  const requestedSeconds = durationMatch
    ? Number(durationMatch[1]) * (/分钟|min/i.test(durationMatch[2]) ? 60 : 1)
    : requestedCount ? Math.min(MAX_AGENT_SHOTS, requestedCount) * averageSeconds : 30;
  const duration = Math.min(MAX_AGENT_DURATION_SECONDS, Math.max(1, Math.round(requestedSeconds)));
  const count = Math.min(MAX_AGENT_SHOTS, Math.max(1, requestedCount ?? Math.max(3, Math.round(duration / averageSeconds))));
  // One editable shot must remain within the existing 1–30 second range.
  const totalSeconds = Math.min(count * 30, Math.max(count, duration));
  const durations = Array.from({ length: count }, (_, index) => Math.floor(totalSeconds / count) + (index < totalSeconds % count ? 1 : 0));
  const notice = requestedCount && requestedCount > MAX_AGENT_SHOTS
    ? `本地草稿最多支持 ${MAX_AGENT_SHOTS} 个镜头，已按上限整理。`
    : totalSeconds !== Math.round(requestedSeconds) ? `按单镜 1 到 30 秒、全片最多 30 分钟的范围，已将总时长调整为 ${totalSeconds} 秒。` : '';
  return { durations, totalSeconds, notice };
}
