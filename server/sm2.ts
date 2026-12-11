export type ReviewRating = 'Again' | 'Hard' | 'Good' | 'Easy';
export type ReviewDueState = 'overdue' | 'due' | 'upcoming' | 'mastered' | 'unscheduled';

export interface SM2CardState {
  intervalDays: number;
  easeFactor: number;
  reviewCount: number;
  consecutiveCorrect: number;
  mastered: boolean;
  nextReviewAt: number | null;
  lastReviewedAt: number | null;
  lastRating: ReviewRating | null;
}

export interface SM2ScheduleResult {
  rating: ReviewRating;
  wasCorrect: boolean;
  previousIntervalDays: number;
  newIntervalDays: number;
  previousEaseFactor: number;
  newEaseFactor: number;
  previousNextReviewAt: number | null;
  newNextReviewAt: number;
  reviewCount: number;
  consecutiveCorrect: number;
  mastered: boolean;
  newlyMastered: boolean;
  nextIntervalLabel: string;
}

export const SM2_CONSTANTS = {
  MIN_EASE_FACTOR: 1.3,
  DEFAULT_EASE_FACTOR: 2.5,
  AGAIN_RELEARN_MINUTES: 10,
  MIN_DAY_INTERVAL: 1,
  MASTERY_MIN_CONSECUTIVE_CORRECT: 3,
  MASTERY_MIN_INTERVAL_DAYS: 14,
  MASTERY_MIN_EASE_FACTOR: 1.8,
} as const;

export const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export function roundEaseFactor(ef: number): number {
  return Math.round(Math.max(SM2_CONSTANTS.MIN_EASE_FACTOR, ef) * 100) / 100;
}

export function formatIntervalLabel(intervalDays: number, relearnMinutes = SM2_CONSTANTS.AGAIN_RELEARN_MINUTES): string {
  if (intervalDays <= 0) {
    return `${relearnMinutes} min`;
  }
  if (intervalDays === 1) {
    return '1 day';
  }
  if (intervalDays < 30) {
    return `${Math.round(intervalDays)} days`;
  }
  const months = Math.round((intervalDays / 30) * 10) / 10;
  return months === 1 ? '1 month' : `${months} months`;
}

export function meetsMasteryCriteria(params: {
  consecutiveCorrect: number;
  intervalDays: number;
  easeFactor: number;
}): boolean {
  return (
    params.consecutiveCorrect >= SM2_CONSTANTS.MASTERY_MIN_CONSECUTIVE_CORRECT &&
    params.intervalDays >= SM2_CONSTANTS.MASTERY_MIN_INTERVAL_DAYS &&
    params.easeFactor >= SM2_CONSTANTS.MASTERY_MIN_EASE_FACTOR
  );
}

/**
 * Pure SM-2 scheduling calculation.
 *
 * Rules:
 * - 'Again' (lapse / failed recall, q=1):
 *   Resets consecutiveCorrect = 0, intervalDays = 0, revokes mastery,
 *   decreases easeFactor by 0.20 (floored at 1.30), schedules relearn in 10 minutes.
 * - 'Hard' (recalled with difficulty, q=3):
 *   Increments consecutiveCorrect, decreases easeFactor by 0.15 (floored at 1.30).
 *   Intervals: rep 1 -> 1d, rep 2 -> 3d, rep >= 3 -> max(prev + 1, round(prev * 1.2)).
 * - 'Good' (normal recall, q=4):
 *   Increments consecutiveCorrect, preserves easeFactor.
 *   Intervals: rep 1 -> 1d, rep 2 -> 6d, rep >= 3 -> max(prev + 1, round(prev * easeFactor)).
 * - 'Easy' (effortless recall, q=5):
 *   Increments consecutiveCorrect, increases easeFactor by 0.15.
 *   Intervals: rep 1 -> 4d, rep 2 -> max(8, round(max(1, prev) * easeFactor * 1.3)),
 *   rep >= 3 -> max(prev + 2, round(prev * easeFactor * 1.3)).
 *
 * Mastery requires: consecutiveCorrect >= 3, intervalDays >= 14, easeFactor >= 1.80.
 */
export function calculateNextSM2Schedule(
  state: SM2CardState,
  rating: ReviewRating,
  nowMs = Date.now()
): SM2ScheduleResult {
  const prevInterval = Math.max(0, Number(state.intervalDays) || 0);
  const prevEF = roundEaseFactor(Number(state.easeFactor) || SM2_CONSTANTS.DEFAULT_EASE_FACTOR);
  const prevReviews = Math.max(0, Math.floor(Number(state.reviewCount) || 0));
  const prevConsecutive = Math.max(0, Math.floor(Number(state.consecutiveCorrect) || 0));
  const wasPreviouslyMastered = Boolean(state.mastered);

  let newEF = prevEF;
  let newInterval = prevInterval;
  let newConsecutive = prevConsecutive;
  let wasCorrect = true;
  let nextReviewAt = nowMs;

  if (rating === 'Again') {
    wasCorrect = false;
    newConsecutive = 0;
    newInterval = 0;
    newEF = roundEaseFactor(prevEF - 0.2);
    nextReviewAt = nowMs + SM2_CONSTANTS.AGAIN_RELEARN_MINUTES * MINUTE_MS;
  } else if (rating === 'Hard') {
    wasCorrect = true;
    newConsecutive = prevConsecutive + 1;
    newEF = roundEaseFactor(prevEF - 0.15);
    if (newConsecutive === 1) {
      newInterval = 1;
    } else if (newConsecutive === 2) {
      newInterval = 3;
    } else {
      newInterval = Math.max(prevInterval + 1, Math.round(Math.max(1, prevInterval) * 1.2));
    }
    nextReviewAt = nowMs + newInterval * DAY_MS;
  } else if (rating === 'Good') {
    wasCorrect = true;
    newConsecutive = prevConsecutive + 1;
    newEF = roundEaseFactor(prevEF);
    if (newConsecutive === 1) {
      newInterval = 1;
    } else if (newConsecutive === 2) {
      newInterval = 6;
    } else {
      newInterval = Math.max(prevInterval + 1, Math.round(Math.max(1, prevInterval) * newEF));
    }
    nextReviewAt = nowMs + newInterval * DAY_MS;
  } else {
    // 'Easy'
    wasCorrect = true;
    newConsecutive = prevConsecutive + 1;
    newEF = roundEaseFactor(prevEF + 0.15);
    if (newConsecutive === 1) {
      newInterval = 4;
    } else if (newConsecutive === 2) {
      newInterval = Math.max(8, Math.round(Math.max(1, prevInterval) * newEF * 1.3));
    } else {
      newInterval = Math.max(prevInterval + 2, Math.round(Math.max(1, prevInterval) * newEF * 1.3));
    }
    nextReviewAt = nowMs + newInterval * DAY_MS;
  }

  const mastered =
    rating === 'Again'
      ? false
      : meetsMasteryCriteria({
          consecutiveCorrect: newConsecutive,
          intervalDays: newInterval,
          easeFactor: newEF,
        });

  return {
    rating,
    wasCorrect,
    previousIntervalDays: prevInterval,
    newIntervalDays: newInterval,
    previousEaseFactor: prevEF,
    newEaseFactor: newEF,
    previousNextReviewAt: state.nextReviewAt ?? null,
    newNextReviewAt: nextReviewAt,
    reviewCount: prevReviews + 1,
    consecutiveCorrect: newConsecutive,
    mastered,
    newlyMastered: !wasPreviouslyMastered && mastered,
    nextIntervalLabel: formatIntervalLabel(newInterval),
  };
}

export function previewRatingIntervals(
  state: SM2CardState,
  nowMs = Date.now()
): Record<ReviewRating, string> {
  const ratings: ReviewRating[] = ['Again', 'Hard', 'Good', 'Easy'];
  const out = {} as Record<ReviewRating, string>;
  for (const r of ratings) {
    out[r] = calculateNextSM2Schedule(state, r, nowMs).nextIntervalLabel;
  }
  return out;
}

export function classifyDueState(params: {
  nextReviewAt: number | null;
  mastered: boolean;
  nowMs: number;
  todayDateKey: string;
  dueDateKey: string | null;
}): ReviewDueState {
  if (params.nextReviewAt === null || params.nextReviewAt === undefined) {
    return 'unscheduled';
  }
  if (params.nextReviewAt <= params.nowMs) {
    if (
      (params.dueDateKey && params.dueDateKey < params.todayDateKey) ||
      params.nowMs - params.nextReviewAt >= DAY_MS
    ) {
      return 'overdue';
    }
    return 'due';
  }
  if (params.mastered) {
    return 'mastered';
  }
  return 'upcoming';
}
