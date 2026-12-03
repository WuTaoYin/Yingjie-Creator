import { useEffect, useMemo, useRef, useState } from 'react';
import { AGENT_SKILLS, getAgentSkill } from '../agentSkills';
import type { AgentSkillId, Asset } from '../types';
import { uid } from '../types';
import { Icon } from './Icon';
import FlowButton from './FlowButton';
import SelectMenu from './SelectMenu';
import { SpotlightArticle, SpotlightButton } from './SpotlightCard';
import { SUBJECT_LIBRARY_STORAGE_KEY, type Subject } from '../portableWorkspaceSettings';

export type CreatorAction = AgentSkillId | 'image' | 'video' | 'canvas' | 'assets' | 'settings' | 'shortDrama' | 'motion' | 'marketing';

const tools: { category: string; cards: { title: string; subtitle: string; icon: string; action: CreatorAction; badge?: string }[] }[] = [
  { category: '视频创作', cards: [
    { title: '视频生成', subtitle: '文案或图片生成视频片段', icon: 'video', action: 'video' },
    { title: '短剧工作室', subtitle: '从故事梗概规划连续分场', icon: 'file', action: 'shortDrama' },
    { title: '动效工作室', subtitle: '设定主体运动和镜头节奏', icon: 'play', action: 'motion' },
    { title: '视频局部重拍', subtitle: '重新组织指定片段和前后衔接', icon: 'refresh', action: 'video-reshoot' },
    { title: '视频改画幅', subtitle: '准备横屏、竖屏和方形构图', icon: 'crop', action: 'video' },
    { title: '智能超清', subtitle: '提升清晰度工作流待 API 接入', icon: 'expand', action: 'assets', badge: '待 API' },
  ] },
  { category: '图片创作', cards: [
    { title: '图片生成', subtitle: '从文字描述开始创作图片', icon: 'image', action: 'image' },
    { title: '智能编辑', subtitle: '裁剪、调整、遮罩和局部编辑', icon: 'sliders', action: 'smart-edit' },
    { title: '局部重绘', subtitle: '在画布选择区域并提交编辑意图', icon: 'brush', action: 'smart-edit' },
    { title: '一键扩图', subtitle: '扩展画布边缘并保留位置参数', icon: 'expand', action: 'smart-edit' },
    { title: '去背景与图像消除', subtitle: '本地操作入口，分割模型待接入', icon: 'image', action: 'smart-edit', badge: '待 API' },
    { title: '图层分离', subtitle: '在自由画布组织图层素材', icon: 'layers', action: 'canvas' },
    { title: '图片多角度', subtitle: '指定主体并整理目标视角', icon: 'rotate', action: 'multi-angle' },
    { title: '提示词反推', subtitle: '结构化拆解主体与画面语言', icon: 'text', action: 'prompt-reverse' },
  ] },
  { category: '文物文创', cards: [
    { title: '文创商品摄影', subtitle: '围绕器形、材质与文物纹样组织视觉', icon: 'image', action: 'marketing-agent' },
    { title: '文物主题广告', subtitle: '从馆藏故事与文创卖点整理分镜', icon: 'sparkles', action: 'marketing' },
    { title: '文物衍生设计', subtitle: '准备文物原型与生活化场景参考', icon: 'refresh', action: 'marketing' },
    { title: '馆藏主题海报', subtitle: '用馆藏图像整理展览与商品版式', icon: 'copy', action: 'marketing' },
  ] },
  { category: '镜头与空间', cards: [
    { title: '电影长镜头', subtitle: '设计连续运动路径和起止构图', icon: 'video', action: 'long-take' },
    { title: '3D 导演台', subtitle: '预演空间、动作路线和机位', icon: 'canvas', action: 'director-3d' },
    { title: '深度动作捕捉', subtitle: '拆分动作阶段和空间方向', icon: 'hand', action: 'motion-capture' },
    { title: '智能打光', subtitle: '整理主光、补光和轮廓光', icon: 'sparkles', action: 'lighting' },
    { title: '720 全景图', subtitle: '规划环绕空间与观察方向', icon: 'expand', action: 'panorama' },
    { title: '即梦插件与 CLI', subtitle: '第三方集成方式尚待 API 确认', icon: 'link', action: 'settings', badge: '待 API' },
  ] },
];

export function ToolDirectory({ onSelect }: { onSelect: (action: CreatorAction) => void }) {
  return <section className="creator-tool-directory">
    <header className="page-head directory-header">
      <h1>AI 工具</h1>
      <span>{tools.reduce((sum, group) => sum + group.cards.length, 0)} 项工具</span>
    </header>
    {tools.map(group => <section className="tool-category" key={group.category} aria-label={group.category}>
      <header><h2>{group.category}</h2><span>{group.cards.length} 项</span></header>
      <div className="tool-card-grid">
        {group.cards.map(card => <SpotlightButton className="tool-card" key={card.title} onClick={() => onSelect(card.action)}>
          <span className="tool-card-icon"><Icon name={card.icon} size={18} /></span>
          <span className="tool-card-copy"><strong>{card.title}</strong><small>{card.subtitle}</small></span>
          {card.badge && <em>{card.badge}</em>}
          <Icon name="chevronRight" size={15} />
        </SpotlightButton>)}
      </div>
    </section>)}
  </section>;
}

const inspiration = [
  { tag: '文物短片', title: '玉琮的纹样', prompt: '以一件玉琮式礼器为主角，先展示整体形制，再缓慢推进至表面纹样，以展厅光线和克制旁白营造历史纵深；保持文物形态稳定，不新增纹饰或铭文。', mode: 'video' as const, asset: 'landscape' },
  { tag: '文物短片', title: '青花器物志', prompt: '一件青花茶壶在静谧展厅中呈现，镜头从器形轮廓移至青花纹样与手工细节，配合柔和侧光，制作 20 秒馆藏介绍短片。', mode: 'video' as const, asset: 'city' },
  { tag: '文创设计', title: '水仙纹礼盒', prompt: '以馆藏水仙纹漆盒为灵感，提取雕刻花纹与朱漆质感，设计一套现代博物馆文创礼盒，保留文物与衍生设计的区别，不添加虚构馆藏信息。', mode: 'image' as const, asset: 'product' },
  { tag: '文创设计', title: '馆藏茶器系列', prompt: '从青釉小瓶的釉色与器型提炼设计语言，延展为现代茶器与包装视觉，呈现产品细节、材质和比例，避免直接改动原文物造型。', mode: 'image' as const, asset: 'forest' },
  { tag: '馆藏视觉', title: '乐师组像说明图', prompt: '围绕中国乐师组像制作一张博物馆藏品说明视觉，展示人物组合、服饰与动作细节，留出标题和藏品信息区域，不生成未经确认的年代或考据文字。', mode: 'image' as const, asset: 'interior' },
  { tag: '馆藏视觉', title: '仕女像主题海报', prompt: '以一尊坐姿仕女像为主题设计博物馆展览海报，突出彩绘、姿态和器物细节，构图清晰、留白克制，预留后期排版区域，不生成文字。', mode: 'image' as const, asset: 'portrait' },
];

export function ExploreGallery({ assets, onUse }: { assets: Asset[]; onUse: (prompt: string, mode: 'image' | 'video', asset?: Asset) => void }) {
  const [filter, setFilter] = useState('精选');
  const [query, setQuery] = useState('');
  const filtersRef = useRef<HTMLDivElement>(null);
  const fallbackRef = useRef<HTMLSpanElement>(null);
  const filters = ['精选', '文物短片', '文创设计', '馆藏视觉'];
  const visible = useMemo(() => {
    const term = query.trim();
    return inspiration.filter(item =>
      (filter === '精选' || item.tag === filter) && (item.title + item.prompt).includes(term));
  }, [filter, query]);

  useEffect(() => {
    if (!filtersRef.current) return;
    const liquid = window.__workbenchLiquidMount?.(filtersRef.current, fallbackRef.current);
    return () => liquid?.destroy();
  }, []);

  return <section className="explore-page">
    <header className="page-head explore-heading">
      <h1>文物创作灵感</h1>
      <label className="search-field explore-search">
        <Icon name="search" size={16} />
        <input aria-label="搜索创意" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索创意" />
      </label>
    </header>
    <div className="explore-filter-bar">
      <div ref={filtersRef} className="explore-tabs" role="group" aria-label="创意分类"
        data-liquid-appearance="primary" data-liquid-motion="fluid" data-selection-state="idle">
        <span ref={fallbackRef} className="ui-nav-drop" aria-hidden="true" hidden />
        {filters.map(item => <button type="button" key={item} aria-pressed={filter === item} onClick={() => setFilter(item)}>{item}</button>)}
      </div>
      <span role="status">{visible.length} 项创意</span>
    </div>
    <div className="inspiration-grid">{visible.map(item => {
      const asset = assets.find(value => value.id === `sample-${item.asset}`);
      return <SpotlightArticle className="inspiration-card" key={item.title}>
        <div className="inspiration-image">{asset && <img src={asset.src} alt={asset.name} loading="lazy" decoding="async" />}</div>
        <div className="inspiration-content">
          <span className="inspiration-category">{item.tag}</span>
          <h2>{item.title}</h2>
          <p>{item.prompt}</p>
          <FlowButton variant="quiet" className="inspiration-action" aria-label={`使用此创意：${item.title}`} onClick={() => onUse(item.prompt, item.mode, asset)}>
            使用此创意
          </FlowButton>
        </div>
      </SpotlightArticle>;
    })}{!visible.length && <div className="explore-no-results">没有匹配的创意</div>}</div>
    <p className="explore-source-note">合成案例可用于验证工作流。可以导入企业自有参考素材。</p>
  </section>;
}

export function SubjectLibrary({ assets, onUse }: { assets: Asset[]; onUse: (asset: Asset) => void }) {
  const [subjects, setSubjects] = useState<Subject[]>(() => {
    try { const value = JSON.parse(localStorage.getItem(SUBJECT_LIBRARY_STORAGE_KEY) || '[]'); return Array.isArray(value) ? value.filter(item => item && typeof item.id === 'string' && typeof item.assetId === 'string') : []; }
    catch { return []; }
  });
  const [tab, setTab] = useState<'assets' | 'subjects'>('assets');
  const [assetId, setAssetId] = useState(assets.find(asset => asset.type === 'image')?.id ?? '');
  useEffect(() => { try { localStorage.setItem(SUBJECT_LIBRARY_STORAGE_KEY, JSON.stringify(subjects)); } catch { /* local draft remains available until refresh */ } }, [subjects]);
  const linkedSubjects = subjects.map(subject => ({ subject, asset: assets.find(asset => asset.id === subject.assetId) })).filter((item): item is { subject: Subject; asset: Asset } => Boolean(item.asset));
  const addSubject = () => {
    const asset = assets.find(item => item.id === assetId && item.type === 'image');
    if (!asset) return;
    setSubjects(current => [{ id: uid('subject'), name: asset.name, assetId: asset.id, description: '' }, ...current]);
    setTab('subjects');
  };
  return <section className="subject-library-page">
    <header className="page-head"><div><div className="eyebrow">素材与主体</div><h1>资产和主体</h1><p>管理本地素材，并为常用文物原型或文创产品建立参考条目。</p></div><button className="primary-button" onClick={addSubject} disabled={!assets.some(asset => asset.type === 'image')}><Icon name="plus" size={16}/>从图片建立主体</button></header>
    <div className="asset-toolbar"><div className="asset-tabs"><button className={tab === 'assets' ? 'selected' : ''} onClick={() => setTab('assets')}>素材 <span>{assets.length}</span></button><button className={tab === 'subjects' ? 'selected' : ''} onClick={() => setTab('subjects')}>主体 <span>{linkedSubjects.length}</span></button></div>{tab === 'assets' ? <div className="subject-select"><SelectMenu className="subject-select-menu" label="选择主体参考图" value={assetId} onChange={setAssetId} options={assets.filter(asset => asset.type === 'image').map(asset => ({ value: asset.id, label: asset.name }))}/></div> : <span className="subject-local-note">主体说明保存在此浏览器</span>}</div>
    {tab === 'assets' ? <div className="asset-grid">{assets.map(asset => <button className="subject-asset" key={asset.id} onClick={() => onUse(asset)}><img src={asset.thumbnail || asset.src} alt=""/><span><strong>{asset.name}</strong><small>{asset.type === 'video' ? '视频素材' : '图片素材'} · 加入创作参考</small></span><Icon name="link" size={15}/></button>)}</div> : linkedSubjects.length ? <div className="subject-grid">{linkedSubjects.map(({ subject, asset }) => <article className="subject-card" key={subject.id}><img src={asset.thumbnail || asset.src} alt=""/><div><input aria-label={`${subject.name} 主体名称`} value={subject.name} maxLength={80} onChange={event => setSubjects(current => current.map(item => item.id === subject.id ? { ...item, name: event.target.value } : item))}/><textarea aria-label={`${subject.name} 主体特征`} value={subject.description} maxLength={500} onChange={event => setSubjects(current => current.map(item => item.id === subject.id ? { ...item, description: event.target.value } : item))} placeholder="主体特征、服装、材质或不可变化内容"/><div><button className="text-button" onClick={() => onUse(asset)}><Icon name="link" size={14}/>加入创作参考</button><button className="icon-button" aria-label={`删除主体 ${subject.name}`} title="删除主体" onClick={() => setSubjects(current => current.filter(item => item.id !== subject.id))}><Icon name="trash" size={15}/></button></div></div></article>)}</div> : <div className="empty-state"><div className="empty-icon"><Icon name="image" size={22}/></div><h2>还没有主体条目</h2><p>从一张本地图片建立主体，并记录需要保持一致的特征。</p><button className="quiet-button" onClick={() => setTab('assets')}>查看素材</button></div>}
  </section>;
}

export function toolSkill(action: CreatorAction): AgentSkillId | null {
  return AGENT_SKILLS.some(skill => skill.id === action) ? action as AgentSkillId : null;
}

export function toolLabel(action: CreatorAction): string {
  const skill = AGENT_SKILLS.find(item => item.id === action);
  return skill ? getAgentSkill(skill.id).name : ({
    image: '图片生成', video: '视频生成', canvas: '智能画布', assets: '素材库', settings: '接口设置',
    shortDrama: '短剧工作室', motion: '动效工作室', marketing: '营销工作室',
  } as Record<Exclude<CreatorAction, AgentSkillId>, string>)[action as Exclude<CreatorAction, AgentSkillId>];
}
