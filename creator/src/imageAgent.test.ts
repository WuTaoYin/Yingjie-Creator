import { describe, expect, it } from 'vitest';
import { continueImagePrompt, hasImageActionCue, limitImagePrompt, resolveImageAgentAction } from './imageAgent';

describe('image agent action routing', () => {
  it('detects outpainting before generic image edits', () => {
    expect(resolveImageAgentAction('auto', '帮我扩图，把背景向外延展一些')).toMatchObject({ action: 'outpaint', requiresSource: true });
  });

  it('detects local repainting and requires an explicit source and mask', () => {
    expect(resolveImageAgentAction('auto', '把左上角局部重绘成一朵莲花')).toMatchObject({ action: 'inpaint', requiresSource: true, requiresMask: true });
  });

  it('detects ordinary reference-image edits', () => {
    expect(resolveImageAgentAction('auto', '帮我把这张图改成青花瓷配色')).toMatchObject({ action: 'edit', requiresSource: true, requiresMask: false });
  });

  it('defaults to generation and honors an explicitly selected action', () => {
    expect(resolveImageAgentAction('auto', '设计一款玉琮香器包装')).toMatchObject({ action: 'generate' });
    expect(resolveImageAgentAction('outpaint', '生成一只小狗')).toMatchObject({ action: 'outpaint' });
  });

  it('keeps an existing operation for follow-up details unless the user names a new one', () => {
    expect(hasImageActionCue('把光线调暖一些')).toBe(false);
    expect(hasImageActionCue('把背景向外扩图')).toBe(true);
  });

  it('preserves the previous prompt and marks newer instructions as higher priority', () => {
    expect(continueImagePrompt('一只白瓷茶盏', '背景改成深绿色')).toBe('一只白瓷茶盏\n\n后续补充（优先）：背景改成深绿色');
    expect(continueImagePrompt('', '生成一只青玉香插')).toBe('生成一只青玉香插');
  });

  it('keeps follow-up prompts within the gateway limit', () => {
    const previous = '前一轮画面设定'.repeat(600);
    const next = '本轮把背景改成暖灰色，并保留主体比例';
    const result = continueImagePrompt(previous, next);
    expect(result.length).toBeLessThanOrEqual(4000);
    expect(result).toContain('后续补充（优先）：');
    expect(result).toContain(next);
  });

  it('preserves a long follow-up instead of truncating the newest instruction', () => {
    const followUp = '本轮补充要求'.repeat(700);
    const result = continueImagePrompt('上一轮提示词', followUp);
    expect(result).toBe(limitImagePrompt(followUp));
    expect(result.length).toBeLessThanOrEqual(4000);
  });
});
