import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import type { Asset } from '../types';
import type { CreatorApi, PromptFusionMode, PromptKeywordGroup, PromptOptimizationDraft, PromptFusionResult, ReferenceReverseResult } from '../services/creatorApi';
import { Icon } from './Icon';
import './prompt-assist.css';

type ReferenceSummary = { name: string; tags: string[] };
const fusionPoints = [
  { id: '场景空间', label: '场景空间' }, { id: '构图层次', label: '构图层次' },
  { id: '主体位置', label: '主体位置' }, { id: '视角与景别', label: '视角与景别' },
  { id: '光线', label: '光线' }, { id: '色彩', label: '色彩' },
  { id: '材质质感', label: '材质质感' }, { id: '视觉风格', label: '视觉风格' },
  { id: '背景与景深', label: '背景与景深' }, { id: '镜头运动', label: '镜头运动' },
  { id: '节奏与连续性', label: '节奏与连续性' },
];

async function createAnalysisThumbnail(source: string): Promise<Blob> {
  const response = await fetch(source);
  if (!response.ok) throw new Error('有参考图无法读取，请重新选择图片');
  const bitmap = await createImageBitmap(await response.blob());
  const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) { bitmap.close(); throw new Error('当前浏览器无法处理参考图片'); }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const thumbnail = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.72));
  if (!thumbnail) throw new Error('参考图片压缩失败，请重试');
  return thumbnail;
}

export default function PromptAssistPanel({ prompt, context, references, referenceImages = [], mode = 'image', model, api, onApply, onGenerate, onWorkingChange, onNotify }: {
  prompt: string;
  context: string;
  references: ReferenceSummary[];
  referenceImages?: Asset[];
  mode?: PromptFusionMode;
  model: string;
  api: CreatorApi;
  onApply: (prompt: string) => void;
  onGenerate?: (prompt: string) => void;
  onWorkingChange: (working: boolean) => void;
  onNotify: (message: string) => void;
}) {
  const [draft, setDraft] = useState<PromptOptimizationDraft | null>(null);
  const [direction, setDirection] = useState(prompt);
  const [selectedFusionPoints, setSelectedFusionPoints] = useState<string[]>(['场景空间', '构图层次', '主体位置', '光线', '视觉风格']);
  const [fusion, setFusion] = useState<PromptFusionResult | null>(null);
  const [referenceSource, setReferenceSource] = useState<'gallery' | 'external'>('gallery');
  const [externalReference, setExternalReference] = useState<File | null>(null);
  const [externalReverse, setExternalReverse] = useState<ReferenceReverseResult | null>(null);
  const [externalRecreationMode, setExternalRecreationMode] = useState<'whole-scene' | 'selected-points'>('whole-scene');
  const [externalFusionInstruction, setExternalFusionInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [fusionBusy, setFusionBusy] = useState(false);
  const [newKeywords, setNewKeywords] = useState<Record<number, string>>({});
  const workflowBusy = busy || fusionBusy;
  const visibleFusionPoints = mode === 'video'
    ? fusionPoints
    : fusionPoints.filter(point => point.id !== '镜头运动' && point.id !== '节奏与连续性');
  const referenceSignature = referenceImages.map(asset => asset.id).join('\u001f');
  const externalPreviewUrl = useMemo(() => externalReference ? URL.createObjectURL(externalReference) : '', [externalReference]);
  const externalSignature = externalReference ? `${externalReference.name}:${externalReference.size}:${externalReference.lastModified}` : '';
  const fusionInputsSignature = JSON.stringify([mode, context, direction, selectedFusionPoints, referenceSignature, draft?.keywordGroups, referenceSource, externalSignature, externalReverse, externalRecreationMode, externalFusionInstruction]);
  const latestFusionInputsSignature = useRef(fusionInputsSignature);
  latestFusionInputsSignature.current = fusionInputsSignature;
  const latestExternalSignature = useRef(JSON.stringify([mode, context, externalSignature]));
  latestExternalSignature.current = JSON.stringify([mode, context, externalSignature]);

  useEffect(() => {
    setDirection(prompt);
    setDraft(null);
    setFusion(null);
  }, [prompt]);

  useEffect(() => {
    setFusion(null);
  }, [context, referenceSignature]);

  useEffect(() => {
    setExternalReverse(null);
    setFusion(null);
  }, [mode]);

  useEffect(() => {
    onWorkingChange(busy || fusionBusy);
  }, [busy, fusionBusy, onWorkingChange]);

  useEffect(() => () => onWorkingChange(false), [onWorkingChange]);

  useEffect(() => () => { if (externalPreviewUrl) URL.revokeObjectURL(externalPreviewUrl); }, [externalPreviewUrl]);

  const optimize = async () => {
    if (workflowBusy) return;
    const sourcePrompt = draft ? direction.trim() : prompt.trim();
    if (!sourcePrompt) { onNotify('先输入几个创作关键词，再让 AI 整理。'); return; }
    setFusion(null);
    setBusy(true);
    try {
      const result = await api.optimizePrompt({ mode, prompt: sourcePrompt, context, references, model: model || undefined });
      setDraft(result);
      setDirection(result.suggestedPrompt);
      setFusion(null);
      onNotify('创作方向草稿已生成；可修改后选择参考图融合重点');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '关键词优化失败');
    } finally { setBusy(false); }
  };

  const fuseReferences = async () => {
    if (workflowBusy) return;
    if (!draft) { onNotify('先让 AI 整理创作方向，再选择参考图融合重点'); return; }
    if (!direction.trim()) { onNotify('请先填写创作方向'); return; }
    if (referenceSource === 'gallery' && !referenceImages.length) { onNotify('先从文物墙选择 1 到 8 张参考图片'); return; }
    if (referenceSource === 'external' && !externalReverse) { onNotify('先上传外部参考图并完成 AI 反推'); return; }
    const externalPoints = externalRecreationMode === 'whole-scene'
      ? externalReverse?.visualAnalysis.map(item => item.point) || []
      : selectedFusionPoints.filter(point => externalReverse?.visualAnalysis.some(item => item.point === point));
    if (!(referenceSource === 'external' ? externalPoints : selectedFusionPoints).length) { onNotify('至少选择一个要从参考图融合的维度'); return; }
    const requestedInputsSignature = fusionInputsSignature;
    setFusion(null);
    setFusionBusy(true);
    try {
      const keywords = draft.keywordGroups.flatMap(group => group.keywords.map(item => item.trim()).filter(Boolean));
      const keywordLine = keywords.length ? `\n强调要素：${[...new Set(keywords)].join('，')}` : '';
      const imageReferences = referenceSource === 'gallery' ? await Promise.all(referenceImages.slice(0, 8).map(async asset => ({
        image: {
          assetId: asset.id,
          file: await createAnalysisThumbnail(asset.thumbnail || asset.src),
          fileName: `${asset.name}.jpg`,
        },
        name: asset.name,
        tags: (references.find(reference => reference.name === asset.name)?.tags || asset.tags).slice(0, 16),
      }))) : [];
      const result = await api.fusePrompt({
        mode,
        context,
        direction: `${direction.trim()}${keywordLine}`.slice(0, 4000),
        fusionPoints: referenceSource === 'external' ? externalPoints : selectedFusionPoints,
        references: imageReferences,
        reverseAnalysis: referenceSource === 'external' ? externalReverse || undefined : undefined,
        wholeScene: referenceSource === 'external' && externalRecreationMode === 'whole-scene',
        customInstruction: referenceSource === 'external' ? externalFusionInstruction.trim() : undefined,
        model: model || undefined,
      });
      if (latestFusionInputsSignature.current !== requestedInputsSignature) {
        onNotify('分析期间创作方向或参考图片已变化；请按最新内容重新融合');
        return;
      }
      setFusion(result);
      onNotify(referenceSource === 'external' ? '外部参考图已按你的复刻范围融合，提示词可继续编辑' : '参考图已按所选维度反推并融合，长提示词可继续编辑');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '参考图分析与提示词融合失败');
    } finally { setFusionBusy(false); }
  };

  const selectExternalReference = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { onNotify('请选择 JPG、PNG 或 WEBP 图片'); return; }
    if (file.size > 30 * 1024 * 1024) { onNotify('图片不能超过 30 MB'); return; }
    setExternalReference(file);
    setExternalReverse(null);
    setFusion(null);
  };

  const reverseExternalReference = async () => {
    if (workflowBusy) return;
    if (!externalReference) { onNotify('先选择一张你从外部找到的参考图'); return; }
    const requestedSignature = latestExternalSignature.current;
    setExternalReverse(null);
    setFusion(null);
    setFusionBusy(true);
    try {
      const image = await createAnalysisThumbnail(externalPreviewUrl);
      const result = await api.reverseReference({
        mode, context,
        reference: { image: { file: image, fileName: `${externalReference.name.replace(/\.[^.]+$/, '')}.jpg` }, name: externalReference.name },
        model: model || undefined,
      });
      if (latestExternalSignature.current !== requestedSignature) {
        onNotify('分析期间外部参考图或任务类型已变化，请按最新图片重新反推');
        return;
      }
      setExternalReverse(result);
      onNotify('外部参考图已反推；检查提示词后选择整体场景或指定视觉点');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '外部参考图反推失败');
    } finally { setFusionBusy(false); }
  };

  const updateGroup = (groupIndex: number, update: (group: PromptKeywordGroup) => PromptKeywordGroup) => {
    setFusion(null);
    setDraft(current => current && ({
      ...current,
      keywordGroups: current.keywordGroups.map((group, index) => index === groupIndex ? update(group) : group),
    }));
  };

  const addKeyword = (groupIndex: number) => {
    const keyword = (newKeywords[groupIndex] || '').trim();
    if (!keyword) return;
    updateGroup(groupIndex, group => ({ ...group, keywords: [...group.keywords, keyword] }));
    setNewKeywords(current => ({ ...current, [groupIndex]: '' }));
  };

  const handleKeywordKey = (groupIndex: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') { event.preventDefault(); addKeyword(groupIndex); }
  };

  const apply = () => {
    if (!draft || workflowBusy) return;
    const keywords = draft.keywordGroups.flatMap(group => group.keywords.map(item => item.trim()).filter(Boolean));
    const keywordLine = keywords.length ? `\n明确关键词：${keywords.join('，')}` : '';
    onApply(`${direction.trim()}${keywordLine}`.slice(0, 4000));
    onNotify('已采用方向稿，可继续修改后生成');
  };

  const applyFusion = (generate = false) => {
    if (!fusion || workflowBusy) return;
    if (generate && onGenerate) {
      onGenerate(fusion.fusedPrompt);
      return;
    }
    onApply(fusion.fusedPrompt);
    onNotify('融合稿已应用，可继续修改后生成');
  };

  const toggleFusionPoint = (point: string) => {
    if (workflowBusy) return;
    setSelectedFusionPoints(current => current.includes(point) ? current.filter(item => item !== point) : [...current, point]);
    setFusion(null);
  };

  return <section className="prompt-assist-panel" aria-label="AI 方向与参考图融合">
    <div className="prompt-assist-heading">
      <div><strong>创作方向与参考图融合</strong><small>先整理大方向，再按你选的视觉维度反推参考图并融合提示词</small></div>
      <button type="button" className="quiet-button" disabled={workflowBusy} onClick={() => void optimize()}>
        <Icon name="sparkles" size={15}/>{busy ? '整理方向中…' : draft ? '重新整理方向' : 'AI 整理方向'}
      </button>
    </div>
    {draft && <div className="prompt-assist-draft">
      <div className="prompt-assist-groups">
        {draft.keywordGroups.map((group, groupIndex) => <div className="prompt-assist-group" key={`${group.category}-${groupIndex}`}>
          <strong>{group.category}</strong>
          <div className="prompt-assist-keywords">{group.keywords.map((keyword, keywordIndex) => <label className="prompt-assist-keyword" key={`${keywordIndex}-${keyword}`}>
            <input aria-label={`${group.category}关键词 ${keywordIndex + 1}`} value={keyword} maxLength={80} onChange={event => updateGroup(groupIndex, current => ({
              ...current, keywords: current.keywords.map((item, index) => index === keywordIndex ? event.target.value : item),
            }))} disabled={workflowBusy}/>
            <button type="button" aria-label={`删除关键词 ${keyword}`} title="删除关键词" disabled={workflowBusy} onClick={() => updateGroup(groupIndex, current => ({ ...current, keywords: current.keywords.filter((_, index) => index !== keywordIndex) }))}><Icon name="close" size={12}/></button>
          </label>)}<label className="prompt-assist-keyword prompt-assist-add-keyword"><input aria-label={`添加${group.category}关键词`} value={newKeywords[groupIndex] || ''} placeholder="添加关键词" maxLength={80} disabled={workflowBusy} onChange={event => setNewKeywords(current => ({ ...current, [groupIndex]: event.target.value }))} onKeyDown={event => handleKeywordKey(groupIndex, event)}/><button type="button" aria-label="添加关键词" title="添加关键词" disabled={workflowBusy || !(newKeywords[groupIndex] || '').trim()} onClick={() => addKeyword(groupIndex)}><Icon name="plus" size={12}/></button></label></div>
        </div>)}
      </div>
      <label className="prompt-assist-description"><span>第一步 · 创作方向</span><textarea value={direction} maxLength={4000} rows={4} disabled={workflowBusy} onChange={event => { setDirection(event.target.value); setFusion(null); }}/></label>
      <div className="prompt-assist-footer"><small>{draft.note}</small><button type="button" className="quiet-button" disabled={workflowBusy} onClick={apply}><Icon name="check" size={15}/>仅采用方向</button></div>
      <section className="prompt-fusion-step" aria-label="选择参考图融合重点">
        <div className="prompt-fusion-step-heading"><strong>第二步 · 选择参考来源与复刻范围</strong><small>参考图先独立反推，再按你的选择融合进创作方向</small></div>
        <div className="prompt-fusion-source" role="tablist" aria-label="参考图来源">
          <button type="button" role="tab" aria-selected={referenceSource === 'gallery'} className={referenceSource === 'gallery' ? 'active' : ''} disabled={workflowBusy} onClick={() => { setReferenceSource('gallery'); setFusion(null); }}>文物墙参考</button>
          <button type="button" role="tab" aria-selected={referenceSource === 'external'} className={referenceSource === 'external' ? 'active' : ''} disabled={workflowBusy} onClick={() => { setReferenceSource('external'); setFusion(null); }}>外部参考图</button>
        </div>
        {referenceSource === 'gallery' ? <>
          <div className="prompt-fusion-step-heading"><strong>选择要借鉴的视觉点</strong><small>{referenceImages.length}/8 张文物墙图片</small></div>
          <div className="prompt-fusion-points">{visibleFusionPoints.map(point => <label key={point.id}>
            <input type="checkbox" checked={selectedFusionPoints.includes(point.id)} disabled={workflowBusy} onChange={() => toggleFusionPoint(point.id)}/><span>{point.label}</span>
          </label>)}</div>
          <button type="button" className="quiet-button prompt-fusion-action" disabled={!referenceImages.length || !selectedFusionPoints.length || workflowBusy} onClick={() => void fuseReferences()}>
            <Icon name={fusionBusy ? 'clock' : 'sparkles'} size={14}/>{fusionBusy ? '正在反推并融合…' : fusion ? '重新分析并融合' : '分析参考图并融合提示词'}
          </button>
        </> : <div className="external-reference-flow">
          <div className="external-reference-upload-row">
            {externalPreviewUrl ? <img src={externalPreviewUrl} alt="外部参考图预览"/> : <div className="external-reference-empty"><Icon name="image" size={18}/><span>上传你想拆解的场景或风格参考图</span></div>}
            <div className="external-reference-file-actions">
              <label className="quiet-button external-reference-choose"><Icon name="upload" size={14}/>{externalReference ? '更换参考图' : '选择外部图片'}<input type="file" accept="image/*" disabled={workflowBusy} onChange={selectExternalReference}/></label>
              {externalReference && <><small title={externalReference.name}>{externalReference.name}</small><button type="button" className="quiet-button" disabled={workflowBusy} onClick={() => { setExternalReference(null); setExternalReverse(null); setFusion(null); }}><Icon name="trash" size={13}/>移除</button></>}
            </div>
          </div>
          <button type="button" className="quiet-button prompt-fusion-action" disabled={!externalReference || workflowBusy} onClick={() => void reverseExternalReference()}>
            <Icon name={fusionBusy ? 'clock' : 'scan'} size={14}/>{fusionBusy ? 'AI 正在反推图片…' : externalReverse ? '重新反推参考图' : 'AI 反推参考图构成'}
          </button>
          {externalReverse && <>
            <label className="prompt-assist-description"><span>AI 反推稿 · 可修改后再融合</span><textarea value={externalReverse.reversePrompt} maxLength={4000} rows={7} disabled={workflowBusy} onChange={event => setExternalReverse(current => current ? { ...current, reversePrompt: event.target.value } : current)}/></label>
            <div className="prompt-fusion-analysis">{externalReverse.visualAnalysis.map((item, index) => <p key={`${item.point}-${index}`}><strong>{item.point}</strong><span>{item.findings}</span></p>)}</div>
            <div className="prompt-fusion-step-heading"><strong>选择复刻方式</strong><small>整体场景复刻保留创作方向中的文物或产品主体</small></div>
            <div className="prompt-fusion-mode" role="radiogroup" aria-label="外部参考图复刻方式">
              <label className={externalRecreationMode === 'whole-scene' ? 'active' : ''}><input type="radio" name="external-recreation-mode" checked={externalRecreationMode === 'whole-scene'} disabled={workflowBusy} onChange={() => { setExternalRecreationMode('whole-scene'); setFusion(null); }}/><span>复刻整体场景</span></label>
              <label className={externalRecreationMode === 'selected-points' ? 'active' : ''}><input type="radio" name="external-recreation-mode" checked={externalRecreationMode === 'selected-points'} disabled={workflowBusy} onChange={() => { setExternalRecreationMode('selected-points'); setFusion(null); }}/><span>只复刻指定视觉点</span></label>
            </div>
            {externalRecreationMode === 'selected-points' && <div className="prompt-fusion-points">{visibleFusionPoints.filter(point => externalReverse.visualAnalysis.some(item => item.point === point.id)).map(point => <label key={point.id}>
              <input type="checkbox" checked={selectedFusionPoints.includes(point.id)} disabled={workflowBusy} onChange={() => toggleFusionPoint(point.id)}/><span>{point.label}</span>
            </label>)}</div>}
            <label className="prompt-assist-description"><span>补充你的要求 · 可选</span><textarea value={externalFusionInstruction} maxLength={1200} rows={2} disabled={workflowBusy} onChange={event => { setExternalFusionInstruction(event.target.value); setFusion(null); }} placeholder="例如：只复刻窗边光线与俯拍构图，主体换成玉琮香器；不要复制参考图中的花瓶。"/></label>
            <button type="button" className="primary-button prompt-fusion-action" disabled={workflowBusy || externalRecreationMode === 'selected-points' && !selectedFusionPoints.some(point => externalReverse.visualAnalysis.some(item => item.point === point))} onClick={() => void fuseReferences()}>
              <Icon name={fusionBusy ? 'clock' : 'sparkles'} size={14}/>{fusionBusy ? '正在融合反推稿与创作方向…' : fusion ? '重新融合外部参考图' : '融合成最终提示词'}
            </button>
          </>}
        </div>}
      </section>
      {fusion && <section className="prompt-fusion-result" aria-label="参考图反推与融合结果">
        <div className="prompt-fusion-step-heading"><strong>第三步 · 检查融合结果</strong><span>{fusion.fusedPrompt.length}/4000</span></div>
        <div className="prompt-fusion-analysis">{fusion.visualAnalysis.map((item, index) => <p key={`${item.point}-${index}`}><strong>{item.point}</strong><span>{item.findings}</span></p>)}</div>
        <label className="prompt-assist-description"><span>融合后的完整提示词</span><textarea value={fusion.fusedPrompt} maxLength={4000} rows={10} onChange={event => setFusion(current => current ? { ...current, fusedPrompt: event.target.value } : current)}/></label>
        {fusion.note && <small className="prompt-fusion-note">{fusion.note}</small>}
        <div className="prompt-assist-footer">
          <button type="button" className="quiet-button" disabled={workflowBusy} onClick={() => applyFusion(false)}><Icon name="check" size={15}/>应用到{mode === 'image' ? '图片' : '视频'}描述</button>
          {onGenerate && <button type="button" className="primary-button" disabled={workflowBusy} onClick={() => applyFusion(true)}><Icon name="sparkles" size={15}/>{mode === 'image' ? '采用并生图' : '采用并创建视频'}</button>}
        </div>
      </section>}
    </div>}
  </section>;
}
