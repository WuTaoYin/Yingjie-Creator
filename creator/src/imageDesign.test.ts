import { describe, expect, it } from 'vitest';
import { buildImageDesignPrompt, imageStyleOptions, productDesignOptions } from './imageDesign';

describe('image design prompt', () => {
  it('combines artifact, product and visual style with optional editable direction', () => {
    const prompt = buildImageDesignPrompt('项圈纹样改成回纹，保持陶狗站姿', {
      artifactName: '汉代绿釉立姿陶狗',
      artifactDescription: '东汉时期绿釉陶狗，昂首站立，颈部有装饰纹带',
      artifactMaterial: '陶胎、绿釉',
      product: productDesignOptions.find(option => option.value === 'designer-toy')!,
      style: imageStyleOptions[0],
    });

    expect(prompt).toContain('汉代绿釉立姿陶狗');
    expect(prompt).toContain('桌面潮玩公仔');
    expect(prompt).toContain('新中式潮玩设计');
    expect(prompt).toContain('项圈纹样改成回纹');
    expect(prompt).toContain('不添加说明文字或水印');
  });

  it('supports an empty free-text addition without leaving the fixed design brief empty', () => {
    const prompt = buildImageDesignPrompt('  ', {
      artifactName: '汉代绿釉立姿陶狗',
      artifactDescription: '东汉时期绿釉陶狗',
      artifactMaterial: '陶胎、绿釉',
      product: productDesignOptions.find(option => option.value === 'plush-keychain')!,
      style: imageStyleOptions[2],
    });

    expect(prompt).toContain('毛绒挂件');
    expect(prompt).not.toContain('补充要求：');
  });
});
