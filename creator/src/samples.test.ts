import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSampleAssets, ensureWallSamples, pickRandomSamples, pickWallSamples, randomizeWallSamplePosition, sampleSpecs, updateSampleAssets } from './samples';
import type { StudioState } from './types';

describe('synthetic sample catalog', () => {
  it('includes local, labelled reference and storyboard images', () => {
    const assets = createSampleAssets();
    expect(sampleSpecs.every(item => item.sourceProvider === 'synthetic')).toBe(true);
    expect(new Set(assets.map(asset => asset.id)).size).toBe(assets.length);
    expect(assets.every(asset => asset.tags.includes('合成示例') && existsSync(resolve('public', asset.src.slice(1))))).toBe(true);
  });
  it('selects distinct samples and keeps the focused sample available', () => {
    const random = pickRandomSamples(sampleSpecs, 3, () => 0.1);
    const batch = pickWallSamples(sampleSpecs.slice(1), 3, [], () => 0.9);
    const completed = ensureWallSamples(sampleSpecs, batch, [sampleSpecs[0].id]);
    expect(new Set(random.map(item => item.id)).size).toBe(3);
    expect(completed).toContain(sampleSpecs[0]);
    expect(randomizeWallSamplePosition(completed, sampleSpecs[0].id, 2, () => 0)[0]).toBe(sampleSpecs[0]);
  });
  it('preserves user assets, metadata and task history', () => {
    const sample = createSampleAssets()[0];
    const imported = { ...sample, id: 'user-image', name: '用户自有图片' };
    const state: StudioState = { version: 1, assets: [{ ...sample, favorite: true }, imported],
      projects: [], activeProjectId: '', tasks: [], connection: { enabled: false, gatewayUrl: '' } };
    const restored = updateSampleAssets(state);
    expect(restored.assets[0].favorite).toBe(true);
    expect(restored.assets).toContain(imported);
    expect(restored.tasks).toEqual([]);
  });
});
