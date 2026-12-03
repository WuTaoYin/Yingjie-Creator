import { describe, expect, it } from 'vitest';
import { culturalProductTasks, defaultCulturalProduct, productFromDirection, validCulturalProductTask } from './culturalProductWorkflow';
import type { CulturalProductDraft, GenerationRequest, GenerationTask } from './types';

const draft: CulturalProductDraft = {
  id: 'draft', relicId: 'relic', direction: '做一个毛玩偶', product: 'yarn-keychain', style: 'guochao',
  selectedId: 'chosen', feedback: '保留三个花纹', approvedLineArtId: 'approved',
};

function task(id: string, stage: NonNullable<GenerationRequest['culturalProduct']>['stage'], source: string, link: Partial<NonNullable<GenerationRequest['culturalProduct']>> = {}): GenerationTask {
  return {
    id, status: 'succeeded', progress: 100, assetIds: [id], createdAt: '', updatedAt: '',
    request: { id, mode: 'image', prompt: '设计', model: 'test', ratio: '1:1', duration: 0, quality: '标准', count: 1,
      referenceIds: [source], createdAt: '', culturalProduct: { projectId: draft.id, stage, ...link } },
  };
}

describe('cultural product workflow', () => {
  it('starts a blank draft without a relic so the workflow shows the select state', () => {
    const blank = defaultCulturalProduct();
    expect(blank.relicId).toBe('');
    expect(blank.relicSelected).toBe(false);
    expect(blank.direction).toBe('');
  });

  it('recognizes the live demo phrase and other explicit product types', () => {
    expect(productFromDirection('做一个毛玩偶')).toBe('yarn-keychain');
    expect(productFromDirection('做一个陶瓷摆件')).toBe('ceramic-ornament');
    expect(productFromDirection('做个好看一点的')).toBeUndefined();
  });

  it('excludes saved samples and candidates from a different project', () => {
    const tasks = [task('current', 'ideation', 'relic'), { ...task('sample', 'ideation', 'relic'), isSample: true }, task('other', 'ideation', 'relic', { projectId: 'other' })];
    expect(culturalProductTasks(tasks, draft, 'ideation').map(item => item.id)).toEqual(['current']);
  });

  it('requires the current selected design and manufacturer feedback for line art', () => {
    const tasks = [task('previous-design', 'lineart', 'other', { feedback: draft.feedback }),
      task('previous-feedback', 'lineart', 'chosen'), task('current', 'lineart', 'chosen', { feedback: draft.feedback })];
    expect(culturalProductTasks(tasks, draft, 'lineart').map(item => item.id)).toEqual(['current']);
  });

  it('only resumes detail assets made from the current approved line art', () => {
    const tasks = [task('old', 'detail', 'chosen', { lineArtId: 'old' }), task('current', 'detail', 'chosen', { lineArtId: 'approved' })];
    expect(culturalProductTasks(tasks, draft, 'detail').map(item => item.id)).toEqual(['current']);
    expect(culturalProductTasks(tasks, { ...draft, approvedLineArtId: undefined }, 'detail')).toEqual([]);
  });

  it('keeps legacy color turnaround results separate from line art based on a newer color result', () => {
    const tasks = [task('current-color', 'turnaround', 'chosen'),
      task('legacy-color', 'lineart', 'chosen', { lineartPass: 'threeview' }),
      task('current-line', 'lineart', 'chosen', { feedback: draft.feedback, turnaroundId: 'current-color' }),
      task('old-line', 'lineart', 'chosen', { feedback: draft.feedback, turnaroundId: 'legacy-color' })];
    expect(culturalProductTasks(tasks, draft, 'turnaround').map(item => item.id)).toEqual(['current-color', 'legacy-color']);
    expect(culturalProductTasks(tasks, draft, 'lineart', ['current-color']).map(item => item.id)).toEqual(['current-line']);
    expect(culturalProductTasks(tasks, draft, 'lineart', ['current-color', 'legacy-color']).map(item => item.id)).toEqual(['current-line', 'old-line']);
    expect(tasks.every(item => validCulturalProductTask(item.request.culturalProduct))).toBe(true);
  });
});
