import type { SampleSpec } from '../samples';

export interface CultureProductIdea {
  name: string;
  direction: string;
}

export interface CultureProfile {
  overview: string;
  designElements: string[];
  productIdeas: CultureProductIdea[];
}

const profilesByCategory: Record<string, CultureProfile> = {
  陶瓷: {
    overview: '陶瓷以器形、胎釉和表面装饰共同形成视觉语言。可从轮廓、釉色层次与器表纹样提取设计线索。',
    designElements: ['器形轮廓', '釉色层次', '表面纹样'],
    productIdeas: [
      { name: '桌面花器', direction: '提炼器口与肩部轮廓，转化为当代小型花器。' },
      { name: '茶具组合', direction: '从釉色和器身比例出发，延展为杯、托与茶仓。' },
      { name: '纹样文具', direction: '将局部装饰整理为连续图案，用于笔记本或书签。' },
    ],
  },
  玉器: {
    overview: '玉器常通过材质光泽、对称结构和镂雕细节建立含蓄而稳定的视觉感受。可观察外轮廓、孔洞和纹饰节奏。',
    designElements: ['温润质感', '对称结构', '镂雕纹样'],
    productIdeas: [
      { name: '首饰系列', direction: '保留圆形、方形或穿孔结构，转化为吊坠与耳饰。' },
      { name: '香插摆件', direction: '提取玉器的比例与留白关系，形成桌面陈设。' },
      { name: '随身挂饰', direction: '以简化轮廓制作轻量挂件，突出材质与纹样。' },
    ],
  },
  青铜: {
    overview: '青铜器可从厚重器形、铸造结构和表面纹饰观察其礼仪与陈设属性。设计转译适合保留结构秩序和金属肌理。',
    designElements: ['器物结构', '铸造肌理', '几何纹样'],
    productIdeas: [
      { name: '金属香器', direction: '以器身比例和足部结构为灵感，简化成现代香插。' },
      { name: '桌面收纳', direction: '转译器盖与器腹关系，设计小型首饰或文具收纳器。' },
      { name: '图形徽章', direction: '提取局部纹样，制作压纹金属徽章或书签。' },
    ],
  },
  书画: {
    overview: '书画的构图、笔墨浓淡和留白可作为平面设计的主要线索。创作时可保留观看节奏，并避免把原作裁切成单一装饰符号。',
    designElements: ['笔墨层次', '构图留白', '卷轴比例'],
    productIdeas: [
      { name: '折页手账', direction: '沿用长卷的展开节奏，组织图文与书写空间。' },
      { name: '家居织物', direction: '提取画面色阶与疏密关系，开发抱枕或桌旗图案。' },
      { name: '艺术海报', direction: '保留画面留白和题跋区域，形成展览衍生海报。' },
    ],
  },
  织绣: {
    overview: '织绣作品适合从组织结构、纹样重复和色彩搭配切入。图案复用时可保留原有比例关系，再调整为适合现代载体的密度。',
    designElements: ['经纬结构', '连续纹样', '色彩组合'],
    productIdeas: [
      { name: '丝巾与方巾', direction: '把局部纹样转为边饰或中心构图，适配不同尺寸。' },
      { name: '布艺收纳', direction: '以纹样节奏开发眼镜袋、书衣或收纳袋。' },
      { name: '纹样卡片', direction: '整理纹样单元与配色，制作可组合的设计素材卡。' },
    ],
  },
  漆器: {
    overview: '漆器的层叠光泽、器物轮廓和雕饰细节具有较强的触感联想。设计转译可借用色彩和装饰层次，不必直接复制器形。',
    designElements: ['漆色层次', '雕饰细节', '器表光泽'],
    productIdeas: [
      { name: '首饰盒', direction: '以小型漆盒的开合与层次关系设计现代收纳盒。' },
      { name: '桌面托盘', direction: '转译漆色和边饰节奏，开发轻量托盘或果盘。' },
      { name: '包装纹样', direction: '把局部装饰提取为礼盒的边框与内衬图案。' },
    ],
  },
  造像: {
    overview: '造像可从姿态、衣纹、手势与材质表面观察视觉特征。面向文创设计时，建议优先使用轮廓、色彩和空间构图作为灵感。',
    designElements: ['人物姿态', '衣纹线条', '空间构图'],
    productIdeas: [
      { name: '艺术摆件', direction: '以整体姿态和底座比例为参考，形成现代桌面陈设。' },
      { name: '主题书签', direction: '提取衣纹或背光轮廓，做成线性金属书签。' },
      { name: '图像卡组', direction: '围绕造像细节制作观察卡与展签式收藏卡。' },
    ],
  },
  陶俑: {
    overview: '陶俑以人物造型、服饰轮廓和姿态细节呈现形象特征。可将整体比例与局部动作作为角色化设计的参考。',
    designElements: ['人物比例', '服饰轮廓', '动作姿态'],
    productIdeas: [
      { name: '角色摆件', direction: '保留人物姿态和服饰大形，开发系列桌面摆件。' },
      { name: '表情贴纸', direction: '从人物姿态中提取动作语言，制作数字或纸本贴纸。' },
      { name: '故事卡片', direction: '以人物形象为线索设计可收藏的主题卡片。' },
    ],
  },
  器乐: {
    overview: '传统乐器的构造、材料与演奏姿态共同形成文化意象。可从弦、孔、木纹和轮廓提取图形与产品结构。',
    designElements: ['乐器轮廓', '弦与孔位', '木质纹理'],
    productIdeas: [
      { name: '音乐主题文具', direction: '将弦线与孔位节奏转为笔记本封面和书签图案。' },
      { name: '香氛摆件', direction: '借用乐器的长形轮廓，开发桌面香氛或扩香座。' },
      { name: '声音明信片', direction: '结合器物图像与音频二维码，制作可聆听的收藏卡。' },
    ],
  },
  陈设: {
    overview: '陈设器物与室内空间、观看角度和使用场景相关。设计转译可重点考虑器物比例、装饰边界与空间层次。',
    designElements: ['空间比例', '边饰结构', '陈列层次'],
    productIdeas: [
      { name: '小型屏风', direction: '借鉴分片与框架结构，转化为桌面或书架陈设。' },
      { name: '装饰画组', direction: '将画面分区与边饰关系组织成可组合墙面图。' },
      { name: '桌面置物架', direction: '从层叠结构获得启发，设计轻量展示与收纳用品。' },
    ],
  },
};

const fallbackProfile: CultureProfile = {
  overview: '可从馆藏名称、器物轮廓、材质和表面细节中提取设计线索。以下方向用于创意探索，不替代文物研究与工艺考证。',
  designElements: ['器物轮廓', '材质质感', '局部纹样'],
  productIdeas: [
    { name: '主题文具', direction: '以器物图像和色彩为灵感，探索书签、笔记本等轻量产品。' },
    { name: '桌面陈设', direction: '提取轮廓或结构特点，转化为现代空间中的小型摆件。' },
    { name: '图案包装', direction: '从局部细节发展重复纹样，用于礼盒或包装纸。' },
  ],
};

export function getCultureProfile(sample: SampleSpec): CultureProfile {
  return profilesByCategory[sample.category] ?? fallbackProfile;
}

export function getCultureTags(sample: SampleSpec): string[] {
  return [...new Set([sample.culture, sample.category, sample.material, ...getCultureProfile(sample).designElements])];
}
