const maxAssetBytes = 16 * 1024 * 1024;
const svgNamespace = 'http://www.w3.org/2000/svg';
const staticSvgElements = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'path', 'line', 'polyline', 'polygon',
  'rect', 'circle', 'ellipse', 'text', 'tspan', 'textPath', 'title', 'desc',
  'metadata', 'style', 'linearGradient', 'radialGradient', 'stop', 'pattern',
  'clipPath', 'mask', 'marker', 'filter', 'feBlend', 'feColorMatrix',
  'feComponentTransfer', 'feComposite', 'feDropShadow', 'feFlood', 'feFuncA',
  'feFuncB', 'feFuncG', 'feFuncR', 'feGaussianBlur', 'feMerge', 'feMergeNode',
  'feMorphology', 'feOffset',
]);
const svgLocalReference = /^#[\w.:-]+$/u;

export async function rasterMime(blob: Blob): Promise<string | undefined> {
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const startsWith = (signature: number[], offset = 0) =>
    signature.every((value, index) => bytes[offset + index] === value);
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
}

function containsExternalSvgCss(value: string): boolean {
  const css = value.replace(/\/\*[\s\S]*?\*\//g, '');
  if (/[@\\]/.test(css)) return true;
  const localUrlsRemoved = css.replace(/url\(\s*(['"]?)(#[\w.:-]+)\1\s*\)/gi, '');
  return /url\s*\(/i.test(localUrlsRemoved);
}

function validateStaticSvg(text: string) {
  if (/<!\s*(?:DOCTYPE|ENTITY)\b|<\?(?!xml\s)/i.test(text)) {
    throw new Error('SVG 不能包含外部声明或样式指令。');
  }
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (doc.querySelector('parsererror') || root.localName !== 'svg' || root.namespaceURI !== svgNamespace) {
    throw new Error('无法读取 SVG 图稿。');
  }
  for (const element of doc.querySelectorAll('*')) {
    if (element.namespaceURI !== svgNamespace || !staticSvgElements.has(element.localName)
      || (element.localName === 'style' && containsExternalSvgCss(element.textContent ?? ''))) {
      throw new Error('SVG 需要是静态矢量图，且只能引用图稿内部资源。');
    }
    for (const { localName, namespaceURI, value } of element.attributes) {
      const name = localName.toLowerCase();
      if (namespaceURI === 'http://www.w3.org/2000/xmlns/') continue;
      if (name.startsWith('on') || name === 'base' || name === 'src' ||
        (name === 'href' && !svgLocalReference.test(value.trim())) ||
        (name === 'style' ? containsExternalSvgCss(value) : /url\s*\(/i.test(value) && containsExternalSvgCss(value))) {
        throw new Error('SVG 不能包含脚本或外部资源。');
      }
    }
  }
}

export async function validateRefinedFile(file: File): Promise<void> {
  if (!file.size || file.size > maxAssetBytes) throw new Error('精修文件需小于 16 MB，且不能为空。');
  const raster = await rasterMime(file);
  if (raster && (!file.type || file.type === raster)) {
    const image = await createImageBitmap(file).catch(() => undefined);
    if (!image) throw new Error('无法读取精修图片。');
    image.close();
    return;
  }
  if (!raster && (file.type === 'image/svg+xml' || (!file.type && /\.svg$/i.test(file.name)))) {
    validateStaticSvg(await file.text());
    return;
  }
  throw new Error('支持 PNG、JPEG、WebP 或静态 SVG 图稿。');
}

interface DetailImage {
  name: string;
  src: string;
}

interface ProductDetailInput {
  title: string;
  relicName: string;
  product: string;
  style: string;
  chosen: DetailImage;
  detail?: DetailImage;
  lineArt?: DetailImage;
  notes?: string;
}

function escapeHtml(text: string): string {
  const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return text.replace(/[&<>"']/g, character => entities[character]);
}

async function embedRaster(image: DetailImage, caption: string): Promise<string> {
  const url = new URL(image.src, location.href);
  if (url.protocol !== 'data:' && (url.origin !== location.origin || !['https:', 'http:', 'blob:'].includes(url.protocol))) {
    throw new Error('详情页只能嵌入工作台的图片素材。');
  }
  const response = await fetch(url, { redirect: 'error' });
  if (!response.ok) throw new Error(`无法读取「${image.name}」。`);
  const blob = await response.blob();
  if (blob.size > maxAssetBytes) throw new Error(`「${image.name}」超过详情页单图 16 MB 限制。`);
  const mime = await rasterMime(blob);
  if (!mime) throw new Error(`「${image.name}」不是可嵌入的 PNG、JPEG 或 WebP。`);
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('图片编码失败。'));
    reader.onerror = () => reject(reader.error ?? new Error('图片编码失败。'));
    reader.readAsDataURL(new Blob([blob], { type: mime }));
  });
  return `<figure><img src="${data}" alt="${escapeHtml(image.name)}"><figcaption>${escapeHtml(caption)}</figcaption></figure>`;
}

export async function buildCulturalProductDetail(input: ProductDetailInput): Promise<string> {
  const panels = [
    embedRaster(input.chosen, '定稿效果图'),
    ...(input.detail ? [embedRaster(input.detail, '商品详情视觉')] : []),
    ...(input.lineArt ? [embedRaster(input.lineArt, '正、侧、背三视图参考')] : []),
  ];
  const imageMarkup = (await Promise.all(panels)).join('');
  const title = escapeHtml(input.title);
  const notes = input.notes?.trim();
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
body{margin:0;background:#f6f7f4;color:#242725;font:16px/1.65 system-ui,sans-serif}
main{max-width:960px;margin:0 auto;padding:32px 20px}
h1{margin:0 0 12px;line-height:1.25}
dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 18px;margin:0 0 24px}
dt,figcaption{color:#535b55}
dd{margin:0}
.visuals{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:16px}
figure{margin:0;min-width:0}
img{display:block;width:100%;max-height:500px;object-fit:contain;background:white;border:1px solid #e2e5e0;border-radius:8px;box-sizing:border-box}
figcaption{margin:6px 0 0;font-size:14px}
p{white-space:pre-wrap;overflow-wrap:anywhere}
</style></head><body><main>
<h1>${title}</h1>
<dl><dt>文物原型</dt><dd>${escapeHtml(input.relicName)}</dd><dt>产品</dt><dd>${escapeHtml(input.product)}</dd><dt>风格</dt><dd>${escapeHtml(input.style)}</dd></dl>
<div class="visuals">${imageMarkup}</div>
${notes ? `<section><h2>设计与打样说明</h2><p>${escapeHtml(notes)}</p></section>` : ''}
</main></body></html>`;
}

export async function exportCulturalProductDetail(input: ProductDetailInput): Promise<void> {
  const html = await buildCulturalProductDetail(input);
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const filename = input.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim().replace(/\.+$/, '').slice(0, 70);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename || '文创商品'}-详情页.html`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
