import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Icon } from './Icon';
import { SphereLoader } from './SphereLoader';
import ClickSparkSection from './ClickSparkSection';
import FlowButton from './FlowButton';
import ImagePreviewDialog from './ImagePreviewDialog';
import SelectMenu from './SelectMenu';
import type { SelectMenuOption } from './SelectMenu';
import { makeNode, type JmEdge, type JmNode, type JmNodeStatus } from '../jimengDemo';
import type { RenderWorkflowCanvas, WorkflowCanvasAction, WorkflowCanvasModel } from '../workflowCanvas';
import type { CulturalProductStage } from '../types';
import './cultural-product-workflow.css';

type WorkflowImage = { id: string; name: string; src: string; prompt?: string; tags?: string[]; fileName?: string };
type RunKey = Exclude<CulturalProductStage, 'detail'>;

export interface CulturalProductRun {
  status: 'idle' | 'queued' | 'running' | 'awaiting_api' | 'succeeded' | 'failed';
  images: WorkflowImage[];
  prompt?: string;
  progress?: number;
  error?: string;
}

interface CulturalProductWorkflowProps {
  renderCanvas?: RenderWorkflowCanvas;
  workflowKey?: string;
  initialStage?: CulturalProductStage;
  relic: { id: string; name: string; src?: string; culture?: string; date?: string; material?: string } | null;
  product: string;
  style: string;
  direction: string;
  runs: Record<RunKey, CulturalProductRun>;
  prompts?: Partial<Record<RunKey, string>>;
  onPromptChange?: (stage: RunKey, prompt: string) => void;
  selectedId: string | null;
  feedback: string;
  onDirectionChange: (value: string) => void;
  onSelect: (id: string) => void;
  onFeedbackChange: (value: string) => void;
  onBrowseRelics: () => void;
  onNewDraft?: () => void;
  onGenerateEffects: (promptOverride?: string) => void;
  onGenerateTurnaround: (promptOverride?: string) => void;
  onGenerateLineArt: (promptOverride?: string) => void;
  productOptions?: SelectMenuOption[];
  styleOptions?: SelectMenuOption[];
  productValue?: string;
  styleValue?: string;
  onProductChange?: (value: string) => void;
  onStyleChange?: (value: string) => void;
  shopNotes?: string;
  onShopNotesChange?: (value: string) => void;
  refinedFile?: { name: string; src: string } | null;
  onRefinedFileChange?: (file: File) => Promise<void>;
  reviewNotes?: string;
  onReviewNotesChange?: (value: string) => void;
  reviewConfirmed?: boolean;
  onConfirmReview?: () => void;
}

const stages = ['创作方向', '候选定稿', '三视图'];

export function isPending(run: CulturalProductRun) {
  // awaiting_api（受理待确认）是未决终态而非进行中：计入 busy 会把全部阶段按钮永久锁死。
  return run.status === 'queued' || run.status === 'running';
}

function RunStatus({ run }: { run: CulturalProductRun }) {
  if (run.status === 'idle' || run.status === 'succeeded') return null;
  if (run.status === 'failed') {
    return <p className="cultural-workflow-status is-error" role="alert"><Icon name="alert" size={16} />{run.error || '生成失败，可以重新提交。'}</p>;
  }
  if (run.status === 'awaiting_api') {
    return <p className="cultural-workflow-status" role="status"><Icon name="clock" size={16} />{run.error || '等待服务商确认任务受理。'}</p>;
  }
  const progress = typeof run.progress === 'number' && Number.isFinite(run.progress)
    ? Math.min(100, Math.max(0, Math.round(run.progress))) : undefined;
  return <div className="cultural-workflow-job">
    <p className="cultural-workflow-status" role="status"><Icon name="clock" size={16} />{run.status === 'queued' ? '排队中' : '生成中'}{progress !== undefined && ` ${progress}%`}</p>
    <progress aria-label="生成进度" max={100} value={progress} />
  </div>;
}

function RunRecord({ prompt, override, onOverrideChange, disabled }: {
  prompt?: string;
  override: string;
  onOverrideChange: (value: string) => void;
  disabled: boolean;
}) {
  const id = useId();
  return <details className="cultural-workflow-disclosure">
    <summary>{prompt ? '查看或修改提示词' : '自定义提示词'}</summary>
    {prompt && <p className="cultural-workflow-prompt">{prompt}</p>}
    <label htmlFor={id}>下次生成使用的提示词</label>
    <textarea id={id} rows={3} maxLength={4000} value={override} disabled={disabled}
      onChange={event => onOverrideChange(event.target.value)} placeholder="留空由 AI 生成" />
    {prompt && !override && <button className="quiet-button" type="button" disabled={disabled} onClick={() => onOverrideChange(prompt.slice(0, 4000))}>
      <Icon name="copy" size={15} />填入本次提示词
    </button>}
  </details>;
}

export default function CulturalProductWorkflow(props: CulturalProductWorkflowProps) {
  return <CulturalProductWorkspace key={props.workflowKey ?? props.relic?.id} {...props} />;
}

function CulturalProductWorkspace({
  renderCanvas, workflowKey, initialStage, relic, product, style, direction, runs, prompts, onPromptChange, selectedId, feedback, onDirectionChange, onSelect,
  onFeedbackChange, onBrowseRelics, onNewDraft, onGenerateEffects, onGenerateTurnaround, onGenerateLineArt,
  productOptions, styleOptions, productValue, styleValue, onProductChange, onStyleChange,
  reviewNotes, onReviewNotesChange,
}: CulturalProductWorkflowProps) {
  const id = useId();
  const { ideation, turnaround, lineart } = runs;
  const selected = ideation.images.find(image => image.id === selectedId);
  const turnaroundReady = turnaround.status === 'succeeded' && turnaround.images.length > 0;
  const lineartReady = lineart.status === 'succeeded' && lineart.images.length > 0;
  const [stage, setStage] = useState(() => initialStage ? ({ ideation: 0, turnaround: 2, lineart: 2, detail: 2 })[initialStage]
    : lineartReady || lineart.status !== 'idle' || turnaround.status !== 'idle' || selected ? 2
      : ideation.status !== 'idle' ? 1 : 0);
  const [preview, setPreview] = useState<{ images: WorkflowImage[]; activeId: string } | null>(null);
  const [roundCaption, setRoundCaption] = useState('');
  const roundTimer = useRef<number | undefined>(undefined);
  const [drafts, setDrafts] = useState<Partial<Record<RunKey, { value: string; scope: string }>>>({});
  const navRef = useRef<HTMLElement>(null);
  const fallbackRef = useRef<HTMLSpanElement>(null);
  const stageHeadingRef = useRef<HTMLHeadingElement>(null);
  const wantsHeadingFocus = useRef(false);
  const busy = Boolean(roundCaption) || Object.values(runs).some(isPending);
  const effectReached = ideation.status !== 'idle';
  const furthest = lineartReady || lineart.status !== 'idle' || turnaround.status !== 'idle' || selected ? 2 : effectReached ? 1 : 0;
  const activeStage = Math.min(stage, furthest);
  const canGenerateEffects = !busy && Boolean(relic && (direction.trim() || product.trim() || ideation.images.length));
  const promptScopes = {
    ideation: relic?.id ?? '',
    turnaround: selectedId ?? '',
    lineart: turnaround.images[0]?.id ?? '',
  };
  const draftFor = (key: RunKey) => {
    if (onPromptChange) return prompts?.[key] ?? '';
    const draft = drafts[key];
    return draft?.scope === promptScopes[key] ? draft.value : '';
  };
  const updatePrompt = (key: RunKey, value: string) => {
    if (onPromptChange) onPromptChange(key, value);
    else setDrafts(current => ({ ...current, [key]: { value, scope: promptScopes[key] } }));
  };
  const promptOverride = (key: RunKey) => draftFor(key).trim() || undefined;
  const promptRecord = (key: RunKey) => <RunRecord prompt={runs[key].prompt} override={draftFor(key)} disabled={busy}
    onOverrideChange={value => updatePrompt(key, value)} />;

  useEffect(() => {
    if (!navRef.current) return;
    const liquid = window.__workbenchLiquidMount?.(navRef.current, fallbackRef.current);
    return () => liquid?.destroy();
  }, []);

  useEffect(() => () => window.clearTimeout(roundTimer.current), []);

  useEffect(() => {
    if (wantsHeadingFocus.current && !roundCaption) {
      stageHeadingRef.current?.focus({ preventScroll: true });
      wantsHeadingFocus.current = false;
    }
  }, [activeStage, roundCaption]);

  const runRound = (caption: string, run: () => void) => {
    if (busy || roundTimer.current !== undefined) return;
    setRoundCaption(caption);
    roundTimer.current = window.setTimeout(() => {
      roundTimer.current = undefined;
      setRoundCaption('');
    }, 3000 + Math.floor(Math.random() * 3001));
    run();
  };

  const goTo = (next: number) => {
    if (next === activeStage) return;
    wantsHeadingFocus.current = true;
    setStage(next);
  };

  const startEffects = () => {
    if (!canGenerateEffects) return;
    runRound('正在准备候选图…', () => {
      onGenerateEffects(promptOverride('ideation'));
      goTo(1);
    });
  };
  const startTurnaround = () => runRound('正在准备彩色三视图…', () => onGenerateTurnaround(promptOverride('turnaround')));
  const startLineArt = () => runRound('正在准备三视图线稿…',
    () => onGenerateLineArt(promptOverride('lineart')));
  const imagePreview = (image: WorkflowImage, images: WorkflowImage[] = [image]) => <button
    type="button" className="cultural-workflow-preview" aria-haspopup="dialog" aria-label={`放大查看${image.name}`}
    title={`放大查看${image.name}`} onClick={event => {
      event.currentTarget.focus({ preventScroll: true });
      setPreview({ images, activeId: image.id });
    }}>
    <img src={image.src} alt="" loading="lazy" />
    <span aria-hidden="true"><Icon name="zoomIn" size={16} /></span>
  </button>;

  const files = (images: WorkflowImage[], showDownload = true) => <div className="cultural-workflow-files">
    {images.map(image => <figure key={image.id}>
      {imagePreview(image, images)}
      <figcaption>
        <span>{image.name}</span>
        {showDownload && <a href={image.src} download={image.fileName || true} title={`下载${image.name}`} aria-label={`下载${image.name}`}>
          <Icon name="download" size={16} />
        </a>}
      </figcaption>
    </figure>)}
  </div>;

  const colorViews = turnaround.images.map(image => ({ ...image, name: '彩色三视图' }));
  const lineArtViews = lineart.images.map(image => ({ ...image, name: '三视图线稿' }));
  const chooseCandidate = (imageId: string) => {
    if (imageId === selectedId) { goTo(2); return; }
    runRound('正在准备三视图…', () => {
      onSelect(imageId);
      goTo(2);
    });
  };
  const canvasModel = (): WorkflowCanvasModel => {
    const nodes: JmNode[] = [];
    const edges: JmEdge[] = [];
    const actions: WorkflowCanvasAction[] = [];
    const nodeActions: NonNullable<WorkflowCanvasModel['nodeActions']> = {};
    const nodePrompts: NonNullable<WorkflowCanvasModel['nodePrompts']> = {};
    const action = (label: string, run: () => void, disabled = false, primary = false, kind?: WorkflowCanvasAction['kind']): WorkflowCanvasAction => ({
      label, run, disabled, primary, kind,
    });
    const promptNode = (key: RunKey, title: string, x = 60) => {
      const prompt = draftFor(key) || runs[key].prompt || (key === 'ideation' ? direction : '');
      const node = makeNode('text', x, 54, { id: `product-prompt-${key}`, title, prompt, w: 360, h: 286, status: prompt ? 'done' : 'idle' });
      nodes.push(node);
      nodePrompts[node.id] = { value: prompt, change: value => updatePrompt(key, value) };
      return node.id;
    };
    const status = (run: CulturalProductRun): JmNodeStatus => {
      if (run.status === 'awaiting_api') return 'awaiting';
      if (isPending(run)) return 'running';
      if (run.status === 'failed') return 'failed';
      return run.status === 'succeeded' ? 'done' : 'idle';
    };
    const imageNode = (id: string, title: string, x: number, image?: WorkflowImage, run?: CulturalProductRun) => {
      nodes.push(makeNode('image', x, 54, {
        id, title, src: image?.src, assetId: image?.id, w: 355, h: 330, status: image ? 'done' : run ? status(run) : 'idle',
        progress: run?.progress, error: run?.error,
      }));
      return id;
    };
    const link = (from: string, to: string) => edges.push({ id: `${from}-${to}`, from, to });
    let busyLabel: string | undefined;
    let focusId: string | undefined;

    if (activeStage === 0) {
      const brief = promptNode('ideation', '创作描述', relic?.src ? 460 : 60);
      if (relic?.src) link(imageNode('product-relic', '文物原型', 60, { id: relic.id, name: relic.name, src: relic.src }), brief);
      else focusId = brief;
      actions.push(action('选择文物', onBrowseRelics, busy), action(effectReached ? '重新生成候选图' : '生成候选图', startEffects, !canGenerateEffects, true));
    } else if (activeStage === 1) {
      const candidates = ideation.images.slice(0, 3);
      if (candidates.length) {
        candidates.forEach((candidate, index) => {
          const candidateNode = imageNode(`product-candidate-${index + 1}`, `候选 ${index + 1} · ${candidate.name}`, 60 + index * 400, candidate);
          nodeActions[candidateNode] = [action(candidate.id === selectedId ? '查看已采用方案' : `采用候选 ${index + 1}`, () => chooseCandidate(candidate.id), busy, true)];
        });
      } else {
        focusId = imageNode('product-candidates-pending', '候选效果图', 60, undefined, ideation);
      }
      actions.push(action('重新生成候选图', startEffects, !canGenerateEffects, true));
      if (isPending(ideation)) busyLabel = '正在准备候选图…';
    } else if (activeStage === 2) {
      const nextStage = turnaroundReady ? 'lineart' : 'turnaround';
      const brief = promptNode(nextStage, turnaroundReady ? '黑白线稿提示词' : '彩色三视图提示词');
      const output = imageNode('product-lineart', '黑白三视图线稿', 465, lineart.images[0], lineart);
      link(brief, output);
      actions.push(action(turnaroundReady ? '重新生成彩色三视图' : '生成彩色三视图',
        startTurnaround, busy || !selected, !turnaroundReady && !lineartReady));
      if (turnaroundReady) actions.push(action(lineartReady ? '重新生成线稿' : '生成线稿',
        startLineArt, busy, !lineartReady));
      if (isPending(turnaround)) busyLabel = '正在生成彩色三视图…';
      else if (isPending(lineart)) busyLabel = '正在生成黑白线稿…';
    }
    return {
      id: `product-${workflowKey ?? id}`, title: relic?.name || '文创设计', stage: `product-${activeStage}`,
      stageLabel: stages[activeStage], nodes, edges, actions, nodeActions, nodePrompts, focusId, busyLabel,
    };
  };

  return <ClickSparkSection className="cultural-workflow" aria-labelledby={`${id}-title`}>
    {roundCaption && <SphereLoader caption={roundCaption} word="处理中" />}
    <header className="cultural-workflow-header">
      <h2 id={`${id}-title`}>文创设计</h2>
      <div className="cultural-workflow-object">
        {relic?.src && <div className="cultural-workflow-object-image">
          {imagePreview({ id: relic.id, name: relic.name, src: relic.src })}
        </div>}
        <div className="cultural-workflow-object-label">
          <strong>{relic?.name || '选择文物'}</strong>
          {relic && <span>{[relic.culture, relic.date, relic.material].filter(Boolean).join(' · ')}</span>}
        </div>
        <button type="button" className="quiet-button" onClick={onBrowseRelics} disabled={busy}>
          <Icon name="grid" size={16} />{relic ? '更换文物' : '打开文物墙'}
        </button>
        {onNewDraft && <button type="button" className="quiet-button" onClick={onNewDraft} disabled={busy} title="清空当前文物与参考图，回到选择文物状态；旧任务与成果保留在任务记录中">
          <Icon name="sparkles" size={16} />开始新创作
        </button>}
      </div>
    </header>

    <nav ref={navRef} className="cultural-workflow-steps" aria-label="文创设计步骤"
      data-liquid-appearance="primary" data-liquid-motion="fluid" data-selection-state="idle"
      style={{ '--cultural-active-step': activeStage } as CSSProperties}>
      <span ref={fallbackRef} className="ui-nav-drop" aria-hidden="true" />
      {stages.map((label, index) => <button key={label} type="button" disabled={Boolean(roundCaption) || index > furthest}
        aria-current={activeStage === index ? 'step' : undefined} onClick={() => goTo(index)}>{label}</button>)}
    </nav>

    {renderCanvas?.(canvasModel())}
    <div className="cultural-workflow-stage" key={activeStage} aria-busy={busy} data-revealing={Boolean(roundCaption)}>
      <h3 ref={stageHeadingRef} tabIndex={-1} className={renderCanvas ? 'cultural-workflow-sr-only' : undefined}>{stages[activeStage]}</h3>

      {activeStage === 0 && <>
        <form className="cultural-workflow-composer" onSubmit={event => { event.preventDefault(); startEffects(); }}>
          <label htmlFor={`${id}-direction`} className="cultural-workflow-sr-only">创作方向</label>
          <textarea id={`${id}-direction`} value={direction} onChange={event => onDirectionChange(event.target.value)}
            disabled={busy} rows={2} maxLength={2000} placeholder="描述你想做的文创产品" />
          <div className="cultural-workflow-actions">
            {direction.trim() && (product || style) && <span className="cultural-workflow-caption">{[product, style].filter(Boolean).join(' · ')}</span>}
            {!renderCanvas && <button className="primary-button" type="submit" data-click-spark disabled={!canGenerateEffects}>
              <Icon name="sparkles" size={16} /><span>{effectReached ? '重新生成候选图' : '生成候选图'}</span>
            </button>}
          </div>
        </form>
        {(productOptions && onProductChange || styleOptions && onStyleChange) && <details className="cultural-workflow-disclosure">
          <summary>调整产品与风格</summary>
          <div className="cultural-workflow-options">
            {productOptions && onProductChange && <SelectMenu label="产品类型" value={productValue ?? product} options={[{ value: '', label: '自动判断产品' }, ...productOptions]} onChange={onProductChange} disabled={busy} />}
            {styleOptions && onStyleChange && <SelectMenu label="设计风格" value={styleValue ?? style} options={[{ value: '', label: '自动判断风格' }, ...styleOptions]} onChange={onStyleChange} disabled={busy} />}
          </div>
        </details>}
        {promptRecord('ideation')}
      </>}

      {activeStage === 1 && <>
        <RunStatus run={ideation} />
        {!renderCanvas && ideation.images.length > 0 && <div className="cultural-workflow-candidates">
          {ideation.images.map(image => <article key={image.id} data-selected={image.id === selectedId}>
            {imagePreview(image, ideation.images)}
            <div className="cultural-workflow-candidate-label">
              <span>{image.name}</span>
              <button className="quiet-button" type="button" disabled={busy}
                aria-label={`采用${image.name}`} aria-pressed={image.id === selectedId}
                onClick={() => chooseCandidate(image.id)}>
                <Icon name={image.id === selectedId ? 'check' : 'chevronRight'} size={15} />
                {image.id === selectedId ? '已定稿' : '采用'}
              </button>
            </div>
            {image.prompt && <button className="quiet-button" type="button" disabled={busy}
              onClick={() => { updatePrompt('ideation', image.prompt ?? ''); goTo(0); }}>编辑这张图的提示词</button>}
          </article>)}
        </div>}
        {onReviewNotesChange && ideation.images.length > 0 && <details className="cultural-workflow-disclosure">
          <summary>选稿意见</summary>
          <label htmlFor={`${id}-review-notes`} className="cultural-workflow-sr-only">选稿意见</label>
          <textarea id={`${id}-review-notes`} rows={2} maxLength={2000} value={reviewNotes ?? ''} onChange={event => onReviewNotesChange(event.target.value)}
            disabled={busy} placeholder="产品、视频、直播或美工意见" />
        </details>}
        {promptRecord('ideation')}
        <div className="cultural-workflow-actions">
          <FlowButton variant="quiet" direction="back" onClick={() => goTo(0)}>调整方向</FlowButton>
          {!renderCanvas && effectReached && <button className="primary-button" type="button" data-click-spark disabled={!canGenerateEffects} onClick={startEffects}>
            <Icon name="refresh" size={16} /><span>{ideation.status === 'failed' ? '重试生成' : '重新生成候选图'}</span>
          </button>}
        </div>
      </>}

      {activeStage === 2 && <>
        {!renderCanvas && (colorViews.length > 0 || lineArtViews.length > 0) && files([...colorViews, ...lineArtViews], false)}
        <RunStatus run={turnaround} />
        <RunStatus run={lineart} />
        <details className="cultural-workflow-disclosure">
          <summary>甲方或工厂修改意见（选填）</summary>
          <label htmlFor={`${id}-feedback`} className="cultural-workflow-sr-only">甲方或工厂修改意见</label>
          <textarea id={`${id}-feedback`} value={feedback} onChange={event => onFeedbackChange(event.target.value)}
            rows={2} maxLength={2000} disabled={busy} placeholder="例如：项圈正面只保留三个花纹" />
        </details>
        {promptRecord(turnaroundReady ? 'lineart' : 'turnaround')}
        {!renderCanvas && <div className="cultural-workflow-actions">
          <button className={turnaroundReady || lineartReady ? 'quiet-button' : 'primary-button'} type="button" disabled={!selected || busy} onClick={startTurnaround}>
            <Icon name={turnaroundReady ? 'refresh' : 'sparkles'} size={16} />{turnaroundReady ? '重新生成彩色三视图' : '生成彩色三视图'}
          </button>
          {turnaroundReady && <button className={lineartReady ? 'quiet-button' : 'primary-button'} type="button" disabled={busy} onClick={startLineArt}>
            <Icon name={lineartReady ? 'refresh' : 'sparkles'} size={16} />{lineartReady ? '重新生成线稿' : feedback.trim() ? '按意见生成线稿' : '生成线稿'}
          </button>}
          {colorViews.map(image => <a className="quiet-button" key={image.id} href={image.src} download={image.fileName || true}>
            <Icon name="download" size={16} />保存彩色三视图
          </a>)}
          {lineArtViews.map(image => <a className="primary-button" key={image.id} href={image.src} download={image.fileName || true}>
            <Icon name="download" size={16} />保存线稿
          </a>)}
        </div>}
      </>}
    </div>

    <ImagePreviewDialog images={preview?.images ?? []} activeId={preview?.activeId ?? null}
      onActiveChange={activeId => setPreview(current => activeId && current ? { ...current, activeId } : null)} imageLabel="设计图" />
  </ClickSparkSection>;
}
