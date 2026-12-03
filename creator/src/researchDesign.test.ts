import { describe, expect, it, vi } from 'vitest';
import { composeResearchImagePrompt, fetchResearchDesignBrief, importResearchDesignBrief, parseResearchDesignBrief, researchBinding, designBriefIdFromSearch, type ResearchDesignBrief } from './researchDesign';
import { createAwaitingTask, validateStudioImport } from './requests';
import { portableState } from './storage';
import { readImageSubmissionJournal, rememberImageSubmission } from './imageTaskRecovery';
import type { GenerationRequest, StudioState } from './types';
import { imageStyleOptions, productDesignOptions } from './imageDesign';

const brief: ResearchDesignBrief = {
  schema_version: 'design_brief_v1', run_id: 'run-1', synthetic: false, revision: 'revision-2',
  direction: { culture_ip: '原创几何收纳器', prototype_id: 'demo-prototype-1', product: '毛线挂件', product_value: 'yarn-keychain', style: '国潮风', style_value: 'guochao', origin: '用户预设设计方向' },
  research_inputs: [{ stage: 'wave2', snapshot_id: 'snapshot-1' }],
  evidence_mapping: [{ evidence_ids: ['C001', 'C002'] }, { evidence_id: 'C001' }],
  conflicts: [{ message: '毛线挂件仍需专项样本验证' }], workflow: [],
  image_prompt: '以几何模型为原型，保留结构并展示不同配色。',
};

describe('research to visual design handoff', () => {
  it('rejects an unrelated run and malformed direction instead of applying fallback defaults', () => {
    expect(parseResearchDesignBrief({ design_brief: brief }, 'run-1')).toEqual(brief);
    expect(() => parseResearchDesignBrief({ design_brief: brief }, 'run-2')).toThrow('研究来源不匹配');
    expect(() => parseResearchDesignBrief({ design_brief: { ...brief, direction: null } }, 'run-1')).toThrow('缺少有效方向或来源');
    expect(() => parseResearchDesignBrief({ design_brief: { ...brief, synthetic: undefined } }, 'run-1')).toThrow();
  });

  it('reports the first HTTP failure and permits a subsequent read-only retry', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: '研究尚未完成' }), { status: 409 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ design_brief: brief }), { status: 200 }));
    await expect(fetchResearchDesignBrief('run-1', undefined, fetcher)).rejects.toThrow('研究尚未完成');
    await expect(fetchResearchDesignBrief('run-1', undefined, fetcher)).resolves.toEqual(brief);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1]).toEqual(['/api/creator/v1/design-briefs/run-1', { credentials: 'same-origin', signal: undefined }]);
  });

  it('validates a local export file and sends an idempotent PUT to the inbox', async () => {
    const response = new Response(JSON.stringify({ design_brief: brief }), { status: 200 });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
    const file = new File([JSON.stringify({ design_brief: brief })], 'design-brief.json');
    await expect(importResearchDesignBrief(file, fetcher)).resolves.toEqual(brief);
    expect(fetcher.mock.calls[0][0]).toBe('/api/creator/v1/design-briefs/run-1');
    expect(fetcher.mock.calls[0][1]?.method).toBe('PUT');
  });

  it('keeps the complete research prompt once and treats custom text as additional instructions', () => {
    const prompt = composeResearchImagePrompt(brief, '保留正面三个项圈花纹');
    expect(prompt.split(brief.image_prompt)).toHaveLength(2);
    expect(prompt).toContain('用户补充要求：保留正面三个项圈花纹');
    expect(prompt).not.toContain('短绒');
    expect(researchBinding(brief)).toEqual({ runId: 'run-1', version: 'revision-2', evidenceIds: ['C001', 'C002'], synthetic: false });
    expect(productDesignOptions.find(option => option.value === 'yarn-keychain')?.prompt).toContain('钩织');
    expect(imageStyleOptions.find(option => option.value === 'guochao')?.label).toBe('国潮风');
  });

  it('accepts only a valid standalone design brief identifier', () => {
    expect(designBriefIdFromSearch('?design_brief=run-1')).toBe('run-1');
    expect(designBriefIdFromSearch('?design_brief=../../other')).toBeNull();
  });

  it('preserves research provenance through task journal and portable workspace import/export', async () => {
    const request: GenerationRequest = { id: 'image-1', requestId: 'a'.repeat(32), mode: 'image', prompt: brief.image_prompt, model: 'image-model', ratio: '1:1', duration: 0, quality: '标准', count: 1, referenceIds: [], createdAt: '2026-11-18T00:00:00Z', researchBinding: researchBinding(brief) };
    const task = { ...createAwaitingTask(request), providerTaskId: `imgrequest:${request.requestId}` };
    const records = new Map<string, string>();
    const storage = { getItem: (key: string) => records.get(key) ?? null, setItem: (key: string, value: string) => { records.set(key, value); }, removeItem: (key: string) => { records.delete(key); } };
    rememberImageSubmission(task, storage);
    expect(readImageSubmissionJournal(storage)[0].request.researchBinding).toEqual(request.researchBinding);
    const workspace: StudioState = { version: 1, assets: [], projects: [], tasks: [task], activeProjectId: 'p', connection: { enabled: false, gatewayUrl: '' } };
    const exported = await portableState(workspace);
    expect(exported.tasks[0].request.researchBinding).toEqual(request.researchBinding);
    expect(exported.tasks[0].request.researchBinding?.evidenceIds).not.toBe(request.researchBinding?.evidenceIds);
    expect(validateStudioImport(JSON.parse(JSON.stringify(exported)))).toBe(true);
    exported.tasks[0].request.researchBinding!.runId = '../wrong';
    expect(validateStudioImport(exported)).toBe(false);
  });
});
