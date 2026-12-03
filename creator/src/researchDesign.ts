import type { ResearchBinding } from './types';

export interface ResearchDesignBrief {
  schema_version: string | number;
  run_id: string;
  synthetic: boolean;
  availability?: string;
  revision?: string | number;
  direction: {
    culture_ip: string;
    prototype_id: string;
    product: string;
    product_value: string;
    style: string;
    style_value: string;
    origin: string;
  };
  research_inputs: Record<string, unknown>[];
  evidence_mapping: Record<string, unknown>[];
  conflicts: Array<string | Record<string, unknown>>;
  workflow: Record<string, unknown>[];
  image_prompt: string;
}

const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function designBriefIdFromSearch(search: string): string | null {
  const value = new URLSearchParams(search).get('design_brief')?.trim();
  return value && /^[a-zA-Z0-9_-]{1,100}$/.test(value) ? value : null;
}

export function parseResearchDesignBrief(value: unknown, expectedRunId: string): ResearchDesignBrief {
  if (!object(value) || !object(value.design_brief)) throw new Error('研究设计资料格式不完整，请重新读取');
  const brief = value.design_brief;
  if (brief.run_id !== expectedRunId) throw new Error('研究来源不匹配，未应用其他任务的设计资料');
  const direction = brief.direction;
  if (!object(direction)
    || !['culture_ip', 'prototype_id', 'product', 'product_value', 'style', 'style_value', 'origin'].every(key => typeof direction[key] === 'string')
    || !['string', 'number'].includes(typeof brief.schema_version)
    || typeof brief.synthetic !== 'boolean'
    || typeof brief.image_prompt !== 'string' || brief.image_prompt.length > 3800
    || !Array.isArray(brief.research_inputs) || !brief.research_inputs.every(object)
    || !Array.isArray(brief.evidence_mapping) || !brief.evidence_mapping.every(object)
    || !Array.isArray(brief.workflow) || !brief.workflow.every(object)
    || !Array.isArray(brief.conflicts) || !brief.conflicts.every(item => typeof item === 'string' || object(item))) {
    throw new Error('研究设计资料缺少有效方向或来源，未应用到创作');
  }
  return brief as unknown as ResearchDesignBrief;
}

export async function fetchResearchDesignBrief(runId: string, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<ResearchDesignBrief> {
  const response = await fetcher.call(globalThis, `/api/creator/v1/design-briefs/${encodeURIComponent(runId)}`, { credentials: 'same-origin', signal });
  if (!response.ok) {
    let detail = '';
    try {
      const body: unknown = await response.json();
      if (object(body)) detail = typeof body.message === 'string' ? body.message : typeof body.detail === 'string' ? body.detail : '';
    } catch { /* HTTP status remains available when the backend returns no JSON. */ }
    throw new Error(detail || `研究设计资料读取失败（HTTP ${response.status}），请重试`);
  }
  return parseResearchDesignBrief(await response.json(), runId);
}

export async function importResearchDesignBrief(file: File, fetcher: typeof fetch = fetch): Promise<ResearchDesignBrief> {
  if (file.size > 128 * 1024) throw new Error('设计简报超过 128 KiB');
  const value: unknown = JSON.parse(await file.text());
  if (!object(value)) throw new Error('设计简报格式不完整');
  const envelope = object(value.design_brief) ? value : { design_brief: value };
  const candidate = envelope.design_brief;
  const runId = object(candidate) ? candidate.run_id : null;
  if (typeof runId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(runId)) throw new Error('设计简报编号无效');
  const brief = parseResearchDesignBrief(envelope, runId);
  const response = await fetcher.call(globalThis, `/api/creator/v1/design-briefs/${encodeURIComponent(runId)}`, {
    method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ design_brief: brief }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { detail?: unknown } | null;
    throw new Error(typeof error?.detail === 'string' ? error.detail : `设计简报导入失败（HTTP ${response.status}）`);
  }
  return parseResearchDesignBrief(await response.json(), runId);
}

export function researchBinding(brief: ResearchDesignBrief): ResearchBinding {
  const evidenceIds = brief.evidence_mapping.flatMap(item => [
    ...(Array.isArray(item.evidence_ids) ? item.evidence_ids.filter((id): id is string => typeof id === 'string') : []),
    ...(typeof item.evidence_id === 'string' ? [item.evidence_id] : []),
  ]);
  return { runId: brief.run_id, version: String(brief.revision ?? brief.schema_version), evidenceIds: [...new Set(evidenceIds)], synthetic: brief.synthetic };
}

export function composeResearchImagePrompt(brief: ResearchDesignBrief, addition: string): string {
  return [brief.image_prompt.trim(), addition.trim() ? `用户补充要求：${addition.trim()}` : ''].filter(Boolean).join('\n\n');
}

export function researchConflictText(conflict: string | Record<string, unknown>): string {
  if (typeof conflict === 'string') return conflict;
  return ['message', 'description', 'reason', 'detail', 'issue', 'title'].map(key => conflict[key]).filter((item): item is string => typeof item === 'string').join('；') || '存在待核对事项，请与简报提供方核对依据';
}

export function researchOriginText(origin: string): string {
  return ({ user_proposed: '用户预设设计方向', user_target: '用户预设设计方向', awaiting_user_direction: '等待用户确定设计方向' } as Record<string, string>)[origin] || origin || '预设设计方向';
}
