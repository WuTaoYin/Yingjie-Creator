import type { ComponentPropsWithoutRef, DOMAttributes, PointerEvent } from 'react';

function lightNearestEdge(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse') return;

  const card = event.currentTarget;
  const { left, top, width, height } = card.getBoundingClientRect();
  if (!width || !height) return;

  const x = Math.max(0, Math.min(width, event.clientX - left));
  const y = Math.max(0, Math.min(height, event.clientY - top));
  const nearHorizontal = Math.min(y, height - y) <= Math.min(x, width - x);

  card.dataset.cardLight = nearHorizontal
    ? (y <= height / 2 ? 'top' : 'bottom')
    : (x <= width / 2 ? 'left' : 'right');
  const offset = nearHorizontal ? x / width : y / height;
  card.style.setProperty('--card-light-offset', `${offset * 100}%`);
}

type PointerHandlers<T> = Pick<DOMAttributes<T>, 'onPointerMove' | 'onPointerLeave' | 'onPointerCancel'>;

function cardLightHandlers<T extends HTMLElement>(handlers: PointerHandlers<T>): PointerHandlers<T> {
  return {
    onPointerMove(event) {
      handlers.onPointerMove?.(event);
      if (!event.defaultPrevented) lightNearestEdge(event);
    },
    onPointerLeave(event) {
      delete event.currentTarget.dataset.cardLight;
      handlers.onPointerLeave?.(event);
    },
    onPointerCancel(event) {
      delete event.currentTarget.dataset.cardLight;
      handlers.onPointerCancel?.(event);
    },
  };
}

export function SpotlightArticle({ className = '', ...props }: ComponentPropsWithoutRef<'article'>) {
  return <article {...props} {...cardLightHandlers(props)} className={`card-edge-light ${className}`} />;
}

export function SpotlightButton({ className = '', ...props }: ComponentPropsWithoutRef<'button'>) {
  return <button type="button" {...props} {...cardLightHandlers(props)} className={`card-edge-light ${className}`} />;
}
