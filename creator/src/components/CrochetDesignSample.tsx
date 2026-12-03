import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { Icon } from './Icon';
import FlowButton from './FlowButton';
import ImagePreviewDialog from './ImagePreviewDialog';
import './crochet-design-sample.css';

interface SampleImage {
  url?: string | null;
  prompt?: string;
  model?: string;
  status?: string;
  note?: string;
  requestId?: string;
  providerRequestId?: string | null;
  width?: number;
  height?: number;
}

interface SampleAttempt {
  state?: string;
  submittedAt?: string;
  completedAt?: string;
  httpStatus?: number;
  requestId?: string;
  providerRequestId?: string | null;
  model?: string;
  prompt?: string;
}

export interface CrochetCandidate extends SampleImage {
  id: string;
  title: string;
}

export interface CrochetSampleRecord {
  title: string;
  status?: string;
  reference: { url: string; name: string; collection?: string; sourceUrl?: string; credit?: string };
  direction: { product: string; style: string; features: string };
  initialBrief?: string;
  factoryFeedback?: string;
  reviewConfirmed?: boolean;
  candidates: CrochetCandidate[];
  selectedId?: string | null;
  lineArt?: (CrochetCandidate & { sourceCandidateId?: string }) | null;
  detail?: (CrochetCandidate & { sourceCandidateId?: string }) | null;
  productionNotes?: string[];
  generationAttempts?: Record<string, SampleAttempt>;
  followUp?: { stage: string; status: string }[];
}

const archiveSteps = ['文物原型', '候选效果图', '三视图与线稿'];
const fullSteps = ['创作方向', '候选定稿', '三视图'];
const recordTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Shanghai' });

function sampleStatus(status?: string) {
  switch (status) {
    case 'succeeded': case 'complete': case 'completed': return '已完成';
    case 'failed': return '生成失败';
    case 'running': case 'submitted': case 'submitting': return '生成中';
    case 'queued': return '排队中';
    case 'uncertain': case 'awaiting_provider': case 'awaiting_api': return '受理待确认';
    case 'partial': return '已完成部分步骤';
    default: return '待生成';
  }
}

function ImageRecord({ image, attempt, reference, label = '查看制作记录' }: { image: SampleImage; attempt?: SampleAttempt; reference: string; label?: string }) {
  const resolvedStatus = attempt?.state ?? image.status;
  const prompt = attempt?.prompt ?? image.prompt;
  const fields = [
    ['参考图', reference],
    ['模型', attempt?.model ?? image.model],
    ['生成状态', resolvedStatus && sampleStatus(resolvedStatus)],
    ['输出文件', image.width && image.height ? `${image.width} × ${image.height} · PNG` : undefined],
    ['本地请求编号', attempt?.requestId ?? image.requestId],
    ['服务请求编号', attempt?.providerRequestId ?? image.providerRequestId],
    ['响应状态', attempt?.httpStatus ? `HTTP ${attempt.httpStatus}` : undefined],
    ['提交时间（北京时间）', attempt?.submittedAt && recordTime.format(new Date(attempt.submittedAt))],
    ['完成时间（北京时间）', attempt?.completedAt && recordTime.format(new Date(attempt.completedAt))],
  ] as const;

  return <details className="crochet-sample-record">
    <summary>{label}</summary>
    <dl>{fields.map(([label, value]) => value ? <div key={label}><dt>{label}</dt><dd>{value}</dd></div> : null)}</dl>
    {image.note && <div>{image.note}</div>}
    {prompt && <><strong>实际提交的完整提示词</strong><p>{prompt}</p></>}
  </details>;
}

export default function CrochetDesignSample({ sample, onContinue, openOnMount = false }: { sample: CrochetSampleRecord; onContinue?: () => void; openOnMount?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(openOnMount);
  const [step, setStep] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  const stepsRef = useRef<HTMLElement>(null);
  const stepsFallbackRef = useRef<HTMLSpanElement>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const originImages = [{ id: 'collection-reference', name: sample.reference.name, src: sample.reference.url }];
  const chosen = sample.candidates.find(candidate => candidate.id === sample.selectedId && candidate.url);
  const lineArt = sample.lineArt;
  const detail = sample.detail;
  const steps = detail ? fullSteps : archiveSteps;
  const lineArtReference = sample.candidates.find(candidate => candidate.id === (lineArt?.sourceCandidateId ?? sample.selectedId));
  const candidateImages = sample.candidates.flatMap(candidate => candidate.url
    ? [{ id: candidate.id, name: candidate.title, src: candidate.url }]
    : []);
  const draftPreviews = [
    {
      id: 'final-color', name: '彩色定稿' + (chosen ? ' · ' + chosen.title : ''),
      label: '彩色定稿', src: chosen?.url, empty: '暂无定稿记录',
    },
    {
      id: 'final-line-art', name: '正、侧、背三视图线稿',
      label: '三视图线稿', src: lineArt?.url, empty: lineArt ? sampleStatus(lineArt.status) : '暂无三视图线稿',
    },
  ];
  const finalImages = draftPreviews.flatMap(({ id, name, src }) => src ? [{ id, name, src }] : []);
  const historicalProductImage = detail?.url ? { id: 'product-image', name: '历史商品图', src: detail.url } : undefined;
  const previewImages = step === 0 ? originImages : step === 1 ? candidateImages
    : [...finalImages, ...(historicalProductImage ? [historicalProductImage] : [])];
  const readyCount = candidateImages.length;
  const sharedCandidate = sample.candidates[0];
  const sharesCandidatePrompt = Boolean(detail && sharedCandidate?.prompt && sample.candidates.every(candidate => candidate.prompt === sharedCandidate.prompt));

  useEffect(() => {
    if (!openOnMount) return;
    const frame = requestAnimationFrame(() => sectionRef.current?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [openOnMount]);

  useEffect(() => {
    const nav = stepsRef.current;
    if (!open || !nav) return;
    const liquid = window.__workbenchLiquidMount?.(nav, stepsFallbackRef.current);
    return () => liquid?.destroy();
  }, [open]);

  const toggleSample = () => {
    if (!open) {
      setStep(0);
      setPreviewId(null);
    }
    setOpen(!open);
  };

  const changeStep = (next: number) => {
    setPreviewId(null);
    setStep(next);
  };

  return <section ref={sectionRef} className="crochet-sample" aria-label={sample.title}>
    <header className="crochet-sample-header">
      <div className="crochet-sample-title">
        <h2>{detail ? '图片创作记录' : '产品创作示例'}</h2>
        {open && <p>{sample.title}</p>}
      </div>
      <div className="crochet-sample-header-actions">
        {open && onContinue && <FlowButton onClick={() => { setOpen(false); onContinue(); }}>继续创作</FlowButton>}
        <button className="quiet-button" type="button" aria-expanded={open} aria-controls={id} onClick={toggleSample}>
          {open ? '关闭创作记录' : detail ? '查看合成流程' : '查看早期创作'}<Icon name="chevronDown" size={16} />
        </button>
      </div>
    </header>

    {open && <div id={id} className="crochet-sample-content">
      <nav ref={stepsRef} className="crochet-sample-steps" aria-label="合成示例步骤" data-liquid-appearance="primary" data-liquid-motion="fluid" data-selection-state="idle"
        style={{ '--crochet-step': step, '--crochet-step-count': steps.length } as CSSProperties}>
        <span ref={stepsFallbackRef} className="ui-nav-drop" aria-hidden="true" />
        {steps.map((label, index) => <button type="button" key={label} aria-current={step === index ? 'step' : undefined} onClick={() => changeStep(index)}>{label}</button>)}
      </nav>

      {step === 0 && <div className="crochet-sample-origin" aria-label="文物设计方向">
        <button className="crochet-sample-comparison-preview" type="button" aria-haspopup="dialog" aria-label="放大查看馆藏原图" onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          setPreviewId(originImages[0].id);
        }}>
          <img src={sample.reference.url} alt={sample.reference.name} />
          <span className="crochet-sample-preview-zoom"><Icon name="zoomIn" size={15} /></span>
        </button>
        <div>
          <h3>{sample.reference.name}</h3>
          <dl>
            {sample.reference.collection && <><dt>馆藏</dt><dd>{sample.reference.collection}</dd></>}
            <dt>产品</dt><dd>{sample.direction.product}</dd>
            <dt>风格</dt><dd>{sample.direction.style}</dd>
            <dt>沿用特征</dt><dd>{sample.direction.features}</dd>
            {sample.initialBrief && <><dt>原始需求</dt><dd>{sample.initialBrief}</dd></>}
          </dl>
          {sample.reference.credit && <p className="crochet-sample-muted">{sample.reference.credit}</p>}
          <div className="crochet-sample-actions">
            <FlowButton onClick={() => changeStep(1)}>对比候选效果图</FlowButton>
            {sample.reference.sourceUrl && <a className="quiet-button" href={sample.reference.sourceUrl} target="_blank" rel="noreferrer">图像来源</a>}
          </div>
        </div>
      </div>}

      {step === 1 && <div className="crochet-sample-candidates" aria-label="候选效果图">
        <div className="crochet-sample-candidate-grid">
          {sample.candidates.map(candidate => <article className="crochet-sample-candidate" key={candidate.id}>
            <div className="crochet-sample-candidate-card" data-selected={sample.selectedId === candidate.id}>
              {candidate.url ? <button className="crochet-sample-candidate-preview" type="button" aria-haspopup="dialog"
                aria-label={'放大查看：' + candidate.title} title="放大查看" onClick={event => {
                  event.currentTarget.focus({ preventScroll: true });
                  setPreviewId(candidate.id);
                }}>
                <img src={candidate.url} alt="" loading="lazy" />
                <span className="crochet-sample-preview-zoom"><Icon name="zoomIn" size={15} /></span>
              </button> : <span className="crochet-sample-placeholder"><Icon name="image" size={22} />{sampleStatus(candidate.status)}</span>}
              <div className="crochet-sample-candidate-caption">
                <strong>{candidate.title}</strong>
                {sample.selectedId === candidate.id && <span><Icon name="check" size={14} />原定稿</span>}
              </div>
            </div>
            {!sharesCandidatePrompt && <ImageRecord image={candidate} attempt={sample.generationAttempts?.[candidate.id]} reference={sample.reference.name} />}
          </article>)}
        </div>
        {sharesCandidatePrompt && <ImageRecord image={sharedCandidate} attempt={sample.generationAttempts?.[sharedCandidate.id]} reference={sample.reference.name} label="查看三张候选共用的原提示词" />}
        {!readyCount && <p className="crochet-sample-muted">效果图{sampleStatus(sample.status)}</p>}
        <div className="crochet-sample-actions">
          <FlowButton onClick={() => changeStep(2)}>查看三视图与线稿</FlowButton>
        </div>
      </div>}

      {step === 2 && <div className="crochet-sample-final" aria-label="三视图与线稿">
        {sample.factoryFeedback && <section className="crochet-sample-notes"><h3>打样修改意见</h3><p>{sample.factoryFeedback}</p></section>}
        <div className="crochet-sample-comparison">
          {draftPreviews.map(image => <figure key={image.id} className={image.id === 'final-line-art' ? 'crochet-sample-line-art' : undefined}>
            <figcaption>{image.name}</figcaption>
            {image.src ? <button className="crochet-sample-comparison-preview" type="button" aria-haspopup="dialog"
              aria-label={'放大查看' + image.label} title="放大查看" onClick={event => {
                event.currentTarget.focus({ preventScroll: true });
                setPreviewId(image.id);
              }}>
              <img src={image.src} alt="" loading="lazy" />
              <span className="crochet-sample-preview-zoom"><Icon name="zoomIn" size={15} /></span>
            </button> : <p className="crochet-sample-placeholder">{image.empty}</p>}
          </figure>)}
        </div>
        {lineArt && <ImageRecord image={lineArt} attempt={sample.generationAttempts?.[lineArt.id]} reference={lineArtReference?.title ?? '彩色定稿'} label="查看三视图原提示词" />}
        <div className="crochet-sample-actions">
          {lineArt?.url && <a className="primary-button" href={lineArt.url} download><Icon name="download" size={16} />下载线稿</a>}
          {chosen?.url && <a className="quiet-button" href={chosen.url} download><Icon name="download" size={16} />下载彩稿</a>}
          <FlowButton variant="quiet" direction="back" onClick={() => changeStep(1)}>返回候选图</FlowButton>
        </div>
        {!!sample.productionNotes?.length && <section className="crochet-sample-notes" aria-label="打样与交付备注">
          <h3>打样与交付备注</h3>
          <ul>{sample.productionNotes.map(note => <li key={note}>{note}</li>)}</ul>
        </section>}
        {!!sample.followUp?.length && <section className="crochet-sample-notes" aria-label="后续阶段存档">
          <h3>后续阶段存档</h3>
          <dl>{sample.followUp.map(({ stage, status }) => <div key={stage}><dt>{stage}</dt><dd>{status}</dd></div>)}</dl>
        </section>}
        {detail && historicalProductImage && <details className="crochet-sample-record">
          <summary>历史商品图</summary>
          <div className="crochet-sample-comparison">
            <button className="crochet-sample-comparison-preview" type="button" aria-haspopup="dialog" aria-label="放大查看历史商品图"
              onClick={event => { event.currentTarget.focus({ preventScroll: true }); setPreviewId(historicalProductImage.id); }}>
              <img src={historicalProductImage.src} alt="历史商品图" loading="lazy" />
              <span className="crochet-sample-preview-zoom"><Icon name="zoomIn" size={15} /></span>
            </button>
          </div>
          <ImageRecord image={detail} attempt={sample.generationAttempts?.[detail.id]} reference={chosen?.title ?? '彩色定稿'} label="查看商品图原提示词" />
          <a className="quiet-button" href={historicalProductImage.src} download><Icon name="download" size={16} />下载商品图</a>
        </details>}
      </div>}
      <ImagePreviewDialog images={previewImages} activeId={previewId} onActiveChange={setPreviewId} imageLabel="创作图片" />
    </div>}
  </section>;
}
