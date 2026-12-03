import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Asset } from '../types';
import type { MediaTaskResult, StoryboardDraft, TaskSnapshot } from '../services/creatorApi';
import { Icon } from './Icon';
import {
  buildCanvasGraph, edgePath, fitView, graphBounds, initialView, zoomAt,
  type CanvasNode, type CanvasView, type NodeOffset,
} from '../videoCanvasGraph';
import './video-canvas.css';

type Shot = StoryboardDraft['shots'][number];
type ClipSnapshot = TaskSnapshot<MediaTaskResult> | undefined;

interface VideoCanvasProps {
  shots: Shot[];
  imageFor: (shotId: string) => Asset | undefined;
  imageTaskFor: (shotId: string) => { status?: string; progress?: number; message?: string } | undefined;
  imageErrorFor: (shotId: string) => string;
  clipFor: (shotId: string) => ClipSnapshot;
  clipUrlFor: (snapshot: ClipSnapshot) => string | undefined;
  imageBusyShot: string | null;
  batchImageBusy: boolean;
  videoBusyShot: string | null;
  batchVideoBusy: boolean;
  videoControlsBusy: boolean;
  allImagesReady: boolean;
  allClipsReady: boolean;
  pendingClipCount: number;
  hasUncertainClip: boolean;
  onGenerateImage: (shot: Shot) => void;
  onRetryUncertain: (shot: Shot) => void;
  onGenerateVideo: (shot: Shot) => void;
  onRetryUncertainVideo: (shot: Shot) => void;
  onBatchImages: () => void;
  onBatchVideos: () => void;
  onEdit: (shotId: string) => void;
  /** 生视频阶段同时展示本镜分镜图和视频。 */
  phase?: 'image' | 'video';
}

type DragState =
  | { type: 'pan'; startX: number; startY: number; viewX: number; viewY: number }
  | { type: 'node'; id: string; startX: number; startY: number; dx: number; dy: number };

const ACTIVE_IMAGE = ['queued', 'running', 'awaiting_api'];

/** 即梦式无限画布：分镜提示词→分镜图→视频 三节点链路，滚轮缩放、拖拽平移、节点可拖动。 */
export default function VideoCanvas(props: VideoCanvasProps) {
  const { shots } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [view, setView] = useState<CanvasView>({ x: 0, y: 0, zoom: 1 });
  const [offsets, setOffsets] = useState<Record<string, NodeOffset>>({});
  const { nodes, edges } = useMemo(() => buildCanvasGraph(shots), [shots]);
  const visibleNodes = useMemo(() => props.phase === 'image'
    ? nodes.filter(node => node.kind !== 'video')
    : props.phase === 'video' ? nodes.filter(node => node.kind !== 'prompt') : nodes, [nodes, props.phase]);
  const nodeById = useMemo(() => new Map(visibleNodes.map(node => [node.id, node])), [visibleNodes]);
  const bounds = useMemo(() => graphBounds(visibleNodes), [visibleNodes]);

  const fit = () => {
    const element = containerRef.current;
    if (!element) return;
    setView(fitView(visibleNodes, element.clientWidth, element.clientHeight));
  };

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    setView(initialView(visibleNodes, element.clientWidth));
  }, [visibleNodes]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      setView(current => zoomAt(current, current.zoom * factor, event.clientX - rect.left, event.clientY - rect.top));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  const zoomBy = (factor: number) => {
    const element = containerRef.current;
    if (!element) return;
    setView(current => zoomAt(current, current.zoom * factor, element.clientWidth / 2, element.clientHeight / 2));
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, a, input, select, textarea, video')) return;
    const nodeElement = target.closest('[data-canvas-node]');
    if (nodeElement && target.closest('[data-node-drag]')) {
      const id = nodeElement.getAttribute('data-canvas-node')!;
      const offset = offsets[id] ?? { dx: 0, dy: 0 };
      dragRef.current = { type: 'node', id, startX: event.clientX, startY: event.clientY, dx: offset.dx, dy: offset.dy };
    } else if (!nodeElement) {
      dragRef.current = { type: 'pan', startX: event.clientX, startY: event.clientY, viewX: view.x, viewY: view.y };
    } else {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (drag.type === 'pan') {
      setView(current => ({ ...current, x: drag.viewX + deltaX, y: drag.viewY + deltaY }));
    } else {
      setOffsets(current => ({ ...current, [drag.id]: { dx: drag.dx + deltaX / view.zoom, dy: drag.dy + deltaY / view.zoom } }));
    }
  };
  const endDrag = () => { dragRef.current = null; };

  const stopDrag = (event: React.PointerEvent) => event.stopPropagation();

  const renderNode = (node: CanvasNode) => {
    const shot = shots[node.index];
    if (!shot) return null;
    const offset = offsets[node.id] ?? { dx: 0, dy: 0 };
    const style = { left: node.x + offset.dx, top: node.y + offset.dy, width: node.w };
    if (node.kind === 'prompt') {
      const imageTask = props.imageTaskFor(shot.id);
      const imageActive = ACTIVE_IMAGE.includes(imageTask?.status || '');
      return (
        <div key={node.id} className="video-canvas-node kind-prompt" data-canvas-node={node.id} style={style}>
          <div className="video-canvas-node-head" data-node-drag>
            <strong>{node.index + 1}. {shot.title}</strong><small>{shot.durationSeconds} 秒</small>
          </div>
          <div className="video-canvas-node-body">{shot.visual}</div>
          <div className="video-canvas-node-actions" onPointerDown={stopDrag}>
            <button className="quiet-button" type="button" disabled={props.imageBusyShot !== null || props.batchImageBusy || imageActive} onClick={() => props.onGenerateImage(shot)}>
              <Icon name="sparkles" size={13} />{props.imageFor(shot.id) ? '重做本镜图' : '生成本镜图'}
            </button>
            <button className="quiet-button" type="button" onClick={() => props.onEdit(shot.id)}><Icon name="settings" size={13} />编辑</button>
          </div>
        </div>
      );
    }
    if (node.kind === 'image') {
      const still = props.imageFor(shot.id);
      const imageTask = props.imageTaskFor(shot.id);
      const imageActive = ['queued', 'running'].includes(imageTask?.status || '');
      const uncertain = imageTask?.status === 'awaiting_api' || imageTask?.status === 'awaiting_provider';
      const error = props.imageErrorFor(shot.id);
      const status = still ? '已就绪' : imageActive ? '生成中' : uncertain ? '受理待确认' : error || imageTask?.status === 'failed' ? '生成失败' : '待生成';
      return (
        <div key={node.id} className="video-canvas-node kind-image" data-canvas-node={node.id} style={style}>
          <div className="video-canvas-node-head" data-node-drag>
            <strong>分镜图 · 镜{node.index + 1}</strong><small>{status}</small>
          </div>
          <div className="video-canvas-node-media">
            {still ? <img src={still.src} alt={shot.title + '分镜图'} loading="lazy" /> : <Icon name="image" size={20} />}
          </div>
          {imageTask && (imageTask.status === 'failed' || uncertain) && <div className="video-canvas-node-error" role="status">{props.imageErrorFor(shot.id) || imageTask.message}</div>}
          <div className="video-canvas-node-actions" onPointerDown={stopDrag}>
            <button className="quiet-button" type="button" disabled={props.imageBusyShot !== null || props.batchImageBusy || imageActive || uncertain} onClick={() => props.onGenerateImage(shot)}>
              <Icon name="sparkles" size={13} />{still ? '重做' : '生成'}
            </button>
            {uncertain && <button className="quiet-button" type="button" disabled={props.imageBusyShot !== null || props.batchImageBusy} onClick={() => props.onRetryUncertain(shot)}>
              <Icon name="sparkles" size={13} />确认原任务未受理后重生成
            </button>}
          </div>
        </div>
      );
    }
    const snapshot = props.clipFor(shot.id);
    const url = props.clipUrlFor(snapshot);
    const still = props.imageFor(shot.id);
    const clipActive = ['queued', 'running'].includes(snapshot?.status || '');
    const clipUncertain = snapshot?.status === 'awaiting_provider';
    const status = url ? '已完成' : snapshot?.status === 'awaiting_provider' ? '受理待确认' : snapshot?.status === 'failed' ? '生成失败' : clipActive ? `生成中 ${Math.round(snapshot?.progress || 0)}%` : '待生成';
    return (
      <div key={node.id} className="video-canvas-node kind-video" data-canvas-node={node.id} style={style}>
        <div className="video-canvas-node-head" data-node-drag>
          <strong>视频 · 镜{node.index + 1}</strong><small>{status}</small>
        </div>
        <div className="video-canvas-node-media">
          {url ? <video src={url} controls playsInline preload="metadata" poster={still?.src} aria-label={shot.title + '视频'} /> : <Icon name="video" size={20} />}
        </div>
        {snapshot && (snapshot.status === 'failed' || snapshot.status === 'awaiting_provider') && <div className="video-canvas-node-error" role="status">{snapshot.error || snapshot.message}</div>}
        <div className="video-canvas-node-actions" onPointerDown={stopDrag}>
          <button className="quiet-button" type="button" disabled={!still || props.videoControlsBusy || clipActive || clipUncertain || props.videoBusyShot === shot.id} onClick={() => props.onGenerateVideo(shot)}>
            <Icon name="play" size={13} />{url ? '重新生成' : '生成本镜视频'}
          </button>
          {clipUncertain && <button className="quiet-button" type="button" disabled={props.videoControlsBusy || props.videoBusyShot === shot.id} onClick={() => props.onRetryUncertainVideo(shot)}>
            <Icon name="play" size={13} />确认原任务未受理后重生成
          </button>}
        </div>
      </div>
    );
  };

  return (
    <div className="video-canvas-wrap-root">
      <div className="video-canvas-toolbar">
        <button className="quiet-button" type="button" aria-label="缩小画布" onClick={() => zoomBy(1 / 1.2)}><Icon name="zoomOut" size={14} /></button>
        <span className="video-canvas-zoom">{Math.round(view.zoom * 100)}%</span>
        <button className="quiet-button" type="button" aria-label="放大画布" onClick={() => zoomBy(1.2)}><Icon name="zoomIn" size={14} /></button>
        <button className="quiet-button" type="button" onClick={fit}>适配视图</button>
        <button className="quiet-button" type="button" onClick={() => { setOffsets({}); fit(); }}>重置布局</button>
        <span className="video-canvas-toolbar-sep" />
        {props.phase === 'image' ? (
          props.allImagesReady
            ? <span className="video-canvas-hint">分镜图已就绪，可进入下一步生视频</span>
            : <button className="primary-button" type="button" disabled={props.batchImageBusy || props.imageBusyShot !== null} onClick={props.onBatchImages}><Icon name="sparkles" size={14} />{props.batchImageBusy ? '正在提交…' : '生成缺失分镜图'}</button>
        ) : props.phase === 'video' ? (
          !props.allImagesReady
            ? <span className="video-canvas-hint">还有分镜图未生成，先补齐本镜照片</span>
            : props.allClipsReady
              ? <span className="video-canvas-hint">全部视频已完成，可在下方去剪映交付</span>
              : <button className="primary-button" type="button" disabled={props.videoControlsBusy || !props.pendingClipCount || props.hasUncertainClip} onClick={props.onBatchVideos}><Icon name={props.batchVideoBusy ? 'clock' : 'play'} size={14} />{props.batchVideoBusy ? '正在逐镜生成…' : '生成剩余视频'}</button>
        ) : props.allClipsReady
          ? <span className="video-canvas-hint">全部视频已完成，可进入导出成片</span>
          : props.allImagesReady
            ? <button className="primary-button" type="button" disabled={props.videoControlsBusy || !props.pendingClipCount || props.hasUncertainClip} onClick={props.onBatchVideos}><Icon name={props.batchVideoBusy ? 'clock' : 'play'} size={14} />{props.batchVideoBusy ? '正在逐镜生成…' : '生成剩余视频'}</button>
            : <button className="primary-button" type="button" disabled={props.batchImageBusy || props.imageBusyShot !== null} onClick={props.onBatchImages}><Icon name="sparkles" size={14} />{props.batchImageBusy ? '正在提交…' : '生成分镜图'}</button>}
        <span className="video-canvas-hint">滚轮缩放 · 空白处拖拽平移 · 节点标题可拖动</span>
      </div>
      {shots.length ? (
        <div
          ref={containerRef}
          className="video-canvas-viewport"
          data-testid="video-canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <div className="video-canvas-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
            <svg className="video-canvas-edges" width={bounds.maxX + 400} height={bounds.maxY + 400} aria-hidden="true">
              {edges.map(edge => {
                const from = nodeById.get(edge.from);
                const to = nodeById.get(edge.to);
                if (!from || !to) return null;
                return <path key={edge.id} d={edgePath(from, to, offsets)} />;
              })}
            </svg>
            {visibleNodes.map(renderNode)}
          </div>
        </div>
      ) : <p className="video-simple-empty">还没有可生成的镜头</p>}
    </div>
  );
}
