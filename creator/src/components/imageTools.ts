import type { Asset } from '../types';

export interface PixelOptions {
  crop: { x: number; y: number; width: number; height: number };
  rotation: number; flipX: boolean; flipY: boolean; brightness: number; contrast: number; saturation: number;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image(); image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('图片加载失败，请重新导入本地图片'));
    image.src = src;
  });
}

export async function editPixels(src: string, options: PixelOptions): Promise<{ src: string; width: number; height: number }> {
  const image = await loadImage(src);
  const naturalW = image.naturalWidth, naturalH = image.naturalHeight;
  const x = Math.max(0, Math.min(naturalW - 1, Math.round(options.crop.x)));
  const y = Math.max(0, Math.min(naturalH - 1, Math.round(options.crop.y)));
  const width = Math.max(1, Math.min(naturalW - x, Math.round(options.crop.width)));
  const height = Math.max(1, Math.min(naturalH - y, Math.round(options.crop.height)));
  const quarterTurn = Math.abs(options.rotation % 180) === 90;
  const canvas = document.createElement('canvas');
  canvas.width = quarterTurn ? height : width; canvas.height = quarterTurn ? width : height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器不支持图像处理');
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(options.rotation * Math.PI / 180);
  context.scale(options.flipX ? -1 : 1, options.flipY ? -1 : 1);
  context.filter = 'brightness(' + options.brightness + '%) contrast(' + options.contrast + '%) saturate(' + options.saturation + '%)';
  context.drawImage(image, x, y, width, height, -width / 2, -height / 2, width, height);
  return { src: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height };
}

export async function exportLayers(layers: { type: string; src?: string; text?: string; x: number; y: number; width: number; height: number; rotation: number; opacity: number; visible: boolean }[], name: string) {
  const visible = layers.filter(layer => layer.visible);
  if (!visible.length) throw new Error('画布里还没有可导出的图层');
  const corners = visible.flatMap(layer => {
    const angle = layer.rotation * Math.PI / 180, cx = layer.x + layer.width / 2, cy = layer.y + layer.height / 2;
    return [[-layer.width / 2, -layer.height / 2], [layer.width / 2, -layer.height / 2], [layer.width / 2, layer.height / 2], [-layer.width / 2, layer.height / 2]].map(([px, py]) => ({x: cx + px * Math.cos(angle) - py * Math.sin(angle), y: cy + px * Math.sin(angle) + py * Math.cos(angle)}));
  });
  const left = Math.min(...corners.map(point => point.x)), top = Math.min(...corners.map(point => point.y));
  const width = Math.ceil(Math.max(...corners.map(point => point.x)) - left), height = Math.ceil(Math.max(...corners.map(point => point.y)) - top);
  const scale = Math.min(1, 8192 / width, 8192 / height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器不支持导出');
  context.scale(scale, scale);
  for (const layer of visible) {
    context.save(); context.globalAlpha = layer.opacity;
    context.translate(layer.x - left + layer.width / 2, layer.y - top + layer.height / 2); context.rotate(layer.rotation * Math.PI / 180);
    if (layer.type === 'text') {
      context.fillStyle = '#eef1f1'; context.font = '600 28px sans-serif'; context.textBaseline = 'top';
      const value = layer.text || ''; let line = '', py = -layer.height / 2;
      for (const character of value) {
        if (character === '\n' || context.measureText(line + character).width > layer.width) { context.fillText(line, -layer.width / 2, py); line = character === '\n' ? '' : character; py += 40; } else line += character;
      }
      context.fillText(line, -layer.width / 2, py);
    } else if (layer.src && layer.type === 'image') {
      const image = await loadImage(layer.src); context.drawImage(image, -layer.width / 2, -layer.height / 2, layer.width, layer.height);
    } else if (layer.type === 'video') {
      const video = document.createElement('video'); video.crossOrigin = 'anonymous'; video.muted = true; video.preload = 'auto';
      await new Promise<void>((resolve, reject) => { video.onloadeddata = () => resolve(); video.onerror = () => reject(new Error('视频首帧读取失败')); video.src = layer.src || ''; });
      context.drawImage(video, -layer.width / 2, -layer.height / 2, layer.width, layer.height);
    }
    context.restore();
  }
  const anchor = document.createElement('a'); anchor.href = canvas.toDataURL('image/png'); anchor.download = (name || '画布') + '.png'; anchor.click();
}

export function makeAsset(name: string, data: { src: string; width: number; height: number }): Asset {
  return { id: crypto.randomUUID(), name, type: 'image', ...data, createdAt: new Date().toISOString(), favorite: false, tags: ['本地编辑'] };
}
