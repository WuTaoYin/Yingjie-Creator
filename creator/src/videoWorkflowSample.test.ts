import { describe, expect, it } from 'vitest';
import { createSampleWorkflowData, currentSampleVideoGeneration, forkSampleVideoDraft, productVideoSample, SAMPLE_TURNAROUND_ASSET_ID } from './videoWorkflowSample';
import { multiShotExample, productVideoExample, sampleVideoStatusLabel, type VideoSample } from './data/productVideoExample';

function fixture(): VideoSample {
  const createdAt = '2026-11-17T01:00:00Z';
  const sceneAssetId = 'scene-reference';
  const shots: VideoSample['shots'] = [3, 3, 4].map((durationSeconds, index) => ({
    id: `shot-${index}`, assetId: `image-${index}`, name: `分镜 ${index}`, title: `镜头 ${index}`,
    file: `/samples/new-shot-${index}.png`, prompt: `完整生图稿 ${index}`, visual: `同一木案的景别 ${index}`,
    model: 'image-model', cameraMovement: '同一机位缓慢推进', durationSeconds, shotSize: 'medium',
    referenceIds: [SAMPLE_TURNAROUND_ASSET_ID, sceneAssetId], width: 864, height: 1536,
    status: 'succeeded', progress: 100, taskId: null, createdAt, updatedAt: createdAt,
  }));
  return {
    ...productVideoExample,
    sceneAssetId,
    scene: {
      assetId: sceneAssetId, name: '木案场景', file: '/samples/new-scene.png', prompt: '同一木案与左上柔光', model: 'image-model',
      referenceIds: [SAMPLE_TURNAROUND_ASSET_ID], width: 864, height: 1536,
      status: 'succeeded', progress: 100, taskId: null, createdAt, updatedAt: createdAt,
    },
    shots,
    clipVideos: shots.map(shot => ({
      shotId: shot.id, assetId: `clip-${shot.id}`, name: `${shot.title}视频`, file: null,
      prompt: `只生成${shot.title}，保留同一木案和主体`, model: 'seedance2.0-a',
      referenceIds: [shot.assetId, sceneAssetId], status: 'planned', progress: 0, taskId: null,
      seconds: 4, trimSeconds: shot.durationSeconds, resolution: '480p', aspectRatio: '9:16',
      createdAt, updatedAt: createdAt, cover: null,
    })),
    assembly: { status: 'planned', taskId: null, file: null, cover: null, progress: 0, message: '等待逐镜生成后合成', seconds: 10 },
    analysis: { reason: '同一空间的木纹、墙面与光线可连续使用', confidence: 0.93, visualAnalysis: [{ point: '场景空间', findings: '深胡桃木案与灰米墙' }], fusedPrompt: '人工可编辑的长融合稿。'.repeat(45) },
    video: { ...productVideoExample.video, status: 'planned', progress: 0, taskId: null, file: null, cover: null },
  };
}

describe('scene-consistent workflow sample', () => {
  it('forks the recorded scene, narration and submitted prompts under new shot identities', () => {
    const draft = forkSampleVideoDraft(multiShotExample, 'workflow-fork');
    expect(draft).toMatchObject({ isSample: false, workflowId: 'workflow-fork', step: 'screenplay', videoModel: multiShotExample.video.model });
    expect(draft.storyboard?.shots.map(shot => shot.id)).toEqual(['workflow-fork-shot-1', 'workflow-fork-shot-2', 'workflow-fork-shot-3']);
    expect(draft.storyboard?.shots[0].narration).toBe('');
    expect(draft.screenplay?.scenes[0].location).toBe('分镜场景');
    expect(draft.sharedSceneShotIds).toEqual([]);
    expect(draft.imageReferencesByShot?.['workflow-fork-shot-1']).toEqual(multiShotExample.shots[0].referenceIds);
    expect(draft.imageReferencesByShot?.['workflow-fork-shot-2']).toEqual(multiShotExample.shots[1].referenceIds);
    expect(draft.clipPromptByShot['workflow-fork-shot-2']).toBe(multiShotExample.clipVideos?.[1].prompt);
    expect(draft.imagePromptByShot?.['workflow-fork-shot-1']).toBe(multiShotExample.shots[0].prompt);
  });
  it('labels the bundled storyboard as synthetic and keeps generation pending', () => {
    expect(createSampleWorkflowData().videoTask).toMatchObject({ status: 'awaiting_provider', result: undefined });
    expect(productVideoSample.video).toMatchObject({ status: 'planned', progress: 0 });
  });

  it('derives model from real clips when plan metadata is missing, without borrowing another model price', () => {
    const record = fixture();
    delete record.videoGeneration;
    record.clipVideos![0] = { ...record.clipVideos![0], status: 'succeeded', model: 'another-model', file: '/samples/real-clip.mp4' };
    expect(createSampleWorkflowData(record).videoModel).toBe('another-model');
    expect(currentSampleVideoGeneration(record)).toMatchObject({ model: 'another-model', generatedSeconds: 12, priceLabel: '以模型目录为准' });
    expect(currentSampleVideoGeneration(record).estimate).not.toContain('$4.80');
  });
  it('restores the shared scene, editable script, shot pictures, and fused prompt without generation', () => {
    const record = fixture();
    const sample = createSampleWorkflowData(record);

    expect(sample.screenplay.scenes).toHaveLength(3);
    expect(sample.storyboard.shots.map(shot => shot.durationSeconds)).toEqual([3, 3, 4]);
    expect(sample.storyboard.shots.map(shot => shot.referenceAssetIds)).toEqual(record.shots.map(shot => shot.referenceIds));
    expect(Object.values(sample.imageByShot)).toEqual(record.shots.map(shot => shot.assetId));
    expect(sample.sharedSceneAssetId).toBe(record.sceneAssetId);
    expect(sample.sharedSceneShotIds).toEqual(record.shots.map(shot => shot.id));
    expect(sample.selectedReferenceIds).toEqual([SAMPLE_TURNAROUND_ASSET_ID, record.sceneAssetId]);
    expect(sample.videoPrompt).toBe(record.analysis?.fusedPrompt);
    expect(sample.sceneAnalysisSummary).toBe(record.analysis?.reason);
    expect(sample.clipTasks).toEqual({});
    expect(sample.videoTask).toMatchObject({ status: 'awaiting_provider', result: undefined });
  });

  it('restores each accepted clip task independently with its actual polling identity and progress', () => {
    const record = fixture();
    record.clipVideos![0] = { ...record.clipVideos![0], status: 'running', taskId: 'provider-shot-1', progress: 26 };
    record.clipVideos![1] = { ...record.clipVideos![1], status: 'queued', taskId: 'vid:provider-shot-2', progress: 3 };
    const sample = createSampleWorkflowData(record);

    expect(sample.clipTasks['shot-0']).toMatchObject({ taskId: 'vid:provider-shot-1', status: 'running', progress: 26, source: 'gateway', result: undefined });
    expect(sample.clipTasks['shot-1']).toMatchObject({ taskId: 'vid:provider-shot-2', status: 'queued', progress: 3 });
    expect(sample.clipTasks['shot-2']).toBeUndefined();
    expect(sample.videoTask.status).toBe('awaiting_provider');
    expect(sampleVideoStatusLabel(record)).toContain('26%');
  });

  it('protects uncertain acceptance from becoming a failed, freely retryable task', () => {
    const record = fixture();
    record.clipVideos![0] = { ...record.clipVideos![0], status: 'uncertain', taskId: null, message: '是否受理待确认' };
    record.clipVideos![1] = { ...record.clipVideos![1], status: 'failed', message: '上游明确拒绝' };
    const sample = createSampleWorkflowData(record);

    expect(sample.clipTasks['shot-0']).toMatchObject({ status: 'awaiting_provider', result: undefined, message: '是否受理待确认' });
    expect(sample.clipTasks['shot-1']).toMatchObject({ status: 'failed', error: '上游明确拒绝', result: undefined });
  });

  it('never substitutes the historical one-call video for the new final assembly', () => {
    const record = fixture();
    record.video = { ...record.video, status: 'succeeded', taskId: 'old-multishot', progress: 100, file: '/samples/old-multishot.mp4' };
    expect(createSampleWorkflowData(record).videoTask).toMatchObject({ status: 'awaiting_provider', result: undefined });
    record.assembly = { ...record.assembly!, status: 'failed', message: '合成读取失败', file: '/samples/stale-final.mp4' };
    expect(createSampleWorkflowData(record).videoTask).toMatchObject({ status: 'failed', error: '合成读取失败', result: undefined });
    expect(sampleVideoStatusLabel(record)).toBe('逐镜合成失败');
  });

  it('exposes succeeded clips and only the newly completed assembly, withholding unfinished files', () => {
    const record = fixture();
    record.clipVideos![0] = { ...record.clipVideos![0], status: 'succeeded', taskId: 'shot-result', progress: 100, file: '/samples/shot-result.mp4' };
    record.clipVideos![1] = { ...record.clipVideos![1], status: 'running', file: '/samples/unfinished.mp4' };
    record.assembly = { ...record.assembly!, status: 'succeeded', taskId: 'assembly:new-result', progress: 100, file: '/samples/new-final.mp4' };
    record.shots[1] = { ...record.shots[1], status: 'running', file: null };
    const sample = createSampleWorkflowData(record);

    expect(sample.clipTasks['shot-0'].result?.media).toEqual([{ url: '/samples/shot-result.mp4', mediaType: 'video', contentType: 'video/mp4' }]);
    expect(sample.clipTasks['shot-1'].result).toBeUndefined();
    expect(sample.videoTask).toMatchObject({ taskId: 'assembly:new-result', status: 'succeeded', progress: 100 });
    expect(sample.videoTask.result?.media).toEqual([{ url: '/samples/new-final.mp4', mediaType: 'video', contentType: 'video/mp4' }]);
    expect(sample.imageByShot[record.shots[1].id]).toBe('');
    expect(sampleVideoStatusLabel(record)).toBe('逐镜视频已合成');
    record.assembly.file = null;
    expect(createSampleWorkflowData(record).videoTask).toMatchObject({ status: 'awaiting_provider', result: undefined });
  });
});
