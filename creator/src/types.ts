export interface Asset {
  id: string; name: string; type: 'image' | 'video'; src: string; thumbnail?: string;
  width: number; height: number; createdAt: string; favorite: boolean; tags: string[];
}
export interface CanvasLayer {
  id: string; assetId?: string; type: 'image' | 'video' | 'text'; name: string;
  src?: string; text?: string; x: number; y: number; width: number; height: number;
  rotation: number; opacity: number; locked: boolean; visible: boolean;
}
export interface CanvasProject {
  id: string; name: string; layers: CanvasLayer[];
  viewport: { x: number; y: number; zoom: number }; updatedAt: string;
}
export interface EditIntent {
  mode: 'edit' | 'inpaint' | 'outpaint'; sourceAssetId: string; source: string; mask?: string;
  prompt: string; outputWidth: number; outputHeight: number;
  placement?: { x: number; y: number; width: number; height: number };
}
export type CulturalProductStage = 'ideation' | 'turnaround' | 'lineart' | 'detail';
export interface CulturalProductDraft {
  id: string;
  relicId: string;
  relicSelected?: boolean;
  product: string;
  style: string;
  direction: string;
  selectedId?: string;
  feedback?: string;
  reviewNotes?: string;
  shopNotes?: string;
  refinedId?: string;
  refinedFromId?: string;
  approvedLineArtId?: string;
  fromCrochetHistory?: boolean;
  crochetHistoryId?: 'live';
  prompts?: Partial<Record<CulturalProductStage, string>>;
}
export interface GenerationRequest {
  id: string; mode: 'image' | 'video' | 'inpaint' | 'outpaint'; prompt: string;
  /** Allows a lost HTTP response to be recovered without another generation POST. */
  requestId?: string;
  model: string; ratio: string; duration: number; quality: string; count: number;
  referenceIds: string[]; createdAt: string; edit?: EditIntent; workflowShotId?: string;
  imageDesign?: { prototypeId: string; product: string; style: string; direction: string };
  sampleLineArtFor?: string;
  culturalProduct?: { projectId: string; stage: CulturalProductStage; feedback?: string; lineArtId?: string; turnaroundId?: string; draft?: CulturalProductDraft; lineartPass?: 'threeview' | 'lineart' };
  researchBinding?: ResearchBinding;
  /** Retains the editable shot and trim plan when restoring an independent video task. */
  workflowClip?: {
    order: number; title: string; visual: string; motion: string;
    trimSeconds: number; sourceImageId: string; sceneAssetId?: string;
    workflowId?: string;
  };
  workflowAssembly?: { workflowId: string; shotIds: string[] };
}
export interface ResearchBinding {
  runId: string;
  version: string;
  evidenceIds: string[];
  synthetic: boolean;
}
export interface GenerationTask {
  id: string; request: GenerationRequest;
  status: 'awaiting_api' | 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  progress: number; assetIds: string[]; error?: string; providerTaskId?: string;
  createdAt: string; updatedAt: string;
  isSample?: boolean;
}
export interface ConnectionSettings {
  gatewayUrl: string; enabled: boolean;
}
export type AgentSkillId =
  | 'storyboard' | 'long-take' | 'style-master' | 'narrative' | 'micro-expression'
  | 'short-drama' | 'motion-design' | 'script-ideas' | 'smart-edit' | 'video-reshoot'
  | 'prompt-reverse' | 'director-3d' | 'multi-angle' | 'motion-capture' | 'lighting' | 'panorama' | 'marketing-agent';
export interface StudioState {
  version: 1; assets: Asset[]; projects: CanvasProject[]; tasks: GenerationTask[];
  activeProjectId: string; connection: ConnectionSettings;
  culturalProduct?: CulturalProductDraft;
  historicalImageDraft?: CulturalProductDraft;
  viewingHistoricalImageDraft?: boolean;
  historicalImageReferences?: string[];
  restoredImageTaskId?: string;
  restoredImageModel?: string;
  imageReferences?: string[];
}
export const uid = (prefix = 'id') => `${prefix}-${crypto.randomUUID()}`;
