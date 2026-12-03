import { useState } from 'react';
import type { ScreenplayDraft } from '../services/creatorApi';
import { Icon } from './Icon';
import './video-text-views.css';

export interface ScreenplayChatPanelProps {
  screenplay: ScreenplayDraft;
  userPrompt?: string;
  title?: string;
  bodyText?: string;
}

/** Keep the complete story in one response, with shot structure reserved for the storyboard. */
export function screenplayBodyText(screenplay: ScreenplayDraft): string {
  return screenplay.scenes.map(scene => [scene.action, scene.narration, scene.dialogue]
    .map(part => part.trim())
    .filter(Boolean)
    .join('\n\n'))
    .filter(Boolean)
    .join('\n\n');
}

export default function ScreenplayChatPanel({ screenplay, userPrompt = '', title, bodyText }: ScreenplayChatPanelProps) {
  const [copyMessage, setCopyMessage] = useState('');
  const body = bodyText ?? screenplayBodyText(screenplay);
  const storyTitle = title || screenplay.title;

  async function copyScript() {
    try {
      await navigator.clipboard.writeText([storyTitle, screenplay.logline, body].filter(Boolean).join('\n\n'));
      setCopyMessage('完整剧本已复制');
    } catch {
      setCopyMessage('未能复制，请选择剧本文字后复制');
    }
  }

  return <section className="screenplay-chat-panel" aria-label="故事稿">
    <div className="screenplay-chat-toolbar">
      <h3>完整剧本</h3>
      <div className="screenplay-chat-copy">
        <span className="screenplay-chat-copy-message" role="status">{copyMessage}</span>
        <button className="quiet-button" type="button" onClick={() => void copyScript()} aria-label="复制完整剧本">
          <Icon name="copy" size={15} />复制剧本
        </button>
      </div>
    </div>
    <div className="screenplay-chat-conversation" role="region" aria-label="完整剧本聊天栏" tabIndex={0}>
      {userPrompt.trim() && <div className="screenplay-chat-user-message" aria-label="创作想法">
        <p>{userPrompt.trim()}</p>
      </div>}
      <article className="screenplay-chat-response" aria-label="完整故事正文">
        <div className="screenplay-chat-author"><span aria-hidden="true">映</span><strong>映界</strong></div>
        <div className="screenplay-chat-script">
          <h4>{storyTitle}</h4>
          {screenplay.logline && <p className="screenplay-chat-logline">{screenplay.logline}</p>}
          <div className="screenplay-chat-script-body">{body || '剧本正文为空，请重新生成故事稿。'}</div>
        </div>
      </article>
    </div>
  </section>;
}
