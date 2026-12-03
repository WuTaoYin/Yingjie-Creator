import { useEffect, useState } from 'react';
import { VIDEO_SUBTITLE_STORAGE_PREFIX } from '../portableWorkspaceSettings';
import { Icon } from './Icon';

type SubtitleEditorProps = {
  shots: Array<{ id: string; title: string; durationSeconds: number; narration: string; dialogue: string }>;
  workflowId: string;
  title: string;
};

function loadEdits(storageKey: string): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      return Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
    }
  } catch { /* Storyboard text is available even if browser storage cannot be read. */ }
  return {};
}

function timestamp(milliseconds: number): string {
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor(milliseconds / 60_000) % 60;
  const seconds = Math.floor(milliseconds / 1000) % 60;
  const fraction = milliseconds % 1000;
  return `${[hours, minutes, seconds].map(part => String(part).padStart(2, '0')).join(':')},${String(fraction).padStart(3, '0')}`;
}

function SubtitleDraft({ shots, title, workflowId }: SubtitleEditorProps) {
  const storageKey = `${VIDEO_SUBTITLE_STORAGE_PREFIX}${workflowId}`;
  const [edits, setEdits] = useState(() => loadEdits(storageKey));
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    if (!Object.keys(edits).length) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(edits));
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }, [edits, storageKey]);

  let elapsedSeconds = 0;
  const cues = shots.map((shot, index) => {
    const start = Math.round(elapsedSeconds * 1000);
    if (Number.isFinite(shot.durationSeconds) && shot.durationSeconds > 0) elapsedSeconds += shot.durationSeconds;
    const end = Math.round(elapsedSeconds * 1000);
    const defaults = [shot.narration.trim(), shot.dialogue.trim()].filter(Boolean);
    const text = Object.hasOwn(edits, shot.id) ? edits[shot.id] : [...new Set(defaults)].join('\n');
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    return { ...shot, index, start, end, text, lines };
  });

  const exportable = cues.filter(cue => cue.end > cue.start && cue.lines.length > 0);

  const downloadSubtitles = () => {
    const content = exportable.map((cue, index) => [
      String(index + 1),
      `${timestamp(cue.start)} --> ${timestamp(cue.end)}`,
      ...cue.lines,
    ].join('\r\n')).join('\r\n\r\n');
    const url = URL.createObjectURL(new Blob([`${content}\r\n`], { type: 'application/x-subrip;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${title.replace(/[<>:"/\\|?*]/g, '-').trim().replace(/\.+$/g, '') || '视频字幕'}.srt`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!cues.length) return null;

  return (
    <section className="video-simple-stage" aria-label="字幕">
      <div className="video-simple-heading">
        <h4>字幕</h4>
        <button type="button" className="quiet-button" onClick={downloadSubtitles} disabled={!exportable.length}>
          <Icon name="download" size={15} />导出字幕 SRT
        </button>
      </div>
      {saveFailed && <p className="video-simple-summary" role="status">浏览器无法保存字幕修改，当前仍可导出。</p>}
      {cues.map(cue => (
        <label className="field" key={cue.id}>
          <span>第 {cue.index + 1} 镜 · {cue.title}</span>
          <small className="video-simple-summary">{timestamp(cue.start)} 至 {timestamp(cue.end)}</small>
          <textarea
            rows={2}
            value={cue.text}
            onChange={event => {
              const value = event.currentTarget.value;
              setEdits(previous => ({ ...previous, [cue.id]: value }));
            }}
          />
        </label>
      ))}
    </section>
  );
}

export default function VideoSubtitleEditor(props: SubtitleEditorProps) {
  return <SubtitleDraft key={props.workflowId} {...props} />;
}
