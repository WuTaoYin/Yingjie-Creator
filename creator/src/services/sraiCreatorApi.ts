import { HttpCreatorApi, type CreatorApi, type ImageEditInput, type ImageGenerationInput, type ImageToVideoInput, type VideoAssemblyInput, type PromptOptimizationInput, type PromptFusionInput, type SceneReferenceAnalysisInput, type ScreenplayInput, type StoryboardInput, type TaskSnapshot, type MediaTaskResult, type SceneReferenceRecommendation, type PromptFusionResult, type ReferenceReverseInput, type ReferenceReverseResult } from './creatorApi';
import { MockCreatorApi } from './mockCreatorApi';

/** Sends provider requests through the same-origin backend. */
export class SraiCreatorApi implements CreatorApi {
  private readonly gateway = new HttpCreatorApi({ baseUrl: '' });
  private readonly local = new MockCreatorApi();

  generateImage(input: ImageGenerationInput) { return this.gateway.generateImage(input); }
  editImage(input: ImageEditInput) { return this.gateway.editImage(input); }
  optimizePrompt(input: PromptOptimizationInput) { return this.gateway.optimizePrompt(input); }
  fusePrompt(input: PromptFusionInput): Promise<PromptFusionResult> { return this.gateway.fusePrompt(input); }
  reverseReference(input: ReferenceReverseInput): Promise<ReferenceReverseResult> { return this.gateway.reverseReference(input); }
  analyzeSceneReferences(input: SceneReferenceAnalysisInput): Promise<SceneReferenceRecommendation> { return this.gateway.analyzeSceneReferences(input); }
  generateScreenplay(input: ScreenplayInput) { return this.gateway.generateScreenplay(input); }
  generateStoryboard(input: StoryboardInput) { return this.gateway.generateStoryboard(input); }
  generateVideoFromImages(input: ImageToVideoInput) { return this.gateway.generateVideoFromImages(input); }
  assembleVideoClips(input: VideoAssemblyInput) { return this.gateway.assembleVideoClips(input); }

  getTaskStatus<TResult = unknown>(taskId: string): Promise<TaskSnapshot<TResult>> {
    if (taskId.startsWith('img:') || taskId.startsWith('imglocal:') || taskId.startsWith('imgrequest:') || taskId.startsWith('vid:') || taskId.startsWith('vidlocal:') || taskId.startsWith('viddm:')) {
      return this.gateway.getTaskStatus<TResult>(taskId);
    }
    return this.local.getTaskStatus<TResult>(taskId);
  }
}

export function createSraiCreatorApi(): CreatorApi {
  return new SraiCreatorApi();
}
