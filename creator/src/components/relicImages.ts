interface MetObjectRecord {
  isPublicDomain?: boolean;
  additionalImages?: unknown;
}

const additionalImageCache = new Map<number, string[]>();
const pendingRequests = new Map<number, Promise<string[]>>();

export function readAdditionalImages(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((url): url is string =>
    typeof url === 'string' && url.startsWith('https://images.metmuseum.org/'))
  )];
}

export function getCachedAdditionalImages(objectID: number): string[] | undefined {
  return additionalImageCache.get(objectID);
}

export function loadAdditionalImages(objectID: number): Promise<string[]> {
  const cached = additionalImageCache.get(objectID);
  if (cached !== undefined) return Promise.resolve(cached);

  const pending = pendingRequests.get(objectID);
  if (pending) return pending;

  const request = (async () => {
    const response = await fetch(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${objectID}`);
    if (!response.ok) throw new Error('馆藏图像暂不可用');
    const record = await response.json() as MetObjectRecord;
    if (record.isPublicDomain !== true) throw new Error('该馆藏没有公开的补充图像');
    const images = readAdditionalImages(record.additionalImages);
    additionalImageCache.set(objectID, images);
    return images;
  })();

  pendingRequests.set(objectID, request);
  return request.finally(() => pendingRequests.delete(objectID));
}
