import type { ScreenplayDraft } from './services/creatorApi';

/** 写故事步以一大长段连续文本展示剧本正文，只取各段故事内容，不做段落级拆分。 */
export function screenplayParagraphs(screenplay: ScreenplayDraft): string[] {
  return screenplay.scenes.map(scene => scene.action.trim()).filter(Boolean);
}