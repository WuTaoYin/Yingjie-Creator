import { buildImageDesignPrompt, imageStyleOptions, productDesignOptions } from './imageDesign';
import type { Asset, CulturalProductDraft, CulturalProductStage, GenerationRequest, GenerationTask } from './types';

export const LEGACY_DEFAULT_IMAGE_RELIC = 'demo-prototype-1';

export function defaultCulturalProduct(relicId = ''): CulturalProductDraft {
  return { id: crypto.randomUUID(), relicId, direction: '', product: '', style: '', relicSelected: Boolean(relicId) };
}

export function restoreCulturalProduct(value: unknown, tasks: GenerationTask[], relicIds: ReadonlySet<string>): CulturalProductDraft {
  if (!validCulturalProductDraft(value) || (value.relicId && !relicIds.has(value.relicId))) return defaultCulturalProduct();
  const legacyAutoFill = value.relicSelected === undefined && value.relicId === LEGACY_DEFAULT_IMAGE_RELIC
    && value.product === 'yarn-keychain' && value.style === 'guochao'
    && ![value.direction, value.selectedId, value.feedback, value.reviewNotes, value.shopNotes, value.refinedId, value.approvedLineArtId].some(entry => entry?.trim())
    && !tasks.some(task => !task.isSample && task.request.culturalProduct?.projectId === value.id);
  return legacyAutoFill ? { ...value, relicId: '', product: '', style: '', relicSelected: false } : value;
}

export function productFromDirection(direction: string): string | undefined {
  if (/冰箱贴|磁吸/.test(direction)) return 'fridge-magnet';
  if (/贴纸/.test(direction)) return 'sticker-set';
  if (/陶瓷摆件|陶瓷桌摆/.test(direction)) return 'ceramic-ornament';
  if (/钩织|毛线|毛玩偶/.test(direction)) return 'yarn-keychain';
  if (/毛绒|布偶/.test(direction)) return 'plush-keychain';
  if (/公仔|潮玩/.test(direction)) return 'designer-toy';
  if (/包挂/.test(direction)) return 'bag-charm';
}

interface RelicDescription { name: string; description?: string; material: string; date: string }

export function culturalProductPrompt(stage: CulturalProductStage, draft: CulturalProductDraft, relic: RelicDescription): string {
  const product = productDesignOptions.find(option => option.value === draft.product)
    ?? { value: '', label: '文创产品', prompt: '符合创作描述、体现原型特征的文创产品' };
  const style = imageStyleOptions.find(option => option.value === draft.style)
    ?? { value: '', label: '', prompt: '根据创作描述和文物特征选取合适的色彩、材料和表现方式' };
  if (stage === 'ideation') {
    return `${buildImageDesignPrompt(draft.direction, {
      artifactName: relic.name, artifactDescription: relic.description || relic.date, artifactMaterial: relic.material, product, style,
    })}\n每张仅展示一个完整单品的四分之三正面视图，便于对比造型与配色。多张候选在配色和细节上各有区别，核心器形与工艺一致。`;
  }
  if (stage === 'turnaround') {
    return [
      `以已采用的参考图为准，为「${relic.name}」衍生${product.label}绘制彩色三视图。`,
      '同一张横向图，左至右依次为正面、侧面、背面。三视图使用统一尺度、基准与正交视角，保留参考图的配色、材质、轮廓、纹样和连接结构。背景素净，无文字和水印。',
    ].join('\n\n');
  }
  if (stage === 'lineart') {
    return [
      `以彩色三视图为准，为「${relic.name}」衍生${product.label}绘制黑白打样线稿。`,
      '同一张横向白底图，左至右依次为正面、侧面、背面。三视图同尺度、同基准，正交视角，完整展示外轮廓、挂点、拼接和可制作的纹样。黑色细实线，避免透视、阴影、灰度、色块、文字和水印。遵循参考图的结构与比例。',
      draft.feedback?.trim() ? `甲方或工厂修改意见，优先执行：${draft.feedback.trim()}` : '',
    ].filter(Boolean).join('\n\n');
  }
  return [
    `基于参考图中的「${relic.name}」衍生${product.label}定稿，拍摄清晰、完整、可用于商品详情页的产品主图。`,
    '忠实保留定稿的配色、轮廓、材质、纹样和连接结构。干净背景与柔和棚拍光，对焦主体，不加文字、水印、价格、尺寸或其他规格。',
    draft.feedback?.trim() ? `体现已确认的打样修改：${draft.feedback.trim()}` : '',
  ].filter(Boolean).join('\n\n');
}

export function culturalProductTaskStage(link: NonNullable<GenerationRequest['culturalProduct']>): CulturalProductStage {
  return link.stage === 'lineart' && link.lineartPass === 'threeview' ? 'turnaround' : link.stage;
}

export function culturalProductTasks(tasks: GenerationTask[], draft: CulturalProductDraft, stage: CulturalProductStage, turnaroundIds: readonly string[] = []) {
  return tasks.filter(task => {
    const link = task.request.culturalProduct;
    if (task.isSample || link?.projectId !== draft.id || culturalProductTaskStage(link) !== stage) return false;
    if (stage === 'ideation') return true;
    if (!draft.selectedId || !task.request.referenceIds.includes(draft.selectedId)) return false;
    if (stage === 'turnaround') return true;
    if (stage === 'detail') return Boolean(draft.approvedLineArtId && link.lineArtId === draft.approvedLineArtId);
    if (link.turnaroundId && !turnaroundIds.includes(link.turnaroundId)) return false;
    return (link.feedback ?? '') === (draft.feedback?.trim() ?? '');
  });
}

export function culturalProductImages(tasks: GenerationTask[], assets: Asset[]) {
  const ids = new Set(tasks.flatMap(task => task.assetIds));
  return assets.filter(asset => asset.type === 'image' && ids.has(asset.id));
}

export function validCulturalProductDraft(value: unknown): value is CulturalProductDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const draft = value as Record<string, unknown>;
  const prompts = draft.prompts;
  return typeof draft.id === 'string' && draft.id.length > 0 && draft.id.length <= 200
    && ['relicId', 'product', 'style'].every(key => typeof draft[key] === 'string' && String(draft[key]).length <= 200)
    && (draft.relicSelected === undefined || typeof draft.relicSelected === 'boolean')
    && (draft.fromCrochetHistory === undefined || typeof draft.fromCrochetHistory === 'boolean')
    && (draft.crochetHistoryId === undefined || draft.crochetHistoryId === 'live')
    && (prompts === undefined || (prompts !== null && typeof prompts === 'object' && !Array.isArray(prompts)
      && Object.entries(prompts).every(([key, prompt]) => ['ideation', 'turnaround', 'lineart', 'detail'].includes(key) && typeof prompt === 'string' && prompt.length <= 4000)))
    && typeof draft.direction === 'string' && draft.direction.length <= 2000
    && ['selectedId', 'refinedId', 'refinedFromId', 'approvedLineArtId'].every(key => draft[key] === undefined || typeof draft[key] === 'string' && String(draft[key]).length <= 200)
    && ['feedback', 'reviewNotes', 'shopNotes'].every(key => draft[key] === undefined || typeof draft[key] === 'string' && String(draft[key]).length <= 2000);
}

export function validCulturalProductTask(value: unknown): value is NonNullable<GenerationRequest['culturalProduct']> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const link = value as Record<string, unknown>;
  return typeof link.projectId === 'string' && link.projectId.length > 0 && link.projectId.length <= 200
    && ['ideation', 'turnaround', 'lineart', 'detail'].includes(String(link.stage))
    && (link.feedback === undefined || typeof link.feedback === 'string' && link.feedback.length <= 2000)
    && (link.lineArtId === undefined || typeof link.lineArtId === 'string' && link.lineArtId.length <= 200)
    && (link.turnaroundId === undefined || typeof link.turnaroundId === 'string' && link.turnaroundId.length <= 200)
    && (link.lineartPass === undefined || link.stage === 'lineart' && ['threeview', 'lineart'].includes(String(link.lineartPass)))
    && (link.draft === undefined || (validCulturalProductDraft(link.draft) && link.draft.id === link.projectId));
}
