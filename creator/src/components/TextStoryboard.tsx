import type { StoryboardDraft } from '../services/creatorApi';
import { Icon } from './Icon';
import './video-text-views.css';

export interface TextStoryboardProps {
  shots: StoryboardDraft['shots'];
  onEditShot?: (shotId: string) => void;
}

const shotSizeLabels = {
  'extreme-wide': '大远景',
  wide: '全景',
  medium: '中景',
  'close-up': '近景',
  'extreme-close-up': '特写',
};

export default function TextStoryboard({ shots, onEditShot }: TextStoryboardProps) {
  if (!shots.length) return <p className="text-storyboard-empty">还没有分镜，先生成故事稿，再拆分分镜。</p>;

  return <div className="text-storyboard" aria-label="文字分镜">
    {shots.map((shot, index) => <article key={shot.id} className="text-storyboard-shot">
      <header className="text-storyboard-shot-header">
        <div className="text-storyboard-shot-title"><span aria-label={`镜头 ${index + 1}`}>{String(index + 1).padStart(2, '0')}</span><h4>{shot.title}</h4></div>
        <div className="text-storyboard-shot-actions">
          <span className="text-storyboard-time">{'timecode' in shot && typeof shot.timecode === 'string' && shot.timecode || `${shot.durationSeconds} 秒`}</span>
          {onEditShot && <button className="quiet-button" type="button" aria-label={`编辑镜头 ${index + 1} · ${shot.title}`} onClick={() => onEditShot(shot.id)}><Icon name="settings" size={14} />编辑本镜</button>}
        </div>
      </header>
      <dl className="text-storyboard-shot-content">
        <div><dt>景别</dt><dd>{shotSizeLabels[shot.shotSize]}</dd></div>
        <div><dt>画面</dt><dd>{shot.visual || '尚未填写画面描述'}</dd></div>
        {shot.cameraMovement && <div><dt>运镜</dt><dd>{shot.cameraMovement}</dd></div>}
        {shot.dialogue && <div><dt>对白</dt><dd>{shot.dialogue}</dd></div>}
        {shot.narration && <div><dt>旁白</dt><dd>{shot.narration}</dd></div>}
      </dl>
    </article>)}
  </div>;
}
