import { describe, expect, it } from 'vitest';
import { screenplayArticleVisible, screenplayStepPrimaryAction } from './screenplayVisibility';

const screenplay = { title: '合成短片', scenes: [{}, {}] };

describe('screenplayArticleVisible', () => {
  it('开局有历史剧本但未生成时不显示', () => {
    expect(screenplayArticleVisible(screenplay, false)).toBe(false);
  });
  it('开局无剧本不显示', () => {
    expect(screenplayArticleVisible(null, false)).toBe(false);
    expect(screenplayArticleVisible(null, true)).toBe(false);
  });
  it('提交生成后显示', () => {
    expect(screenplayArticleVisible(screenplay, true)).toBe(true);
  });
});

describe('screenplayStepPrimaryAction', () => {
  it('未显示剧本时主按钮为生成故事稿（即使存在历史剧本）', () => {
    expect(screenplayStepPrimaryAction(screenplay, false, true)).toBe('generate-screenplay');
    expect(screenplayStepPrimaryAction(null, false, false)).toBe('generate-screenplay');
  });
  it('显示剧本且无分镜时主按钮为生成分镜', () => {
    expect(screenplayStepPrimaryAction(screenplay, true, false)).toBe('generate-storyboard');
  });
  it('显示剧本且已有分镜时主按钮为查看分镜', () => {
    expect(screenplayStepPrimaryAction(screenplay, true, true)).toBe('view-storyboard');
  });
});