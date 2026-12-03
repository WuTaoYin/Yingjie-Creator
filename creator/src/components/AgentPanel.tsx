import { useEffect, useMemo, useRef, useState } from 'react';
import type { AgentSkillId, Asset, GenerationRequest } from '../types';
import { AGENT_SKILLS, featuredSkills, getAgentSkill } from '../agentSkills';
import { uid } from '../types';
import { Icon } from './Icon';
import { MAX_AGENT_SHOTS, parseAgentDraft, planAgentStoryboard } from '../agentStoryboard';
import type { AgentDraft as Draft, AgentMessage as LocalMessage, AgentShot as Shot } from '../agentStoryboard';
import { AGENT_DRAFT_STORAGE_KEY } from '../portableWorkspaceSettings';
import './agent.css';

interface AgentPanelProps {
  assets: Asset[];
  activeSkill: AgentSkillId;
  initialBrief?: string;
  onSkillChange: (skill: AgentSkillId) => void;
  onSubmit: (request: GenerationRequest) => void;
  onAddToCanvas: (asset: Asset) => void;
  onNotify: (message: string) => void;
}
const INITIAL_MESSAGE: LocalMessage = {
  id: 'welcome',
  role: 'assistant',
  content: '告诉我这次想拍什么。你可以先整理创作需求，再用本地分镜模板生成草稿，逐镜修改、搭配素材并加入生成队列。当前尚未连接大模型，分镜内容是可编辑的本地模板，不是 AI 生成结果。',
};
const EXAMPLES = [
  { title: '文物介绍短片', text: '以一件玉琮式礼器为主角，制作 30 秒馆藏介绍短片，呈现整体器形、纹样细节与展厅氛围，保持文物外观稳定，竖屏。', icon: 'sparkles' },
  { title: '文创产品设计', text: '从馆藏青花茶壶的器型和纹样出发，设计博物馆文创茶器礼盒，清楚区分原文物与现代衍生品，展示材质和包装细节。', icon: 'image' },
  { title: '博物馆主题短片', text: '制作一支 30 秒博物馆文物墙漫游短片，从展厅全景切到玉器、瓷器与漆器细节，节奏安静，避免添加未经确认的藏品信息。', icon: 'video' },
];
function loadDraft(activeSkill: AgentSkillId): Draft {
  const initial: Draft = { brief: '', title: '未命名创作', shots: [], messages: [INITIAL_MESSAGE], approved: false, ratio: '16:9', skillId: activeSkill };
  try {
    return parseAgentDraft(localStorage.getItem(AGENT_DRAFT_STORAGE_KEY), initial);
  } catch { return initial; }
}
function createStoryboard(brief: string): Shot[] {
  const { durations } = planAgentStoryboard(brief);
  const count = durations.length;
  const heritage = /文物|文创|博物馆|馆藏|器物|青铜|瓷器|玉器|漆器|纹样/.test(brief);
  const product = /产品|广告|香水|饮料|商品|品牌|护肤|咖啡|首饰/.test(brief);
  const travel = /旅行|山|海|日出|城市|风景|自然|纪实/.test(brief) && !product;
  const stages = heritage ? [
    ['展厅建立', '远景', '以展厅空间引出文物主体，建立展陈氛围与观看方向。', '缓慢推进'],
    ['文物呈现', '中景', '完整展示器物形制与比例，保持重要结构稳定，不改动原物外观。', '平稳环绕'],
    ['纹样细节', '特写', '突出釉色、锈色、彩绘、雕刻或表面纹样，展现材料肌理。', '微距横移'],
    ['工艺观察', '微距', '通过局部光线呈现制作痕迹与工艺细节，不新增器物原有以外的纹样或铭文。', '微距缓推'],
    ['文创转译', '中近景', '从文物纹样过渡到现代文创包装或生活用品，清楚区分原型与衍生设计。', '匹配切换'],
    ['并置收束', '全景', '让馆藏原型与文创设计同框收束，预留说明标题位置，不生成未经确认的馆藏文字。', '缓慢拉远'],
  ] : product ? [
    ['开场氛围', '远景', '用环境与光线建立整体氛围，主体暂不完整出现，以细节吸引注意。', '缓慢推进'],
    ['主角登场', '中近景', '清晰展示产品完整形态，主体位置突出，背景保持简洁。', '水平小幅环绕'],
    ['材质细节', '微距', '拍摄产品表面、材质与质感细节，突出反光、纹理和细微运动。', '微距缓推'],
    ['使用情境', '中景', '将产品放入符合创作需求的使用场景，以自然动作表达体验。', '稳定跟拍'],
    ['情绪高潮', '近景', '通过光影变化与主体运动加强情绪，保留产品外观一致性。', '有节奏地推近'],
    ['定格收束', '产品特写', '主体回到简洁画面，预留标题或品牌信息位置，不自行生成未提供的品牌文字。', '固定机位'],
  ] : travel ? [
    ['启程', '全景', '呈现出发环境与人物所处空间，建立时间和地点。', '缓慢横移'],
    ['路上', '中景', '跟随行进方向记录途中变化，让前后镜头的运动方向一致。', '稳定跟拍'],
    ['发现细节', '特写', '捕捉环境中一个与主题相关的具体细节，让画面有触感。', '轻微推近'],
    ['打开视野', '大全景', '从局部过渡到开阔环境，突出空间尺度和自然层次。', '缓慢拉远'],
    ['抵达', '中远景', '主体抵达目的地，动作自然，光线与前镜保持连贯。', '缓慢环绕'],
    ['停留', '远景', '用安静的空间和自然光结束短片，留出情绪停顿。', '固定机位'],
  ] : [
    ['世界建立', '全景', '展示主角与环境的关系，建立故事发生的时间、地点和整体风格。', '缓慢推进'],
    ['目标出现', '中景', '通过主角视线与动作呈现目标，让观众理解接下来的行动。', '视线方向切换'],
    ['行动展开', '中近景', '主角开始行动，人物外形、服装、道具与前镜保持一致。', '稳定跟拍'],
    ['细节转折', '特写', '突出一个推动情节变化的细节，明确动作发生的顺序。', '小幅推近'],
    ['关键时刻', '中景', '呈现主角完成目标前的关键动作，情绪变化清楚，动作连续。', '平稳环绕'],
    ['情绪落点', '中远景', '展示行动结果，以主角反应或环境变化收束，避免突然结束。', '缓慢拉远'],
  ];
  return Array.from({ length: count }, (_, index) => {
    const stage = stages[Math.min(stages.length - 1, Math.floor(index * stages.length / count))];
    const duration = durations[index];
    return {
      id: uid('shot'), title: stage[0], camera: stage[3], duration, voiceover: '', referenceIds: [], submitted: false,
      prompt: '创作目标：' + brief + '\n本镜头：' + stage[1] + '。' + stage[2] + '\n运镜：' + stage[3] + '。保持同一主体、场景逻辑、色彩与光线连贯，避免无关文字和水印。',
    };
  });
}
function downloadFile(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AgentPanel({ assets, activeSkill, initialBrief, onSkillChange, onSubmit, onAddToCanvas, onNotify }: AgentPanelProps) {
  const [draft, setDraft] = useState<Draft>(() => loadDraft(activeSkill));
  const [input, setInput] = useState('');
  const [referenceShot, setReferenceShot] = useState<string | null>(null);
  const [referenceSearch, setReferenceSearch] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const [skillDialog, setSkillDialog] = useState(false);
  const [compactChat, setCompactChat] = useState(false);
  const messagesEnd = useRef<HTMLDivElement>(null);
  const lastSavedError = useRef(false);
  const totalDuration = draft.shots.reduce((sum, shot) => sum + (Number(shot.duration) || 0), 0);
  const activeShot = draft.shots.find(shot => shot.id === referenceShot);
  const currentSkill = getAgentSkill(draft.skillId);
  const visibleAssets = useMemo(() => assets.filter(asset => asset.name.toLowerCase().includes(referenceSearch.toLowerCase())), [assets, referenceSearch]);
  useEffect(() => {
    try { localStorage.setItem(AGENT_DRAFT_STORAGE_KEY, JSON.stringify(draft)); lastSavedError.current = false; }
    catch {
      if (!lastSavedError.current) { onNotify('浏览器存储空间不足，请导出分镜草稿。'); lastSavedError.current = true; }
    }
  }, [draft, onNotify]);
  useEffect(() => {
    setDraft(state => state.skillId === activeSkill ? state : { ...state, skillId: activeSkill, approved: false });
  }, [activeSkill]);
  useEffect(() => {
    if (initialBrief !== undefined) setInput(initialBrief);
  }, [initialBrief]);
  useEffect(() => { messagesEnd.current?.scrollIntoView({ behavior: 'auto', block: 'nearest' }); }, [draft.messages]);
  useEffect(() => {
    if (!referenceShot && !exportOpen && !skillDialog) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { setReferenceShot(null); setExportOpen(false); setSkillDialog(false); } };
    window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close);
  }, [referenceShot, exportOpen, skillDialog]);
  const changeShot = (id: string, changes: Partial<Shot>) => setDraft(state => ({
    ...state, approved: false, shots: state.shots.map(shot => shot.id === id ? { ...shot, ...changes, submitted: false } : shot),
  }));
  function planStoryboard() {
    const brief = input.trim();
    if (!brief) { onNotify('先描述你想制作的内容。'); return; }
    if (brief.length > 5000) { onNotify('创作需求请控制在 5000 字以内。'); return; }
    const shots = createStoryboard(brief).map(shot => ({
      ...shot,
      prompt: shot.prompt + '\n专项导演要求（' + currentSkill.name + '）：' + currentSkill.instruction,
    }));
    const title = brief.replace(/[，。！？\n]/g, ' ').slice(0, 22) || '新的创作';
    const { notice } = planAgentStoryboard(brief);
    setDraft(state => ({
      ...state, brief, title, approved: false,
      ratio: /竖屏|9:16/.test(brief) ? '9:16' : /正方形|1:1/.test(brief) ? '1:1' : '16:9',
      shots,
      messages: [...state.messages,
        { id: uid('msg'), role: 'user' as const, content: brief },
        { id: uid('msg'), role: 'assistant' as const, content: '已使用「' + currentSkill.name + '」本地模板整理为 ' + shots.length + ' 个镜头，共 ' + shots.reduce((n, shot) => n + shot.duration, 0) + ' 秒。' + notice + '请在右侧修改画面、运镜和参考素材，再点击「采用分镜」。这是可编辑的规则模板，尚未调用大模型或生成服务。' },
      ].slice(-30),
    }));
    setInput(''); setCompactChat(true);
  }
  function moveShot(index: number, direction: number) {
    const target = index + direction;
    if (target < 0 || target >= draft.shots.length) return;
    setDraft(state => { const shots = [...state.shots]; [shots[index], shots[target]] = [shots[target], shots[index]]; return { ...state, shots, approved: false }; });
  }
  function addShot() {
    if (draft.shots.length >= MAX_AGENT_SHOTS) { onNotify(`一个草稿最多支持 ${MAX_AGENT_SHOTS} 个镜头。`); return; }
    setDraft(state => ({ ...state, approved: false, shots: [...state.shots, { id: uid('shot'), title: '新镜头', prompt: '', camera: '固定机位', duration: 5, voiceover: '', referenceIds: [], submitted: false }] }));
  }
  function approveStoryboard() {
    if (draft.shots.some(shot => !shot.prompt.trim())) { onNotify('请先补全每个镜头的画面描述。'); return; }
    setDraft(state => ({ ...state, approved: true }));
    onNotify('已采用当前分镜，可逐镜或批量加入生成队列。');
  }
  function queueShots(selectedShots: Shot[]) {
    if (!draft.approved) { onNotify('请先检查分镜并点击「采用分镜」。'); return; }
    const ready = selectedShots.filter(shot => shot.prompt.trim() && !shot.submitted);
    if (!ready.length) { onNotify('这些镜头已加入任务；修改后可以再次提交。'); return; }
    ready.forEach(shot => {
      const index = draft.shots.findIndex(item => item.id === shot.id);
      const voice = shot.voiceover.trim() ? '\n旁白参考：' + shot.voiceover.trim() : '';
      const prompt = shot.prompt.trim() + '\n镜头序号：' + (index + 1) + '；时长：' + shot.duration + ' 秒；运镜：' + (shot.camera || '固定机位') + '。' + voice;
      onSubmit({
        id: uid('request'), mode: 'video', prompt, model: '待配置视频模型', ratio: draft.ratio,
        duration: shot.duration, quality: '720p', count: 1,
        workflowShotId: shot.id,
        referenceIds: shot.referenceIds.filter(id => assets.some(asset => asset.id === id)),
        createdAt: new Date().toISOString(),
      });
    });
    const queued = new Set(ready.map(shot => shot.id));
    setDraft(state => ({
      ...state, shots: state.shots.map(shot => queued.has(shot.id) ? { ...shot, submitted: true } : shot),
      messages: [...state.messages, { id: uid('msg'), role: 'assistant' as const, content: '已将 ' + ready.length + ' 个镜头加入任务。请在「任务」中查看状态；未配置生成服务时，任务将保持「等待接入 API」，不会产生实际视频。' }].slice(-30),
    }));
  }
  function exportStoryboard(format: 'md' | 'json') {
    const filename = (draft.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 50) || '分镜') + '-分镜';
    if (format === 'json') {
      downloadFile(filename + '.json', JSON.stringify({
        version: 1, title: draft.title, brief: draft.brief, ratio: draft.ratio, totalDuration,
        shots: draft.shots.map(({ submitted: _submitted, ...shot }) => shot),
        source: '本地模板草稿，未调用大模型', exportedAt: new Date().toISOString(),
      }, null, 2), 'application/json;charset=utf-8');
    } else {
      const shots = draft.shots.map((shot, index) => {
        const references = shot.referenceIds.map(id => assets.find(asset => asset.id === id)?.name || '素材已移除').join('、') || '未选择';
        return '## 镜头 ' + (index + 1) + '：' + shot.title + '\n\n时长：' + shot.duration + ' 秒；运镜：' + shot.camera + '\n\n' + shot.prompt + '\n\n' + (shot.voiceover ? '旁白：' + shot.voiceover + '\n\n' : '') + '参考素材：' + references;
      }).join('\n\n');
      downloadFile(filename + '.md', '# ' + draft.title + '\n\n> 本地模板草稿，未调用大模型。\n\n' + draft.brief + '\n\n画幅：' + draft.ratio + '；总时长：' + totalDuration + ' 秒。\n\n' + shots, 'text/markdown;charset=utf-8');
    }
    setExportOpen(false);
  }
  function selectSkill(skillId: AgentSkillId) {
    setDraft(state => ({ ...state, skillId, approved: false }));
    onSkillChange(skillId);
  }
  return <section className="agent-workspace" aria-label="创作智能体">
    <aside className={'agent-chat' + (compactChat ? ' agent-chat-compact' : '')}>
      <div className="agent-chat-heading">
        <span className="agent-avatar"><Icon name="sparkles" size={21}/></span>
        <div><h2>{currentSkill.name}</h2><span>{currentSkill.subtitle}</span></div>
        <button className="icon-button agent-mobile-toggle" aria-label={compactChat ? '展开创作对话' : '收起创作对话'} onClick={() => setCompactChat(value => !value)}><Icon name="chevronDown" size={18}/></button>
      </div>
      <div className="agent-local-notice"><span className="agent-status-dot"/>本地技能模板<span>大模型待接入</span></div>
      <div className="agent-skill-bar" aria-label="推荐 Agent 技能">
        {featuredSkills.map(skill => <button key={skill.id} className={draft.skillId === skill.id ? 'active' : ''} onClick={() => selectSkill(skill.id)}><Icon name={skill.icon} size={14}/>{skill.name}</button>)}
        <button className="agent-more-skills" onClick={() => setSkillDialog(true)}><Icon name="plus" size={14}/>更多技能</button>
      </div>
      <div className="agent-messages" aria-live="polite">
        {draft.messages.map(message => <div key={message.id} className={'agent-message agent-message-' + message.role}>
          {message.role === 'assistant' && <span className="agent-message-label"><Icon name="wand" size={14}/>创作助手 · 本地模板</span>}
          <p>{message.content}</p>
        </div>)}
        {!draft.shots.length && <div className="agent-quick-prompts"><p>从一个想法开始</p>
          {EXAMPLES.map(example => <button key={example.title} onClick={() => setInput(example.text)}><Icon name={example.icon} size={17}/><span>{example.title}</span><Icon name="chevronRight" size={15}/></button>)}
        </div>}
        <div ref={messagesEnd}/>
      </div>
      <div className="agent-input-wrap">
        <label className="sr-only" htmlFor="agent-brief">描述创作需求</label>
        <textarea id="agent-brief" value={input} onChange={event => setInput(event.target.value)}
          placeholder={draft.shots.length ? '描述新方案，按「' + currentSkill.name + '」整理分镜…' : currentSkill.promptHint}
          maxLength={5000} rows={4} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); planStoryboard(); } }}/>
        <div className="agent-input-footer"><span>{currentSkill.name} · Ctrl + Enter</span><button className="primary-button agent-plan-button" onClick={planStoryboard} disabled={!input.trim()}><Icon name="wand" size={16}/>整理本地分镜</button></div>
      </div>
    </aside>
    <div className="agent-storyboard">
      <header className="agent-board-header">
        <div className="agent-board-title"><span className="agent-eyebrow">{currentSkill.name} · 故事板</span><label className="sr-only" htmlFor="storyboard-title">分镜项目名称</label>
          <input id="storyboard-title" value={draft.title} onChange={event => setDraft(state => ({ ...state, title: event.target.value }))}/>
          <p>{draft.shots.length ? draft.shots.length + ' 个镜头 · ' + totalDuration + ' 秒 · 自动保存在此浏览器' : '把创意拆成可执行的镜头，画面和节奏由你决定'}</p>
        </div>
        <div className="agent-board-actions">{draft.shots.length > 0 && <>
          <button className="agent-secondary-button" onClick={() => setExportOpen(true)}><Icon name="download" size={16}/>导出</button>
          <button className={'agent-secondary-button' + (draft.approved ? ' is-approved' : '')} onClick={approveStoryboard}><Icon name="check" size={16}/>{draft.approved ? '已采用分镜' : '采用分镜'}</button>
          <button className="primary-button" onClick={() => queueShots(draft.shots)}><Icon name="play" size={16}/>全部加入任务</button>
        </>}</div>
      </header>
      {draft.shots.length ? <>
        <div className="agent-board-summary">
          <label>视频画幅<select value={draft.ratio} onChange={event => setDraft(state => ({ ...state, ratio: event.target.value, approved: false }))}><option>16:9</option><option>9:16</option><option>1:1</option><option>4:3</option><option>3:4</option><option>21:9</option></select></label>
          <span><Icon name={draft.approved ? 'check' : 'info'} size={15}/>{draft.approved ? '分镜已采用，可提交生成任务' : '先修改画面与参考素材，再采用分镜'}</span>
          <span className="agent-summary-end">生成服务接入后出片</span>
        </div>
        <div className="agent-shots">{draft.shots.map((shot, index) => {
          const references = shot.referenceIds.map(id => assets.find(asset => asset.id === id)).filter((asset): asset is Asset => Boolean(asset));
          return <article className="agent-shot" key={shot.id}>
            <div className="agent-shot-number"><span>{String(index + 1).padStart(2, '0')}</span><div>
              <button className="icon-button" aria-label={'上移镜头 ' + (index + 1)} title="上移镜头" disabled={!index} onClick={() => moveShot(index, -1)}><Icon name="arrowUp" size={14}/></button>
              <button className="icon-button agent-down-button" aria-label={'下移镜头 ' + (index + 1)} title="下移镜头" disabled={index === draft.shots.length - 1} onClick={() => moveShot(index, 1)}><Icon name="arrowUp" size={14}/></button>
            </div></div>
            <div className="agent-shot-preview">
              {references[0] ? <>{references[0].type === 'video' ? <video src={references[0].src} poster={references[0].thumbnail} muted playsInline/> : <img src={references[0].thumbnail || references[0].src} alt={references[0].name}/>}<span className="agent-preview-label">参考素材 · 非生成结果</span></> :
                <div className="agent-shot-placeholder"><Icon name="image" size={30}/><span>选择参考素材</span><small>构图 · 角色 · 视觉风格</small></div>}
              <button className="agent-reference-cover" onClick={() => setReferenceShot(shot.id)} aria-label={'为镜头 ' + (index + 1) + ' 选择参考素材'}/>
              {references.length > 0 && <div className="agent-ref-count">{references.length} 份参考</div>}
            </div>
            <div className="agent-shot-content">
              <div className="agent-shot-topline"><input value={shot.title} maxLength={80} onChange={event => changeShot(shot.id, { title: event.target.value })} aria-label={'镜头 ' + (index + 1) + ' 名称'}/>
                <label className="agent-duration"><input type="number" value={shot.duration} min={1} max={30} onChange={event => changeShot(shot.id, { duration: Math.min(30, Math.max(1, Number(event.target.value) || 1)) })} aria-label={'镜头 ' + (index + 1) + ' 时长'}/>秒</label>
                <button className="icon-button agent-delete-shot" onClick={() => setDraft(state => ({ ...state, approved: false, shots: state.shots.filter(item => item.id !== shot.id) }))} aria-label={'删除镜头 ' + (index + 1)} title="删除镜头"><Icon name="trash" size={16}/></button>
              </div>
              <textarea value={shot.prompt} onChange={event => changeShot(shot.id, { prompt: event.target.value })} rows={4} placeholder="描述这一镜的主体、画面与动作…" aria-label={'镜头 ' + (index + 1) + ' 画面描述'}/>
              <div className="agent-shot-details">
                <label><Icon name="video" size={14}/><input value={shot.camera} placeholder="运镜方式" onChange={event => changeShot(shot.id, { camera: event.target.value })} aria-label={'镜头 ' + (index + 1) + ' 运镜'}/></label>
                <label><Icon name="text" size={14}/><input value={shot.voiceover} placeholder="添加旁白（可选）" onChange={event => changeShot(shot.id, { voiceover: event.target.value })} aria-label={'镜头 ' + (index + 1) + ' 旁白'}/></label>
              </div>
              <div className="agent-shot-footer">
                <button className="agent-text-button" onClick={() => setReferenceShot(shot.id)}><Icon name="link" size={14}/>{references.length ? '编辑 ' + references.length + ' 份参考素材' : '添加参考'}</button>
                {references[0] && <button className="agent-text-button" onClick={() => onAddToCanvas(references[0])}><Icon name="canvas" size={14}/>参考放入画布</button>}
                <button className={'agent-queue-shot' + (shot.submitted ? ' is-submitted' : '')} onClick={() => queueShots([shot])} disabled={shot.submitted}><Icon name={shot.submitted ? 'check' : 'plus'} size={14}/>{shot.submitted ? '已加入任务' : '加入任务'}</button>
              </div>
            </div>
          </article>;
        })}
        <button className="agent-add-shot" onClick={addShot}><Icon name="plus" size={18}/>添加一个镜头</button></div>
      </> : <div className="agent-empty-board">
        <div className="agent-empty-frames"><div><Icon name="image" size={29}/></div><div><Icon name="play" size={33}/></div><div><Icon name="video" size={29}/></div></div>
        <h3>每个故事，从第一镜开始</h3>
        <p>在左侧描述你的创意，先整理分镜，再为每一镜搭配参考素材、调整画面与节奏。</p>
        <div className="agent-empty-options"><span><Icon name="check" size={15}/>可编辑的画面描述</span><span><Icon name="check" size={15}/>统一素材与画幅</span><span><Icon name="check" size={15}/>逐镜加入生成任务</span></div>
        <button className="agent-secondary-button" onClick={addShot}><Icon name="plus" size={16}/>从空白镜头开始</button>
      </div>}
    </div>
    {referenceShot && activeShot && <div className="dialog-overlay agent-dialog-overlay" onMouseDown={event => { if (event.target === event.currentTarget) setReferenceShot(null); }}>
      <section className="dialog agent-reference-dialog" role="dialog" aria-modal="true" aria-labelledby="agent-reference-title">
        <header><div><h3 id="agent-reference-title">选择参考素材</h3><p>{activeShot.title} · 已选 {activeShot.referenceIds.length} 份</p></div><button className="icon-button" onClick={() => setReferenceShot(null)} aria-label="关闭参考素材选择"><Icon name="close"/></button></header>
        <label className="agent-reference-search"><Icon name="search" size={18}/><input autoFocus value={referenceSearch} onChange={event => setReferenceSearch(event.target.value)} placeholder="搜索素材名称" aria-label="搜索参考素材"/></label>
        <div className="agent-reference-grid">{visibleAssets.map(asset => {
          const selected = activeShot.referenceIds.includes(asset.id);
          return <button key={asset.id} className={'agent-reference-option' + (selected ? ' selected' : '')} onClick={() => {
            if (!selected && activeShot.referenceIds.length >= 9) { onNotify('每个镜头最多选择 9 份参考素材。'); return; }
            changeShot(activeShot.id, { referenceIds: selected ? activeShot.referenceIds.filter(id => id !== asset.id) : [...activeShot.referenceIds, asset.id] });
          }} aria-pressed={selected}>{asset.type === 'video' ? <video src={asset.src} poster={asset.thumbnail} muted playsInline/> : <img src={asset.thumbnail || asset.src} alt=""/>}
            <span className="agent-ref-checkbox">{selected && <Icon name="check" size={14}/>}</span><span className="agent-reference-name">{asset.name}</span>
          </button>;
        })}{!visibleAssets.length && <div className="agent-no-assets"><Icon name="folder" size={32}/><p>{assets.length ? '没有找到匹配的素材' : '先到素材库上传图片或视频，再选择参考。'}</p></div>}</div>
        <div className="modal-actions"><p>这里只引用素材，未向外部服务上传。</p><button className="primary-button" onClick={() => setReferenceShot(null)}>完成选择</button></div>
      </section>
    </div>}
    {exportOpen && <div className="dialog-overlay agent-dialog-overlay" onMouseDown={event => { if (event.target === event.currentTarget) setExportOpen(false); }}>
      <section className="dialog agent-export-dialog" role="dialog" aria-modal="true" aria-labelledby="agent-export-title">
        <header><div><h3 id="agent-export-title">导出分镜草稿</h3><p>保存画面描述、时长、运镜和素材名称。</p></div><button className="icon-button" onClick={() => setExportOpen(false)} aria-label="关闭导出"><Icon name="close"/></button></header>
        <button className="agent-export-option" autoFocus onClick={() => exportStoryboard('md')}><Icon name="file" size={24}/><span><strong>Markdown 文档</strong><small>便于阅读、分享与继续写作</small></span><Icon name="download" size={18}/></button>
        <button className="agent-export-option" onClick={() => exportStoryboard('json')}><Icon name="folder" size={24}/><span><strong>JSON 结构数据</strong><small>保留镜头字段，供后续工作流使用</small></span><Icon name="download" size={18}/></button>
      </section>
    </div>}
    {skillDialog && <div className="dialog-overlay agent-dialog-overlay" onMouseDown={event => { if (event.target === event.currentTarget) setSkillDialog(false); }}>
      <section className="dialog agent-skills-dialog" role="dialog" aria-modal="true" aria-labelledby="agent-skills-title">
        <header><div><h3 id="agent-skills-title">选择创作技能</h3><p>不同模板会加入对应的导演检查重点。</p></div><button className="icon-button" onClick={() => setSkillDialog(false)} aria-label="关闭技能列表"><Icon name="close"/></button></header>
        <div className="agent-skills-grid">{AGENT_SKILLS.map(skill => <button key={skill.id} className={'agent-skill-card' + (draft.skillId === skill.id ? ' selected' : '')} onClick={() => { selectSkill(skill.id); setSkillDialog(false); }}>
          <span className="agent-skill-card-icon"><Icon name={skill.icon} size={19}/></span><span><strong>{skill.name}</strong><small>{skill.subtitle}</small></span>{draft.skillId === skill.id && <Icon name="check" size={16}/>}</button>)}</div>
        <p className="agent-skills-note">图像分析、Agent 推理与生成 API 尚未连接。</p>
      </section>
    </div>}
  </section>;
}
