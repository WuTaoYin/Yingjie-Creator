import type { ResearchDesignBrief } from '../researchDesign';
import { researchConflictText, researchOriginText } from '../researchDesign';
import './research-design.css';

interface Props {
  runId: string;
  brief: ResearchDesignBrief | null;
  loading: boolean;
  error: string;
  applied: boolean;
  disabled: boolean;
  onRetry: () => void;
  onApply: () => void;
  onDetach: () => void;
}

export default function ResearchDesignCard({ runId, brief, loading, error, applied, disabled, onRetry, onApply, onDetach }: Props) {
  return <section className="research-design-card" aria-label="企业设计简报" aria-busy={loading}>
    <div className="research-design-heading"><div><span>企业设计简报</span><h2>{brief ? `${brief.direction.culture_ip} · ${brief.direction.product}` : '读取设计简报'}</h2></div><span title={runId}>简报 {runId.slice(0, 8)}</span></div>
    {loading && <p role="status">正在读取简报和所附依据。</p>}
    {error && <div className="research-design-error" role="alert"><p>{error}</p><button type="button" className="quiet-button" disabled={loading} onClick={onRetry}>重新读取</button></div>}
    {brief && <>
      <p>{brief.synthetic ? '合成示例 · 用于演示创作流程。' : '简报和所附依据保留来源信息。'}</p>
      <dl><div><dt>方向性质</dt><dd>{researchOriginText(brief.direction.origin)}</dd></div><div><dt>产品与风格</dt><dd>{brief.direction.product} / {brief.direction.style}</dd></div><div><dt>简报依据</dt><dd>{brief.research_inputs.filter(input => input.status === 'available').length} / {brief.research_inputs.length} 组输入可用 · {brief.evidence_mapping.length} 项证据对应</dd></div></dl>
      {brief.availability && brief.availability !== 'available' && <p role="status">{brief.availability === 'requires_reconciliation' ? '简报状态需要核对。' : '简报依据待补充。'}</p>}
      {!brief.image_prompt.trim() && <p role="status">简报等待提供方补充设计方向。</p>}
      {brief.conflicts.length > 0 && <div className="research-design-conflicts"><strong>需要核对</strong><ul>{brief.conflicts.map((conflict, index) => <li key={index}>{researchConflictText(conflict)}</li>)}</ul></div>}
      {brief.image_prompt.trim() && <details><summary>查看导入的完整设计要求</summary><pre>{brief.image_prompt}</pre></details>}
      {brief.evidence_mapping.length > 0 && <details><summary>查看研究观察与设计要求的对应</summary><ol>{brief.evidence_mapping.map((item, index) => <li key={index}><strong>{String(item.research_observation || '研究观察')}</strong><p>{String(item.design_requirement || '待确定对应设计要求')}</p><small>来源阶段：{String(item.source_stage || '未标注')}；证据：{Array.isArray(item.evidence_ids) && item.evidence_ids.length ? item.evidence_ids.map(String).join('、') : '缺少逐条引用，待补充'}</small>{typeof item.gap === 'string' && <p>{item.gap}</p>}</li>)}</ol></details>}
      <div className="research-design-actions"><p>{applied ? '已应用。下方描述作为补充；更换文物、产品或风格会解除这次设计方向。' : '应用已有设计要求后，可手动选择本机参考素材。'}</p><div>{applied && <button type="button" className="quiet-button" disabled={disabled} onClick={onDetach}>解除设计方向</button>}<button type="button" className="primary-button" disabled={disabled || loading || !brief.image_prompt.trim()} onClick={onApply}>{applied ? '重新应用设计方向' : '应用设计方向'}</button></div></div>
    </>}
  </section>;
}
