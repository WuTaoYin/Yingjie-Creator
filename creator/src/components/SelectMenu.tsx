import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

export type SelectMenuOption = { value: string; label: string };

export default function SelectMenu({ label, value, options, onChange, className = '', disabled = false }: {
  label: string;
  value: string;
  options: SelectMenuOption[];
  onChange: (value: string) => void;
  className?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({ visibility: 'hidden' });
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, options.findIndex(option => option.value === value)));
  const selectedIndex = Math.max(0, options.findIndex(option => option.value === value));

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  useEffect(() => {
    setActiveIndex(selectedIndex);
  }, [selectedIndex]);

  useLayoutEffect(() => {
    if (!open) return;
    const positionMenu = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const margin = 8;
      const gap = 6;
      const preferredHeight = className.split(' ').includes('long-select-menu')
        ? Math.min(360, window.innerHeight * .55)
        : Math.min(250, window.innerHeight * .5);
      const below = Math.max(0, window.innerHeight - rect.bottom - gap - margin);
      const above = Math.max(0, rect.top - gap - margin);
      const opensAbove = below < preferredHeight && above > below;
      const width = Math.min(rect.width, window.innerWidth - margin * 2);
      setMenuStyle({
        position: 'fixed', zIndex: 200,
        transformOrigin: opensAbove ? 'bottom center' : 'top center',
        left: Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin)),
        right: 'auto', width,
        top: opensAbove ? 'auto' : rect.bottom + gap,
        bottom: opensAbove ? window.innerHeight - rect.top + gap : 'auto',
        maxHeight: Math.min(preferredHeight, opensAbove ? above : below),
      });
    };
    const onScroll = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) positionMenu();
    };
    positionMenu();
    window.addEventListener('resize', positionMenu);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', positionMenu);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [open, className]);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const option = optionRefs.current[activeIndex];
    if (!open || !menu || !option) return;
    // Scroll only the listbox; scrolling ancestors would move the whole workspace.
    const top = option.offsetTop;
    const bottom = top + option.offsetHeight;
    if (top < menu.scrollTop) menu.scrollTop = top;
    else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
  }, [open, activeIndex, menuStyle]);

  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setActiveIndex(index);
    setOpen(false);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      setOpen(true);
      setActiveIndex(current => open
        ? (current + direction + options.length) % options.length
        : (selectedIndex + direction + options.length) % options.length);
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      if (!open) return;
      event.preventDefault();
      setActiveIndex(event.key === 'Home' ? 0 : options.length - 1);
      return;
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (open) choose(activeIndex);
      else { setActiveIndex(selectedIndex); setOpen(true); }
    }
  };

  return <div className={`field compact-field select-menu-field ${disabled ? 'is-disabled' : ''} ${className}`} ref={rootRef}>
    <span>{label}</span>
    <button
      className="select-menu-trigger"
      ref={triggerRef}
      type="button"
      disabled={disabled}
      role="combobox"
      aria-label={label}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={id}
      aria-activedescendant={open ? `${id}-option-${activeIndex}` : undefined}
      onClick={() => { if (!open) setActiveIndex(selectedIndex); setOpen(!open); }}
      onKeyDown={onKeyDown}
      onBlur={event => {
        if (event.relatedTarget && !rootRef.current?.contains(event.relatedTarget as Node) && !menuRef.current?.contains(event.relatedTarget as Node)) setOpen(false);
      }}
    >
      <span>{options[selectedIndex]?.label ?? value}</span>
      <Icon name="chevronDown" size={14} />
    </button>
    {open && createPortal(<div className={`select-menu-layer ${className}`}>
      <div className="select-menu-popover" ref={menuRef} style={menuStyle} id={id} role="listbox" aria-label={label}>
      {options.map((option, index) => <div
        id={`${id}-option-${index}`}
        ref={element => { optionRefs.current[index] = element; }}
        className={`select-menu-option ${index === activeIndex ? 'active' : ''}`}
        key={option.value}
        role="option"
        aria-selected={option.value === value}
        onMouseEnter={() => setActiveIndex(index)}
        onClick={() => choose(index)}
      >
        <span>{option.label}</span>
        {option.value === value && <Icon name="check" size={14} />}
      </div>)}
      </div>
    </div>, document.body)}
  </div>;
}
