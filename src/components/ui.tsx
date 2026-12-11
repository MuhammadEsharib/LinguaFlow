import React from 'react';

export function ScaleProgressBar({
  pct,
  className = '',
  barClassName = 'bg-primary',
  heightClassName = 'h-1.5',
  ariaLabel,
}: {
  pct: number;
  className?: string;
  barClassName?: string;
  heightClassName?: string;
  ariaLabel?: string;
}) {
  const safe = Math.max(0, Math.min(100, pct));
  return (
    <div
      className={`w-full ${heightClassName} rounded-full bg-surface-container overflow-hidden ${className}`}
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuenow={Math.round(safe)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`h-full w-full rounded-full origin-left transition-transform duration-300 ease-out ${barClassName}`}
        style={{ transform: `scaleX(${safe / 100})` }}
      />
    </div>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex items-center p-1 rounded-xl bg-surface-container-low border border-outline-variant gap-0.5"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`relative rounded-lg font-semibold transition-colors whitespace-nowrap ${
              size === 'sm' ? 'px-3 py-1.5 text-xs min-h-[34px]' : 'px-3.5 py-2 text-xs min-h-[38px]'
            } ${
              active
                ? 'bg-surface-elevated text-on-surface border border-outline-variant shadow-sheet'
                : 'text-on-surface-variant hover:text-on-surface border border-transparent'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  ariaLabel,
  id,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  id?: string;
  disabled?: boolean;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 disabled:opacity-50 ${
        checked ? 'bg-primary' : 'bg-surface-container-highest'
      }`}
    >
      <span
        className={`block w-5 h-5 rounded-full bg-surface-elevated shadow-sheet transition-transform duration-150 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export function StatusBanner({
  tone = 'info',
  title,
  message,
  actionLabel,
  onAction,
}: {
  tone?: 'info' | 'warning' | 'error' | 'success';
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const toneClasses =
    tone === 'error'
      ? 'bg-error-container border-error/30 text-on-error-container'
      : tone === 'warning'
      ? 'bg-warning-container border-warning/30 text-on-warning-container'
      : tone === 'success'
      ? 'bg-primary-container border-primary/25 text-on-primary-container'
      : 'bg-surface-container-low border-outline-variant text-on-surface';

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 flex-wrap ${toneClasses}`}
    >
      <div className="flex flex-col gap-0.5 min-w-0">
        {title && <span className="text-xs font-semibold">{title}</span>}
        <p className="text-xs leading-relaxed">{message}</p>
      </div>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="min-h-[36px] px-3 rounded-lg bg-surface-elevated border border-outline-variant text-on-surface text-xs font-semibold hover:bg-surface-container-low transition-colors shrink-0"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
