import { Icon } from './Icon';

interface OfflineIndicatorProps {
  isOnline: boolean;
  pendingCount: number;
  isSyncing: boolean;
  onSyncNow: () => void;
}

export function OfflineIndicator({
  isOnline,
  pendingCount,
  isSyncing,
  onSyncNow,
}: OfflineIndicatorProps) {
  if (isOnline && pendingCount === 0 && !isSyncing) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`shrink-0 w-full px-4 sm:px-6 py-2.5 border-b text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
        !isOnline
          ? 'bg-warning-container border-warning/25 text-on-warning-container'
          : 'bg-primary-container border-primary/20 text-on-primary-container'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Icon
          name={!isOnline ? 'wifi_off' : isSyncing ? 'sync' : 'cloud_upload'}
          className={`w-4 h-4 shrink-0 ${isSyncing ? 'animate-spin' : ''}`}
        />
        <span>
          {!isOnline
            ? `Offline mode active — downloaded lessons & transcripts stay available.${
                pendingCount > 0 ? ` ${pendingCount} action${pendingCount === 1 ? '' : 's'} queued for sync.` : ''
              }`
            : isSyncing
            ? `Syncing ${pendingCount} queued offline action${pendingCount === 1 ? '' : 's'}...`
            : `${pendingCount} offline study action${pendingCount === 1 ? '' : 's'} ready to sync.`}
        </span>
      </div>

      {isOnline && pendingCount > 0 && !isSyncing && (
        <button
          type="button"
          onClick={onSyncNow}
          className="min-h-[34px] px-3 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-hover transition-colors shrink-0"
        >
          Sync now
        </button>
      )}
    </div>
  );
}
