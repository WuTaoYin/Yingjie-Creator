import type { ScreenplayInput, VideoPlatform } from './services/creatorApi';

export interface ScreenplayForm {
  title: string;
  culture: string;
  product: string;
  audience: string;
  platform: VideoPlatform;
  duration: number;
  style: string;
  requiredDetails: string;
  avoidDetails: string;
}

export const defaultScreenplayForm: ScreenplayForm = {
  title: '',
  culture: '',
  product: '',
  audience: '',
  platform: 'douyin',
  duration: 30,
  style: '文化叙事',
  requiredDetails: '',
  avoidDetails: '',
};

export function validateScreenplayForm(form: ScreenplayForm): string | null {
  if (!form.title.trim()) return '请填写故事主题';
  if (!form.culture.trim()) return '请填写文化来源';
  if (!form.product.trim()) return '请填写文创产品';
  if (!form.audience.trim()) return '请填写目标受众';
  if (!Number.isFinite(form.duration) || form.duration < 10 || form.duration > 1800) return '视频时长需在 10 到 1800 秒之间';
  return null;
}

function parseLines(value: string): string[] {
  return value.split(/[\n,，;；]+/).map(item => item.trim()).filter(Boolean);
}

export function toScreenplayInput(form: ScreenplayForm): ScreenplayInput {
  return {
    title: form.title.trim(),
    cultureContext: form.culture.trim(),
    productConcept: form.product.trim(),
    audience: form.audience.trim(),
    platform: form.platform,
    targetDurationSeconds: Math.round(form.duration),
    tone: form.style.trim(),
    requiredPoints: parseLines(form.requiredDetails),
    prohibitedContent: parseLines(form.avoidDetails),
  };
}

