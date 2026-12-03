import type { Asset, StudioState } from './types';
import { readPortableVideoDrafts, type PortableVideoDrafts } from './portableVideoDrafts';
import { readPortableWorkspaceSettings, type PortableWorkspaceSettings } from './portableWorkspaceSettings';
import { readPortableCanvasLayouts, type PortableCanvasLayouts } from './portableCanvasLayouts';

export { restorePortableVideoDrafts } from './portableVideoDrafts';
export { readStoredAgentSkill, restorePortableWorkspaceSettings } from './portableWorkspaceSettings';

export type PortableStudioState = StudioState & {
  videoWorkflowDrafts?: PortableVideoDrafts;
  workspaceSettings?: PortableWorkspaceSettings;
  canvasLayouts?: PortableCanvasLayouts;
};

const DATABASE = 'yingjie-studio';
const VERSION = 1;
const STATE_KEY = 'studio';
const objectUrls = new Map<string, string>();
const urlAssets = new Map<string, string>();
let databasePromise: Promise<IDBDatabase> | undefined;

function database(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('state')) db.createObjectStore('state');
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('无法打开本地项目库'));
  });
  return databasePromise;
}

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('本地数据读写失败'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('本地数据写入失败'));
    transaction.onabort = () => reject(transaction.error ?? new Error('本地数据写入已取消'));
  });
}

export async function storeAssetFile(id: string, file: Blob): Promise<string> {
  const db = await database();
  const transaction = db.transaction('files', 'readwrite');
  transaction.objectStore('files').put(file, id);
  await transactionDone(transaction);
  const previous = objectUrls.get(id);
  if (previous) URL.revokeObjectURL(previous);
  const src = URL.createObjectURL(file);
  objectUrls.set(id, src);
  urlAssets.set(src, id);
  return src;
}

export async function deleteAssetFile(id: string): Promise<void> {
  const db = await database();
  const transaction = db.transaction('files', 'readwrite');
  transaction.objectStore('files').delete(id);
  await transactionDone(transaction);
  const src = objectUrls.get(id);
  if (src) {
    URL.revokeObjectURL(src);
    urlAssets.delete(src);
    objectUrls.delete(id);
  }
}

function portableSource(src: string | undefined): string | undefined {
  if (!src) return src;
  const id = urlAssets.get(src);
  return id ? `idb://${id}` : src;
}

function hydrateSource(src: string | undefined, files: Map<string, string>): string | undefined {
  if (!src?.startsWith('idb://')) return src;
  return files.get(src.slice('idb://'.length)) ?? src;
}

function copyState(state: StudioState, transform: (src: string | undefined) => string | undefined): StudioState {
  return {
    ...state,
    assets: state.assets.map(asset => ({ ...asset, src: transform(asset.src) ?? asset.src, thumbnail: transform(asset.thumbnail) })),
    projects: state.projects.map(project => ({
      ...project,
      layers: project.layers.map(layer => ({ ...layer, src: transform(layer.src) })),
      viewport: { ...project.viewport },
    })),
    tasks: state.tasks.map(task => ({ ...task, request: {
      ...task.request,
      referenceIds: [...task.request.referenceIds],
      researchBinding: task.request.researchBinding ? { ...task.request.researchBinding, evidenceIds: [...task.request.researchBinding.evidenceIds] } : undefined,
      edit: task.request.edit ? { ...task.request.edit, source: transform(task.request.edit.source) ?? task.request.edit.source } : undefined,
    } })),
    connection: { ...state.connection },
  };
}

export async function saveStudioState(state: StudioState): Promise<void> {
  const db = await database();
  const transaction = db.transaction('state', 'readwrite');
  transaction.objectStore('state').put(copyState(state, portableSource), STATE_KEY);
  await transactionDone(transaction);
}

export async function loadStudioState(): Promise<StudioState | null> {
  const db = await database();
  const transaction = db.transaction(['state', 'files'], 'readonly');
  const stored = await requestValue(transaction.objectStore('state').get(STATE_KEY)) as StudioState | undefined;
  if (!stored) return null;
  const fileStore = transaction.objectStore('files');
  const fileUrls = new Map<string, string>();
  const imported = stored.assets.filter(asset => asset.src.startsWith('idb://'));
  const layerSources = stored.projects.flatMap(project => project.layers).map(layer => layer.src).filter((src): src is string => Boolean(src?.startsWith('idb://')));
  const editSources = stored.tasks.map(task => task.request.edit?.source).filter((src): src is string => Boolean(src?.startsWith('idb://')));
  const ids = new Set([
    ...imported.map(asset => asset.src.slice('idb://'.length)),
    ...layerSources.map(src => src.slice('idb://'.length)),
    ...editSources.map(src => src.slice('idb://'.length)),
  ]);
  const reads = [...ids].map(async id => {
    const file = await requestValue(fileStore.get(id)) as Blob | undefined;
    if (file) {
      const src = URL.createObjectURL(file);
      fileUrls.set(id, src);
      objectUrls.set(id, src);
      urlAssets.set(src, id);
    }
  });
  await Promise.all(reads);
  return copyState(stored, src => hydrateSource(src, fileUrls));
}

export async function readStoredFile(id: string): Promise<Blob | undefined> {
  const db = await database();
  return requestValue(db.transaction('files', 'readonly').objectStore('files').get(id)) as Promise<Blob | undefined>;
}

export async function portableState(state: StudioState): Promise<PortableStudioState> {
  const videoWorkflowDrafts = readPortableVideoDrafts();
  const workspaceSettings = readPortableWorkspaceSettings();
  const canvasLayouts = readPortableCanvasLayouts();
  const assets: Asset[] = [];
  for (const asset of state.assets) {
    const id = urlAssets.get(asset.src);
    if (!id) {
      assets.push({ ...asset });
      continue;
    }
    const file = await readStoredFile(id);
    if (file) {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('无法导出本地文件'));
        reader.readAsDataURL(file);
      });
      assets.push({ ...asset, src: data });
    } else assets.push({ ...asset });
  }
  const projects = state.projects.map(project => ({
    ...project,
    layers: project.layers.map(layer => {
      const asset = layer.assetId ? state.assets.find(item => item.id === layer.assetId) : undefined;
      const storedAsset = asset ? assets.find(item => item.id === asset.id) : undefined;
      return { ...layer, src: layer.assetId ? storedAsset?.src ?? layer.src : layer.src };
    }),
  }));
  const portableAssets = new Map(assets.map(asset => [asset.id, asset]));
  const tasks = state.tasks.map(task => {
    const sourceAsset = task.request.edit ? portableAssets.get(task.request.edit.sourceAssetId) : undefined;
    return {
      ...task,
      request: {
        ...task.request,
        referenceIds: [...task.request.referenceIds],
        researchBinding: task.request.researchBinding ? { ...task.request.researchBinding, evidenceIds: [...task.request.researchBinding.evidenceIds] } : undefined,
        edit: task.request.edit ? { ...task.request.edit, source: sourceAsset?.src ?? task.request.edit.source } : undefined,
      },
    };
  });
  return { ...state, assets, projects, tasks, ...(videoWorkflowDrafts ? { videoWorkflowDrafts } : {}), ...(workspaceSettings ? { workspaceSettings } : {}), ...(canvasLayouts ? { canvasLayouts } : {}) };
}
