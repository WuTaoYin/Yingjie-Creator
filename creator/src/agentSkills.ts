import type { AgentSkillId } from './types';

export interface AgentSkill {
  id: AgentSkillId;
  name: string;
  subtitle: string;
  icon: string;
  promptHint: string;
  instruction: string;
  category: 'agent' | 'tool';
  view: 'agent' | 'canvas' | 'assets' | 'explore' | 'shortDrama' | 'motion' | 'marketing' | 'image' | 'video' | 'settings';
}

export const AGENT_SKILLS: AgentSkill[] = [
  { id: 'long-take', name: '电影级长镜头运镜', subtitle: '设计连续镜头与镜头运动', icon: 'video', promptHint: '场景、主体、起止动作和镜头移动方向', instruction: '以连续长镜头思路设计镜头运动，交代镜头起点、经过的空间、主体运动和结束构图；运动方向保持连贯。', category: 'agent', view: 'agent' },
  { id: 'storyboard', name: '创作分镜', subtitle: '把创意拆成逐镜画面', icon: 'layers', promptHint: '主题、主体、画幅和希望呈现的节奏', instruction: '按建立环境、主体行动、细节变化和情绪收束组织分镜，每镜明确主体、动作、景别与运镜。', category: 'agent', view: 'agent' },
  { id: 'style-master', name: '风格大师', subtitle: '梳理色彩、材质与光线', icon: 'sliders', promptHint: '参考风格、色彩、材质和光线氛围', instruction: '为全片建立统一视觉规则，逐镜补充色彩关系、材质表现、光线方向和景深；避免风格漂移。', category: 'agent', view: 'agent' },
  { id: 'narrative', name: '叙事短片导演分镜', subtitle: '建立起承转合与人物目标', icon: 'sparkles', promptHint: '人物、目标、阻碍和结尾情绪', instruction: '按起因、行动、转折和结果推进叙事，每镜提供可见动作与前后因果，不用抽象情绪代替画面。', category: 'agent', view: 'agent' },
  { id: 'micro-expression', name: '微表情导演', subtitle: '组织细腻表情和视线变化', icon: 'image', promptHint: '人物当前情绪、触发事件和视线对象', instruction: '聚焦面部、视线和细微动作变化，按情绪触发、克制反应、表情显露的顺序组织特写镜头。', category: 'agent', view: 'agent' },
  { id: 'short-drama', name: '短剧工作室', subtitle: '从故事梗概整理成连续分场', icon: 'video', promptHint: '人物关系、冲突、反转和集尾悬念', instruction: '以短剧节奏组织开场钩子、人物目标、冲突升级、反转和集尾悬念；场景切换要有清楚动机。', category: 'tool', view: 'shortDrama' },
  { id: 'motion-design', name: '动效工作室', subtitle: '为视觉主体设计运动节奏', icon: 'play', promptHint: '主体如何出现、变形、移动和停留', instruction: '把主体运动拆成进入、加速、变化、停留和退出阶段，明确运动轨迹、节奏与镜头衔接。', category: 'tool', view: 'motion' },
  { id: 'script-ideas', name: '剧本选题库', subtitle: '从题材和受众整理故事方向', icon: 'file', promptHint: '题材、受众、主题和希望传达的情绪', instruction: '围绕受众、核心主题和冲突提出可拍摄的故事方向，并将选定方向拆成简短分镜。', category: 'tool', view: 'explore' },
  { id: 'smart-edit', name: '智能编辑', subtitle: '从素材选择局部编辑目标', icon: 'crop', promptHint: '要保留的内容和要调整的区域', instruction: '先明确画面主体、需保留区域和需要修改的局部，再给出明确的编辑描述。', category: 'tool', view: 'canvas' },
  { id: 'video-reshoot', name: '视频局部重拍', subtitle: '描述需要重拍的片段和衔接', icon: 'refresh', promptHint: '片段时间、需要改变的动作和衔接要求', instruction: '界定需要重拍的片段、片段前后的动作状态和连续性要求；该功能需等待视频编辑 API 接入。', category: 'tool', view: 'agent' },
  { id: 'prompt-reverse', name: '提示词反推', subtitle: '把画面拆解为描述维度', icon: 'text', promptHint: '描述画面主体、构图、光线和镜头', instruction: '按主体、环境、构图、景别、光线、色彩和材质拆解描述；这是本地结构化模板，不能替代图像识别。', category: 'tool', view: 'agent' },
  { id: 'director-3d', name: '3D 导演台', subtitle: '预演空间、视角与动作路线', icon: 'canvas', promptHint: '空间布局、主体路径和观察视角', instruction: '先列出场景空间关系，再安排主体的动作路径、机位位置和镜头运动；三维预览能力待后续接入。', category: 'tool', view: 'agent' },
  { id: 'multi-angle', name: '图片多角度', subtitle: '整理目标视角和主体一致性', icon: 'rotate', promptHint: '主体特征和希望呈现的观察角度', instruction: '记录主体需保持的形状与细节，再描述正面、侧面、俯视或低角度等观察位置；实际视角变换待 API 接入。', category: 'tool', view: 'agent' },
  { id: 'motion-capture', name: '深度动作捕捉', subtitle: '拆解动作阶段与空间方向', icon: 'hand', promptHint: '人物/物体动作的起点、过程和终点', instruction: '按准备、动作发力、运动过程和结束姿态拆解动作，并标记方向、速度与空间位置。', category: 'tool', view: 'agent' },
  { id: 'lighting', name: '智能打光', subtitle: '描述主光、辅光和环境氛围', icon: 'sparkles', promptHint: '光源方向、硬软程度和主体质感', instruction: '规划主光方向、补光强度、轮廓光和环境反射，确保不同镜头的光照关系连续。', category: 'tool', view: 'agent' },
  { id: 'panorama', name: '720 全景图', subtitle: '安排全景空间和观察方向', icon: 'expand', promptHint: '全景环境、空间层次和观察方向', instruction: '描述完整空间中的前景、中景、背景和环绕观察方向；全景图生成与交互待图像 API 接入。', category: 'tool', view: 'agent' },
  { id: 'marketing-agent', name: '营销创作', subtitle: '围绕商品、人群和卖点组织内容', icon: 'sparkles', promptHint: '商品特点、目标人群、使用场景和广告风格', instruction: '围绕明确的商品卖点、目标人群和真实使用场景组织镜头，避免虚构商品功能或品牌信息。', category: 'agent', view: 'marketing' },
];

export const featuredSkills = AGENT_SKILLS.filter(skill => skill.category === 'agent');
export const getAgentSkill = (id: AgentSkillId) => AGENT_SKILLS.find(skill => skill.id === id) ?? AGENT_SKILLS[1];
