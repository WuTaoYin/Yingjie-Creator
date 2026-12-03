import { describe, expect, it } from 'vitest';
import { makeNode } from './jimengDemo';
import { duplicateCanvasNode } from './jimengCanvasNodeActions';

describe('duplicateCanvasNode', () => {
  it('creates an offset local copy and detaches in-flight or imported task state', () => {
    const source = makeNode('image', 120, 240, {
      id: 'original', title: '镜头静帧', prompt: '保留同一只狗', src: '/samples/frame.png', poster: '/samples/frame-small.png',
      assetId: 'asset-1', status: 'running', taskId: 'task-live', progress: 63, error: 'old error',
      continuityReferenceId: 'scene-1', origin: { provider: 'dreamina', projectId: 'p1', nodeId: 'n1', resourceIds: ['r1'] },
    });

    const copy = duplicateCanvasNode(source, 'copy-1');

    expect(copy).toMatchObject({
      id: 'copy-1', title: '镜头静帧 副本', prompt: '保留同一只狗', x: 156, y: 276,
      src: '/samples/frame.png', poster: '/samples/frame-small.png', assetId: 'asset-1', status: 'done',
    });
    expect(copy).not.toHaveProperty('taskId');
    expect(copy).not.toHaveProperty('progress');
    expect(copy).not.toHaveProperty('error');
    expect(copy).not.toHaveProperty('origin');
    expect(copy).not.toHaveProperty('continuityReferenceId');
    expect(copy).not.toBe(source);
  });

  it('returns prompt-only copies to idle state', () => {
    const copy = duplicateCanvasNode(makeNode('text', 10, 20, { prompt: '一段描述', status: 'awaiting', taskId: 'pending' }), 'copy-text');
    expect(copy).toMatchObject({ id: 'copy-text', x: 46, y: 56, prompt: '一段描述', status: 'idle' });
    expect(copy).not.toHaveProperty('taskId');
  });
});
