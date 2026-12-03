import type { ScreenplayDraft, ShotSize, StoryboardDraft } from '../services/creatorApi';
import type { ScreenplayForm } from '../scriptComposer';

export type RecordedGenerationStatus = 'planned' | 'submitting' | 'queued' | 'running' | 'succeeded' | 'failed' | 'uncertain';

/** ffprobe metadata describes the saved file, not merely the requested output size. */
export interface RecordedMediaProbe {
  streams?: Array<{ codec_name?: string; width?: number; height?: number }>;
  format?: { duration?: string };
}

export interface RecordedVideoGeneration {
  model: string;
  resolution: string;
  aspectRatio: string;
  generatedSeconds: number;
  priceLabel: string;
  estimate: string;
}

export interface RecordedSampleImage {
  assetId: string;
  name: string;
  file: string | null;
  prompt: string;
  model: string;
  referenceIds: string[];
  width: number;
  height: number;
  status: RecordedGenerationStatus;
  progress: number;
  taskId: string | null;
  createdAt: string;
  updatedAt: string;
  message?: string;
}

export interface RecordedSampleShot extends RecordedSampleImage {
  id: string;
  title: string;
  location?: string;
  narration?: string;
  visual: string;
  cameraMovement: string;
  durationSeconds: number;
  shotSize: ShotSize;
}

export interface RecordedSampleClip {
  shotId: string;
  assetId: string;
  name: string;
  file: string | null;
  prompt: string;
  model: string;
  referenceIds: string[];
  status: RecordedGenerationStatus;
  progress: number;
  taskId: string | null;
  seconds: number;
  trimSeconds: number;
  resolution: string;
  aspectRatio: string;
  createdAt: string;
  updatedAt: string;
  message?: string;
  cover: string | null;
  probe?: RecordedMediaProbe;
}

export interface RecordedSampleAssembly {
  status: RecordedGenerationStatus;
  taskId: string | null;
  file: string | null;
  cover: string | null;
  progress: number;
  message: string;
  model?: string;
  prompt?: string;
  seconds: number;
  createdAt?: string;
  updatedAt?: string;
  probe?: RecordedMediaProbe;
}

export interface VideoSample {
  version: string;
  title: string;
  brief: string;
  form?: ScreenplayForm;
  screenplay?: ScreenplayDraft;
  storyboard?: StoryboardDraft;
  textModel?: string;
  screenplayTaskId?: string;
  storyboardTaskId?: string;
  provenanceNote?: string;
  culture?: string;
  product?: string;
  referenceAssetIds?: string[];
  sceneAssetId: string;
  sharedSceneShotIds?: string[];
  storyLocations?: Record<string, string>;
  narrationByShot?: Record<string, string>;
  scene: RecordedSampleImage | null;
  fusionPoints: string[];
  analysis: null | {
    reason: string;
    confidence: number;
    visualAnalysis: Array<{ point: string; findings: string }>;
    fusedPrompt: string;
  };
  consistencyLocks: string[];
  shots: RecordedSampleShot[];
  clipVideos?: RecordedSampleClip[];
  assembly?: RecordedSampleAssembly;
  /** Current per-shot run; video below remains the historical single-request attempt. */
  videoGeneration?: RecordedVideoGeneration;
  video: {
    model: string;
    seconds: number;
    resolution: string;
    aspectRatio: string;
    status: RecordedGenerationStatus;
    progress: number;
    taskId: string | null;
    file: string | null;
    cover: string | null;
    prompt: string;
    message: string;
    priceLabel: string;
    estimate: string;
    createdAt?: string;
    updatedAt?: string;
  };
  createdAt: string;
  updatedAt: string;
}


const demoDate = '2000-01-01T00:00:00Z';

function videoExample(version: string, title: string, imageIndex: number): VideoSample {
  const brief = '以原创几何收纳器为主体，演示从产品参考、分镜到逐镜生成的流程。';
  const scene: RecordedSampleImage = {
    assetId: 'demo-scene-' + version, name: '原创场景参考', file: '/samples/demo-' + imageIndex + '.png',
    prompt: brief, model: '静态合成示例', referenceIds: ['demo-prototype-1'], width: 960, height: 540,
    status: 'succeeded', progress: 100, taskId: null, createdAt: demoDate, updatedAt: demoDate,
  };
  const shots: RecordedSampleShot[] = ['展示整体', '材质细节', '桌面布置'].map((name, index) => ({
    ...scene, id: 'demo-shot-' + (index + 1), assetId: version + '-' + (index + 1), name, title: name,
    file: '/samples/demo-' + (index + 2) + '.png', durationSeconds: 4, cameraMovement: '缓慢推近',
    visual: '静物产品 · ' + name, shotSize: index === 1 ? 'close-up' : 'medium',
  }));
  return {
    version, title, brief, sceneAssetId: scene.assetId, scene, shots,
    culture: '原创几何创意', product: '桌面收纳器', referenceAssetIds: ['demo-prototype-1'],
    fusionPoints: [], analysis: null, consistencyLocks: ['保持原型比例与颜色'],
    video: {
      model: '', seconds: 12, resolution: '720p', aspectRatio: '16:9',
      status: 'planned', progress: 0, taskId: null, file: null, cover: null, prompt: brief,
      message: '示例分镜可复制为自己的项目后提交。', priceLabel: '由选用的接口决定', estimate: '',
    },
    createdAt: demoDate, updatedAt: demoDate,
  };
}

export const productVideoExample = videoExample('demo-product', '产品镜头示例', 1);
export const multiShotExample = videoExample('demo-scenes', '多镜头编排示例', 2);
export const videoProcessExample = videoExample('demo-composition', '完整短片流程示例', 3);
export const videoCreationRecords = [productVideoExample, multiShotExample, videoProcessExample];

export function recordedVideoTaskId(sample: VideoSample): string | undefined {
  const id = sample.video.taskId;
  return id ? id.startsWith('vid:') ? id : `vid:${id}` : undefined;
}

export function sampleVideoStatusLabel(sample: VideoSample): string {
  const assembly = sample.assembly;
  if (assembly) {
    const clips = sample.clipVideos || [];
    if (assembly.status === 'succeeded' && assembly.file) return '逐镜视频已合成';
    if (assembly.status === 'failed') return '逐镜合成失败';
    if (assembly.status === 'running' || assembly.status === 'queued' || assembly.status === 'submitting') return `视频合成中 · ${Math.round(assembly.progress)}%`;
    const ready = clips.filter(clip => clip.status === 'succeeded' && clip.file).length;
    const running = clips.find(clip => clip.status === 'running' || clip.status === 'queued');
    if (running) return `${ready}/${sample.shots.length} 段完成 · ${running.name} ${Math.round(running.progress)}%`;
    if (clips.some(clip => clip.status === 'failed')) return `${ready}/${sample.shots.length} 段完成 · 有镜头生成失败`;
    return `${ready}/${sample.shots.length} 段完成 · 等待逐镜生成`;
  }
  switch (sample.video.status) {
    case 'succeeded': return sample.video.file ? '此前合片尝试已完成' : '视频结果待保存';
    case 'failed': return '视频生成失败';
    case 'queued': return `视频排队中 · ${Math.round(sample.video.progress)}%`;
    case 'running': return `视频生成中 · ${Math.round(sample.video.progress)}%`;
    case 'submitting': return '视频正在提交';
    case 'uncertain': return '视频提交状态待确认';
    default: return '准备生成视频';
  }
}
