import type { CrochetSampleRecord } from './components/CrochetDesignSample';

const candidates = [
  { id: 'green', title: '松绿方案', url: '/samples/demo-1.png' },
  { id: 'orange', title: '陶橙方案', url: '/samples/demo-2.png' },
  { id: 'blue', title: '湖蓝方案', url: '/samples/demo-3.png' },
];

export const crochetDesignSample: CrochetSampleRecord = {
  title: '产品创作示例',
  reference: { url: '/samples/demo-1.png', name: '合成收纳器原型' },
  direction: { product: '桌面收纳器', style: '简洁几何', features: '圆角外壳与开放口' },
  candidates,
  selectedId: 'green',
};

export const crochetLiveCreation: CrochetSampleRecord = {
  ...crochetDesignSample,
  title: '从候选到交付的合成示例',
  initialBrief: '根据原型提供三个颜色方案并记录最终取舍。',
  productionNotes: ['确认工艺前由项目成员复核结构和尺寸。'],
};
