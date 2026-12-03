import {
  CreatorApiError,
  type CreatorApi,
  type ImageEditInput,
  type ImageGenerationInput,
  type ImageToVideoInput,
  type VideoAssemblyInput,
  type PromptOptimizationDraft,
  type PromptOptimizationInput,
  type PromptFusionInput,
  type PromptFusionResult,
  type ReferenceReverseInput,
  type ReferenceReverseResult,
  type ScreenplayDraft,
  type ScreenplayInput,
  type StoryboardDraft,
  type StoryboardInput,
  type TaskSnapshot,
  type MediaTaskResult,
  type SceneReferenceAnalysisInput,
  type SceneReferenceRecommendation,
} from './creatorApi';

function taskId(operation: string): string {
  return `demo-${operation}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function createSnapshot<TResult>(
  operation: TaskSnapshot['operation'],
  status: TaskSnapshot['status'],
  message: string,
  result?: TResult,
): TaskSnapshot<TResult> {
  const now = new Date().toISOString();
  return {
    taskId: taskId(operation), operation, status,
    progress: status === 'demo' ? 100 : 0,
    source: 'mock', message, result,
    createdAt: now, updatedAt: now,
  };
}

/**
 * Local adapter for wiring UI flows before a gateway exists. Media jobs remain
 * explicitly awaiting a provider; only text workflows return labeled demo data.
 */
export class MockCreatorApi implements CreatorApi {
  private readonly tasks = new Map<string, TaskSnapshot<unknown>>();

  async generateImage(_input: ImageGenerationInput): Promise<TaskSnapshot<MediaTaskResult>> {
    return this.record(createSnapshot<MediaTaskResult>(
      'image-generation', 'awaiting_provider',
      '演示模式：图片生成服务尚未接入，没有创建生成结果。',
    ));
  }

  async editImage(_input: ImageEditInput): Promise<TaskSnapshot<MediaTaskResult>> {
    return this.record(createSnapshot<MediaTaskResult>(
      'image-edit', 'awaiting_provider',
      '演示模式：局部修改服务尚未接入，没有创建修改结果。',
    ));
  }

  async optimizePrompt(input: PromptOptimizationInput): Promise<PromptOptimizationDraft> {
    const terms = input.prompt.split(/[，,、\n]/).map(item => item.trim()).filter(Boolean).slice(0, 12);
    return {
      suggestedPrompt: input.prompt.trim(),
      keywordGroups: [{ category: '已有创作要素', keywords: terms }],
      note: '本地演示整理结果，不代表文本模型生成。',
    };
  }

  async fusePrompt(_input: PromptFusionInput): Promise<PromptFusionResult> {
    throw new CreatorApiError('参考图提示词融合需要连接支持视觉输入的 SRAI 文本模型。', { code: 'VISION_ANALYSIS_UNAVAILABLE' });
  }

  async reverseReference(_input: ReferenceReverseInput): Promise<ReferenceReverseResult> {
    throw new CreatorApiError('外部参考图反推需要连接支持视觉输入的 SRAI 文本模型。', { code: 'VISION_ANALYSIS_UNAVAILABLE' });
  }

  async analyzeSceneReferences(_input: SceneReferenceAnalysisInput): Promise<SceneReferenceRecommendation> {
    throw new CreatorApiError('参考图分析需要连接支持视觉输入的 SRAI 文本模型。', { code: 'VISION_ANALYSIS_UNAVAILABLE' });
  }

  async generateScreenplay(input: ScreenplayInput): Promise<TaskSnapshot<ScreenplayDraft>> {
    const duration = Math.max(10, Math.round(input.targetDurationSeconds || 30));
    const result: ScreenplayDraft = {
      title: input.title.trim() || `${input.cultureContext || '文化主题'}文创短片`,
      logline: `围绕${input.cultureContext || '文化主题'}，向${input.audience || '目标观众'}呈现${input.productConcept || '文创产品'}的设计灵感。`,
      scenes: [
        {
          id: 'demo-scene-1', title: '文化引入', location: '文化意象空间',
          durationSeconds: Math.max(5, Math.round(duration * 0.3)),
          action: `以具象细节呈现${input.cultureContext || '文化主题'}的来源与意象。`,
          dialogue: '', narration: input.requiredPoints[0] || '从一处文化细节开始，打开创作灵感。',
        },
        {
          id: 'demo-scene-2', title: '设计转译', location: '文创设计工作台',
          durationSeconds: Math.max(5, Math.round(duration * 0.35)),
          action: `展示${input.productConcept || '文创产品'}如何从文化元素发展为当代设计。`,
          dialogue: '', narration: '保留文化线索，也让设计进入日常。',
        },
        {
          id: 'demo-scene-3', title: '产品呈现', location: '日常使用场景',
          durationSeconds: Math.max(5, duration - Math.round(duration * 0.65)),
          action: '展示产品细节及其使用方式，收束为完整的视觉记忆。',
          dialogue: '', narration: '让文化灵感，在生活中继续发生。',
        },
      ],
      totalDurationSeconds: duration,
      provenance: 'mock-demo',
    };
    return this.record(createSnapshot('screenplay', 'demo', '演示剧本：这是规则样例，不是模型生成结果。', result));
  }

  async generateStoryboard(input: StoryboardInput): Promise<TaskSnapshot<StoryboardDraft>> {
    const references = input.referenceAssetIds ?? [];
    const shots: StoryboardDraft['shots'] = input.screenplay.scenes.map((scene, index) => ({
      id: `demo-shot-${index + 1}`,
      title: scene.title || `镜头 ${index + 1}`,
      durationSeconds: scene.durationSeconds,
      shotSize: index === 0 ? 'wide' : index === 1 ? 'close-up' : 'medium',
      visual: scene.action,
      cameraMovement: index === 0 ? '缓慢推进' : index === 1 ? '细节横移' : '平稳拉远',
      dialogue: scene.dialogue,
      narration: scene.narration,
      referenceAssetIds: references,
    }));
    const result: StoryboardDraft = {
      title: input.screenplay.title,
      aspectRatio: input.aspectRatio,
      shots,
      totalDurationSeconds: shots.reduce((total, shot) => total + shot.durationSeconds, 0),
      provenance: 'mock-demo',
    };
    return this.record(createSnapshot('storyboard', 'demo', '演示分镜：这是由剧本字段映射的可编辑样例，不是模型生成结果。', result));
  }

  async generateVideoFromImages(_input: ImageToVideoInput): Promise<TaskSnapshot<MediaTaskResult>> {
    return this.record(createSnapshot<MediaTaskResult>(
      'image-to-video', 'awaiting_provider',
      '演示模式：图生视频服务尚未接入，没有创建视频结果。',
    ));
  }

  async assembleVideoClips(_input: VideoAssemblyInput): Promise<TaskSnapshot<MediaTaskResult>> {
    return this.record(createSnapshot<MediaTaskResult>(
      'video-assembly', 'awaiting_provider',
      '演示模式不会合成媒体，请连接本机服务后上传实际视频片段。',
    ));
  }

  async getTaskStatus<TResult = unknown>(id: string): Promise<TaskSnapshot<TResult>> {
    const snapshot = this.tasks.get(id);
    if (!snapshot) throw new CreatorApiError(`演示任务不存在：${id}`, { code: 'TASK_NOT_FOUND' });
    return snapshot as TaskSnapshot<TResult>;
  }

  private record<TResult>(snapshot: TaskSnapshot<TResult>): TaskSnapshot<TResult> {
    this.tasks.set(snapshot.taskId, snapshot as TaskSnapshot<unknown>);
    return snapshot;
  }
}

export function createMockCreatorApi(): CreatorApi {
  return new MockCreatorApi();
}
