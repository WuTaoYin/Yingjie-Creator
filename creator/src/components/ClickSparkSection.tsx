import { useEffect, useRef, type ComponentPropsWithoutRef, type MouseEvent } from 'react';

export default function ClickSparkSection({ onClickCapture, ...props }: ComponentPropsWithoutRef<'section'>) {
  const activeAnimation = useRef<Animation | null>(null);

  useEffect(() => () => activeAnimation.current?.cancel(), []);

  function showFeedback(event: MouseEvent<HTMLElement>) {
    onClickCapture?.(event);
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const button = event.target.closest<HTMLButtonElement>('button[data-click-spark]');
    if (!button || button.matches(':disabled,[aria-disabled="true"]')) return;
    if (!event.currentTarget.contains(button) || typeof Element.prototype.animate !== 'function') return;

    const bounds = button.getBoundingClientRect();
    const x = event.detail > 0 ? event.clientX : bounds.left + bounds.width / 2;
    const y = event.detail > 0 ? event.clientY : bounds.top + bounds.height / 2;
    const pulse = document.createElement('span');
    pulse.className = 'workflow-action-pulse';
    pulse.setAttribute('aria-hidden', 'true');
    pulse.style.left = `${x}px`;
    pulse.style.top = `${y}px`;

    activeAnimation.current?.cancel();
    document.body.append(pulse);
    const animation = pulse.animate([
      { scale: '.2', opacity: 0 },
      { scale: '.55', opacity: 1, offset: .22 },
      { scale: '1.4', opacity: 0 },
    ], { duration: 320, easing: 'ease-out' });
    activeAnimation.current = animation;

    function removePulse() {
      pulse.remove();
      if (activeAnimation.current === animation) activeAnimation.current = null;
    }

    void animation.finished.then(removePulse, removePulse);
  }

  return <section {...props} onClickCapture={showFeedback} />;
}
