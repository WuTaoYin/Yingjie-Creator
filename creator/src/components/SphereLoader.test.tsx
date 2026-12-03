import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SphereLoaderMarkup } from './SphereLoader';

describe('SphereLoader（移植自原工作台的球形加载动画）', () => {
  it('渲染珍珠球结构与逐字母 Generating', () => {
    const html = renderToStaticMarkup(<SphereLoaderMarkup caption="正在生成故事稿…" />);
    expect(html).toContain('sphere-loader-overlay');
    expect(html).toContain('sphere-loader-ring');
    const letters = html.match(/--letter-index:\d+/g) ?? [];
    expect(letters.length).toBe('Generating'.length);
    expect(html).toContain('--letter-index:3');
  });

  it('caption 进入无障碍状态播报', () => {
    const html = renderToStaticMarkup(<SphereLoaderMarkup caption="正在把故事拆成分镜…" />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="正在把故事拆成分镜…"');
    expect(html).toContain('正在把故事拆成分镜…');
  });
});