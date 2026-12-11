import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Icon } from './Icon';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export function PWAInstallButton({ compact = false, className = '' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showIOSHelp, setShowIOSHelp] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (!isInstallable && !isIOS) {
    return null;
  }

  const handleClick = async () => {
    if (isIOS) {
      setShowIOSHelp((v) => !v);
      return;
    }
    await promptInstall();
  };

  return (
    <div className={`relative ${className}`}>
      <button
        type="button"
        onClick={handleClick}
        className={`w-full inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors whitespace-nowrap border border-outline-variant ${
          compact
            ? 'min-h-[38px] px-3 bg-surface-elevated text-on-surface hover:bg-surface-container text-xs'
            : 'min-h-[44px] px-4 bg-primary-container text-on-primary-container hover:bg-secondary-container text-sm'
        }`}
      >
        <Icon name="install_mobile" className="w-4 h-4" />
        <span>Install App</span>
      </button>

      {showIOSHelp && (
        <div
          role="dialog"
          aria-label="Install LinguaFlow on iOS"
          className="mt-2 p-3 rounded-xl bg-surface-elevated border border-outline-variant shadow-sheet text-xs text-on-surface-variant leading-relaxed"
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="font-semibold text-on-surface">Add to Home Screen</span>
            <button
              type="button"
              onClick={() => setShowIOSHelp(false)}
              aria-label="Dismiss iOS install guide"
              className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container"
            >
              <Icon name="close" className="w-4 h-4" />
            </button>
          </div>
          <p>
            In Safari, tap <strong className="text-on-surface">Share</strong> then choose{' '}
            <strong className="text-on-surface">Add to Home Screen</strong> for offline access.
          </p>
        </div>
      )}
    </div>
  );
}
