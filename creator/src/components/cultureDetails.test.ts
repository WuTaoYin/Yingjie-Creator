import { describe, expect, it } from 'vitest';
import type { SampleSpec } from '../samples';
import { getCultureProfile, getCultureTags } from './cultureDetails';

function sample(category: string): SampleSpec {
  return {
    id: 'sample-test', file: 'test.jpg', name: '测试馆藏', width: 600, height: 400,
    category, date: '年代未详', material: '玉（软玉）', culture: '中国',
    objectTitle: 'Test object', objectID: 1, imageUrl: '', objectUrl: '',
  };
}

describe('culture detail profiles', () => {
  it('maps known categories to design context and product concepts', () => {
    const profile = getCultureProfile(sample('玉器'));
    expect(profile.overview).toContain('玉器');
    expect(profile.designElements).toContain('对称结构');
    expect(profile.productIdeas).toHaveLength(3);
    expect(getCultureTags(sample('玉器'))).toContain('中国');
  });

  it('provides a clearly generic profile for unknown categories', () => {
    const profile = getCultureProfile(sample('其他类别'));
    expect(profile.overview).toContain('设计线索');
    expect(profile.productIdeas.length).toBeGreaterThan(0);
  });
});
