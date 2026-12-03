/**
 * Provider-neutral contracts for cultural-creative image and video workflows.
 *
 * The UI's GenerationRequest/GenerationTask are local persistence models. This
 * API contract is the transport boundary: callers resolve local asset IDs to
 * Blobs before submitting them, and map returned media URLs into local Assets.
 */

export type TaskStatus = 'awaiting_provider' | 'queued' | 'running' | 'succeeded' | 'failed' | 'demo';
export type ResultSource = 'gateway' | 'mock';

export interface ImageFileInput {
  assetId?: string;
  file: Blob;
  fileName?: string;
}

export interface MediaOutput {
  url: string;
  mediaType: 'image' | 'video';
  fileName?: string;
  width?: number;
  height?: number;
  contentType?: string;
  durationSeconds?: number;
}

export interface TaskSnapshot<TResult = never> {
  taskId: string;
  operation: CreatorOperation;
  status: TaskStatus;
  progress: number;
  source: ResultSource;
  message?: string;
  result?: TResult;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ImageGenerationInput {
  /** Stable local job nonce; retry/recovery must keep this identity. */
  requestId?: string;
  prompt: string;
  negativePrompt?: string;
  referenceImages: ImageFileInput[];
  aspectRatio: string;
  quality: string;
  count: number;
  model?: string;
}

export interface PromptOptimizationInput {
  mode: PromptFusionMode;
  prompt: string;
  context: string;
  references: Array<{ name: string; tags: string[] }>;
  model?: string;
}

export interface PromptKeywordGroup {
  category: string;
  keywords: string[];
}

export interface PromptOptimizationDraft {
  suggestedPrompt: string;
  keywordGroups: PromptKeywordGroup[];
  note: string;
}

export type PromptFusionMode = 'image' | 'video';

export interface ReferenceReverseInput {
  mode: PromptFusionMode;
  context: string;
  reference: { image: ImageFileInput; name: string };
  model?: string;
}

export interface ReferenceReverseResult {
  visualAnalysis: Array<{ point: string; findings: string }>;
  reversePrompt: string;
  note: string;
}

export interface PromptFusionInput {
  mode: PromptFusionMode;
  context: string;
  direction: string;
  fusionPoints: string[];
  references?: Array<{
    image: ImageFileInput;
    name: string;
    tags: string[];
  }>;
  reverseAnalysis?: ReferenceReverseResult;
  wholeScene?: boolean;
  customInstruction?: string;
  model?: string;
}

export interface PromptFusionResult {
  visualAnalysis: Array<{ point: string; findings: string }>;
  fusedPrompt: string;
  note: string;
}

export interface SceneReferenceAnalysisInput {
  shots: Array<Pick<StoryboardShot, 'id' | 'title' | 'durationSeconds' | 'shotSize' | 'visual'>>;
  references: Array<{
    image: ImageFileInput;
    name: string;
    tags: string[];
  }>;
  model?: string;
}

export interface SceneReferenceRecommendation {
  sharedSceneAssetId: string | null;
  sharedSceneShotIndexes: number[];
  reason: string;
  confidence: number;
}

export interface ImageEditInput {
  /** Stable identity reused if the client must reconcile an uncertain submission. */
  requestId?: string;
  operation: 'edit' | 'inpaint' | 'outpaint';
  sourceImage: ImageFileInput;
  /** Transparent/monochrome mask aligned to sourceImage dimensions. */
  mask?: Blob;
  prompt: string;
  outputWidth: number;
  outputHeight: number;
  placement?: { x: number; y: number; width: number; height: number };
  model?: string;
}

export type VideoPlatform = 'douyin' | 'xiaohongshu' | 'bilibili' | 'wechat' | 'other';

export interface ScreenplayInput {
  title: string;
  cultureContext: string;
  productConcept: string;
  audience: string;
  platform: VideoPlatform;
  targetDurationSeconds: number;
  tone: string;
  requiredPoints: string[];
  prohibitedContent: string[];
  model?: string;
}

export interface ScreenplayScene {
  id: string;
  title: string;
  location: string;
  durationSeconds: number;
  action: string;
  dialogue: string;
  narration: string;
}

export interface ScreenplayDraft {
  title: string;
  logline: string;
  scenes: ScreenplayScene[];
  totalDurationSeconds: number;
  provenance: 'gateway' | 'mock-demo';
}

export type ShotSize = 'extreme-wide' | 'wide' | 'medium' | 'close-up' | 'extreme-close-up';

export interface StoryboardShot {
  id: string;
  title: string;
  durationSeconds: number;
  shotSize: ShotSize;
  visual: string;
  cameraMovement: string;
  dialogue: string;
  narration: string;
  referenceAssetIds: string[];
}

export interface StoryboardDraft {
  title: string;
  aspectRatio: string;
  shots: StoryboardShot[];
  totalDurationSeconds: number;
  provenance: 'gateway' | 'mock-demo';
}

export interface StoryboardInput {
  screenplay: ScreenplayDraft;
  cultureContext?: string;
  aspectRatio: string;
  referenceAssetIds?: string[];
  model?: string;
}

export interface ImageVideoShotInput {
  shot: StoryboardShot;
  image: ImageFileInput;
}

export type ImageToVideoInput = {
  aspectRatio: string;
  quality: string;
  model?: string;
} & (
  {
    shots: ImageVideoShotInput[];
    sharedSceneReference?: { image: ImageFileInput; shotIndexes: number[] };
    referenceImages?: never;
  } | {
    shots: [{ shot: StoryboardShot; image?: never }];
    /** Ordered references for one shot, matching its prompt's reference numbering. */
    referenceImages: ImageFileInput[];
    sharedSceneReference?: never;
  }
);

export interface VideoAssemblyInput {
  /** Upload actual clip bytes; the gateway never fetches remote URLs or reads supplied file paths. */
  clips: Array<{ file: Blob; fileName?: string; trimSeconds: number }>;
  aspectRatio: string;
  name?: string;
  transition?: 'cut' | 'fade';
  voiceAudio?: File;
  musicAudio?: File;
  voiceVolume?: number;
  musicVolume?: number;
}

export type CreatorOperation = 'image-generation' | 'image-edit' | 'prompt-optimization' | 'screenplay' | 'storyboard' | 'image-to-video' | 'video-assembly';
export type MediaTaskResult = { media: MediaOutput[] };

export interface CreatorApi {
  generateImage(input: ImageGenerationInput): Promise<TaskSnapshot<MediaTaskResult>>;
  editImage(input: ImageEditInput): Promise<TaskSnapshot<MediaTaskResult>>;
  optimizePrompt(input: PromptOptimizationInput): Promise<PromptOptimizationDraft>;
  fusePrompt(input: PromptFusionInput): Promise<PromptFusionResult>;
  reverseReference(input: ReferenceReverseInput): Promise<ReferenceReverseResult>;
  analyzeSceneReferences(input: SceneReferenceAnalysisInput): Promise<SceneReferenceRecommendation>;
  generateScreenplay(input: ScreenplayInput): Promise<TaskSnapshot<ScreenplayDraft>>;
  generateStoryboard(input: StoryboardInput): Promise<TaskSnapshot<StoryboardDraft>>;
  generateVideoFromImages(input: ImageToVideoInput): Promise<TaskSnapshot<MediaTaskResult>>;
  assembleVideoClips(input: VideoAssemblyInput): Promise<TaskSnapshot<MediaTaskResult>>;
  getTaskStatus<TResult = unknown>(taskId: string): Promise<TaskSnapshot<TResult>>;
}

export interface CreatorApiErrorBody {
  code?: string;
  message?: string;
  detail?: string;
}

export class CreatorApiError extends Error {
  readonly status?: number;
  readonly code?: string;

  constructor(message: string, options: { status?: number; code?: string } = {}) {
    super(message);
    this.name = 'CreatorApiError';
    this.status = options.status;
    this.code = options.code;
  }
}

export interface HttpCreatorApiOptions {
  /** Point this at your own backend gateway; do not point the browser at a model vendor with a secret key. */
  baseUrl: string;
  credentials?: RequestCredentials;
  fetcher?: typeof fetch;
  routes?: Partial<Record<CreatorOperation, string>> & { taskStatus?: (taskId: string) => string };
}

const DEFAULT_ROUTES: Record<CreatorOperation, string> = {
  'image-generation': '/api/creator/images',
  'image-edit': '/api/creator/image-edits',
  'prompt-optimization': '/api/creator/prompt-optimizations',
  screenplay: '/api/creator/screenplays',
  storyboard: '/api/creator/storyboards',
  'image-to-video': '/api/creator/image-to-video',
  'video-assembly': '/api/creator/videos/assemble',
};

function requireOk<T>(response: Response, payload: unknown): T {
  if (response.ok) return payload as T;
  const body = payload && typeof payload === 'object' ? payload as CreatorApiErrorBody : {};
  const code = body.code || (response.headers.get('X-Creator-Submission-State') === 'rejected' ? 'provider_rejected' : undefined);
  throw new CreatorApiError(body.message || body.detail || `生成服务请求失败（HTTP ${response.status}）`, { status: response.status, code });
}

function fileNameOf(input: ImageFileInput, fallback: string): string {
  return input.fileName || `${input.assetId || fallback}.bin`;
}

function appendImage(form: FormData, key: string, input: ImageFileInput, fallback: string) {
  form.append(key, input.file, fileNameOf(input, fallback));
  if (input.assetId) form.append(`${key}AssetId`, input.assetId);
}

/** HTTP implementation for a first-party backend gateway. No model credentials belong in this browser client. */
export class HttpCreatorApi implements CreatorApi {
  private readonly baseUrl: string;
  private readonly credentials: RequestCredentials;
  private readonly fetcher: typeof fetch;
  private readonly routes: Record<CreatorOperation, string>;
  private readonly taskStatusRoute: (taskId: string) => string;

  constructor(options: HttpCreatorApiOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.credentials = options.credentials ?? 'include';
    this.fetcher = (options.fetcher ?? globalThis.fetch).bind(globalThis);
    this.routes = { ...DEFAULT_ROUTES, ...options.routes };
    this.taskStatusRoute = options.routes?.taskStatus ?? (taskId => `/api/creator/tasks/${encodeURIComponent(taskId)}`);
  }

  generateImage(input: ImageGenerationInput) {
    const form = new FormData();
    if (input.requestId) form.append('requestId', input.requestId);
    form.append('prompt', input.prompt);
    form.append('negativePrompt', input.negativePrompt ?? '');
    form.append('aspectRatio', input.aspectRatio);
    form.append('quality', input.quality);
    form.append('count', String(input.count));
    if (input.model) form.append('model', input.model);
    input.referenceImages.forEach((image, index) => appendImage(form, 'referenceImages', image, `reference-${index + 1}`));
    return this.postForm<MediaTaskResult>('image-generation', form);
  }

  optimizePrompt(input: PromptOptimizationInput) {
    return this.postJsonValue<PromptOptimizationDraft>(this.routes['prompt-optimization'], input);
  }

  analyzeSceneReferences(input: SceneReferenceAnalysisInput) {
    const form = new FormData();
    form.append('shots', JSON.stringify(input.shots));
    form.append('candidateMetadata', JSON.stringify(input.references.map(({ image, name, tags }) => ({ assetId: image.assetId, name, tags }))));
    if (input.model) form.append('model', input.model);
    input.references.forEach(({ image }, index) => appendImage(form, `candidateImages[${index}]`, image, `candidate-${index + 1}`));
    return this.postFormValue<SceneReferenceRecommendation>('/api/creator/reference-recommendations', form);
  }

  fusePrompt(input: PromptFusionInput) {
    const form = new FormData();
    form.append('mode', input.mode);
    form.append('context', input.context);
    form.append('direction', input.direction);
    form.append('fusionPoints', JSON.stringify(input.fusionPoints));
    form.append('candidateMetadata', JSON.stringify((input.references || []).map(({ image, name, tags }) => ({ assetId: image.assetId, name, tags }))));
    if (input.reverseAnalysis) form.append('reverseAnalysis', JSON.stringify(input.reverseAnalysis));
    form.append('wholeScene', String(Boolean(input.wholeScene)));
    form.append('customInstruction', input.customInstruction || '');
    if (input.model) form.append('model', input.model);
    (input.references || []).forEach(({ image }, index) => appendImage(form, `candidateImages[${index}]`, image, `candidate-${index + 1}`));
    return this.postFormValue<PromptFusionResult>('/api/creator/prompt-fusions', form);
  }

  reverseReference(input: ReferenceReverseInput) {
    const form = new FormData();
    form.append('mode', input.mode);
    form.append('context', input.context);
    form.append('referenceName', input.reference.name);
    if (input.model) form.append('model', input.model);
    appendImage(form, 'referenceImage', input.reference.image, 'external-reference');
    return this.postFormValue<ReferenceReverseResult>('/api/creator/reference-reversals', form);
  }

  editImage(input: ImageEditInput) {
    const form = new FormData();
    if (input.requestId) form.append('requestId', input.requestId);
    form.append('operation', input.operation);
    form.append('prompt', input.prompt);
    form.append('outputWidth', String(input.outputWidth));
    form.append('outputHeight', String(input.outputHeight));
    form.append('placement', JSON.stringify(input.placement ?? null));
    if (input.model) form.append('model', input.model);
    appendImage(form, 'sourceImage', input.sourceImage, 'source-image');
    if (input.mask) form.append('mask', input.mask, 'mask.png');
    return this.postForm<MediaTaskResult>('image-edit', form);
  }

  generateScreenplay(input: ScreenplayInput) { return this.postJson<ScreenplayDraft>('screenplay', input); }
  generateStoryboard(input: StoryboardInput) { return this.postJson<StoryboardDraft>('storyboard', input); }

  generateVideoFromImages(input: ImageToVideoInput) {
    const form = new FormData();
    form.append('aspectRatio', input.aspectRatio);
    form.append('quality', input.quality);
    if (input.model) form.append('model', input.model);
    form.append('shots', JSON.stringify(input.shots.map(({ shot }) => shot)));
    input.shots.forEach(({ image }, index) => {
      if (image) appendImage(form, `shotImages[${index}]`, image, `shot-${index + 1}`);
    });
    input.referenceImages?.forEach((image, index) => appendImage(form, `referenceImages[${index}]`, image, `reference-${index + 1}`));
    if (input.sharedSceneReference) {
      form.append('sharedSceneShotIndexes', JSON.stringify(input.sharedSceneReference.shotIndexes));
      appendImage(form, 'sharedSceneImage', input.sharedSceneReference.image, 'shared-scene');
    }
    return this.postForm<MediaTaskResult>('image-to-video', form);
  }

  assembleVideoClips(input: VideoAssemblyInput) {
    const form = new FormData();
    form.append('aspectRatio', input.aspectRatio);
    form.append('trimSeconds', JSON.stringify(input.clips.map(clip => clip.trimSeconds)));
    if (input.name) form.append('name', input.name);
    if (input.transition) form.append('transition', input.transition);
    if (input.voiceAudio) form.append('voiceAudio', input.voiceAudio);
    if (input.musicAudio) form.append('musicAudio', input.musicAudio);
    if (input.voiceVolume !== undefined) form.append('voiceVolume', String(input.voiceVolume));
    if (input.musicVolume !== undefined) form.append('musicVolume', String(input.musicVolume));
    input.clips.forEach((clip, index) => form.append('clips', clip.file, clip.fileName || `shot-${index + 1}.mp4`));
    return this.postForm<MediaTaskResult>('video-assembly', form);
  }

  async getTaskStatus<TResult = unknown>(taskId: string): Promise<TaskSnapshot<TResult>> {
    // A lost HTTP 202 receipt has a stable request identity but no known server
    // task ID. Resolve it without POSTing again or guessing the backend nonce.
    let route: string;
    if (taskId.startsWith('imgrequest:')) {
      const requestId = taskId.slice('imgrequest:'.length);
      if (!/^[a-f0-9]{32}$/.test(requestId)) throw new CreatorApiError('图片请求编号无效', { status: 400 });
      route = `/api/creator/image-requests/${encodeURIComponent(requestId)}`;
    } else {
      route = this.taskStatusRoute(taskId);
    }
    const response = await this.fetcher(`${this.baseUrl}${route}`, { credentials: this.credentials });
    const payload = await this.readPayload(response);
    return requireOk<TaskSnapshot<TResult>>(response, payload);
  }

  private async postJson<TResult>(operation: CreatorOperation, body: unknown): Promise<TaskSnapshot<TResult>> {
    const response = await this.fetcher(`${this.baseUrl}${this.routes[operation]}`, {
      method: 'POST', credentials: this.credentials,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await this.readPayload(response);
    return requireOk<TaskSnapshot<TResult>>(response, payload);
  }

  private async postJsonValue<TResult>(route: string, body: unknown): Promise<TResult> {
    const response = await this.fetcher(`${this.baseUrl}${route}`, {
      method: 'POST', credentials: this.credentials,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await this.readPayload(response);
    return requireOk<TResult>(response, payload);
  }

  private async postForm<TResult>(operation: CreatorOperation, body: FormData): Promise<TaskSnapshot<TResult>> {
    const response = await this.fetcher(`${this.baseUrl}${this.routes[operation]}`, {
      method: 'POST', credentials: this.credentials,
      headers: { Accept: 'application/json' }, body,
    });
    const payload = await this.readPayload(response);
    return requireOk<TaskSnapshot<TResult>>(response, payload);
  }

  private async postFormValue<TResult>(route: string, body: FormData): Promise<TResult> {
    const response = await this.fetcher(`${this.baseUrl}${route}`, {
      method: 'POST', credentials: this.credentials,
      headers: { Accept: 'application/json' }, body,
    });
    const payload = await this.readPayload(response);
    return requireOk<TResult>(response, payload);
  }

  private async readPayload(response: Response): Promise<unknown> {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) return response.json();
    const text = await response.text();
    return text ? { message: text } : {};
  }
}

export function createHttpCreatorApi(options: HttpCreatorApiOptions): CreatorApi {
  return new HttpCreatorApi(options);
}
