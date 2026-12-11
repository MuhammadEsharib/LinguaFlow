import { useMemo, useState } from 'react';
import { ReviewDeckFilter, ReviewDeckItem, ReviewProgressDTO } from '../types';
import { Icon } from './Icon';
import { SegmentedControl } from './ui';

interface ReviewDeckManagerProps {
  progress: ReviewProgressDTO | null;
  fallbackDeck: ReviewDeckItem[];
  loading: boolean;
  isOnline: boolean;
  onOpenReviewModal: () => void;
  onOpenPronunciationQuiz?: () => void;
  onResetCard: (cardId: string) => Promise<void>;
  onRemoveCard: (cardId: string) => Promise<void>;
}

function formatDueBadge(item: ReviewDeckItem): { label: string; toneClass: string } {
  if (item.dueState === 'overdue') {
    return { label: 'Overdue', toneClass: 'text-error' };
  }
  if (item.dueState === 'due' || (!item.dueState && !item.mastered)) {
    return { label: 'Due now', toneClass: 'text-primary' };
  }
  if (item.mastered || item.dueState === 'mastered') {
    return { label: 'Mastered', toneClass: 'text-primary' };
  }
  if (item.nextReviewAt) {
    const diffDays = Math.max(1, Math.round((item.nextReviewAt - Date.now()) / 86_400_000));
    return { label: `In ${diffDays}d`, toneClass: 'text-on-surface-variant' };
  }
  return { label: 'Upcoming', toneClass: 'text-on-surface-variant' };
}

export function ReviewDeckManager({
  progress,
  fallbackDeck,
  loading,
  isOnline,
  onOpenReviewModal,
  onOpenPronunciationQuiz,
  onResetCard,
  onRemoveCard,
}: ReviewDeckManagerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<ReviewDeckFilter>('all');
  const [busyCardId, setBusyCardId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState('');
  const [actionError, setActionError] = useState('');

  const items =
    progress?.items && progress.items.length >= fallbackDeck.length
      ? progress.items
      : progress?.items ?? fallbackDeck;

  const counts = useMemo(() => {
    let due = 0;
    let upcoming = 0;
    let mastered = 0;
    for (const item of items) {
      if (
        item.dueState === 'overdue' ||
        item.dueState === 'due' ||
        (!item.dueState && !item.mastered)
      ) {
        due += 1;
      } else if (item.mastered || item.dueState === 'mastered') {
        mastered += 1;
      } else {
        upcoming += 1;
      }
    }
    return { all: items.length, due, upcoming, mastered };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const isDue =
        item.dueState === 'overdue' ||
        item.dueState === 'due' ||
        (!item.dueState && !item.mastered);
      const isMastered = Boolean(item.mastered || item.dueState === 'mastered');
      const isUpcoming = !isDue && !isMastered;

      if (filter === 'due' && !isDue) return false;
      if (filter === 'upcoming' && !isUpcoming) return false;
      if (filter === 'mastered' && !isMastered) return false;

      if (!q) return true;
      return (
        item.phrase.toLowerCase().includes(q) ||
        item.translation.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q)
      );
    });
  }, [items, filter, searchQuery]);

  const handleReset = async (item: ReviewDeckItem) => {
    if (busyCardId || !isOnline) return;
    setBusyCardId(item.id);
    setActionError('');
    setActionNotice('');
    try {
      await onResetCard(item.id);
      setActionNotice(`Reset "${item.phrase}" back to due now.`);
      setConfirmRemoveId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to reset card.');
    } finally {
      setBusyCardId(null);
    }
  };

  const handleRemove = async (item: ReviewDeckItem) => {
    if (busyCardId || !isOnline) return;
    setBusyCardId(item.id);
    setActionError('');
    setActionNotice('');
    try {
      await onRemoveCard(item.id);
      setActionNotice(`Removed "${item.phrase}" from your review queue.`);
      setConfirmRemoveId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to remove card.');
    } finally {
      setBusyCardId(null);
    }
  };

  return (
    <section
      aria-label="Review Deck Manager"
      className="rounded-2xl bg-surface-elevated border border-outline-variant p-5 sm:p-6 shadow-sheet flex flex-col gap-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-display text-base sm:text-lg font-semibold text-on-surface">
            Review Deck Manager
          </h2>
          <p className="text-xs text-on-surface-variant tabular-nums">
            Browse, search, reset SM-2 intervals, or remove queued cards ({items.length} total).
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
          {onOpenPronunciationQuiz && (
            <button
              type="button"
              onClick={onOpenPronunciationQuiz}
              className="min-h-[42px] px-4 rounded-xl bg-surface-container-low border border-outline-variant text-on-surface text-xs font-semibold hover:border-primary/45 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Icon name="mic" className="w-4 h-4 text-primary" />
              <span>Audio Quiz</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenReviewModal}
            className="min-h-[42px] px-5 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
          >
            {counts.due > 0 ? `Study ${counts.due} Due` : 'Open Review Modal'}
          </button>
        </div>
      </div>

      {/* Search & Segmented Filter */}
      <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between">
        <div className="relative flex-1 min-w-0">
          <Icon
            name="search"
            className="w-4 h-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search phrases or translations..."
            aria-label="Search review deck phrases"
            className="w-full h-10 rounded-xl border border-outline-variant bg-surface-container-low pl-9 pr-4 text-xs sm:text-sm text-on-surface placeholder:text-on-surface-variant/85 focus:bg-surface-elevated focus:border-primary focus:outline-none transition-colors"
          />
        </div>

        <div className="overflow-x-auto no-scrollbar">
          <SegmentedControl
            size="sm"
            ariaLabel="Filter review deck"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: `All (${counts.all})` },
              { value: 'due', label: `Due (${counts.due})` },
              { value: 'upcoming', label: `Upcoming (${counts.upcoming})` },
              { value: 'mastered', label: `Mastered (${counts.mastered})` },
            ]}
          />
        </div>
      </div>

      {actionNotice && (
        <p role="status" className="text-xs font-medium text-primary">
          {actionNotice}
        </p>
      )}
      {actionError && (
        <p role="alert" className="text-xs font-medium text-error">
          {actionError}
        </p>
      )}
      {!isOnline && items.length > 0 && (
        <p className="text-xs text-on-surface-variant">
          Reconnect to reset intervals or remove cards from your server deck. Study ratings remain available offline.
        </p>
      )}

      {/* Deck List */}
      {loading && items.length === 0 ? (
        <div className="py-8 text-center text-xs text-on-surface-variant">
          Loading review deck...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-outline-variant bg-surface-container-low py-8 px-4 text-center flex flex-col items-center gap-1.5">
          <Icon name="style" className="w-6 h-6 text-on-surface-variant" />
          <p className="text-sm font-semibold text-on-surface">Your review deck is empty</p>
          <p className="text-xs text-on-surface-variant max-w-sm">
            Save highlighted phrases in any lesson or practice with Mateo/Clara to queue SM-2 spaced repetition cards.
          </p>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-outline-variant bg-surface-container-low py-6 px-4 text-center flex flex-col items-center gap-2 text-xs text-on-surface-variant">
          <span>No cards match &ldquo;{searchQuery.trim() || filter}&rdquo;.</span>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setFilter('all');
            }}
            className="min-h-[34px] px-3 rounded-lg bg-surface-elevated border border-outline-variant text-on-surface font-semibold hover:bg-surface-container"
          >
            Reset search
          </button>
        </div>
      ) : (
        <div className="rounded-xl bg-surface-container-low border border-outline-variant divide-y divide-outline-variant max-h-[380px] overflow-y-auto">
          {filteredItems.map((item) => {
            const dueBadge = formatDueBadge(item);
            const isBusy = busyCardId === item.id;
            const confirming = confirmRemoveId === item.id;
            return (
              <div
                key={item.id}
                className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-surface-container transition-colors"
              >
                <div className="min-w-0 flex flex-col gap-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-on-surface break-words">
                      {item.phrase}
                    </span>
                    <span className={`font-mono text-[11px] font-semibold tabular-nums ${dueBadge.toneClass}`}>
                      &middot; {dueBadge.label}
                    </span>
                  </div>
                  <p className="text-xs text-primary font-medium truncate">
                    {item.translation || 'Expression in review queue'}
                  </p>
                  <p className="text-[11px] text-on-surface-variant font-mono tabular-nums">
                    {item.source} &middot; Int {item.intervalDays ?? 0}d &middot; Ease{' '}
                    {(item.easeFactor ?? 2.5).toFixed(2)} &middot; Reviews {item.reviewCount ?? 0} &middot; Streak{' '}
                    {item.consecutiveCorrect ?? 0}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy || !isOnline}
                    onClick={() => handleReset(item)}
                    aria-label={`Reset SM-2 schedule for ${item.phrase}`}
                    className="min-h-[36px] px-3 rounded-lg bg-surface-elevated border border-outline-variant text-xs font-semibold text-on-surface hover:border-primary/45 disabled:opacity-45 transition-colors whitespace-nowrap"
                  >
                    {isBusy ? 'Working...' : 'Reset'}
                  </button>

                  {confirming ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy || !isOnline}
                        onClick={() => handleRemove(item)}
                        className="min-h-[36px] px-3 rounded-lg bg-error text-on-error text-xs font-semibold hover:opacity-90 disabled:opacity-45 whitespace-nowrap"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmRemoveId(null)}
                        className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-on-surface-variant hover:bg-surface-container whitespace-nowrap"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy || !isOnline}
                      onClick={() => setConfirmRemoveId(item.id)}
                      aria-label={`Remove ${item.phrase} from review queue`}
                      className="min-h-[36px] px-3 rounded-lg bg-surface-elevated border border-error/35 text-xs font-semibold text-error hover:bg-error-container disabled:opacity-45 transition-colors whitespace-nowrap"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
