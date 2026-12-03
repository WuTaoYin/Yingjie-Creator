import { useState } from 'react';
import type { AgentSkillId, Asset, GenerationRequest } from '../types';
import { uid } from '../types';
import { Icon } from './Icon';

export type StudioMode = 'shortDrama' | 'motion' | 'marketing';

const configs: Record<StudioMode, { title: string; eyebrow: string; description: string; tabs: string[]; styles: string[]; prompt: string; skill: AgentSkillId }> = {
  shortDrama: {
    title: '短剧工作室', eyebrow: '短剧创作', description: '从剧本、故事梗概或参考素材整理可编辑的短剧分镜。',
    tabs: ['剧本创作', '小说改编', '视频转绘'], styles: ['现实短剧', '悬疑反转', '都市情感', '奇幻冒险'],
    prompt: '描述故事人物、关系、冲突和希望观众看到的结尾…', skill: 'short-drama',
  },
  motion: {
    title: '动效工作室', eyebrow: '动效创作', description: '选择视觉方向，描述主体运动和镜头节奏。',
    tabs: ['风格创作', '参考创作'], styles: ['电影质感', '定格动画', '纸艺世界', '霓虹夜色', '水墨流动', '柔光时尚'],
    prompt: '描述画面主体、进入方式、运动轨迹和节奏变化…', skill: 'motion-design',
  },
  marketing: {
    title: '文创工作室', eyebrow: '文物文创', description: '围绕馆藏文物与衍生产品准备图片或视频创作方案。',
    tabs: ['文创广告', '文物摄影', '纹样衍生'], styles: ['馆藏静物', '当代东方', '博物馆商店', '电影质感'],
    prompt: '描述文物原型、文化元素、衍生商品和希望呈现的使用场景…', skill: 'marketing-agent',
  },
};

export function StudioWorkspace({ mode, assets, onSubmit, onOpenAgent, onNotify }: {
  mode: StudioMode;
  assets: Asset[];
  onSubmit: (request: GenerationRequest) => void;
  onOpenAgent: (skill: AgentSkillId, brief: string) => void;
  onNotify: (message: string) => void;
}) {
  const config = configs[mode];
  const [activeTab, setActiveTab] = useState(config.tabs[0]);
  const [style, setStyle] = useState(config.styles[0]);
  const [prompt, setPrompt] = useState('');
  const [ratio, setRatio] = useState(mode === 'marketing' ? '9:16' : '16:9');
  const [duration, setDuration] = useState(8);
  const [episodes, setEpisodes] = useState(6);
  const [referenceIds, setReferenceIds] = useState<string[]>([]);
  const referenceAssets = [...assets].sort((left, right) => Number(right.id.startsWith('sample-')) - Number(left.id.startsWith('sample-')));
  const toggleReference = (id: string) => setReferenceIds(current => current.includes(id) ? current.filter(item => item !== id) : current.length >= 6 ? current : [...current, id]);
  const submit = () => {
    if (!prompt.trim()) { onNotify('先填写创作描述。'); return; }
    const detail = mode === 'shortDrama' ? `工作室：短剧｜流程：${activeTab}｜题材：${style}｜集数：${episodes}`
      : mode === 'motion' ? `工作室：动效｜流程：${activeTab}｜视觉风格：${style}`
        : `工作室：文物文创｜工作流：${activeTab}｜视觉风格：${style}`;
    onSubmit({
      id: uid('task'), mode: 'video', prompt: `${detail}\n${prompt.trim()}\n${mode === 'shortDrama' ? '请保持角色、服装、场景和前后剧情连贯。' : mode === 'motion' ? '明确主体运动方向、节奏变化与镜头衔接。' : '区分馆藏文物与现代衍生设计，围绕明确的文化元素和使用场景创作，不虚构考据、馆藏信息或品牌文字。'}`,
      model: '待接入视频模型', ratio, duration, quality: '标准', count: 1,
      referenceIds, createdAt: new Date().toISOString(),
    });
  };
  return <section className="studio-workspace-page">
    <header className="page-head"><div><div className="eyebrow">{config.eyebrow}</div><h1>{config.title}</h1><p>{config.description}</p></div><span className="api-state"><i/>生成 API 待接入</span></header>
    <div className="studio-layout">
      <div className="studio-main-panel">
        <div className="studio-tabs" role="tablist">{config.tabs.map(tab => <button role="tab" aria-selected={activeTab === tab} className={activeTab === tab ? 'selected' : ''} key={tab} onClick={() => setActiveTab(tab)}>{tab}</button>)}</div>
        <label className="prompt-label" htmlFor="studio-prompt">{mode === 'shortDrama' && activeTab === '视频转绘' ? '转绘说明' : mode === 'shortDrama' && activeTab === '小说改编' ? '故事梗概' : '创作描述'}</label>
        <textarea id="studio-prompt" className="studio-prompt" value={prompt} maxLength={5000} onChange={event => setPrompt(event.target.value)} placeholder={config.prompt}/>
        <div className="studio-field-row">
          <label className="field"><span>{mode === 'shortDrama' ? '题材方向' : '风格方向'}</span><select value={style} onChange={event => setStyle(event.target.value)}>{config.styles.map(item => <option key={item}>{item}</option>)}</select></label>
          {mode === 'shortDrama' && activeTab !== '视频转绘' && <label className="field"><span>计划集数</span><select value={episodes} onChange={event => setEpisodes(Number(event.target.value))}>{[3, 6, 8, 12, 16].map(value => <option key={value} value={value}>{value} 集</option>)}</select></label>}
          <label className="field"><span>画面比例</span><select value={ratio} onChange={event => setRatio(event.target.value)}><option>16:9</option><option>9:16</option><option>1:1</option><option>4:3</option><option>3:4</option><option>21:9</option></select></label>
          <label className="field"><span>片段时长</span><select value={duration} onChange={event => setDuration(Number(event.target.value))}><option value={5}>5 秒</option><option value={8}>8 秒</option><option value={10}>10 秒</option><option value={15}>15 秒</option></select></label>
        </div>
        <div className="studio-reference-head"><div><strong>参考素材</strong><small>仅记录本地素材引用，接入 API 后再上传</small></div><span>{referenceIds.length}/6</span></div>
        <div className="studio-reference-strip"><button className="studio-add-reference" onClick={() => onNotify('请在下方素材缩略图中选择参考素材。')}><Icon name="plus" size={16}/>选择素材</button>{referenceAssets.slice(0, 8).map(asset => <button key={asset.id} className={`studio-reference-option ${referenceIds.includes(asset.id) ? 'selected' : ''}`} onClick={() => toggleReference(asset.id)} title={asset.name}>{asset.type === 'image' ? <img src={asset.thumbnail || asset.src} alt=""/> : <video src={asset.src} muted/>}<span>{referenceIds.includes(asset.id) && <Icon name="check" size={14}/>}</span></button>)}</div>
        <div className="studio-submit-row"><span><Icon name="info" size={14}/>提交后仅创建「等待 API」任务</span><button className="quiet-button" onClick={() => onOpenAgent(config.skill, prompt)}><Icon name="sparkles" size={15}/>交给 Agent 整理</button><button className="primary-button" onClick={submit}><Icon name="play" size={16}/>创建视频任务</button></div>
      </div>
      <aside className="studio-side-panel"><div className="studio-side-heading"><span className="studio-side-icon"><Icon name={mode === 'shortDrama' ? 'video' : mode === 'motion' ? 'play' : 'sparkles'} size={18}/></span><div><strong>{activeTab}</strong><small>{mode === 'shortDrama' ? '短剧流程' : mode === 'motion' ? '动效流程' : '文创流程'}</small></div></div>
        {mode === 'shortDrama' && <div className="studio-step-list"><div className="active"><b>01</b><span><strong>整理故事方向</strong><small>人物 · 冲突 · 集尾悬念</small></span></div><div><b>02</b><span><strong>完善角色与分镜</strong><small>交给分镜 Agent 继续编辑</small></span></div><div><b>03</b><span><strong>逐镜进入生成队列</strong><small>API 接入后连接生成</small></span></div></div>}
        {mode === 'motion' && <div className="motion-style-grid">{config.styles.map((item, index) => <button key={item} className={style === item ? 'selected' : ''} onClick={() => setStyle(item)}><span className={`motion-style-swatch swatch-${index % 6}`}><Icon name="play" size={18}/></span><small>{item}</small></button>)}</div>}
        {mode === 'marketing' && <div className="marketing-checklist"><strong>创作信息</strong><span><Icon name="check" size={14}/>文物原型与文化元素</span><span><Icon name="check" size={14}/>衍生产品和使用场景</span><span><Icon name="check" size={14}/>视觉风格与画幅</span><p>文物摄影、衍生设计和文创广告均会先生成待处理参数。</p></div>}
        <div className="studio-hint"><Icon name="info" size={15}/><p>即梦工作室的创作入口已整理到本地工作区。模型、上传和视频处理需后续按实际 API 契约接入。</p></div>
      </aside>
    </div>
  </section>;
}
