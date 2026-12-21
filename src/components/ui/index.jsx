'use client';

import { AsyncButton } from '@/components/motion';

export function Button({
  variant = 'primary',
  className = '',
  loading,
  success,
  error,
  pendingText,
  successText,
  onClick,
  children,
  ...props
}) {
  if (
    typeof loading === 'boolean' ||
    typeof success === 'boolean' ||
    typeof error === 'boolean' ||
    pendingText ||
    successText
  ) {
    return (
      <AsyncButton
        variant={variant}
        className={className}
        loading={loading}
        success={success}
        error={error}
        pendingText={pendingText}
        successText={successText}
        onClick={onClick}
        {...props}
      >
        {children}
      </AsyncButton>
    );
  }

  return (
    <button
      type="button"
      className={`btn btn-${variant} ${className}`.trim()}
      onClick={onClick}
      {...props}
    >
      {children}
    </button>
  );
}

export function Card({ className = '', interactive, onClick, children, ...props }) {
  const isInteractive = typeof interactive === 'boolean' ? interactive : Boolean(onClick);
  return (
    <div
      className={`ui-card ${className}`.trim()}
      data-interactive={isInteractive ? 'true' : undefined}
      onClick={onClick}
      {...props}
    >
      {children}
    </div>
  );
}

export function Badge({ tone = 'neutral', className = '', children }) {
  return <span className={`ui-badge ui-badge-${tone} ${className}`.trim()}>{children}</span>;
}

export function EmptyState({ title, message, action }) {
  return (
    <div className="ui-empty-state anim-fadeup">
      <h3>{title}</h3>
      {message && <p>{message}</p>}
      {action}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }) {
  return (
    <label className={`ui-toggle ${disabled ? 'is-disabled' : ''}`}>
      <input type="checkbox" checked={!!checked} onChange={onChange} disabled={disabled} />
      <span className="ui-toggle-track" aria-hidden="true" />
      {label && <span className="ui-toggle-label">{label}</span>}
    </label>
  );
}
