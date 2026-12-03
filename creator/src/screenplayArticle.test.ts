import { describe, expect, it } from 'vitest';
import { screenplayParagraphs } from './screenplayArticle';
import type { ScreenplayDraft } from './services/creatorApi';

const draft: ScreenplayDraft = {
  title: '合成短片', logline: '固定剧本', totalDurationSeconds: 9, provenance: 'gateway',
  scenes: [
    { id: 'scene-01', title: '镜1｜闭馆之前', location: '', durationSeconds: 5, action: '  闭馆前十五分钟的展厅。  ', dialogue: '台词不进入长文', narration: '旁白不进入长文' },
    { id: 'scene-02', title: '镜2｜女孩提问', location: '', durationSeconds: 4, action: '女孩把脸贴在玻璃上。', dialogue: '', narration: '' },
    { id: 'scene-03', title: '镜3｜无声溶解', location: '', durationSeconds: 0, action: '   ', dialogue: '', narration: '' },
  ],
};

describe('screenplayParagraphs', () => {
  it('只取故事内容、trim、保序、跳过空段', () => {
    expect(screenplayParagraphs(draft)).toEqual(['闭馆前十五分钟的展厅。', '女孩把脸贴在玻璃上。']);
  });
  it('长文不混入镜号标题、旁白与台词', () => {
    const joined = screenplayParagraphs(draft).join('\n');
    expect(joined).not.toContain('镜1');
    expect(joined).not.toContain('旁白不进入长文');
    expect(joined).not.toContain('台词不进入长文');
  });
});