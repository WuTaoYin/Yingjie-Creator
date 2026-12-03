export interface ProductDesignOption {
  value: string;
  label: string;
  prompt: string;
}

export interface ImageStyleOption {
  value: string;
  label: string;
  prompt: string;
}

export const productDesignOptions: ProductDesignOption[] = [
  { value: 'plush-doll', label: '毛绒玩偶', prompt: '可量产的独立毛绒玩偶，保留文物原型的标志性轮廓和配色，采用短绒、刺绣与软填充，展示稳定站姿和可清洁的缝制结构' },
  { value: 'plush-keychain', label: '毛绒挂件', prompt: '可量产的毛绒挂件，保留易识别的站姿轮廓，顶部设计牢固的金属挂环，表现短绒、刺绣和软填充工艺' },
  { value: 'designer-toy', label: '潮玩公仔', prompt: '桌面潮玩公仔，保留文物原型的站姿和关键纹饰，呈现细腻搪胶与局部釉面质感' },
  { value: 'ceramic-ornament', label: '陶瓷摆件', prompt: '可制作的陶瓷桌面摆件，呈现真实陶土胎体、釉色和稳定底座' },
  { value: 'fridge-magnet', label: '冰箱贴', prompt: '轻量化立体冰箱贴，保留轮廓和标志性纹样，背面带磁吸结构' },
  { value: 'bag-charm', label: '包挂饰', prompt: '小尺寸包挂饰，配有耐用连接环与精细织带，适合日常携带' },
  { value: 'sticker-set', label: '贴纸套装', prompt: '一组可印刷的文创贴纸，保留文物主体与关键细节，边缘清晰、适合裁切' },
  { value: 'yarn-keychain', label: '毛线挂件', prompt: '可制作的毛线钩织挂件，表现清楚的针织线圈、纱线走向与软填充结构，简化细小纹样为可实现的换线或刺绣，顶部设计牢固挂环，不使用短绒皮毛质感' },
];

export const imageStyleOptions: ImageStyleOption[] = [
  { value: 'new-chinese-toy', label: '新中式潮玩', prompt: '新中式潮玩设计，克制提取传统纹样，以青绿、暖白和朱砂作点缀' },
  { value: 'museum-product', label: '博物馆产品摄影', prompt: '博物馆商店高完成度产品摄影，浅色无缝背景，柔和棚拍光，清晰展示材质与结构' },
  { value: 'soft-plush', label: '柔软治愈系', prompt: '温暖柔和的治愈系设计，圆润比例、细腻织物、干净柔光和轻盈阴影' },
  { value: 'minimal-modern', label: '现代极简', prompt: '现代极简设计语言，简洁几何轮廓、低饱和配色、留白充足' },
  { value: 'hand-painted', label: '手绘插画', prompt: '细节清楚的手绘文创插画，保留文物造型特征，使用自然纸感与克制的传统色' },
  { value: 'guochao', label: '国潮风', prompt: '国潮文创设计，从文物可核对的器形与纹样提取视觉元素，结合现代可爱比例与清楚轮廓，避免堆砌无来源的符号' },
];

export interface ImageDesignContext {
  artifactName: string;
  artifactDescription: string;
  artifactMaterial: string;
  product: ProductDesignOption;
  style: ImageStyleOption;
}

export function buildImageDesignPrompt(extraPrompt: string, context: ImageDesignContext): string {
  const detail = extraPrompt.trim();
  return [
    `以参考图中的「${context.artifactName}」为文物原型，${context.artifactDescription}。`,
    `尊重原型的器形、姿态、釉色与可辨识纹饰；文物材质为${context.artifactMaterial}。将其转化为${context.product.prompt}。`,
    `视觉方向：${context.style.prompt}。生成一张主体完整、可落地制作的单品商品设计效果图，突出产品比例、连接结构、材质工艺和清楚轮廓；背景简洁，不拼贴多格，不添加说明文字或水印。`,
    detail ? `补充要求：${detail}` : '',
  ].filter(Boolean).join('\n\n');
}
