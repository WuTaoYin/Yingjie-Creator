import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import './liquid-navigation.css';

export interface NavigationItem {
  id: string;
  label: string;
  icon: string;
  group?: string;
  count?: number;
}

interface LiquidNavigationProps {
  items: NavigationItem[];
  activeId: string;
  state: 'idle' | 'working' | 'completed' | 'error';
  ready: boolean;
  onNavigate: (id: string) => void;
  onNewCanvas: () => void;
  onExport: () => void;
  onImport: () => void;
  onSettings: () => void;
}

type GatewaySettings = { imageConfigured: boolean; videoConfigured: boolean; textConfigured: boolean };

declare global {
  interface Window {
    __workbenchLiquidMount?: (nav: HTMLElement, fallback: HTMLElement | null) => { destroy: () => void } | void;
  }
}

export default function LiquidNavigation({ items, activeId, state, ready, onNavigate, onNewCanvas, onExport, onImport, onSettings }: LiquidNavigationProps) {
  const navRef = useRef<HTMLElement>(null);
  const fallbackRef = useRef<HTMLSpanElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const actionsButtonRef = useRef<HTMLButtonElement>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [gatewayLabel, setGatewayLabel] = useState('读取接口状态…');
  const [gatewayTitle, setGatewayTitle] = useState('正在读取本机接口配置');

  useEffect(() => {
    let active = true;
    fetch('/api/creator/settings', { credentials: 'same-origin' })
      .then(async response => {
        if (!response.ok) throw new Error('接口状态暂不可用');
        return response.json() as Promise<GatewaySettings>;
      })
      .then(settings => {
        if (!active) return;
        const configured = [settings.imageConfigured, settings.videoConfigured, settings.textConfigured].filter(Boolean).length;
        setGatewayLabel(configured === 3 ? '密钥已配置' : configured ? `${configured}/3 类已配置` : '接口未配置');
        setGatewayTitle(configured === 3 ? '图片、视频和文本服务的 API 密钥均已配置' : `${configured}/3 类服务已配置 API 密钥`);
      })
      .catch(() => {
        if (!active) return;
        setGatewayLabel('接口状态未知');
        setGatewayTitle('无法读取本机接口配置');
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const liquid = window.__workbenchLiquidMount?.(nav, fallbackRef.current);
    return () => liquid?.destroy();
  }, []);

  useEffect(() => {
    if (!actionsOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (!actionsRef.current?.contains(event.target as Node)) setActionsOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [actionsOpen]);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    const scroller = scrollRef.current;
    const fallback = fallbackRef.current;
    if (!nav || !active || !scroller || !fallback) return;

    active.scrollIntoView({ block: 'nearest', inline: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const updateLayout = () => {
      const rect = active.getBoundingClientRect();
      const base = nav.getBoundingClientRect();
      fallback.style.width = `${rect.width}px`;
      fallback.style.height = `${rect.height}px`;
      fallback.style.transform = `translate(${rect.left - base.left - nav.clientLeft}px, ${rect.top - base.top - nav.clientTop}px)`;
      fallback.hidden = false;
    };
    const frame = requestAnimationFrame(updateLayout);
    const resize = new ResizeObserver(updateLayout);
    resize.observe(nav);
    resize.observe(active);
    scroller.addEventListener('scroll', updateLayout, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      scroller.removeEventListener('scroll', updateLayout);
    };
  }, [activeId]);

  return <header className="ui-sidebar ui-top-navigation creator-top-navigation">
    <div className="ui-top-identity">
      <div className="ui-logo-mark"><Icon name="sparkles" size={17} /></div>
      <div className="ui-logo-copy"><strong>映界</strong><small>AI 创作工作台</small></div>
    </div>
    <nav ref={navRef} className="ui-primary-nav" aria-label="工作区导航" data-liquid-motion="fluid" data-selection-state={state}>
      <span className="ui-nav-glass" aria-hidden="true" />
      <span ref={fallbackRef} className="ui-nav-drop" aria-hidden="true" hidden />
      <div ref={scrollRef} className="ui-primary-scroll" onWheel={event => {
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
          event.currentTarget.scrollLeft += event.deltaY;
          event.preventDefault();
        }
      }}>
        <div className="ui-primary-track">
          {items.map((item, index) => <span className="ui-nav-entry" key={item.id}>
            {item.group && index > 0 && <span className="ui-nav-divider" aria-hidden="true" />}
            <button type="button" className="ui-nav-link" aria-current={activeId === item.id ? 'page' : undefined} data-nav-state={activeId === item.id ? state : 'idle'} data-working={activeId === item.id && state === 'working' ? 'true' : undefined} aria-label={item.count ? `${item.label}，${item.count} 个待处理任务` : item.label} onClick={() => onNavigate(item.id)}>
              <span className="ui-nav-icon"><Icon name={item.icon} size={17} /></span>
              <span className="ui-nav-copy"><span className="ui-nav-label">{item.label}</span><span className="ui-nav-status" /></span>
              {item.count ? <small className="ui-nav-tag">{item.count}</small> : null}
            </button>
          </span>)}
        </div>
      </div>
    </nav>
    <div className="ui-navigation-actions" ref={actionsRef} onKeyDown={event => {
      if (event.key === 'Escape' && actionsOpen) {
        setActionsOpen(false);
        actionsButtonRef.current?.focus();
      }
    }}>
      <button type="button" className="ui-new-canvas" onClick={onNewCanvas}><Icon name="plus" size={16} /><span>新建画布</span></button>
      <span className="ui-api-state" title={gatewayTitle}><i /> {gatewayLabel}</span>
      <button ref={actionsButtonRef} type="button" className="ui-action-button" title="更多操作" aria-label="更多操作" aria-expanded={actionsOpen} aria-controls="ui-actions-popover" onClick={() => setActionsOpen(open => !open)}><Icon name="more" size={17} /></button>
      {actionsOpen && <div className="ui-actions-popover" id="ui-actions-popover" role="group" aria-label="工作区操作">
        <button type="button" onClick={() => { setActionsOpen(false); onImport(); }}><Icon name="upload" size={15} />导入工作区</button>
        <button type="button" onClick={() => { setActionsOpen(false); onExport(); }}><Icon name="download" size={15} />导出工作区</button>
        <button type="button" onClick={() => { setActionsOpen(false); onSettings(); }}><Icon name="settings" size={15} />接口设置</button>
      </div>}
      <div className="ui-user-mark" title={ready ? '本地工作区已保存' : '正在读取本地工作区'}>映</div>
    </div>
  </header>;
}
