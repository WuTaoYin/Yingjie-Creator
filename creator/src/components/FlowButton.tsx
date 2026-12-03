import type { ComponentPropsWithoutRef } from 'react';
import { Icon } from './Icon';

type FlowButtonProps = ComponentPropsWithoutRef<'button'> & {
  direction?: 'forward' | 'back';
  variant?: 'primary' | 'quiet';
};

export default function FlowButton({
  children, className, direction = 'forward', variant = 'primary', ...props
}: FlowButtonProps) {
  return <button type="button" {...props} className={`${variant}-button flow-button${className ? ` ${className}` : ''}`}>
    <span className="flow-button-content">
      {direction === 'back' && <Icon name="chevronLeft" size={16} />}
      {children}
      {direction === 'forward' && <Icon name="chevronRight" size={16} />}
    </span>
  </button>;
}
