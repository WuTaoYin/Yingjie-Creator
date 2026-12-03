import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadAdditionalImages, readAdditionalImages } from './relicImages';

afterEach(() => vi.unstubAllGlobals());

describe('Met supplemental relic images', () => {
  it('keeps unique public image URLs from the Met', () => {
    expect(readAdditionalImages([
      'https://images.metmuseum.org/a.jpg',
      'https://images.metmuseum.org/a.jpg',
      'https://example.com/private.jpg',
      null,
    ])).toEqual(['https://images.metmuseum.org/a.jpg']);
  });

  it('shares an in-flight object request between card and gallery', async () => {
    const imageUrl = 'https://images.metmuseum.org/b.jpg';
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ isPublicDomain: true, additionalImages: [imageUrl] }),
    } as Response));
    vi.stubGlobal('fetch', fetchMock);

    const objectID = 900_000_001;
    const [first, second] = await Promise.all([
      loadAdditionalImages(objectID),
      loadAdditionalImages(objectID),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual([imageUrl]);
    expect(second).toEqual(first);
  });
});
