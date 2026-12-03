import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const src = join(process.cwd(), 'src');
function stylesheets(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = join(directory, entry.name);
    return entry.isDirectory() ? stylesheets(file) : entry.name.endsWith('.css') && entry.name !== 'ui-system.css' ? [file] : [];
  });
}
const activeStyles = stylesheets(src).map(file => ({ file, css: readFileSync(file, 'utf8') }));
const theme = readFileSync(join(src, 'light-theme.css'), 'utf8');

describe('interface visual contract', () => {
  it('keeps fixed UI font sizes in four shared roles, not per-component pixels', () => {
    for (const { file, css } of activeStyles) {
      expect(css.match(/font-size\s*:\s*[1-9]\d*(?:\.\d+)?px\b/g), file).toBeNull();
    }
    expect(theme).toMatch(/--type-aux:\s*12px/);
    expect(theme).toMatch(/--type-body:\s*14px/);
    expect(theme).toMatch(/--type-title:\s*20px/);
    expect(theme).toMatch(/--type-display:\s*28px/);
    expect(theme).toMatch(/--bg:\s*#fafafa/);
    expect(theme).toMatch(/--text:\s*#1c1c1e/);
  });

  it('uses the workbench typefaces without requiring external font downloads', () => {
    expect(theme).toMatch(/--font-interface:\s*-apple-system,[^;]*"Workbench Inter"[^;]*"Workbench Noto Sans SC"/);
    expect(theme).toContain('"PingFang SC"');
    expect(theme).toContain('"Microsoft YaHei UI"');
    expect(theme).not.toMatch(/@import\s+url\(/);
    expect(readFileSync(join(src, 'styles.css'), 'utf8')).toMatch(/font-family:\s*var\(--font-interface\)/);
  });

  it('retains gallery image curvature and the user-defined grid', () => {
    expect(theme).toMatch(/\.relic-artwork-image,\s*\.relic-artwork-image > img\s*\{[^}]*corner-shape:\s*superellipse\(1\.15\)/);
    expect(readFileSync(join(src, 'styles.css'), 'utf8')).toContain('background-size: 76px 76px');
    expect(readFileSync(join(src, 'main.tsx'), 'utf8')).not.toContain("import './ui-system.css'");
  });

  it('keeps supporting status labels neutral and ordinary surfaces free of glass blur', () => {
    expect(theme).toMatch(/\.creator-provider-settings \.settings-tag\.configured,\s*\.creator-provider-title > span\.provider-ready,\s*\.marketing-checklist > span svg \{\s*color:\s*var\(--muted\)/);
    for (const selector of [
      '.creator-top-navigation', '.video-workflow-panel', '.generation-panel',
      '.workflow-sample-banner', '.ui-actions-popover', '.canvas-modal-backdrop',
    ]) {
      expect(theme).toContain(selector);
    }
    expect(theme).toMatch(/backdrop-filter:\s*none/);
    expect(theme).toMatch(/--accent:\s*#18553e/);
    expect(theme).toMatch(/--accent-rgb:\s*24, 85, 62/);
    expect(theme).toMatch(/--accent-strong:\s*#22694d/);
  });

  it('keeps active liquid glass and successful indicators legible on the light surface', () => {
    expect(theme).toContain('--ui-selection-color: rgb(var(--ui-selection-rgb));');
    expect(theme).toContain('rgba(var(--ui-selection-rgb), .82)');
    expect(theme).toContain('.image-agent-modes[data-selection-state] > .ui-liquid-water { opacity: 1; }');
    expect(theme).toContain(".ui-primary-nav[data-water='off'][data-selection-state] > .ui-nav-drop:not([hidden])");
    expect(theme).not.toContain('#45c98499');
    expect(theme).not.toContain('#68d89a');
    expect(theme).not.toContain('#25ae6c26');
    expect(readFileSync(join(src, 'components', 'liquid-navigation.css'), 'utf8')).toContain(".ui-primary-nav[data-selection-state='completed'] { --ui-selection-color: rgb(113, 113, 122); }");
    expect(readFileSync(join(process.cwd(), 'public', 'liquid-nav.js'), 'utf8')).toContain('working:[37/255,99/255,235/255],completed:[113/255,113/255,122/255]');
    expect(theme).toContain('.storyboard-shot-status.is-ready { color: rgb(var(--state-completed-rgb)); }');
    expect(readFileSync(join(process.cwd(), 'public', 'liquid-nav.js'), 'utf8')).toContain('working:[37/255,99/255,235/255]');
    expect(readFileSync(join(process.cwd(), 'public', 'liquid-nav.js'), 'utf8')).toContain('error:[220/255,38/255,38/255]');
  });

  it('uses neutral idle, blue working, green completed and red error state colors', () => {
    expect(theme).toMatch(/--state-idle-rgb:\s*54, 54, 54/);
    expect(theme).toMatch(/--state-working-rgb:\s*37, 99, 235/);
    expect(theme).toMatch(/--state-completed-rgb:\s*24, 85, 62/);
    expect(theme).toMatch(/--state-error-rgb:\s*220, 38, 38/);
    expect(theme).toMatch(/\.ui-primary-nav\[data-selection-state='idle'\] \.ui-nav-link\[aria-current='page'\] \{\s*border-radius: 999px;\s*color: #09090b;\s*background: transparent;/);
    expect(readFileSync(join(src, 'components', 'VideoWorkflow.tsx'), 'utf8')).not.toContain("activeWorkflowStepState === 'idle' ? 'completed'");
    expect(readFileSync(join(process.cwd(), 'public', 'liquid-nav.js'), 'utf8')).toContain('idle:[54/255,54/255,54/255]');
    const navigation = readFileSync(join(src, 'components', 'liquid-navigation.css'), 'utf8');
    expect(navigation).toContain(".ui-primary-nav[data-selection-state='working'][data-water='off']");
    expect(navigation).toContain('#2563eb66');
    expect(navigation).not.toContain('#33e08f');
    expect(navigation).toContain('.ui-nav-link[data-working=\'true\'] .ui-nav-label {\n  color: currentColor;\n  -webkit-text-fill-color: currentColor;');
    expect(navigation).not.toContain('-webkit-text-fill-color: transparent;');
    const imageAgent = readFileSync(join(src, 'components', 'ImageAgentComposer.tsx'), 'utf8');
    expect(imageAgent).toContain("const navState = !selected ? 'idle' : busy ? 'working' : operationState;");
    expect(imageAgent).toContain("setOperationState('error')");
  });

  it('keeps hover surfaces transparent while allowing text emphasis', () => {
    expect(theme).toMatch(/\.creator-top-navigation \.ui-nav-link:hover \{ color: var\(--text\); background: transparent; \}/);
    expect(theme).toMatch(/\.image-agent-modes button:hover \{ color: var\(--text\); background: transparent; \}/);
    const navigation = readFileSync(join(src, 'components', 'liquid-navigation.css'), 'utf8');
    const imageAgent = readFileSync(join(src, 'components', 'image-agent.css'), 'utf8');
    expect(navigation).toMatch(/\.creator-top-navigation \.ui-nav-link:hover \{ color: #[0-9a-f]+; background: transparent; \}/);
    expect(imageAgent).toMatch(/\.image-agent-modes button:hover\{color:#[0-9a-f]+;background:transparent\}/);
    expect(imageAgent).toContain(".image-agent-modes[data-water='on'] > .ui-nav-drop{display:none}");
  });

  it('uses continuous corners for the image-operation mode group and segments', () => {
    expect(theme).toMatch(/\.image-agent-modes \{\s*border-radius:\s*var\(--radius-control\);\s*corner-shape:\s*superellipse\(1\.15\);\s*\}/);
    expect(theme).toMatch(/\.image-agent-modes > button \{\s*border-radius:\s*var\(--radius-compact\);\s*corner-shape:\s*superellipse\(1\.15\);\s*\}/);
    expect(theme).not.toMatch(/\.ui-nav-link, \.ui-nav-drop, \.image-agent-modes/);
    const imageAgent = readFileSync(join(src, 'components', 'image-agent.css'), 'utf8');
    expect(imageAgent).toMatch(/\.image-agent-modes\{[^}]*padding:3px 0;border:0;[^}]*background:transparent;box-shadow:none/);
    expect(theme).toMatch(/\.image-agent-modes button\.selected,[\s\S]*?border-color: transparent;[\s\S]*?background: transparent;/);
  });
});
