import { describe, expect, it } from 'vitest';
import { createAwaitingTask, migrateLegacyPortfolioAssets, validateGenerationRequest, validateStudioImport } from './requests';
import { updateSampleAssets } from './samples';
import { portableState } from './storage';
import type { GenerationRequest, StudioState } from './types';

const request: GenerationRequest = {
  id: 'task-1', mode: 'video', prompt: '镜头缓慢推进', model: '待接入模型', ratio: '16:9',
  duration: 5, quality: '标准', count: 1, referenceIds: [], createdAt: '2026-11-13T00:00:00.000Z',
};

describe('generation request boundary', () => {
  it('rejects empty descriptions and invalid batches before creating a task', () => {
    expect(validateGenerationRequest({ ...request, prompt: '  ' })).toBe('请先写下你的创作描述');
    expect(validateGenerationRequest({ ...request, count: 5 })).toBe('生成数量需在 1 到 4 之间');
    expect(validateGenerationRequest({ ...request, duration: 2 })).toBe('视频时长需在 3 到 180 秒之间');
    expect(validateGenerationRequest({ ...request, duration: 181 })).toBe('视频时长需在 3 到 180 秒之间');
    expect(validateGenerationRequest({ ...request, duration: 180 })).toBeNull();
  });

  it('records a pending API task without inventing progress or outputs', () => {
    const task = createAwaitingTask(request, '2026-11-13T12:00:00.000Z');
    expect(task).toMatchObject({ status: 'awaiting_api', progress: 0, assetIds: [], createdAt: '2026-11-13T12:00:00.000Z' });
    expect(task.providerTaskId).toBeUndefined();
  });

  it('keeps long local assemblies separate from provider single-video duration limits', () => {
    const assembly = { ...request, duration: 240, workflowAssembly: { workflowId: 'flow-60', shotIds: Array.from({ length: 60 }, (_, i) => `shot-${i}`) } };
    expect(validateGenerationRequest(assembly)).toBeNull();
    expect(validateGenerationRequest({ ...assembly, duration: 1801 })).toContain('1800');
    expect(validateGenerationRequest({ ...request, duration: 240 })).toContain('180');
  });

  it('only imports workspace files with the supported version and collections', () => {
    const valid: StudioState = {
      version: 1, assets: [], projects: [], tasks: [], activeProjectId: 'p1', connection: { gatewayUrl: '', enabled: false },
    };
    expect(validateStudioImport(valid)).toBe(true);
    expect(validateStudioImport({ ...valid, version: 2 })).toBe(false);
    expect(validateStudioImport({ ...valid, projects: null })).toBe(false);
    expect(validateStudioImport({ ...valid, assets: [{ id: 'x', src: '/x', type: 'audio' }] })).toBe(false);
    expect(validateStudioImport({ ...valid, assets: [{ id: 'x', name: 'remote', src: 'https://example.com/image.jpg', type: 'image', width: 20, height: 20, createdAt: '', favorite: false, tags: [] }] })).toBe(false);
  });

  it('imports a workspace with its synthetic references', async () => {
    const workspace = updateSampleAssets({
      version: 1, assets: [], projects: [], tasks: [], activeProjectId: 'p1', connection: { gatewayUrl: '', enabled: false },
    });
    const exported = JSON.parse(JSON.stringify(await portableState(workspace))) as StudioState;
    expect(validateStudioImport(exported)).toBe(true);
    expect(exported.assets.some(asset => asset.src.startsWith('/samples/demo-'))).toBe(true);
    expect(exported.tasks).toHaveLength(0);
  });

  it('drops legacy duplicate museum images with no asset identity on import', () => {
    const workspace = updateSampleAssets({
      version: 1, assets: [], projects: [], tasks: [], activeProjectId: 'p1', connection: { gatewayUrl: '', enabled: false },
    });
    const { id: _id, ...duplicate } = workspace.assets[0];
    const oldExport = { ...workspace, assets: [...workspace.assets, duplicate] };
    expect(validateStudioImport(oldExport)).toBe(false);
    expect(migrateLegacyPortfolioAssets(oldExport)).toEqual(workspace);
    expect(validateStudioImport(migrateLegacyPortfolioAssets(oldExport))).toBe(true);
  });

  it('restores shot video metadata while rejecting malformed imported clip plans', () => {
    const state: StudioState = {
      version: 1, assets: [], projects: [], activeProjectId: 'p1', connection: { gatewayUrl: '', enabled: false },
      tasks: [createAwaitingTask({ ...request, workflowShotId: 'shot-48', workflowClip: {
        order: 47, title: '收束镜头', visual: '同一木案与青玉香器', motion: '缓慢拉远', trimSeconds: 3, sourceImageId: 'shot-48-image', sceneAssetId: 'shared-scene',
      } })],
    };
    expect(validateStudioImport(state)).toBe(true);
    const malformed = structuredClone(state) as unknown as { tasks: Array<{ request: Record<string, unknown> }> };
    for (const bad of [null, { ...state.tasks[0].request.workflowClip, trimSeconds: -1 }, { ...state.tasks[0].request.workflowClip, motion: {} }]) {
      malformed.tasks[0].request.workflowClip = bad;
      expect(validateStudioImport(malformed)).toBe(false);
    }
  });

  it('imports one-shot trims and long assemblies with distinct shot identities', () => {
    const state: StudioState = {
      version: 1, assets: [], projects: [], activeProjectId: 'p1', connection: { gatewayUrl: '', enabled: false },
      tasks: [createAwaitingTask({ ...request, workflowAssembly: { workflowId: 'flow', shotIds: ['shot-1'] } })],
    };
    expect(validateStudioImport(state)).toBe(true);
    const assembly = state.tasks[0].request.workflowAssembly!;
    assembly.shotIds = Array.from({ length: 120 }, (_, index) => `shot-${index + 1}`);
    expect(validateStudioImport(state)).toBe(true);
    for (const invalidIds of [[], ['shot-1', 'shot-1'], [...assembly.shotIds, 'shot-121']]) {
      assembly.shotIds = invalidIds;
      expect(validateStudioImport(state)).toBe(false);
    }
  });
});
