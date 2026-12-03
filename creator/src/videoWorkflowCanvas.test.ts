import { describe, expect, it } from 'vitest';
import type { ScreenplayDraft, StoryboardDraft } from './services/creatorApi';
import { DEFAULT_WORKFLOW_VIDEO_MODEL, VIDEO_STORY_NODE, videoCanvasNodeId, videoWorkflowCanvasGraph } from './videoWorkflowCanvas';

const screenplay: ScreenplayDraft = {
  title: '合成静物短片', logline: '合成示例叙事',
  provenance: 'gateway', totalDurationSeconds: 25, scenes: [],
};
const storyboard: StoryboardDraft = {
  title: screenplay.title, provenance: 'gateway', aspectRatio: '16:9', totalDurationSeconds: 25,
  shots: Array.from({ length: 5 }, (_, index) => ({
    id: `shot-${index + 1}`, title: `镜${index + 1}｜测试镜头`, durationSeconds: 5, shotSize: 'wide',
    visual: '画面描述', cameraMovement: '固定机位', dialogue: '', narration: '', referenceAssetIds: [],
  })),
};
const noValue = () => undefined;
const graphInput = {
  title: '创作想法', screenplay, storyboard, running: false,
  imagePrompt: noValue, videoPrompt: noValue, videoModel: DEFAULT_WORKFLOW_VIDEO_MODEL, motion: noValue,
  stillFor: noValue, imageTaskFor: noValue, imageBusyShot: null, imageErrorFor: () => '',
  clipFor: noValue, videoBusyShot: null, clipUrlFor: noValue,
};

describe('视频四步画布', () => {
  it('逐步展示同一条剧本与逐镜媒体链路', () => {
    const story = videoWorkflowCanvasGraph({ ...graphInput, phase: 'screenplay', screenplay: null });
    expect(story.nodes).toMatchObject([{ id: VIDEO_STORY_NODE, title: '创作想法' }]);
    expect(story.nodes[0].prompt).toBe('创作想法');

    const text = videoWorkflowCanvasGraph({ ...graphInput, phase: 'storyboard' });
    const image = videoWorkflowCanvasGraph({ ...graphInput, phase: 'image' });
    const video = videoWorkflowCanvasGraph({ ...graphInput, phase: 'video' });
    expect(text.nodes).toHaveLength(6);
    expect(image.nodes).toHaveLength(11);
    expect(video.nodes).toHaveLength(16);
    expect(image.edges).toEqual(expect.arrayContaining(text.edges));
    expect(video.edges).toEqual(expect.arrayContaining(image.edges));
    expect(video.focusId).toBe(videoCanvasNodeId('shot-1', 'video'));
  });

  it('按输入顺序将本镜参考接到首帧，再从首帧接到独立视频', () => {
    const references = ['主体', '产品'].map((name, index) => ({ id: `ref-${index}`, name, src: `/ref-${index}.jpg` }));
    const scene = { id: 'scene', name: '共享场景', src: '/shared-scene.jpg' };
    const graph = videoWorkflowCanvasGraph({
      ...graphInput, phase: 'video',
      referenceImagesFor: id => id === 'shot-1' ? references : [],
      videoSceneFor: id => id === 'shot-1' ? scene : undefined,
    });
    const imageId = videoCanvasNodeId('shot-1', 'image');
    const videoId = videoCanvasNodeId('shot-1', 'video');
    const frame = graph.nodes.find(node => node.id === imageId)!;
    const video = graph.nodes.find(node => node.id === videoId)!;
    expect(frame.title).toMatch(/^首帧 · /);
    expect(frame.x + frame.w).toBeLessThan(video.x);
    const inputsFor = (id: string) => graph.edges.filter(edge => edge.to === id).map(edge => graph.nodes.find(node => node.id === edge.from)!);
    expect(inputsFor(imageId).filter(node => node.kind === 'image').map(node => node.assetId)).toEqual(references.map(asset => asset.id));
    expect(inputsFor(videoId).map(node => node.id)).toEqual([imageId, `${videoId}:scene`]);
    expect(inputsFor(videoCanvasNodeId('shot-2', 'video')).map(node => node.id)).toEqual([videoCanvasNodeId('shot-2', 'image')]);
  });

});
