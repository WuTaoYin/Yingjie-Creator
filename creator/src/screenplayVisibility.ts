// 写故事步开局不预展示长剧本；故事稿只在本次会话提交生成
// （或用户主动切换/继承草稿）之后显示。数据层 screenplay 仍照常恢复，供分镜/视频步使用。
export function screenplayArticleVisible(screenplay: unknown | null, revealed: boolean): boolean {
  return Boolean(screenplay) && revealed;
}

export type ScreenplayStepAction = 'generate-screenplay' | 'generate-storyboard' | 'view-storyboard';

export function screenplayStepPrimaryAction(
  screenplay: unknown | null,
  revealed: boolean,
  hasStoryboard: boolean,
): ScreenplayStepAction {
  if (!screenplayArticleVisible(screenplay, revealed)) return 'generate-screenplay';
  return hasStoryboard ? 'view-storyboard' : 'generate-storyboard';
}