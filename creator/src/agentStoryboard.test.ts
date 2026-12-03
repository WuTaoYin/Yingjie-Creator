import { describe, expect, it } from 'vitest';
import { MAX_AGENT_SHOTS, parseAgentDraft, planAgentStoryboard, type AgentDraft, type AgentShot } from './agentStoryboard';

const initial: AgentDraft = { brief: '', title: '未命名创作', shots: [], messages: [], approved: false, ratio: '16:9', skillId: 'storyboard' };

function shot(index: number): AgentShot {
  return { id: `shot-${index}`, title: `镜头 ${index}`, prompt: `人工改写的文物画面 ${index}`, duration: 5, camera: `运镜 ${index}`, voiceover: `旁白 ${index}`, referenceIds: [`reference-${index}`, 'shared-scene'], submitted: index === 1 };
}

describe('large local Agent storyboard', () => {
  it.each([40, 60, 120])('restores all %i editable shots without truncating after thirty', count => {
    const draft: AgentDraft = { ...initial, brief: '同一文物与场景', title: '人工编辑的长分镜', approved: true, shots: Array.from({ length: count }, (_, index) => shot(index + 1)) };
    const restored = parseAgentDraft(JSON.stringify(draft), initial);
    expect(restored.shots).toEqual(draft.shots);
    expect(restored.shots).toHaveLength(count);
    expect(restored.shots.at(-1)).toMatchObject({ id: `shot-${count}`, prompt: `人工改写的文物画面 ${count}`, camera: `运镜 ${count}`, referenceIds: [`reference-${count}`, 'shared-scene'] });
    expect(restored.approved).toBe(true);
    expect(restored.shots.filter(item => !item.submitted)).toHaveLength(count - 1);
  });

  it.each([['40 个镜头', 40], ['60镜', 60], ['120个镜头', 120]] as const)('honors an explicit %s brief with five seconds per shot', (brief, count) => {
    const plan = planAgentStoryboard(`为玉琮文物制作${brief}，保持场景一致`);
    expect(plan.durations).toHaveLength(count);
    expect(plan.durations.every(duration => duration === 5)).toBe(true);
    expect(plan.totalSeconds).toBe(count * 5);
    expect(plan.notice).toBe('');
  });

  it('uses approximately five seconds per shot for longer duration-only briefs', () => {
    expect(planAgentStoryboard('博物馆短片 300 秒')).toMatchObject({ totalSeconds: 300, durations: Array(60).fill(5) });
    expect(planAgentStoryboard('博物馆短片 1800 秒')).toMatchObject({ totalSeconds: 1800, durations: Array(120).fill(15) });
    expect(planAgentStoryboard('博物馆短片 30 分钟').totalSeconds).toBe(1800);
  });

  it('distributes an explicit total across all requested shots without losing seconds', () => {
    const plan = planAgentStoryboard('40个镜头，全片190秒');
    expect(plan.durations).toHaveLength(40);
    expect(plan.durations.reduce((total, duration) => total + duration, 0)).toBe(190);
    expect(new Set(plan.durations)).toEqual(new Set([4, 5]));
    expect(planAgentStoryboard('40镜，每镜4秒')).toMatchObject({ totalSeconds: 160, durations: Array(40).fill(4) });
  });

  it('keeps the timeline within 120 shots, thirty minutes, and the existing per-shot duration range', () => {
    const tooMany = planAgentStoryboard('200个镜头');
    expect(tooMany.durations).toHaveLength(MAX_AGENT_SHOTS);
    expect(tooMany.notice).toContain('120');
    const tooLong = planAgentStoryboard('40镜，全片1800秒');
    expect(tooLong.durations).toEqual(Array(40).fill(30));
    expect(tooLong.notice).toContain('1200');
    const capped = planAgentStoryboard('9999秒');
    expect(capped.totalSeconds).toBe(1800);
    expect(capped.durations.every(duration => duration >= 1 && duration <= 30)).toBe(true);
    expect(parseAgentDraft(JSON.stringify({ ...initial, shots: Array.from({ length: 121 }, (_, index) => shot(index)) }), initial).shots).toHaveLength(MAX_AGENT_SHOTS);
  });

  it('retains the initial draft when local storage is absent or unreadable', () => {
    expect(parseAgentDraft(null, initial)).toBe(initial);
    expect(parseAgentDraft('{bad json', initial)).toBe(initial);
    expect(parseAgentDraft(JSON.stringify({ shots: null, messages: [] }), initial)).toBe(initial);
  });
});
