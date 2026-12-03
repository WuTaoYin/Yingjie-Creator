import { JM_NODE_SIZE, makeNode, type JmEdge, type JmNode, type JmNodeStatus } from './jimengDemo';
import { screenplayParagraphs } from './screenplayArticle';
import type { MediaTaskResult, ScreenplayDraft, StoryboardDraft, TaskSnapshot } from './services/creatorApi';
import type { Asset } from './types';

export const DEFAULT_WORKFLOW_VIDEO_MODEL = 'seedance2.0-a';
export const VIDEO_STORY_NODE = 'video-story';
export const videoCanvasNodeId = (shotId: string, kind: 'text' | 'image' | 'video') => `${shotId}:${kind}`;

const referenceCard = { w: 262, h: 222 };
const referenceRowHeight = 244;
const shotRowHeight = 460;

interface VideoCanvasGraphInput {
  phase: 'screenplay' | 'storyboard' | 'image' | 'video';
  title: string;
  screenplay: ScreenplayDraft | null;
  storyboard: StoryboardDraft | null;
  running: boolean;
  storyboardRatio?: string;
  imagePrompt: (shotId: string) => string | undefined;
  videoPrompt: (shotId: string) => string | undefined;
  videoModel: string;
  motion: (shotId: string) => string | undefined;
  stillFor: (shotId: string) => (Pick<Asset, 'src' | 'tags'> & Partial<Pick<Asset, 'id'>>) | undefined;
  imageTaskFor: (shotId: string) => { status: string; progress?: number; error?: string } | undefined;
  imageBusyShot: string | null;
  imageErrorFor: (shotId: string) => string;
  clipFor: (shotId: string) => TaskSnapshot<MediaTaskResult> | undefined;
  videoBusyShot: string | null;
  clipUrlFor: (shotId: string) => string | undefined;
  referenceImagesFor?: (shotId: string) => readonly (Pick<Asset, 'id' | 'name'> & Partial<Pick<Asset, 'src'>>)[];
  videoSceneFor?: (shotId: string) => Pick<Asset, 'id' | 'name' | 'src'> | undefined;
}

function mediaState(source: string | undefined, status: string | undefined, busy: boolean, error?: string): JmNodeStatus {
  if (busy || status === 'queued' || status === 'running') return 'running';
  if (status === 'awaiting_api' || status === 'awaiting_provider') return 'awaiting';
  if (error || status === 'failed') return 'failed';
  return source ? 'done' : 'idle';
}

export function videoWorkflowCanvasGraph(input: VideoCanvasGraphInput): { nodes: JmNode[]; edges: JmEdge[]; focusId: string } {
  const { phase, screenplay, storyboard } = input;
  const nodes: JmNode[] = [makeNode('text', 72, 64, {
    id: VIDEO_STORY_NODE,
    title: screenplay?.title || '创作想法',
    prompt: screenplay
      ? [screenplay.logline, ...screenplayParagraphs(screenplay)].filter(Boolean).join('\n\n')
      : input.title,
    status: screenplay ? 'done' : phase === 'screenplay' && input.running ? 'running' : 'idle',
  })];
  const edges: JmEdge[] = [];
  const link = (from: string, to: string) => edges.push({ id: `${from}→${to}`, from, to });
  let focusId = VIDEO_STORY_NODE;
  if (phase === 'screenplay' || !storyboard) return { nodes, edges, focusId };

  const ratio = input.storyboardRatio || storyboard.aspectRatio;
  let nextShotY = 64;
  storyboard.shots.forEach((shot, index) => {
    const isVideoPhase = phase === 'video';
    const references = isVideoPhase ? input.referenceImagesFor?.(shot.id) ?? [] : [];
    const scene = isVideoPhase ? input.videoSceneFor?.(shot.id) : undefined;
    const referenceColumns = references.length > 3 ? 2 : 1;
    const referenceRows = Math.ceil(references.length / referenceColumns);
    const referenceStartY = nextShotY;
    const referenceHeight = Math.max(0, referenceRows - 1) * referenceRowHeight + referenceCard.h;
    const y = nextShotY + Math.max(0, (referenceHeight - JM_NODE_SIZE.image.h) / 2);
    const textY = references.length ? referenceStartY + referenceHeight + 52 : y;
    const sceneY = y + JM_NODE_SIZE.image.h + 43;
    nextShotY = Math.max(y + shotRowHeight, textY + JM_NODE_SIZE.text.h + 80, scene ? sceneY + referenceCard.h + 80 : 0);
    const title = /^镜\d+[｜|]/.test(shot.title) ? shot.title : `${index + 1} · ${shot.title}`;
    const textId = videoCanvasNodeId(shot.id, 'text');
    const imageId = videoCanvasNodeId(shot.id, 'image');
    const videoId = videoCanvasNodeId(shot.id, 'video');
    nodes.push(makeNode('text', 570, textY, { id: textId, title, prompt: shot.visual, status: 'done', duration: shot.durationSeconds }));
    link(VIDEO_STORY_NODE, textId);
    if (index === 0) focusId = textId;
    if (phase === 'storyboard') return;

    const still = input.stillFor(shot.id);
    const imageTask = input.imageTaskFor(shot.id);
    const imageError = input.imageErrorFor(shot.id) || imageTask?.error;
    const imageX = references.length ? 1140 : 1060;
    nodes.push(makeNode('image', imageX, y, {
      id: imageId, title: `${isVideoPhase ? '首帧' : '分镜图'} · ${title}`, assetId: still?.id, src: still?.src, prompt: input.imagePrompt(shot.id) ?? shot.visual,
      ratio, tag: still && isVideoPhase ? '本镜首帧' : undefined,
      status: mediaState(still?.src, imageTask?.status, input.imageBusyShot === shot.id, imageError),
      error: imageError, progress: imageTask?.progress,
    }));
    link(textId, imageId);

    references.forEach((asset, referenceIndex) => {
      const referenceId = `${imageId}:reference:${referenceIndex + 1}`;
      const column = Math.floor(referenceIndex / referenceRows);
      const row = referenceIndex % referenceRows;
      nodes.push(makeNode('image', 540 + column * (referenceCard.w + 32), referenceStartY + row * referenceRowHeight, {
        ...referenceCard,
        id: referenceId, title: `参考 ${referenceIndex + 1} · ${asset.name}`, assetId: asset.id, src: asset.src,
        tag: '图片参考', status: asset.src ? 'done' : 'idle',
      }));
      link(referenceId, imageId);
    });
    if (index === 0) focusId = imageId;
    if (phase !== 'video') return;

    const sceneId = `${videoId}:scene`;
    if (scene) {
      nodes.push(makeNode('image', imageX, sceneY, {
        id: sceneId, title: `视频场景 · ${scene.name}`, assetId: scene.id, src: scene.src,
        tag: '视频参考', status: 'done', w: 280, h: referenceCard.h,
      }));
    }

    const snapshot = input.clipFor(shot.id);
    const clipUrl = input.clipUrlFor(shot.id);
    nodes.push(makeNode('video', imageX + 580, y, {
      id: videoId, title: `视频 · ${title}`, src: clipUrl, prompt: input.videoPrompt(shot.id),
      ratio, model: input.videoModel, duration: shot.durationSeconds, motion: input.motion(shot.id), poster: still?.src,
      status: mediaState(clipUrl, snapshot?.status, input.videoBusyShot === shot.id, snapshot?.error),
      error: snapshot?.error || (snapshot?.status === 'awaiting_provider' ? snapshot.message : undefined),
      progress: snapshot?.progress,
    }));
    link(imageId, videoId);
    if (scene) link(sceneId, videoId);
    if (index === 0) focusId = videoId;
  });
  return { nodes, edges, focusId };
}
