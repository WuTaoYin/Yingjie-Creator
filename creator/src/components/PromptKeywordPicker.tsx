import { useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon } from './Icon';
import './prompt-keywords.css';

export type PromptKeywordCategory = {
  id: string;
  label: string;
  keywords: string[];
};

export const PROMPT_KEYWORD_CATEGORIES: PromptKeywordCategory[] = [
  { id: 'relic', label: '文物原型', keywords: ['玉琮', '青铜鼎', '云雷纹', '饕餮纹', '青花缠枝莲', '敦煌飞天', '莲瓣纹', '缂丝花鸟'] },
  { id: 'product', label: '产品方向', keywords: ['桌面香器', '茶具', '项链吊坠', '胸针', '书签', '礼盒包装', '织物手袋', '桌面摆件'] },
  { id: 'transform', label: '设计转化', keywords: ['提取核心纹样', '延展器形轮廓', '纹样几何化', '重组纹样节奏', '保留标志性结构', '简化为现代线条', '适配日常使用', '传统与现代结合'] },
  { id: 'material', label: '材质工艺', keywords: ['青铜铸造', '和田玉', '陶瓷釉面', '缂丝织造', '大漆髹饰', '金属鎏金', '宣纸肌理', '矿物颜料'] },
  { id: 'style', label: '视觉风格', keywords: ['当代东方', '馆藏产品摄影', '极简展陈', '国潮插画', '水墨晕染', '新中式设计', '低饱和电影感', '手作质感'] },
  { id: 'composition', label: '构图光线', keywords: ['器物单体居中', '对称构图', '微距纹样', '三分构图', '大面积留白', '俯拍静物', '柔和侧窗光', '柔和轮廓光'] },
];

const EXAMPLE_PROMPT = '以玉琮的方正器形与云雷纹为灵感，设计一款桌面香器；提取纹样节奏并保留器形识别度，采用哑光青铜与玉色陶瓷，呈现当代东方馆藏产品摄影，器物单体居中，柔和侧窗光，背景留白。';

function promptSegments(value: string) {
  return value.split(/[，,、\n]+/).map(segment => segment.trim()).filter(Boolean);
}

function removePromptSegment(value: string, keyword: string) {
  const tokens = value.split(/([，,、\n]+)/);
  const targetIndex = tokens.findIndex((token, index) => index % 2 === 0 && token.trim() === keyword);
  if (targetIndex < 0) return value;
  const separatorIndex = targetIndex === 0 ? targetIndex + 1 : targetIndex - 1;
  tokens.splice(targetIndex, 1);
  if (tokens[separatorIndex]) tokens.splice(separatorIndex > targetIndex ? separatorIndex - 1 : separatorIndex, 1);
  return tokens.join('').replace(/^\s+|\s+$/g, '');
}

export default function PromptKeywordPicker({ value, onChange, disabled = false }: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [activeCategory, setActiveCategory] = useState(PROMPT_KEYWORD_CATEGORIES[0].id);
  const [exampleOpen, setExampleOpen] = useState(false);
  const categoryRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedKeywords = useMemo(() => new Set(promptSegments(value)), [value]);
  const category = PROMPT_KEYWORD_CATEGORIES.find(item => item.id === activeCategory) ?? PROMPT_KEYWORD_CATEGORIES[0];

  const moveCategory = (index: number, event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? PROMPT_KEYWORD_CATEGORIES.length - 1
      : direction ? (index + direction + PROMPT_KEYWORD_CATEGORIES.length) % PROMPT_KEYWORD_CATEGORIES.length : -1;
    if (target < 0) return;
    event.preventDefault();
    setActiveCategory(PROMPT_KEYWORD_CATEGORIES[target].id);
    categoryRefs.current[target]?.focus();
  };

  const toggleKeyword = (keyword: string) => {
    if (disabled) return;
    if (selectedKeywords.has(keyword)) {
      onChange(removePromptSegment(value, keyword));
      return;
    }
    const base = value.trimEnd();
    onChange(base ? `${base}${/[，,、\n]$/.test(base) ? '' : '，'}${keyword}` : keyword);
  };

  const appendExample = () => {
    const base = value.trimEnd();
    const next = base ? `${base}\n${EXAMPLE_PROMPT}` : EXAMPLE_PROMPT;
    if (next.length <= 4000) onChange(next);
  };
  const canAppendExample = value.trimEnd().length + (value.trim() ? 1 : 0) + EXAMPLE_PROMPT.length <= 4000;

  return <section className="prompt-keyword-picker" aria-label="创作关键词">
    <div className="prompt-keyword-guide">
      <div><strong>描述顺序</strong><span>文物主体 <i>→</i> 产品转化 <i>→</i> 材质工艺 <i>→</i> 画面效果</span></div>
      <button type="button" className="prompt-keyword-example-toggle" aria-expanded={exampleOpen} aria-controls={`${id}-example`} onClick={() => setExampleOpen(open => !open)}>
        范例 <Icon name="chevronDown" size={13}/>
      </button>
    </div>
    {exampleOpen && <div className="prompt-keyword-example" id={`${id}-example`}>
      <p>{EXAMPLE_PROMPT}</p>
      <button type="button" disabled={!canAppendExample} onClick={appendExample}><Icon name="plus" size={13}/>{canAppendExample ? '追加到描述' : '描述已达上限'}</button>
    </div>}
    <div className="prompt-keyword-heading"><span>补充要素</span><small>点选加入描述；再次点击可移除</small></div>
    <div className="prompt-keyword-categories" role="tablist" aria-label="关键词类别">
      {PROMPT_KEYWORD_CATEGORIES.map((item, index) => <button
        key={item.id}
        ref={element => { categoryRefs.current[index] = element; }}
        type="button"
        role="tab"
        aria-selected={activeCategory === item.id}
        id={`${id}-tab-${item.id}`}
        aria-controls={`${id}-list`}
        tabIndex={activeCategory === item.id ? 0 : -1}
        className={activeCategory === item.id ? 'active' : ''}
        disabled={disabled}
        onClick={() => setActiveCategory(item.id)}
        onKeyDown={event => moveCategory(index, event)}
      >{item.label}</button>)}
    </div>
    <div className="prompt-keyword-list" id={`${id}-list`} role="tabpanel" aria-labelledby={`${id}-tab-${category.id}`}>
      {category.keywords.map(keyword => {
        const selected = selectedKeywords.has(keyword);
        return <button
          key={keyword}
          type="button"
          className={`prompt-keyword ${selected ? 'selected' : ''}`}
          aria-pressed={selected}
          disabled={disabled}
          onClick={() => toggleKeyword(keyword)}
        >{selected && <Icon name="check" size={12}/>}<span>{keyword}</span></button>;
      })}
    </div>
  </section>;
}
