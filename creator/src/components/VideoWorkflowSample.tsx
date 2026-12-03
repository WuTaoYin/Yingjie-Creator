import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { videoProcessExample, multiShotExample, productVideoExample, type VideoSample } from '../data/productVideoExample';
import type { Asset } from '../types';
import { createSampleWorkflowData, currentSampleVideoGeneration } from '../videoWorkflowSample';
import { clipMediaUrl } from '../shotVideoWorkflow';
import { videoCanvasNodeId, videoWorkflowCanvasGraph } from '../videoWorkflowCanvas';
import type { RenderWorkflowCanvas } from '../workflowCanvas';
import FlowButton from './FlowButton';
import { Icon } from './Icon';
import ImagePreviewDialog from './ImagePreviewDialog';
import './video-workflow-sample.css';

export default function VideoWorkflowSample({ onLoad }: { onLoad: (record: VideoSample) => void }) {
  return <div className="video-sample-entries" role="group" aria-label="视频创作记录">
    <span>合成示例</span>
    <FlowButton variant="quiet" onClick={() => onLoad(videoProcessExample)}>短片工作流</FlowButton>
    <FlowButton variant="quiet" onClick={() => onLoad(multiShotExample)}>多镜头示例</FlowButton>
    <FlowButton variant="quiet" onClick={() => onLoad(productVideoExample)}>产品镜头示例</FlowButton>
  </div>;
}

const stageLabels = ['生剧本', '看分镜', '生图片', '生视频'];
const stages = ['screenplay', 'storyboard', 'image', 'video'] as const;
const statusLabels = { planned: '计划', submitting: '提交中', queued: '排队', running: '生成中', succeeded: '已完成', failed: '失败', uncertain: '受理待确认' };

type PreviewImage = Pick<Asset, 'id' | 'name' | 'src'>;
type RecordedRequest = { model?: string; taskId: string | null; prompt?: string; message?: string; referenceIds?: string[]; createdAt?: string; updatedAt?: string };

function RequestRecord({ label, request, assets, open, promptLabel = '实际提交的完整提示词' }: {
  label: string; request: RecordedRequest; assets: Asset[]; open?: boolean; promptLabel?: string;
}) {
  return <details className="workflow-sample-record" open={open}>
    <summary>{label}</summary>
    <dl className="video-sample-facts">
      {request.model && <><dt>模型</dt><dd>{request.model}</dd></>}
      <dt>任务编号</dt><dd>{request.taskId || '原记录未保存'}</dd>
      {request.referenceIds && <><dt>提交参考</dt><dd>{request.referenceIds.length
        ? request.referenceIds.map(id => assets.find(asset => asset.id === id)?.name || id).join('、') : '无'}</dd></>}
      {request.createdAt && <><dt>创建时间</dt><dd><time dateTime={request.createdAt}>{new Date(request.createdAt).toLocaleString('zh-CN')}</time></dd></>}
      {request.updatedAt && <><dt>更新时间</dt><dd><time dateTime={request.updatedAt}>{new Date(request.updatedAt).toLocaleString('zh-CN')}</time></dd></>}
    </dl>
    {request.message && <p>{request.message}</p>}
    {request.prompt && <label><span>{promptLabel}</span><textarea rows={6} readOnly value={request.prompt}/></label>}
  </details>;
}

export function VideoWorkflowSampleArchive({ record, assets, onClose, onFork, canFork, openingStage = 0, openingShot, renderCanvas }: {
  record: VideoSample; assets: Asset[]; onClose: () => void; onFork: () => void; canFork: boolean; openingStage?: number; openingShot?: string;
  renderCanvas?: RenderWorkflowCanvas;
}) {
  const [stage, setStage] = useState(openingStage);
  const [preview, setPreview] = useState<{ activeId: string; images: PreviewImage[] } | null>(null);
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const handoffRef = useRef<HTMLDivElement>(null);
  const stepsRef = useRef<HTMLElement>(null);
  const dropRef = useRef<HTMLSpanElement>(null);
  const data = createSampleWorkflowData(record);
  const generation = currentSampleVideoGeneration(record);
  const isLiveRecord = record.version === videoProcessExample.version;
  const shotImages = record.shots.flatMap(shot => shot.status === 'succeeded' && shot.file ? [{ id: shot.assetId, name: shot.title, src: shot.file }] : []);
  const refs = data.selectedReferenceIds.flatMap(id => {
    const asset = assets.find(item => item.id === id && item.type === 'image');
    return asset ? [asset] : [];
  });
  const recordedShot = (id: string) => record.shots.find(shot => shot.id === id);
  const phase = stages[stage] ?? 'screenplay';
  const graph = renderCanvas && phase === 'video' ? videoWorkflowCanvasGraph({
    phase, title: record.title, screenplay: data.screenplay, storyboard: data.storyboard, running: false,
    imagePrompt: id => recordedShot(id)?.prompt,
    videoPrompt: id => record.clipVideos?.find(clip => clip.shotId === id)?.prompt,
    videoModel: generation.model, motion: id => data.motionByShot[id],
    stillFor: id => {
      const image = assets.find(asset => asset.id === data.imageByShot[id]);
      const shot = recordedShot(id);
      return image || (shot?.status === 'succeeded' && shot.file ? { src: shot.file, tags: [] } : undefined);
    },
    imageTaskFor: id => {
      const shot = recordedShot(id);
      return shot && {
        status: shot.status === 'uncertain' ? 'awaiting_provider' : shot.status === 'submitting' ? 'running' : shot.status,
        progress: shot.progress, error: shot.status === 'failed' ? shot.message : undefined,
      };
    },
    imageBusyShot: null, imageErrorFor: () => '', videoBusyShot: null,
    clipFor: id => data.clipTasks[id], clipUrlFor: id => clipMediaUrl(data.clipTasks[id]),
  }) : undefined;

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    headingRef.current?.scrollIntoView({ block: 'nearest' });
    const nav = stepsRef.current;
    if (!nav) return;
    const liquid = window.__workbenchLiquidMount?.(nav, dropRef.current);
    return () => liquid?.destroy();
  }, []);

  useLayoutEffect(() => {
    const nav = stepsRef.current;
    const drop = dropRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!nav || !drop || !active) return;
    const update = () => {
      const bounds = nav.getBoundingClientRect();
      const rect = active.getBoundingClientRect();
      drop.style.width = `${rect.width}px`;
      drop.style.height = `${rect.height}px`;
      drop.style.transform = `translate(${rect.left - bounds.left - nav.clientLeft}px, ${rect.top - bounds.top - nav.clientTop}px)`;
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(nav);
    resize.observe(active);
    return () => resize.disconnect();
  }, [stage]);

  function previewImage(image: PreviewImage, images: PreviewImage[], className?: string) {
    return <button key={image.id} type="button" className={className} aria-haspopup="dialog" aria-label={`查看大图：${image.name}`} onClick={event => {
      event.currentTarget.focus({ preventScroll: true });
      setPreview({ activeId: image.id, images });
    }}><img src={image.src} alt=""/><span>{image.name}</span><Icon name="zoomIn" size={15}/></button>;
  }

  return <section className="video-workflow video-workflow-simple video-sample-archive" data-workflow-canvas={graph ? 'archive' : undefined} aria-labelledby={headingId}>
    <header className="video-simple-heading">
      <div><h2 ref={headingRef} id={headingId} tabIndex={-1}>{record.title.replace(/三镜样板$/, '三镜短片')}</h2><p>合成示例 · {record.shots.length} 镜 · 逐镜素材可在剪映重剪</p></div>
      <div className="video-simple-actions">
        <FlowButton variant="quiet" direction="back" onClick={onClose}>返回当前创作</FlowButton>
        <FlowButton onClick={onFork} disabled={!canFork}>继续创作</FlowButton>
      </div>
    </header>
    <nav ref={stepsRef} className="video-workflow-steps" aria-label="合成示例步骤" data-liquid-appearance="primary" data-liquid-motion="fluid" data-selection-state="idle">
      <span ref={dropRef} className="ui-nav-drop" aria-hidden="true"/>
      {stageLabels.map((label, index) => <button key={label} className={stage === index ? 'active' : ''} type="button" aria-current={stage === index ? 'step' : undefined} onClick={() => setStage(index)}><span aria-hidden="true">{index + 1}</span><strong>{label}</strong></button>)}
    </nav>
    {graph && renderCanvas?.({
      ...graph, id: `video-archive-${record.version}`, title: record.title, stage: phase, stageLabel: stageLabels[stage],
      focusId: stage === openingStage && openingShot ? videoCanvasNodeId(openingShot, 'video') : graph.focusId,
      actions: [{
        label: '查看剪映交付', primary: true,
        run: () => handoffRef.current?.scrollIntoView({ block: 'start' }),
      }],
    })}
    <div className="video-simple-stage video-sample-stage" key={stage}>
      {stage < 3 && <div className="video-simple-heading">
        <h3>{stageLabels[stage]}</h3>
        <FlowButton onClick={() => setStage(stage + 1)}>{`下一步：${stageLabels[stage + 1]}`}</FlowButton>
      </div>}
      {stage === 0 && <>
        {isLiveRecord ? <dl className="video-sample-facts"><dt>原始需求</dt><dd>{record.brief}</dd></dl> : <p>{record.brief}</p>}
        <div className="video-simple-reference">{refs.map(image => previewImage(image, refs))}</div>
        <dl className="video-sample-facts"><dt>画面比例</dt><dd>{record.video.aspectRatio}</dd><dt>成片时长</dt><dd>{data.storyboard.totalDurationSeconds} 秒</dd>
          {record.culture && <><dt>文化来源</dt><dd>{record.culture}</dd></>}
          {record.product && <><dt>产品</dt><dd>{record.product}</dd></>}
        </dl>
        <div className="video-sample-records" aria-label="历史故事稿">
          {record.screenplay && <>{data.screenplay.title !== record.title && <h4>{data.screenplay.title}</h4>}<p>{data.screenplay.logline}</p></>}
          {data.screenplay.scenes.map((scene, index) => <details className="workflow-sample-record" key={scene.id}>
            <summary>{index + 1}. {scene.title} · {scene.durationSeconds} 秒</summary>
            {(record.screenplay || record.shots[index]?.location || record.storyLocations?.[record.shots[index]?.id]) && scene.location && <p>{scene.location}</p>}
            <p>{scene.action}</p>
            {scene.narration && <p>旁白　{scene.narration}</p>}
            {scene.dialogue && <p>台词　{scene.dialogue}</p>}
          </details>)}
          {record.form && <details className="workflow-sample-record"><summary>原始剧本设置</summary>
            <dl className="video-sample-facts">
              <dt>平台</dt><dd>{record.form.platform === 'douyin' ? '抖音' : record.form.platform}</dd>
              <dt>目标时长</dt><dd>{record.form.duration} 秒</dd>
              {([['文化来源', record.form.culture], ['文创产品', record.form.product], ['受众', record.form.audience], ['叙事风格', record.form.style],
                ['必备内容', record.form.requiredDetails], ['避免内容', record.form.avoidDetails]] as const).map(([label, value]) =>
                value.trim() && <div className="video-sample-fact" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
          </details>}
          {record.screenplayTaskId && <RequestRecord label="查看剧本生成记录" request={{ taskId: record.screenplayTaskId, model: record.textModel }} assets={assets} />}
          {record.consistencyLocks.length > 0 && <details className="workflow-sample-record"><summary>制作设定</summary><ul>{record.consistencyLocks.map(lock => <li key={lock}>{lock}</li>)}</ul></details>}
          {record.provenanceNote && <p className="video-sample-provenance">{record.provenanceNote}</p>}
        </div>
      </>}
      {stage === 1 && <>
        <p>先确认逐镜文字脚本，再进入生图片。</p>
        {record.storyboardTaskId && <RequestRecord label="查看分镜脚本生成记录" request={{ taskId: record.storyboardTaskId, model: record.textModel, referenceIds: record.referenceAssetIds }} assets={assets} />}
        <div className="video-sample-records" aria-label="历史分镜脚本">
          {record.shots.map((shot, index) => <details className="workflow-sample-record" key={shot.id} open={openingStage === stage && shot.id === openingShot ? true : undefined}>
            <summary>{index + 1}. {shot.title} · {shot.durationSeconds} 秒</summary>
            <p>{shot.visual}</p>
            <p>{shot.cameraMovement}</p>
            {record.storyboard && shot.narration && <p>旁白　{shot.narration}</p>}
          </details>)}
        </div>
      </>}
      {stage === 2 && <>
        <p>每镜先生成一张静帧；确认图片后，再进入生视频。</p>
        {record.scene && <section className="video-sample-records" aria-label="共用场景参考">
          <h4>共用场景参考</h4>
          {record.scene.status === 'succeeded' && record.scene.file && <div className="video-simple-reference">{previewImage({ id: record.scene.assetId, name: record.scene.name, src: record.scene.file }, [{ id: record.scene.assetId, name: record.scene.name, src: record.scene.file }])}</div>}
          {data.sharedSceneShotIds.length > 0 && <p>用于 {record.shots.flatMap((shot, index) => data.sharedSceneShotIds.includes(shot.id) ? [`第 ${index + 1} 镜`] : []).join('、')}</p>}
          <RequestRecord label="共用场景生图记录" request={record.scene} assets={assets}/>
          {record.analysis && <details className="workflow-sample-record"><summary>原始场景分析与融合记录</summary><p>{record.analysis.reason}</p>
            <ul>{record.analysis.visualAnalysis.map(item => <li key={item.point}>{item.point}　{item.findings}</li>)}</ul>
            <label><span>融合提示词</span><textarea rows={6} readOnly value={record.analysis.fusedPrompt}/></label>
          </details>}
        </section>}
        <div className="video-simple-grid" aria-label="历史分镜图">{record.shots.map((shot, index) => <article key={shot.id} className="video-simple-shot" data-selected={shot.id === openingShot}>
          {shot.status === 'succeeded' && shot.file && previewImage({ id: shot.assetId, name: shot.title, src: shot.file }, shotImages, 'video-simple-media video-sample-shot-preview')}
          <div className="video-simple-meta"><strong>{index + 1}. {shot.title}</strong><small>{shot.durationSeconds} 秒 · {statusLabels[shot.status]}</small><p>{shot.visual}</p><p>{shot.cameraMovement}</p>
            {record.storyboard && shot.narration && <p>旁白　{shot.narration}</p>}
            <RequestRecord label="查看实际生图记录" request={shot} assets={assets} open={openingStage === stage && shot.id === openingShot ? true : undefined}/>
          </div>
        </article>)}</div>
      </>}
      {stage === 3 && <>
        <h3>{stageLabels[stage]}</h3>
        <p>{generation.model} · {generation.resolution} · {generation.aspectRatio} · 生成 {generation.generatedSeconds} 秒</p>
        <p>{generation.estimate}</p>
        <div ref={handoffRef} className="video-simple-grid" aria-label="历史逐镜视频">{record.shots.map((shot, index) => {
          const clip = record.clipVideos?.find(item => item.shotId === shot.id);
          return <article key={shot.id} className="video-simple-shot" data-selected={shot.id === openingShot}>
            {clip?.status === 'succeeded' && clip.file && <div className="video-simple-media"><video src={clip.file} poster={clip.cover || shot.file || undefined} controls playsInline preload="metadata" aria-label={shot.title + '视频'}/></div>}
            <div className="video-simple-meta"><strong>{index + 1}. {shot.title}</strong>
              <small>{clip ? `${statusLabels[clip.status]} · 生成 ${clip.seconds} 秒 · 建议保留 ${clip.trimSeconds} 秒` : '原记录未保存逐镜视频'}</small>
              {clip && <><p>{clip.model} · {clip.resolution} · {clip.aspectRatio}</p><RequestRecord label="查看实际视频请求" request={clip} assets={assets} open={openingStage === stage && shot.id === openingShot ? true : undefined}/></>}
              <div className="video-handoff-actions">
                {clip?.status === 'succeeded' && clip.file && <a className="quiet-button" href={clip.file} download={`${shot.title}.mp4`}><Icon name="download" size={14}/>下载视频</a>}
                {shot.status === 'succeeded' && shot.file && <a className="quiet-button" href={shot.file} download={`${shot.title}-分镜图.png`}><Icon name="download" size={14}/>分镜图</a>}
              </div>
            </div>
          </article>;
        })}</div>
        <p className="video-simple-caption">本工具负责剧本、分镜、生图、生视频；最终成片在剪映完成，不在应用内合成。</p>
        {record.assembly?.status === 'succeeded' && record.assembly.file && <details className="workflow-sample-record">
          <summary>查看已保存的历史成片</summary>
          <div className="video-result-preview"><video src={record.assembly.file} controls playsInline preload="metadata" aria-label="历史成片"/></div>
          <a className="quiet-button" href={record.assembly.file} download={`${record.title}.mp4`}><Icon name="download" size={15}/>下载历史成片</a>
        </details>}
      </>}
    </div>
    <ImagePreviewDialog images={preview?.images ?? []} activeId={preview?.activeId ?? null} onActiveChange={activeId => setPreview(current => current && activeId ? { ...current, activeId } : null)} imageLabel="历史参考图"/>
  </section>;
}
