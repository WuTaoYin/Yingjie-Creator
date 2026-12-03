import type { Asset, StudioState } from './types';
import catalog from '../public/samples/samples.json';
import { productVideoExample, videoCreationRecords } from './data/productVideoExample';

export const SAMPLE_SCENE_VIDEO_TASK_ID = 'demo-assembly';
export const SAMPLE_SCENE_VIDEO_ASSET_ID = 'demo-assembly-asset';
export const SAMPLE_SHARED_SCENE_ASSET_ID = productVideoExample.sceneAssetId;
export const SAMPLE_TURNAROUND_ASSET_ID = 'demo-prototype-1';

export interface SampleSpec {
  id: string;
  file: string;
  name: string;
  width: number;
  height: number;
  category: string;
  date: string;
  material: string;
  culture: string;
  objectTitle: string;
  objectID: number;
  imageUrl: string;
  objectUrl: string;
  description?: string;
  sourceProvider?: 'met' | 'wikimedia' | 'synthetic';
  credit?: string;
  license?: string;
  extraImages?: string[];
  featured?: boolean;
}

export const sampleSpecs = catalog as SampleSpec[];

export function getSampleAttributionText(sample: Pick<SampleSpec, 'sourceProvider' | 'credit' | 'license'>): string {
  if (sample.sourceProvider === 'synthetic') return '本地合成演示素材';

  const provider = sample.sourceProvider === 'met'
    ? 'The Met Open Access'
    : sample.sourceProvider === 'wikimedia'
      ? 'Wikimedia Commons'
      : '';
  const source = sample.credit?.trim() || provider;
  if (!source) return sample.license ? `许可信息：${sample.license}` : '来源信息未提供';
  return sample.license ? `${source} · ${sample.license}` : source;
}

export function getSampleReferenceTags(sample: Pick<SampleSpec, 'sourceProvider' | 'credit' | 'license' | 'category'>): string[] {
  const tags = sample.sourceProvider === 'synthetic' ? ['示例参考', '合成示例'] : ['图片参考'];
  const attribution = sample.sourceProvider === 'synthetic'
    ? ''
    : sample.credit?.trim() || (sample.sourceProvider === 'met'
      ? 'The Met Open Access'
      : sample.sourceProvider === 'wikimedia'
        ? 'Wikimedia Commons'
        : '');

  if (attribution) tags.push(attribution);
  if (sample.license) tags.push(sample.license);
  if (sample.category) tags.push(sample.category);
  return [...new Set(tags)];
}

export function pickRandomSamples(samples: readonly SampleSpec[], count: number, random = Math.random): SampleSpec[] {
  const shuffled = [...samples];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const target = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[target]] = [shuffled[target], shuffled[index]];
  }
  return shuffled.slice(0, Math.max(0, Math.min(count, shuffled.length)));
}

export function pickWallSamples(
  samples: readonly SampleSpec[],
  count: number,
  previousIds: readonly string[] = [],
  random = Math.random,
): SampleSpec[] {
  const limit = Math.max(0, Math.min(count, samples.length));
  if (!limit) return [];

  const shuffled = pickRandomSamples(samples, samples.length, random);
  const categoryPicks = shuffled.filter((sample, index, pool) => pool.findIndex(candidate => candidate.category === sample.category) === index);
  const categoryLimit = categoryPicks.length >= limit ? Math.max(0, limit - 1) : categoryPicks.length;
  const batch = categoryPicks.slice(0, categoryLimit);
  const selectedIds = new Set(batch.map(sample => sample.id));
  batch.push(...shuffled.filter(sample => !selectedIds.has(sample.id)).slice(0, limit - batch.length));

  const signature = (items: readonly SampleSpec[]) => items.map(sample => sample.id).sort().join(',');
  if (samples.length > limit && signature(batch) === [...previousIds].sort().join(',')) {
    const batchIds = new Set(batch.map(sample => sample.id));
    const replacement = shuffled.find(sample => !batchIds.has(sample.id));
    if (replacement) batch[batch.length - 1] = replacement;
  }

  return pickRandomSamples(batch, batch.length, random);
}

export function ensureWallSamples(
  pool: readonly SampleSpec[],
  batch: readonly SampleSpec[],
  requiredIds: readonly string[],
): SampleSpec[] {
  const result = [...batch];
  const required = new Set(requiredIds);
  for (const id of requiredIds) {
    const sample = pool.find(item => item.id === id);
    if (!sample || result.some(item => item.id === id) || !result.length) continue;
    const replaceIndex = result.map(item => !required.has(item.id)).lastIndexOf(true);
    if (replaceIndex >= 0) result[replaceIndex] = sample;
  }
  return result;
}

export function randomizeWallSamplePosition(
  samples: readonly SampleSpec[],
  sampleId: string,
  visibleSlotCount: number,
  random = Math.random,
): SampleSpec[] {
  const result = [...samples];
  const currentIndex = result.findIndex(sample => sample.id === sampleId);
  if (currentIndex < 0) return result;

  const slotCount = Math.max(1, Math.min(result.length, Math.floor(visibleSlotCount)));
  const targetIndex = Math.min(slotCount - 1, Math.floor(random() * slotCount));
  [result[currentIndex], result[targetIndex]] = [result[targetIndex], result[currentIndex]];
  return result;
}

export function createSampleAssets(createdAt = new Date().toISOString()): Asset[] {
  const prototypes = sampleSpecs.map(sample => ({
    id: sample.id, name: sample.name, type: 'image' as const, src: '/samples/' + sample.file,
    width: sample.width, height: sample.height, createdAt, favorite: false,
    tags: ['合成示例', sample.category],
  }));
  const images = videoCreationRecords.flatMap(record => [...(record.scene ? [record.scene] : []), ...record.shots]);
  const storyboardAssets = images.flatMap(image => image.file ? [{
    id: image.assetId, name: image.name, type: 'image' as const, src: image.file,
    width: image.width, height: image.height, createdAt, favorite: false, tags: ['合成示例', '分镜'],
  }] : []);
  return [...prototypes, ...storyboardAssets];
}

export function updateSampleAssets(state: StudioState): StudioState {
  const savedById = new Map(state.assets.map(asset => [asset.id, asset]));
  const sampleAssets = createSampleAssets().map(sample => {
    const saved = savedById.get(sample.id);
    return saved ? { ...sample, createdAt: saved.createdAt, favorite: saved.favorite } : sample;
  });
  const samplesById = new Map(sampleAssets.map(sample => [sample.id, sample]));
  return {
    ...state,
    assets: [...sampleAssets, ...state.assets.filter(asset => !samplesById.has(asset.id))],
    projects: state.projects.map(project => ({
      ...project,
      layers: project.layers.map(layer => {
        const sample = layer.assetId ? samplesById.get(layer.assetId) : undefined;
        return sample ? { ...layer, src: sample.src } : layer;
      }),
    })),
  };
}
