import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type DragEvent } from 'react';
import type { Asset, CanvasLayer, CanvasProject, EditIntent } from '../types';
import { Icon } from './Icon';
import { editPixels, exportLayers, loadImage, makeAsset } from './imageTools';
import './canvas.css';

type Props = {
  project: CanvasProject; assets: Asset[];
  onChange: (next: CanvasProject) => void;
  onImport: (files: File[]) => Promise<Asset[]>;
  onAssetCreated: (asset: Asset) => void;
  onEditRequest: (intent: EditIntent) => void;
  onReference: (asset: Asset) => void;
  onNotify: (message: string) => void;
};
type Tool = 'select' | 'hand' | 'text';
type Gesture =
  | { kind: 'pan'; pointerId: number; clientX: number; clientY: number; viewport: CanvasProject['viewport'] }
  | { kind: 'move'; pointerId: number; clientX: number; clientY: number; ids: string[]; layers: CanvasLayer[] }
  | { kind: 'resize'; pointerId: number; clientX: number; clientY: number; layer: CanvasLayer; handle: string }
  | { kind: 'rotate'; pointerId: number; layer: CanvasLayer; angle: number }
  | { kind: 'marquee'; pointerId: number; clientX: number; clientY: number };
type EditorMode = 'crop' | 'mask' | 'adjust';
type Margins = { top: number; right: number; bottom: number; left: number };

const cloneProject = (project: CanvasProject): CanvasProject => ({ ...project, viewport: { ...project.viewport }, layers: project.layers.map(layer => ({ ...layer })) });
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const stamp = () => new Date().toISOString();
const handleNames = ['nw', 'ne', 'sw', 'se'];

export default function CanvasEditor({ project, assets, onChange, onImport, onAssetCreated, onEditRequest, onReference, onNotify }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const projectRef = useRef(project);
  const gestureRef = useRef<Gesture | null>(null);
  const historyRef = useRef<CanvasProject[]>([]);
  const redoRef = useRef<CanvasProject[]>([]);
  const maskRef = useRef<HTMLCanvasElement>(null);
  const cropDragRef = useRef<{ x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [tool, setTool] = useState<Tool>('select');
  const [layersOpen, setLayersOpen] = useState(() => window.innerWidth > 680);
  const [editing, setEditing] = useState<CanvasLayer | null>(null);
  const [editorMode, setEditorMode] = useState<EditorMode>('crop');
  const [imageSize, setImageSize] = useState({ width: 1, height: 1 });
  const [crop, setCrop] = useState({ x: 0, y: 0, width: 1, height: 1 });
  const [rotation, setRotation] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [flipY, setFlipY] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [brushSize, setBrushSize] = useState(48);
  const [masking, setMasking] = useState(false);
  const [margins, setMargins] = useState<Margins>({ top: 0, right: 0, bottom: 0, left: 0 });
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  const [textDialog, setTextDialog] = useState(false);
  const [textPosition, setTextPosition] = useState({ x: 160, y: 160 });

  useEffect(() => { projectRef.current = project; }, [project]);
  const emit = useCallback((next: CanvasProject, record = false) => {
    const current = projectRef.current;
    if (record) {
      historyRef.current = [...historyRef.current.slice(-39), cloneProject(current)];
      redoRef.current = [];
    }
    const stamped = { ...next, updatedAt: stamp() };
    projectRef.current = stamped;
    onChange(stamped);
  }, [onChange]);
  const updateLayers = useCallback((layers: CanvasLayer[], record = false) => emit({ ...projectRef.current, layers }, record), [emit]);
  const selectedLayers = project.layers.filter(layer => selected.includes(layer.id));
  const focused = selectedLayers.length === 1 ? selectedLayers[0] : null;
  const assetForLayer = (layer: CanvasLayer) => assets.find(asset => asset.id === layer.assetId);

  const undo = useCallback((redo = false) => {
    const source = redo ? redoRef.current : historyRef.current;
    const destination = redo ? historyRef.current : redoRef.current;
    const previous = source.pop();
    if (!previous) return;
    destination.push(cloneProject(projectRef.current));
    emit(cloneProject(previous));
  }, [emit]);

  const stagePoint = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const viewport = projectRef.current.viewport;
    return { x: (clientX - rect.left - viewport.x) / viewport.zoom, y: (clientY - rect.top - viewport.y) / viewport.zoom };
  };

  const addFiles = useCallback(async (files: File[]) => {
    if (!files.length) return;
    try {
      const imported = await onImport(files);
      if (!imported.length) return;
      const layers = imported.map((asset, index): CanvasLayer => {
        const scale = Math.min(1, 720 / asset.width, 600 / asset.height);
        return {
          id: crypto.randomUUID(), assetId: asset.id, type: asset.type, name: asset.name, src: asset.src,
          x: 100 + index * 36, y: 100 + index * 36,
          width: Math.max(1, asset.width * scale), height: Math.max(1, asset.height * scale),
          rotation: 0, opacity: 1, locked: false, visible: true,
        };
      });
      updateLayers([...projectRef.current.layers, ...layers], true);
      setSelected([layers[layers.length - 1].id]);
      setTool('select');
      onNotify('已导入 ' + imported.length + ' 个素材');
    } catch (error) { onNotify(error instanceof Error ? error.message : '素材导入失败'); }
  }, [onImport, onNotify, updateLayers]);

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    void addFiles(Array.from(event.dataTransfer.files));
  };

  const beginPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    gestureRef.current = { kind: 'pan', pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, viewport: { ...projectRef.current.viewport } };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const beginLayerMove = (event: ReactPointerEvent<HTMLDivElement>, layer: CanvasLayer) => {
    if (layer.locked || tool === 'hand') { beginPan(event); return; }
    event.stopPropagation();
    const nextSelected = event.shiftKey ? (selected.includes(layer.id) ? selected.filter(id => id !== layer.id) : [...selected, layer.id]) : selected.includes(layer.id) ? selected : [layer.id];
    setSelected(nextSelected);
    if (nextSelected.includes(layer.id)) {
      const current = projectRef.current;
      historyRef.current = [...historyRef.current.slice(-39), cloneProject(current)]; redoRef.current = [];
      gestureRef.current = { kind: 'move', pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, ids: nextSelected, layers: current.layers.filter(item => nextSelected.includes(item.id)).map(item => ({ ...item })) };
      stageRef.current?.setPointerCapture(event.pointerId);
    }
  };
  const startHandle = (event: ReactPointerEvent<HTMLButtonElement>, layer: CanvasLayer, handle: string) => {
    event.stopPropagation(); event.preventDefault();
    const current = projectRef.current;
    historyRef.current = [...historyRef.current.slice(-39), cloneProject(current)]; redoRef.current = [];
    if (handle === 'rotate') {
      const rect = (event.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
      gestureRef.current = { kind: 'rotate', pointerId: event.pointerId, layer: { ...layer }, angle: Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2) };
    } else gestureRef.current = { kind: 'resize', pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, layer: { ...layer }, handle };
    stageRef.current?.setPointerCapture(event.pointerId);
  };

  const onStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button === 1 || tool === 'hand' || event.altKey) { beginPan(event); return; }
    if (event.target !== stageRef.current) return;
    if (tool === 'text') {
      const point = stagePoint(event.clientX, event.clientY);
      setTextPosition(point); setTextDraft(''); setTextDialog(true); return;
    }
    if (tool === 'select') {
      gestureRef.current = { kind: 'marquee', pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
      setSelected([]);
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  };

  const onStagePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const current = projectRef.current, zoom = current.viewport.zoom;
    if (gesture.kind === 'pan') {
      emit({ ...current, viewport: { ...gesture.viewport, x: gesture.viewport.x + event.clientX - gesture.clientX, y: gesture.viewport.y + event.clientY - gesture.clientY } });
    } else if (gesture.kind === 'move') {
      const dx = (event.clientX - gesture.clientX) / zoom, dy = (event.clientY - gesture.clientY) / zoom;
      const originals = new Map(gesture.layers.map(layer => [layer.id, layer]));
      emit({ ...current, layers: current.layers.map(layer => {
        const original = originals.get(layer.id);
        return original ? { ...layer, x: original.x + dx, y: original.y + dy } : layer;
      }) });
    } else if (gesture.kind === 'resize') {
      const dx = (event.clientX - gesture.clientX) / zoom, dy = (event.clientY - gesture.clientY) / zoom;
      const angle = gesture.layer.rotation * Math.PI / 180;
      const localX = dx * Math.cos(angle) + dy * Math.sin(angle), localY = -dx * Math.sin(angle) + dy * Math.cos(angle);
      const east = gesture.handle.includes('e'), south = gesture.handle.includes('s');
      const width = Math.max(32, gesture.layer.width + (east ? localX : -localX));
      const height = Math.max(32, gesture.layer.height + (south ? localY : -localY));
      const shiftX = (east ? localX : -localX) / 2, shiftY = (south ? localY : -localY) / 2;
      const resized = { ...gesture.layer, x: gesture.layer.x + shiftX * Math.cos(angle) - shiftY * Math.sin(angle), y: gesture.layer.y + shiftX * Math.sin(angle) + shiftY * Math.cos(angle), width, height };
      emit({ ...current, layers: current.layers.map(layer => layer.id === resized.id ? resized : layer) });
    } else if (gesture.kind === 'rotate') {
      const element = stageRef.current?.querySelector<HTMLElement>('[data-layer-id="' + gesture.layer.id + '"]');
      const rect = element?.getBoundingClientRect();
      if (!rect) return;
      const angle = Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2);
      const rotation = gesture.layer.rotation + (angle - gesture.angle) * 180 / Math.PI;
      emit({ ...current, layers: current.layers.map(layer => layer.id === gesture.layer.id ? { ...layer, rotation } : layer) });
    } else if (gesture.kind === 'marquee') {
      const start = stagePoint(gesture.clientX, gesture.clientY), end = stagePoint(event.clientX, event.clientY);
      setSelected(current.layers.filter(layer => layer.visible && layer.x < Math.max(start.x, end.x) && layer.x + layer.width > Math.min(start.x, end.x) && layer.y < Math.max(start.y, end.y) && layer.y + layer.height > Math.min(start.y, end.y)).map(layer => layer.id));
    }
  };
  const onStagePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (gestureRef.current?.pointerId !== event.pointerId) return;
    gestureRef.current = null;
  };

  const zoomAt = (factor: number, clientX?: number, clientY?: number, record = true) => {
    const current = projectRef.current, rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = clientX === undefined ? rect.width / 2 : clientX - rect.left, cy = clientY === undefined ? rect.height / 2 : clientY - rect.top;
    const zoom = clamp(current.viewport.zoom * factor, 0.12, 4), ratio = zoom / current.viewport.zoom;
    emit({ ...current, viewport: { x: cx - (cx - current.viewport.x) * ratio, y: cy - (cy - current.viewport.y) * ratio, zoom } }, record);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null, editingField = target?.matches('input, textarea, select, [contenteditable="true"]');
      if (editingField) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); undo(event.shiftKey); return; }
      if (editing) return;
      if (event.code === 'Space') { event.preventDefault(); setTool('hand'); }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selected.length) { event.preventDefault(); updateLayers(projectRef.current.layers.filter(layer => !selected.includes(layer.id)), true); setSelected([]); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd' && selected.length) {
        event.preventDefault();
        const copies = projectRef.current.layers.filter(layer => selected.includes(layer.id)).map(layer => ({ ...layer, id: crypto.randomUUID(), name: layer.name + ' 副本', x: layer.x + 28, y: layer.y + 28 }));
        updateLayers([...projectRef.current.layers, ...copies], true); setSelected(copies.map(layer => layer.id));
      }
    };
    const onKeyUp = (event: KeyboardEvent) => { if (event.code === 'Space') setTool('select'); };
    window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKeyUp);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKeyUp); };
  }, [editing, selected, undo, updateLayers]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) zoomAt(event.deltaY < 0 ? 1.08 : 0.92, event.clientX, event.clientY, false);
      else emit({ ...projectRef.current, viewport: { ...projectRef.current.viewport, x: projectRef.current.viewport.x - event.deltaX, y: projectRef.current.viewport.y - event.deltaY } });
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [emit]);

  const beginEdit = async (layer: CanvasLayer) => {
    if (layer.type !== 'image' || !layer.src) { onNotify('目前仅支持编辑图片图层'); return; }
    try {
      const image = await loadImage(layer.src), width = image.naturalWidth || layer.width, height = image.naturalHeight || layer.height;
      setImageSize({ width, height }); setCrop({ x: 0, y: 0, width, height });
      setRotation(0); setFlipX(false); setFlipY(false); setBrightness(100); setContrast(100); setSaturation(100);
      setMargins({ top: 0, right: 0, bottom: 0, left: 0 }); setPrompt(''); setEditorMode('crop'); setEditing(layer);
      requestAnimationFrame(() => { if (maskRef.current) { maskRef.current.width = width; maskRef.current.height = height; maskRef.current.getContext('2d')?.clearRect(0, 0, width, height); } });
    } catch (error) { onNotify(error instanceof Error ? error.message : '无法打开图片编辑器'); }
  };

  const maskPointer = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget, rect = canvas.getBoundingClientRect(), ctx = canvas.getContext('2d');
    if (!ctx) return;
    const draw = (e: PointerEvent) => {
      const x = (e.clientX - rect.left) * canvas.width / rect.width, y = (e.clientY - rect.top) * canvas.height / rect.height;
      ctx.globalCompositeOperation = masking ? 'destination-out' : 'source-over';
      ctx.fillStyle = 'rgba(244, 88, 65, .58)'; ctx.beginPath(); ctx.arc(x, y, brushSize / 2, 0, Math.PI * 2); ctx.fill();
      const px = Number(canvas.dataset.px), py = Number(canvas.dataset.py);
      if (Number.isFinite(px) && Number.isFinite(py)) { ctx.lineWidth = brushSize; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(244, 88, 65, .58)'; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke(); }
      canvas.dataset.px = String(x); canvas.dataset.py = String(y);
    };
    canvas.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => draw(e), stop = () => {
      canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', stop); canvas.removeEventListener('pointercancel', stop);
      delete canvas.dataset.px; delete canvas.dataset.py;
    };
    canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', stop); canvas.addEventListener('pointercancel', stop); draw(event.nativeEvent);
  };
  const cropPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (editorMode !== 'crop') return;
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect(), x = clamp((event.clientX - rect.left) / rect.width, 0, 1) * imageSize.width, y = clamp((event.clientY - rect.top) / rect.height, 0, 1) * imageSize.height;
    cropDragRef.current = { x, y }; setCrop({ x, y, width: 1, height: 1 }); event.currentTarget.setPointerCapture(event.pointerId);
  };
  const cropPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = cropDragRef.current; if (!start) return;
    const rect = event.currentTarget.getBoundingClientRect(), endX = clamp((event.clientX - rect.left) / rect.width, 0, 1) * imageSize.width, endY = clamp((event.clientY - rect.top) / rect.height, 0, 1) * imageSize.height;
    setCrop({ x: Math.min(start.x, endX), y: Math.min(start.y, endY), width: Math.max(1, Math.abs(endX - start.x)), height: Math.max(1, Math.abs(endY - start.y)) });
  };
  const cropPointerUp = () => { cropDragRef.current = null; };

  const fitContent = () => {
    const stage = stageRef.current;
    const visible = projectRef.current.layers.filter(layer => layer.visible);
    if (!stage || visible.length === 0) {
      emit({ ...projectRef.current, viewport: { x: 80, y: 100, zoom: 1 } }, true);
      return;
    }
    const left = Math.min(...visible.map(layer => layer.x)), top = Math.min(...visible.map(layer => layer.y));
    const right = Math.max(...visible.map(layer => layer.x + layer.width)), bottom = Math.max(...visible.map(layer => layer.y + layer.height));
    const boundsWidth = Math.max(1, right - left), boundsHeight = Math.max(1, bottom - top), rect = stage.getBoundingClientRect();
    const zoom = clamp(Math.min((rect.width - 120) / boundsWidth, (rect.height - 120) / boundsHeight), .12, 4);
    emit({ ...projectRef.current, viewport: { x: (rect.width - boundsWidth * zoom) / 2 - left * zoom, y: (rect.height - boundsHeight * zoom) / 2 - top * zoom, zoom } }, true);
  };

  const applyLocalEdit = async () => {
    if (!editing?.src) return;
    setBusy(true);
    try {
      const result = await editPixels(editing.src, { crop, rotation, flipX, flipY, brightness, contrast, saturation });
      const asset = makeAsset(editing.name.replace(/\.[^.]+$/, '') + ' 编辑', result);
      onAssetCreated(asset);
      const updated = { ...editing, assetId: asset.id, src: asset.src, name: asset.name };
      updateLayers(projectRef.current.layers.map(layer => layer.id === editing.id ? updated : layer), true);
      setSelected([updated.id]); setEditing(null); onNotify('本地图片编辑已应用');
    } catch (error) { onNotify(error instanceof Error ? error.message : '图片编辑失败'); }
    finally { setBusy(false); }
  };
  const requestGeneration = (mode: 'inpaint' | 'outpaint') => {
    if (!editing) return;
    const maskCanvas = maskRef.current;
    let mask: string | undefined;
    if (mode === 'inpaint' && maskCanvas) {
      const sourcePixels = maskCanvas.getContext('2d')?.getImageData(0, 0, imageSize.width, imageSize.height);
      if (sourcePixels) {
        const output = document.createElement('canvas'); output.width = imageSize.width; output.height = imageSize.height;
        const outputContext = output.getContext('2d');
        if (outputContext) {
          const pixels = outputContext.createImageData(imageSize.width, imageSize.height);
          for (let index = 0; index < sourcePixels.data.length; index += 4) {
            const selectedPixel = sourcePixels.data[index + 3] > 16 ? 255 : 0;
            pixels.data[index] = selectedPixel; pixels.data[index + 1] = selectedPixel; pixels.data[index + 2] = selectedPixel; pixels.data[index + 3] = 255;
          }
          outputContext.putImageData(pixels, 0, 0); mask = output.toDataURL('image/png');
        }
      }
    }
    let sourceAssetId = editing.assetId;
    if (!sourceAssetId) {
      const asset = makeAsset(editing.name, { src: editing.src || '', width: imageSize.width, height: imageSize.height });
      onAssetCreated(asset); sourceAssetId = asset.id;
    }
    const outputWidth = Math.max(1, Math.round(imageSize.width + margins.left + margins.right));
    const outputHeight = Math.max(1, Math.round(imageSize.height + margins.top + margins.bottom));
    onEditRequest({
      mode, sourceAssetId, source: editing.src || '', mask, prompt: prompt.trim(), outputWidth, outputHeight,
      placement: mode === 'outpaint' ? { x: editing.x - margins.left, y: editing.y - margins.top, width: outputWidth, height: outputHeight } : undefined,
    });
    onNotify(mode === 'inpaint' ? '局部重绘意图已保存到任务记录，当前尚未接通编辑 API' : '扩图意图已保存到任务记录，当前尚未接通编辑 API');
    setEditing(null);
  };
  const addText = () => {
    if (!textDraft.trim()) { setTextDialog(false); return; }
    const layer: CanvasLayer = { id: crypto.randomUUID(), type: 'text', name: '文字', text: textDraft.trim(), x: textPosition.x, y: textPosition.y, width: 360, height: 88, rotation: 0, opacity: 1, locked: false, visible: true };
    updateLayers([...projectRef.current.layers, layer], true); setSelected([layer.id]); setTool('select'); setTextDialog(false);
  };
  const toggleLayerFlag = (id: string, key: 'visible' | 'locked') => updateLayers(projectRef.current.layers.map(layer => layer.id === id ? { ...layer, [key]: !layer[key] } : layer), true);
  const patchLayer = (id: string, patch: Partial<CanvasLayer>) => updateLayers(projectRef.current.layers.map(layer => layer.id === id ? { ...layer, ...patch } : layer), true);
  const selectedAsset = focused ? assetForLayer(focused) : null;
  const canUndo = historyRef.current.length > 0, canRedo = redoRef.current.length > 0;
  const worldStyle = { transform: 'translate(' + project.viewport.x + 'px, ' + project.viewport.y + 'px) scale(' + project.viewport.zoom + ')' };

  return <section className="canvas-editor" onDragOver={event => event.preventDefault()} onDrop={onDrop}>
    <div className="canvas-topbar">
      <div className="canvas-breadcrumb"><span className="canvas-project-mark"><Icon name="canvas" size={17} /></span><div><strong>{project.name}</strong><small>创作画布</small></div></div>
      <div className="canvas-top-actions">
        <button className="canvas-icon-button" title="撤销 Ctrl+Z" disabled={!canUndo} onClick={() => undo()}><Icon name="undo" /></button>
        <button className="canvas-icon-button" title="重做 Ctrl+Shift+Z" disabled={!canRedo} onClick={() => undo(true)}><Icon name="redo" /></button>
        <span className="canvas-divider" />
        <button className="canvas-button" onClick={() => document.getElementById('canvas-file-input')?.click()} title="从本地导入图片或视频"><Icon name="upload" size={16} />导入素材</button>
        <button className="canvas-button canvas-primary" onClick={() => void exportLayers(project.layers, project.name).catch(error => onNotify(error instanceof Error ? error.message : '导出失败'))}><Icon name="download" size={16} />导出画布</button>
      </div>
    </div>

    <div className="canvas-workspace">
      <div ref={stageRef} className={'canvas-stage ' + (tool === 'hand' ? 'is-panning ' : '') + (tool === 'text' ? 'is-text-tool' : '')}
        style={{ backgroundSize: (24 * project.viewport.zoom) + 'px ' + (24 * project.viewport.zoom) + 'px', backgroundPosition: project.viewport.x + 'px ' + project.viewport.y + 'px' }}
        onPointerDown={onStagePointerDown} onPointerMove={onStagePointerMove} onPointerUp={onStagePointerUp} onPointerCancel={onStagePointerUp}>
        <div className="canvas-world" style={worldStyle}>
          {project.layers.filter(layer => layer.visible).map(layer => <div key={layer.id} data-layer-id={layer.id}
            className={'canvas-layer ' + (selected.includes(layer.id) ? 'is-selected ' : '') + (layer.locked ? 'is-locked' : '')}
            style={{ left: layer.x, top: layer.y, width: layer.width, height: layer.height, opacity: layer.opacity, transform: 'rotate(' + layer.rotation + 'deg)' }}
            onPointerDown={event => beginLayerMove(event, layer)} onDoubleClick={() => void beginEdit(layer)}>
            {layer.type === 'text' ? <div className="canvas-text-content">{layer.text}</div> : layer.type === 'video' ? <div className="canvas-media-frame"><video src={layer.src} muted playsInline preload="metadata" /><span className="canvas-video-mark"><Icon name="play" size={13} /></span></div> : <img src={layer.src} draggable={false} alt={layer.name} />}
            {selected.includes(layer.id) && !layer.locked && <div className="canvas-transform-box">
              {handleNames.map(handle => <button key={handle} className={'canvas-handle handle-' + handle} aria-label={'调整大小 ' + handle} onPointerDown={event => startHandle(event, layer, handle)} />)}
              <button className="canvas-handle handle-rotate" aria-label="旋转图层" onPointerDown={event => startHandle(event, layer, 'rotate')}><Icon name="rotate" size={13} /></button>
            </div>}
          </div>)}
          {project.layers.length === 0 && <div className="canvas-empty-hint">将图片或视频拖到画布中开始创作</div>}
        </div>
        <div className="canvas-toolrail" onPointerDown={event => event.stopPropagation()}>
          <button className={tool === 'select' ? 'active' : ''} title="选择与移动" onClick={() => setTool('select')}><Icon name="cursor" /></button>
          <button className={tool === 'hand' ? 'active' : ''} title="抓手 / 平移画布" onClick={() => setTool('hand')}><Icon name="hand" /></button>
          <span />
          <button title="上传图片或视频" onClick={() => document.getElementById('canvas-file-input')?.click()}><Icon name="upload" /></button>
          <button className={tool === 'text' ? 'active' : ''} title="添加文字" onClick={() => setTool('text')}><Icon name="text" /></button>
          <span />
          <button title="适合窗口" onClick={fitContent}><Icon name="fullscreen" /></button>
        </div>
        <input id="canvas-file-input" className="canvas-hidden-input" type="file" accept="image/*,video/*" multiple onChange={event => { void addFiles(Array.from(event.target.files || [])); event.currentTarget.value = ''; }} />
        <div className="canvas-zoom-control" onPointerDown={event => event.stopPropagation()}>
          <button title="缩小" onClick={() => zoomAt(0.85)}><Icon name="zoomOut" size={17} /></button>
          <button className="canvas-zoom-value" title="重置缩放" onClick={() => zoomAt(1 / project.viewport.zoom)}>{Math.round(project.viewport.zoom * 100)}%</button>
          <button title="放大" onClick={() => zoomAt(1.18)}><Icon name="zoomIn" size={17} /></button>
        </div>
        {focused && <div className="canvas-selection-actions" onPointerDown={event => event.stopPropagation()}>
          <button title="局部编辑 / 扩图" onClick={() => void beginEdit(focused)}><Icon name="wand" size={16} />编辑</button>
          {selectedAsset && <button title="设为生成参考图" onClick={() => onReference(selectedAsset)}><Icon name="link" size={16} />作参考</button>}
          <button title="复制所选图层" onClick={() => { const copy = { ...focused, id: crypto.randomUUID(), name: focused.name + ' 副本', x: focused.x + 24, y: focused.y + 24 }; updateLayers([...projectRef.current.layers, copy], true); setSelected([copy.id]); }}><Icon name="copy" size={16} /></button>
          <button title="删除所选图层" onClick={() => { updateLayers(projectRef.current.layers.filter(layer => layer.id !== focused.id), true); setSelected([]); }}><Icon name="trash" size={16} /></button>
        </div>}
      </div>
      {layersOpen ? <aside className="canvas-inspector">
        <div className="canvas-panel-title"><strong>图层</strong><div><button title="添加图片" onClick={() => document.getElementById('canvas-file-input')?.click()}><Icon name="plus" size={17} /></button><button title="收起图层面板" onClick={() => setLayersOpen(false)}><Icon name="chevronRight" size={17} /></button></div></div>
        <div className="canvas-layer-list">{[...project.layers].reverse().map(layer => <div key={layer.id} className={'canvas-layer-row ' + (selected.includes(layer.id) ? 'active' : '')} onClick={event => setSelected(event.shiftKey ? [...selected, layer.id] : [layer.id])}>
          <button className="canvas-row-visibility" title={layer.visible ? '隐藏图层' : '显示图层'} onClick={event => { event.stopPropagation(); toggleLayerFlag(layer.id, 'visible'); }}><Icon name={layer.visible ? 'eye' : 'eyeOff'} size={15} /></button>
          <span className="canvas-layer-thumb">{layer.type === 'text' ? <Icon name="text" size={16} /> : layer.type === 'video' ? <Icon name="video" size={16} /> : <img src={assetForLayer(layer)?.thumbnail || layer.src} alt="" />}</span>
          <span className="canvas-layer-label"><strong>{layer.name}</strong><small>{layer.type === 'text' ? '文字' : layer.type === 'video' ? '视频' : Math.round(layer.width) + ' × ' + Math.round(layer.height)}</small></span>
          <button className="canvas-row-visibility" title={layer.locked ? '解锁图层' : '锁定图层'} onClick={event => { event.stopPropagation(); toggleLayerFlag(layer.id, 'locked'); }}><Icon name={layer.locked ? 'lock' : 'more'} size={15} /></button>
        </div>)}</div>
        {focused ? <div className="canvas-properties">
          <div className="canvas-property-heading"><span>属性</span>{focused.type !== 'text' && <button title="编辑图片" onClick={() => void beginEdit(focused)}><Icon name="sliders" size={15} /></button>}</div>
          <label className="canvas-field-label">名称<input value={focused.name} onChange={event => patchLayer(focused.id, { name: event.target.value })} /></label>
          <div className="canvas-number-grid">
            <label>X<input type="number" value={Math.round(focused.x)} onChange={event => patchLayer(focused.id, { x: Number(event.target.value) })} /></label>
            <label>Y<input type="number" value={Math.round(focused.y)} onChange={event => patchLayer(focused.id, { y: Number(event.target.value) })} /></label>
            <label>宽<input type="number" min="16" value={Math.round(focused.width)} onChange={event => patchLayer(focused.id, { width: Math.max(16, Number(event.target.value)) })} /></label>
            <label>高<input type="number" min="16" value={Math.round(focused.height)} onChange={event => patchLayer(focused.id, { height: Math.max(16, Number(event.target.value)) })} /></label>
          </div>
          <label className="canvas-range-label">不透明度 <span>{Math.round(focused.opacity * 100)}%</span><input type="range" min="0" max="100" value={Math.round(focused.opacity * 100)} onChange={event => patchLayer(focused.id, { opacity: Number(event.target.value) / 100 })} /></label>
          {focused.type === 'text' && <label className="canvas-field-label">文字内容<textarea value={focused.text} onChange={event => patchLayer(focused.id, { text: event.target.value })} /></label>}
        </div> : <div className="canvas-no-selection">选择一个图层查看属性</div>}
      </aside> : <button className="canvas-reopen-panel" title="展开图层面板" onClick={() => setLayersOpen(true)}><Icon name="layers" /></button>}
    </div>

    {textDialog && <div className="canvas-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setTextDialog(false); }}><div className="canvas-small-dialog">
      <div className="canvas-dialog-title"><strong>添加文字</strong><button onClick={() => setTextDialog(false)}><Icon name="close" /></button></div>
      <textarea autoFocus placeholder="输入画布文字" value={textDraft} onChange={event => setTextDraft(event.target.value)} />
      <div className="canvas-dialog-footer"><button className="canvas-button" onClick={() => setTextDialog(false)}>取消</button><button className="canvas-button canvas-primary" onClick={addText}>添加文字</button></div>
    </div></div>}

    {editing && <div className="canvas-modal-backdrop">
      <div className="canvas-edit-dialog">
        <div className="canvas-dialog-title"><div><strong>图片编辑</strong><small>{editing.name} · {imageSize.width} × {imageSize.height}</small></div><button title="关闭" onClick={() => setEditing(null)}><Icon name="close" /></button></div>
        <div className="canvas-edit-toolbar">
          <div className="canvas-segmented">{(['crop', 'mask', 'adjust'] as EditorMode[]).map(mode => <button key={mode} className={editorMode === mode ? 'active' : ''} onClick={() => setEditorMode(mode)}><Icon name={mode === 'crop' ? 'crop' : mode === 'mask' ? 'brush' : 'sliders'} size={15} />{mode === 'crop' ? '裁剪' : mode === 'mask' ? '遮罩' : '调整'}</button>)}</div>
          <div className="canvas-edit-actions"><button title="顺时针旋转 90°" onClick={() => setRotation(value => value + 90)}><Icon name="rotate" size={16} /></button><button title="水平翻转" className={flipX ? 'active' : ''} onClick={() => setFlipX(value => !value)}><Icon name="flipH" size={16} /></button><button title="垂直翻转" className={flipY ? 'active' : ''} onClick={() => setFlipY(value => !value)}><Icon name="flipV" size={16} /></button></div>
        </div>
        <div className="canvas-edit-body">
          <div className={'canvas-image-workbench mode-' + editorMode}>
            <div className="canvas-image-preview" style={{ width: Math.min(780, imageSize.width * Math.min(window.innerHeight * .6, 640) / imageSize.height), aspectRatio: imageSize.width + ' / ' + imageSize.height }} onPointerDown={cropPointerDown} onPointerMove={cropPointerMove} onPointerUp={cropPointerUp} onPointerCancel={cropPointerUp}>
              <img src={editing.src} alt="" style={{ filter: 'brightness(' + brightness + '%) contrast(' + contrast + '%) saturate(' + saturation + '%)' }} draggable={false} />
              <div className={'canvas-crop-overlay ' + (editorMode === 'crop' ? 'enabled' : '')}
                style={{ left: crop.x / imageSize.width * 100 + '%', top: crop.y / imageSize.height * 100 + '%', width: crop.width / imageSize.width * 100 + '%', height: crop.height / imageSize.height * 100 + '%' }} />
              <canvas ref={maskRef} className={'canvas-mask-layer ' + (editorMode === 'mask' ? 'enabled' : '')} onPointerDown={event => editorMode === 'mask' && maskPointer(event)} />
            </div>
            {editorMode === 'mask' && <div className="canvas-mask-controls"><button className={!masking ? 'active' : ''} onClick={() => setMasking(false)}><Icon name="brush" size={15} />绘制</button><button className={masking ? 'active' : ''} onClick={() => setMasking(true)}>擦除</button><label>笔刷 <input type="range" min="4" max="180" value={brushSize} onChange={event => setBrushSize(Number(event.target.value))} /> {brushSize}px</label><button onClick={() => maskRef.current?.getContext('2d')?.clearRect(0, 0, imageSize.width, imageSize.height)}>清空</button></div>}
          </div>
          <aside className="canvas-edit-settings">
            {editorMode === 'adjust' && <><h3>画面调整</h3>{[['亮度', brightness, setBrightness], ['对比度', contrast, setContrast], ['饱和度', saturation, setSaturation]].map(([label, value, setter]) => <label className="canvas-range-label" key={String(label)}>{String(label)} <span>{Number(value)}%</span><input type="range" min="0" max="200" value={Number(value)} onChange={event => (setter as (value: number) => void)(Number(event.target.value))} /></label>)}<p className="canvas-edit-note">调整与裁剪会在应用时写入新的 PNG 素材。</p></>}
            {editorMode !== 'adjust' && <><h3>{editorMode === 'crop' ? '智能编辑' : '局部重绘'}</h3><label className="canvas-field-label">描述你要的画面<textarea placeholder="例如：把选区替换成盛开的白色花朵" value={prompt} onChange={event => setPrompt(event.target.value)} /></label>{editorMode === 'crop' ? <div className="canvas-gen-actions"><button className="canvas-button" onClick={() => requestGeneration('inpaint')}><Icon name="brush" size={15} />局部重绘</button><button className="canvas-button canvas-primary" onClick={() => requestGeneration('outpaint')}><Icon name="expand" size={15} />扩图</button></div> : <button className="canvas-button canvas-primary canvas-wide" onClick={() => requestGeneration('inpaint')}><Icon name="sparkles" size={16} />提交局部重绘</button>}</>}
            <div className="canvas-outpaint-settings"><h3>扩图边缘</h3><p>留白范围会作为 API 输出尺寸与画布位置参数。</p>{(['top', 'right', 'bottom', 'left'] as const).map(edge => <label className="canvas-range-label" key={edge}>{edge === 'top' ? '上' : edge === 'right' ? '右' : edge === 'bottom' ? '下' : '左'}侧 <span>{margins[edge]} px</span><input type="range" min="0" max="800" step="16" value={margins[edge]} onChange={event => setMargins(value => ({ ...value, [edge]: Number(event.target.value) }))} /></label>)}</div>
          </aside>
        </div>
        <div className="canvas-dialog-footer"><div className="canvas-edit-footnote">裁剪与画面调整可本地应用；局部重绘和扩图需接通图片编辑 API。</div><button className="canvas-button" onClick={() => setEditing(null)}>取消</button><button className="canvas-button canvas-primary" disabled={busy} onClick={() => void applyLocalEdit()}>{busy ? '处理中…' : '应用本地编辑'}</button></div>
      </div>
    </div>}
  </section>;
}
