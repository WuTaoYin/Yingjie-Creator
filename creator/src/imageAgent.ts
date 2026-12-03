export type ImageAgentAction = 'generate' | 'edit' | 'inpaint' | 'outpaint';
export type ImageAgentMode = 'auto' | ImageAgentAction;

export interface ImageAgentPlan {
  action: ImageAgentAction;
  label: string;
  requiresSource: boolean;
  requiresMask: boolean;
}

export interface ImageAgentTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface ImageAgentPlannerInput {
  message: string;
  action: ImageAgentAction;
  previousPrompt: string;
  referenceName?: string;
  referenceTags?: string[];
  conversation: ImageAgentTurn[];
}

export interface ImageAgentPlannerDraft {
  prompt: string;
  note: string;
}

export type ImageAgentPlanner = (input: ImageAgentPlannerInput) => Promise<ImageAgentPlannerDraft>;

const IMAGE_ACTION_CUES = /生成图片|生成一张|生图|画一张|重新生成|从头生成|改为生成|修图|改图|改成|调整图片|修改图片|换成|去掉背景|更换背景|润色|局部|重绘|擦除|抹掉|替换这|修改这|改这块|修补|扩图|扩展画布|向外延展|补全画面|拓展背景|outpaint|inpaint|edit/i;

const PLANS: Record<ImageAgentAction, ImageAgentPlan> = {
  generate: { action: 'generate', label: '生成图片', requiresSource: false, requiresMask: false },
  edit: { action: 'edit', label: '修图', requiresSource: true, requiresMask: false },
  inpaint: { action: 'inpaint', label: '局部重绘', requiresSource: true, requiresMask: true },
  outpaint: { action: 'outpaint', label: '扩图', requiresSource: true, requiresMask: false },
};

export function resolveImageAgentAction(mode: ImageAgentMode, brief: string): ImageAgentPlan {
  if (mode !== 'auto') return PLANS[mode];
  const text = brief.toLowerCase();
  if (/扩图|扩展画布|向外延展|补全画面|拓展背景|outpaint/.test(text)) return PLANS.outpaint;
  if (/局部|重绘|擦除|抹掉|替换这|修改这|改这块|修补|inpaint|填充选区/.test(text)) return PLANS.inpaint;
  if (/修图|改图|改成|调整图片|修改图片|换成|去掉背景|更换背景|润色|edit/.test(text)) return PLANS.edit;
  return PLANS.generate;
}

export function hasImageActionCue(brief: string): boolean {
  return IMAGE_ACTION_CUES.test(brief);
}

export function actionRequiresSource(action: ImageAgentAction): boolean {
  return PLANS[action].requiresSource;
}

const IMAGE_PROMPT_LIMIT = 4000;

/** Keep follow-up requests within the gateway's prompt limit while retaining the newest instruction. */
export function limitImagePrompt(prompt: string, maxLength = IMAGE_PROMPT_LIMIT): string {
  const value = prompt.trim();
  const limit = Math.max(0, Math.floor(maxLength));
  if (value.length <= limit) return value;
  return value.slice(0, limit);
}

export function continueImagePrompt(previousPrompt: string, followUp: string): string {
  const previous = previousPrompt.trim();
  const next = followUp.trim();
  if (!previous) return limitImagePrompt(next);
  if (!next || previous === next) return limitImagePrompt(previous);
  const marker = '\n\n后续补充（优先）：';
  // Keep the latest user instruction intact whenever it fits by itself. The
  // gateway limit applies to the combined prompt, not just the first turn.
  if (next.length >= IMAGE_PROMPT_LIMIT - marker.length) return limitImagePrompt(next);
  const previousLength = IMAGE_PROMPT_LIMIT - marker.length - next.length;
  return `${previous.slice(0, previousLength)}${marker}${next}`;
}
