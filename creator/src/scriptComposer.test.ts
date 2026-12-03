import { describe, expect, it } from 'vitest';
import { defaultScreenplayForm, toScreenplayInput, validateScreenplayForm } from './scriptComposer';

describe('structured screenplay draft', () => {
  it('requires the fields needed for a useful brief', () => {
    expect(validateScreenplayForm(defaultScreenplayForm)).toContain('故事主题');
    expect(validateScreenplayForm({ ...defaultScreenplayForm, title: '玉器新生' })).toContain('文化来源');
  });

  it('maps form fields into a normalized API input', () => {
    const input = toScreenplayInput({
      ...defaultScreenplayForm,
      title: '玉琮的新旅程', culture: '良渚玉文化', product: '香氛摆件', audience: '年轻设计爱好者',
      platform: 'wechat', duration: 45, style: '博物馆电影感', requiredDetails: '外方内圆\n良渚玉器', avoidDetails: '杜撰年代；错误铭文',
    });
    expect(input).toMatchObject({
      title: '玉琮的新旅程', cultureContext: '良渚玉文化', productConcept: '香氛摆件',
      audience: '年轻设计爱好者', platform: 'wechat', targetDurationSeconds: 45,
      tone: '博物馆电影感', requiredPoints: ['外方内圆', '良渚玉器'], prohibitedContent: ['杜撰年代', '错误铭文'],
    });
  });

  it('supports long workflows up to thirty minutes without truncating the requested duration', () => {
    const form = { ...defaultScreenplayForm, title: '文物长片', culture: '良渚文化', product: '香器', audience: '博物馆观众' };
    for (const duration of [200, 300, 600, 1800]) {
      expect(validateScreenplayForm({ ...form, duration })).toBeNull();
      expect(toScreenplayInput({ ...form, duration }).targetDurationSeconds).toBe(duration);
    }
    expect(validateScreenplayForm({ ...form, duration: 1801 })).toContain('1800');
  });
});
