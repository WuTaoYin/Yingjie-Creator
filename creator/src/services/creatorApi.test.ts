import { describe, expect, it, vi } from 'vitest';
import { HttpCreatorApi, type ScreenplayInput } from './creatorApi';
import { MockCreatorApi } from './mockCreatorApi';

const screenplayInput: ScreenplayInput = {
  title: '玉琮文创短片',
  cultureContext: '良渚玉琮',
  productConcept: '玉琮纹样茶具',
  audience: '年轻旅行者',
  platform: 'douyin',
  targetDurationSeconds: 30,
  tone: '克制、雅致',
  requiredPoints: ['说明纹样来源'],
  prohibitedContent: ['不虚构年代'],
};

describe('creator API adapters', () => {
  it('recognizes a definite provider rejection even after gateway 502 normalization', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      detail: 'SRAI视频服务返回余额或订阅额度不足，请核对密钥限额、模型分组及上游渠道状态',
    }), { status: 502, headers: { 'Content-Type': 'application/json', 'X-Creator-Submission-State': 'rejected' } }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });
    await expect(api.generateVideoFromImages({ shots: [], aspectRatio: '9:16', quality: 'standard' })).rejects.toMatchObject({
      status: 502, code: 'provider_rejected',
    });
  });

  it('keeps an explicit response-body error code ahead of the rejection marker', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ detail: '被拒绝', code: 'specific_provider_code' }), {
      status: 502, headers: { 'Content-Type': 'application/json', 'X-Creator-Submission-State': 'rejected' },
    }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });
    await expect(api.generateVideoFromImages({ shots: [], aspectRatio: '9:16', quality: 'standard' })).rejects.toMatchObject({ code: 'specific_provider_code' });
  });

  it('keeps unmarked server errors uncertain', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ detail: '上游请求超时' }), {
      status: 504, headers: { 'Content-Type': 'application/json' },
    }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });
    await expect(api.generateVideoFromImages({ shots: [], aspectRatio: '9:16', quality: 'standard' })).rejects.toMatchObject({ status: 504, code: undefined });
  });

  it('uploads actual clip blobs and ordered trims for local video assembly', async () => {
    const response = { taskId: 'vidlocal:test', operation: 'video-assembly', status: 'succeeded', progress: 100, source: 'gateway', result: { media: [] } };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });
    await expect(api.assembleVideoClips({
      clips: [3, 3, 4].map((trimSeconds, index) => ({ file: new Blob([`clip-${index}`], { type: 'video/mp4' }), fileName: `shot-${index}.mp4`, trimSeconds })),
      aspectRatio: '9:16', name: '文创短片',
    })).resolves.toEqual(response);
    const [url, init] = fetcher.mock.calls[0];
    const body = init?.body as FormData;
    expect(url).toBe('/api/creator/videos/assemble');
    expect(body.get('trimSeconds')).toBe('[3,3,4]');
    expect(body.get('aspectRatio')).toBe('9:16');
    expect(body.getAll('clips')).toHaveLength(3);
    expect((body.getAll('clips')[0] as File).name).toBe('shot-0.mp4');
    expect(body.get('name')).toBe('文创短片');
  });

  it('does not fabricate an assembled video in mock mode', async () => {
    const api = new MockCreatorApi();
    const task = await api.assembleVideoClips({ clips: [], aspectRatio: '9:16' });
    expect(task.status).toBe('awaiting_provider');
    expect(task.result).toBeUndefined();
  });

  it('keeps image jobs waiting without inventing generated media', async () => {
    const api = new MockCreatorApi();
    const task = await api.generateImage({ prompt: '玉琮茶具', referenceImages: [], aspectRatio: '1:1', quality: 'standard', count: 1 });

    expect(task.status).toBe('awaiting_provider');
    expect(task.source).toBe('mock');
    expect(task.result).toBeUndefined();
    await expect(api.getTaskStatus(task.taskId)).resolves.toEqual(task);
  });

  it('labels local screenplay output as a demo and builds a storyboard from its scenes', async () => {
    const api = new MockCreatorApi();
    const screenplay = await api.generateScreenplay(screenplayInput);

    expect(screenplay.status).toBe('demo');
    expect(screenplay.result?.provenance).toBe('mock-demo');
    expect(screenplay.result?.scenes).toHaveLength(3);

    const storyboard = await api.generateStoryboard({ screenplay: screenplay.result!, aspectRatio: '9:16' });
    expect(storyboard.result?.provenance).toBe('mock-demo');
    expect(storyboard.result?.shots).toHaveLength(screenplay.result!.scenes.length);
  });

  it('uploads image generation through the configured gateway as multipart without browser API keys', async () => {
    const response = { taskId: 'gateway-task', operation: 'image-generation', status: 'queued', progress: 0, source: 'gateway', createdAt: 'now', updatedAt: 'now' };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(response), { status: 202, headers: { 'Content-Type': 'application/json' } }));
    const api = new HttpCreatorApi({ baseUrl: 'https://studio.example/', fetcher });
    const reference = new Blob(['reference'], { type: 'image/png' });

    await api.generateImage({
      prompt: '玉琮茶具', negativePrompt: '文字',
      requestId: '0123456789abcdef0123456789abcdef',
      referenceImages: [{ assetId: 'asset-1', file: reference, fileName: 'jade.png' }],
      aspectRatio: '1:1', quality: 'high', count: 2,
    });

    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://studio.example/api/creator/images');
    expect(init?.credentials).toBe('include');
    expect(init?.headers).toEqual({ Accept: 'application/json' });
    expect(init?.body).toBeInstanceOf(FormData);
    expect((init?.body as FormData).get('prompt')).toBe('玉琮茶具');
    expect((init?.body as FormData).get('requestId')).toBe('0123456789abcdef0123456789abcdef');
  });

  it('sends image-edit operation, source, mask, model, and stable request identity through the gateway', async () => {
    const response = { taskId: 'imglocal:edit-job:1', operation: 'image-edit', status: 'queued', progress: 0, source: 'gateway', createdAt: 'now', updatedAt: 'now' };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(response), { status: 202, headers: { 'Content-Type': 'application/json' } }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });
    const mask = new Blob(['mask'], { type: 'image/png' });

    await api.editImage({
      requestId: 'task-0123456789abcdef', operation: 'inpaint',
      sourceImage: { assetId: 'asset-dog', file: new Blob(['source'], { type: 'image/png' }), fileName: 'dog.png' },
      mask, prompt: '只替换背景', outputWidth: 1024, outputHeight: 1024, model: 'edit-model',
    });

    const [url, init] = fetcher.mock.calls[0];
    const body = init?.body as FormData;
    expect(url).toBe('/api/creator/image-edits');
    expect(body.get('requestId')).toBe('task-0123456789abcdef');
    expect(body.get('operation')).toBe('inpaint');
    expect(body.get('prompt')).toBe('只替换背景');
    expect(body.get('model')).toBe('edit-model');
    expect((body.get('sourceImage') as File).name).toBe('dog.png');
    expect((body.get('mask') as File).name).toBe('mask.png');
  });

  it('recovers an image submission receipt by request ID without posting a duplicate job', async () => {
    const response = { taskId: 'imglocal:stable-job:1', operation: 'image-generation', status: 'running', progress: 26, source: 'gateway', createdAt: 'now', updatedAt: 'now' };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });
    await expect(api.getTaskStatus('imgrequest:0123456789abcdef0123456789abcdef')).resolves.toEqual(response);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0][0]).toBe('/api/creator/image-requests/0123456789abcdef0123456789abcdef');
    expect(fetcher.mock.calls[0][1]?.method).toBeUndefined();
  });

  it('uploads selected reference images and current shots for AI scene matching', async () => {
    const recommendation = {
      sharedSceneAssetId: 'scene-reference', sharedSceneShotIndexes: [1],
      reason: '场景图的展陈空间适合开场镜头。', confidence: 0.86,
    };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(recommendation), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });

    await expect(api.analyzeSceneReferences({
      shots: [{ id: 'shot-1', title: '展厅建立', durationSeconds: 4, shotSize: 'wide', visual: '玉琮香器置于展厅' }],
      references: [{
        image: { assetId: 'scene-reference', file: new Blob(['image'], { type: 'image/jpeg' }), fileName: 'gallery.jpg' },
        name: '馆藏展厅', tags: ['展厅', '暖光'],
      }],
      model: 'vision-model',
    })).resolves.toEqual(recommendation);

    const [url, init] = fetcher.mock.calls[0];
    const body = init?.body as FormData;
    expect(url).toBe('/api/creator/reference-recommendations');
    expect(init?.method).toBe('POST');
    expect(body.get('model')).toBe('vision-model');
    expect(JSON.parse(String(body.get('shots')))[0]).toMatchObject({ id: 'shot-1', visual: '玉琮香器置于展厅' });
    expect(JSON.parse(String(body.get('candidateMetadata')))).toEqual([{ assetId: 'scene-reference', name: '馆藏展厅', tags: ['展厅', '暖光'] }]);
    expect((body.get('candidateImages[0]') as File).name).toBe('gallery.jpg');
    expect(body.get('candidateImages[0]AssetId')).toBe('scene-reference');
  });

  it('uploads one shared scene reference and the selected shot indexes for video generation', async () => {
    const response = { taskId: 'video-task', operation: 'image-to-video', status: 'queued', progress: 0, source: 'gateway', createdAt: 'now', updatedAt: 'now' };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(response), { status: 202, headers: { 'Content-Type': 'application/json' } }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });

    await api.generateVideoFromImages({
      shots: [{
        shot: {
          id: 'shot-1', title: '场景建立', durationSeconds: 4, shotSize: 'wide', visual: '玉琮香器置于展厅',
          cameraMovement: '缓慢推近', dialogue: '', narration: '', referenceAssetIds: [],
        },
        image: { assetId: 'shot-image', file: new Blob(['shot'], { type: 'image/png' }), fileName: 'shot.png' },
      }],
      aspectRatio: '9:16', quality: '标准', model: 'seedance2.0-a',
      sharedSceneReference: {
        image: { assetId: 'scene-image', file: new Blob(['scene'], { type: 'image/png' }), fileName: 'gallery.png' },
        shotIndexes: [1],
      },
    });

    const [, init] = fetcher.mock.calls[0];
    const body = init?.body as FormData;
    expect(body.get('sharedSceneShotIndexes')).toBe('[1]');
    expect((body.get('sharedSceneImage') as File).name).toBe('gallery.png');
    expect(JSON.parse(String(body.get('shots')))).toHaveLength(1);
  });

  it('sends three ordered references as inputs to one video shot', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      taskId: 'vid:reference-shot', operation: 'image-to-video', status: 'queued',
    }), { status: 202, headers: { 'Content-Type': 'application/json' } }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });
    const names = ['person', 'dog', 'courtyard'];
    const shot = {
      id: 'shot-1', title: '归家', durationSeconds: 8, shotSize: 'medium',
      visual: '人物沿用参考图1，大黄沿用参考图2，场景使用参考图3。', cameraMovement: '缓慢跟拍',
      dialogue: '', narration: '', referenceAssetIds: names,
    } as const;
    await api.generateVideoFromImages({
      shots: [{ shot }],
      referenceImages: names.map(assetId => ({ assetId, fileName: `${assetId}.png`, file: new Blob([assetId], { type: 'image/png' }) })),
      aspectRatio: '16:9', quality: '720p', model: 'seedance2.0-a',
    });

    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0];
    const form = init?.body as FormData;
    expect(url).toBe('/api/creator/image-to-video');
    expect(JSON.parse(String(form.get('shots')))).toEqual([shot]);
    expect(form.has('shotImages[0]')).toBe(false);
    expect(form.has('sharedSceneImage')).toBe(false);
    for (const [index, name] of names.entries()) {
      expect((form.get(`referenceImages[${index}]`) as File).name).toBe(`${name}.png`);
      expect(form.get(`referenceImages[${index}]AssetId`)).toBe(name);
    }
  });

  it('preserves FastAPI detail text so image model capability errors reach the UI', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      detail: '当前图片模型不支持参考图；请选择 SRAI 文档支持参考图的模型。',
    }), { status: 400, headers: { 'Content-Type': 'application/json' } }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });

    await expect(api.generateImage({
      prompt: '逐镜静帧', referenceImages: [{ file: new Blob(['ref']), fileName: 'relic.png' }],
      aspectRatio: '9:16', quality: 'standard', count: 1, model: 'gpt-image-2.5',
    })).rejects.toThrow('当前图片模型不支持参考图');
  });

  it('sends screenplay generation and the selected text model through the gateway', async () => {
    const response = {
      taskId: 'text-task', operation: 'screenplay', status: 'succeeded', progress: 100,
      source: 'gateway', createdAt: 'now', updatedAt: 'now',
      result: { title: '玉琮短片', logline: '文创短片', scenes: [], totalDurationSeconds: 30, provenance: 'gateway' },
    };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });

    await api.generateScreenplay({ ...screenplayInput, model: 'gpt-5.6-mini' });

    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('/api/creator/screenplays');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toMatchObject({ title: '玉琮文创短片', model: 'gpt-5.6-mini' });
  });

  it('sends prompt optimization context and selected relic summaries through the gateway', async () => {
    const response = {
      suggestedPrompt: '玉琮纹样转译为桌面香器，博物馆静物摄影。',
      keywordGroups: [{ category: '主体', keywords: ['玉琮', '桌面香器'] }],
      note: '仅根据已提供信息整理。',
    };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });

    await api.optimizePrompt({
      mode: 'image', prompt: '玉琮文物，桌面香器', context: '文创图片设计', model: 'gpt-6.1-terra',
      references: [{ name: '玉琮式礼器', tags: ['玉器', 'CC0'] }],
    });

    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('/api/creator/prompt-optimizations');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      mode: 'image', prompt: '玉琮文物，桌面香器', model: 'gpt-6.1-terra',
      references: [{ name: '玉琮式礼器', tags: ['玉器', 'CC0'] }],
    });
  });

  it('uploads selected fusion points, rough direction, and reference images for prompt fusion', async () => {
    const response = {
      visualAnalysis: [{ point: '构图层次', findings: '主体偏左，背景有纵深。' }],
      fusedPrompt: '保持玉琮香器作为主体，借鉴参考图的偏侧构图与层次光线。'.repeat(20),
      note: '仅融合用户勾选的视觉维度。',
    };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });

    await expect(api.fusePrompt({
      mode: 'image', context: '文创图片设计', direction: '玉琮式青玉桌面香器', fusionPoints: ['构图层次', '光线'],
      references: [{
        image: { assetId: 'gallery-1', file: new Blob(['ref'], { type: 'image/jpeg' }), fileName: 'gallery.jpg' },
        name: '展厅参考', tags: ['展厅', '暖光'],
      }],
      model: 'vision-model',
    })).resolves.toEqual(response);

    const [url, init] = fetcher.mock.calls[0];
    const body = init?.body as FormData;
    expect(url).toBe('/api/creator/prompt-fusions');
    expect(body.get('mode')).toBe('image');
    expect(body.get('context')).toBe('文创图片设计');
    expect(body.get('direction')).toBe('玉琮式青玉桌面香器');
    expect(JSON.parse(String(body.get('fusionPoints')))).toEqual(['构图层次', '光线']);
    expect(JSON.parse(String(body.get('candidateMetadata')))).toEqual([{ assetId: 'gallery-1', name: '展厅参考', tags: ['展厅', '暖光'] }]);
    expect((body.get('candidateImages[0]') as File).name).toBe('gallery.jpg');
    expect(body.get('model')).toBe('vision-model');
  });

  it('uploads an external reference for reverse analysis and sends its edited analysis back without reuploading the image', async () => {
    const response = {
      visualAnalysis: [{ point: '光线', findings: '左上方漫射光。' }],
      reversePrompt: '用户修改后的外部参考图反推稿。',
      note: '只描述可见画面。',
    };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });
    const referenceImage = { file: new Blob(['external-reference'], { type: 'image/jpeg' }), fileName: 'external.jpg' };

    await expect(api.reverseReference({
      mode: 'image', context: '玉琮文创主视觉', reference: { image: referenceImage, name: '外部展陈图' }, model: 'vision-model',
    })).resolves.toEqual(response);
    const [reverseUrl, reverseInit] = fetcher.mock.calls[0];
    expect(reverseUrl).toBe('/api/creator/reference-reversals');
    const reverseBody = reverseInit?.body as FormData;
    expect(reverseBody.get('mode')).toBe('image');
    expect(reverseBody.get('context')).toBe('玉琮文创主视觉');
    expect(reverseBody.get('referenceName')).toBe('外部展陈图');
    expect(reverseBody.get('model')).toBe('vision-model');
    expect((reverseBody.get('referenceImage') as File).name).toBe('external.jpg');

    fetcher.mockClear();
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ visualAnalysis: [], fusedPrompt: '已融合', note: '' }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    }));
    const editableAnalysis = { ...response, reversePrompt: '用户修改后的反推稿，加入窗边柔光与石台。' };
    await api.fusePrompt({
      mode: 'image', context: '玉琮文创主视觉', direction: '青玉玉琮香器', fusionPoints: ['光线'],
      reverseAnalysis: editableAnalysis, wholeScene: false, customInstruction: '主体保持玉琮香器。', model: 'text-model',
    });
    const [fusionUrl, fusionInit] = fetcher.mock.calls[0];
    expect(fusionUrl).toBe('/api/creator/prompt-fusions');
    const fusionBody = fusionInit?.body as FormData;
    expect(fusionBody.get('reverseAnalysis')).toBe(JSON.stringify(editableAnalysis));
    expect(fusionBody.get('wholeScene')).toBe('false');
    expect(fusionBody.get('customInstruction')).toBe('主体保持玉琮香器。');
    expect(fusionBody.get('candidateImages[0]')).toBeNull();
    expect(JSON.parse(String(fusionBody.get('candidateMetadata')))).toEqual([]);
  });

  it('calls Fetch API with the global receiver so browsers do not throw Illegal invocation', async () => {
    const response = { suggestedPrompt: '整理稿', keywordGroups: [], note: '' };
    const fetcher = vi.fn(function (this: typeof globalThis) {
      if (this !== globalThis) throw new TypeError('Illegal invocation');
      return Promise.resolve(new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }) as unknown as typeof fetch;
    const api = new HttpCreatorApi({ baseUrl: '', fetcher });

    await expect(api.optimizePrompt({ mode: 'image', prompt: '玉琮香器', context: '文创图片设计', references: [] })).resolves.toEqual(response);
  });
});
