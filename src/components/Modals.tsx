import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { ScaleProgressBar, SegmentedControl } from './ui';
import { OFFLINE_VOCAB_PACKS } from '../data/curriculum';
import {
  AppPreferences,
  CEFRLevel,
  LearningAnalyticsDTO,
  LearningGoal,
  LessonItem,
  NotificationItem,
  ReviewAttemptResultDTO,
  ReviewDeckItem,
  ReviewRating,
  TargetLanguage,
  UserProfile,
} from '../types';
import { apiFetch } from '../utils/api';
import {
  evaluatePronunciationMatch,
  type PronunciationEvaluationResult,
} from '../utils/pronunciation';
import {
  isVoiceCaptureSupported,
  speakPhrase,
  startPronunciationCapture,
  startVoiceCapture,
  stopSpeaking,
  type VoiceCaptureHandle,
} from '../utils/speech';

interface ModalBackdropProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

function ModalBackdrop({ title, onClose, children }: ModalBackdropProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('keydown', handleEscape);
      previouslyFocused?.focus?.();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 lf-dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="w-full max-w-md bg-surface-elevated border border-outline-variant rounded-t-2xl sm:rounded-2xl shadow-float max-h-[88vh] flex flex-col overflow-hidden lf-dialog-panel focus:outline-none"
      >
        <div className="px-5 py-4 border-b border-outline-variant flex items-center justify-between gap-3">
          <h2 className="font-display text-base sm:text-lg font-semibold text-on-surface truncate">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-10 h-10 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container flex items-center justify-center transition-colors shrink-0"
          >
            <Icon name="close" className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">
          {children}
        </div>
      </div>
    </div>
  );
}

export function StreakModal({
  user,
  analytics,
  onSelectDailyGoalMinutes,
  onClose,
}: {
  user: UserProfile;
  analytics?: LearningAnalyticsDTO;
  onSelectDailyGoalMinutes: (minutes: 10 | 20 | 30) => Promise<void> | void;
  onClose: () => void;
}) {
  const [savingGoal, setSavingGoal] = useState<10 | 20 | 30 | null>(null);
  const [goalError, setGoalError] = useState('');

  const goalMinutes = user.dailyStudyGoalMinutes || 20;
  const studiedMinutes = user.todayStudyMinutes || 0;
  const goalPct = Math.min(100, Math.round((studiedMinutes / Math.max(1, goalMinutes)) * 100));
  const goalCompleted = studiedMinutes >= goalMinutes;

  const weekDays =
    analytics?.streak.weekDays && analytics.streak.weekDays.length > 0
      ? analytics.streak.weekDays
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((dayLabel, idx) => ({
          dateKey: `placeholder-${idx}`,
          dayLabel,
          studyMinutes: 0,
          qualified: false,
          isToday: idx === 6,
        }));

  const handleChooseGoal = async (mins: 10 | 20 | 30) => {
    setGoalError('');
    setSavingGoal(mins);
    try {
      await onSelectDailyGoalMinutes(mins);
    } catch (err) {
      setGoalError(err instanceof Error ? err.message : 'Unable to save daily goal.');
    } finally {
      setSavingGoal(null);
    }
  };

  return (
    <ModalBackdrop title="Daily Streak & Study Goal" onClose={onClose}>
      <div className="flex flex-col gap-5">
        <div className="rounded-xl bg-primary-container border border-primary/20 text-on-primary-container p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-primary text-on-primary flex items-center justify-center shrink-0">
            <Icon name="local_fire_department" filled className="w-6 h-6" />
          </div>
          <div>
            <p className="font-display text-2xl font-bold tabular-nums">
              {user.streakDays} {user.streakDays === 1 ? 'Day' : 'Days'} Active
            </p>
            <p className="text-xs sm:text-sm opacity-90 tabular-nums">
              Longest streak: {user.longestStreakDays} {user.longestStreakDays === 1 ? 'day' : 'days'} &middot;{' '}
              {analytics?.streak.todayQualified
                ? 'Today qualified'
                : 'Complete a lesson or 1 min study today'}
            </p>
          </div>
        </div>

        {/* Set Personal Daily Goal (10, 20, or 30 minutes) */}
        <section className="rounded-xl bg-surface border border-outline-variant p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-on-surface">
                Set Personal Daily Goal
              </h3>
              <p className="text-xs text-on-surface-variant">
                Choose your daily study target
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-primary tabular-nums whitespace-nowrap">
              {studiedMinutes} / {goalMinutes} min
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Daily study goal minutes">
            {([10, 20, 30] as const).map((mins) => {
              const active = goalMinutes === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={savingGoal !== null}
                  onClick={() => handleChooseGoal(mins)}
                  className={`min-h-[44px] rounded-xl border text-xs font-semibold tabular-nums transition-colors ${
                    active
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-surface-elevated border-outline-variant text-on-surface hover:bg-surface-container'
                  }`}
                >
                  {savingGoal === mins ? 'Saving...' : `${mins} min/day`}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-1.5 pt-1">
            <div className="flex items-center justify-between text-xs tabular-nums">
              <span className={goalCompleted ? 'text-primary font-semibold' : 'text-on-surface-variant'}>
                {goalCompleted
                  ? 'Daily goal reached!'
                  : `${Math.max(0, goalMinutes - studiedMinutes)} min left today`}
              </span>
              <span className="font-mono font-semibold text-primary">{goalPct}%</span>
            </div>
            <ScaleProgressBar
              pct={goalPct}
              heightClassName="h-2"
              ariaLabel="Daily study goal progress"
            />
          </div>

          {goalError && <p className="text-xs text-error">{goalError}</p>}
        </section>

        <div className="grid grid-cols-7 gap-2 text-center">
          {weekDays.map((d) => (
            <div key={d.dateKey} className="flex flex-col items-center gap-1.5">
              <div
                title={`${d.dayLabel}: ${d.studyMinutes} min`}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                  d.qualified
                    ? 'bg-primary text-on-primary'
                    : d.isToday
                    ? 'bg-surface border-2 border-primary text-primary'
                    : 'bg-surface-container text-on-surface-variant'
                }`}
              >
                <Icon
                  name={d.qualified ? 'check' : d.isToday ? 'schedule' : 'remove'}
                  className="w-4 h-4"
                />
              </div>
              <span
                className={`text-xs ${
                  d.isToday ? 'font-semibold text-primary' : 'font-medium text-on-surface-variant'
                }`}
              >
                {d.dayLabel}
              </span>
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-outline-variant flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-on-surface">Streak Qualification</p>
            <p className="text-xs text-on-surface-variant">
              Timezone: {analytics?.streak.timezone || user.timezone} &middot; Complete a lesson, drill, or 1+ min of study daily
            </p>
          </div>
          <Icon name="verified_user" className="w-6 h-6 text-primary shrink-0" />
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-xl bg-primary text-on-primary font-semibold text-sm hover:bg-primary-hover transition-colors"
        >
          Keep Learning
        </button>
      </div>
    </ModalBackdrop>
  );
}

export function NotificationsModal({
  notifications,
  onMarkAllRead,
  onClose,
}: {
  notifications: NotificationItem[];
  onMarkAllRead: () => void;
  onClose: () => void;
}) {
  return (
    <ModalBackdrop title="Notifications" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <span className="text-xs text-on-surface-variant tabular-nums">
            {notifications.filter((n) => !n.read).length} unread updates
          </span>
          <button
            type="button"
            onClick={onMarkAllRead}
            className="text-xs font-semibold text-primary hover:underline min-h-[36px] px-2"
          >
            Mark all as read
          </button>
        </div>

        {notifications.length === 0 ? (
          <div className="rounded-xl bg-surface border border-outline-variant p-6 text-center text-sm text-on-surface-variant">
            You are all caught up.
          </div>
        ) : (
          <div className="rounded-xl bg-surface border border-outline-variant divide-y divide-outline-variant">
            {notifications.map((item) => (
              <div
                key={item.id}
                className={`p-4 flex flex-col gap-1 ${
                  item.read ? '' : 'bg-primary-container/35'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-on-surface">{item.title}</p>
                  <span className="font-mono text-xs text-on-surface-variant shrink-0 tabular-nums">{item.time}</span>
                </div>
                <p className="text-sm text-on-surface-variant">{item.detail}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalBackdrop>
  );
}

export function BrowseUnitsModal({
  lessons,
  cachedLessonIds = [],
  onSelectLesson,
  onClose,
}: {
  lessons: LessonItem[];
  cachedLessonIds?: string[];
  onSelectLesson: (id: string) => void;
  onClose: () => void;
}) {
  const [cefrFilter, setCefrFilter] = useState<'ALL' | 'A1' | 'A2' | 'B1' | 'B2'>('ALL');
  const filtered =
    cefrFilter === 'ALL' ? lessons : lessons.filter((l) => l.cefrLevel === cefrFilter);

  return (
    <ModalBackdrop title="All Curriculum Units" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="overflow-x-auto no-scrollbar pb-0.5">
          <SegmentedControl
            ariaLabel="Filter units by CEFR level"
            size="sm"
            value={cefrFilter}
            onChange={setCefrFilter}
            options={[
              { value: 'ALL', label: `All (${lessons.length})` },
              { value: 'A1', label: 'A1' },
              { value: 'A2', label: 'A2' },
              { value: 'B1', label: 'B1' },
              { value: 'B2', label: 'B2' },
            ]}
          />
        </div>

        <div className="rounded-xl bg-surface border border-outline-variant divide-y divide-outline-variant overflow-hidden">
          {filtered.map((lesson) => {
            const isCached = cachedLessonIds.includes(lesson.id);
            return (
              <button
                key={lesson.id}
                type="button"
                onClick={() => {
                  onClose();
                  onSelectLesson(lesson.id);
                }}
                className="w-full min-h-[60px] p-4 flex items-center gap-3 text-left hover:bg-surface-container transition-colors"
              >
                <div className="w-10 h-10 rounded-xl bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                  <Icon name={lesson.iconName} className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-on-surface truncate">{lesson.title}</p>
                    <span className="font-mono text-xs font-semibold text-primary tabular-nums shrink-0">
                      {lesson.progress}%
                    </span>
                  </div>
                  <p className="text-xs text-on-surface-variant truncate tabular-nums">
                    {lesson.language} &middot; {lesson.cefrLevel} &middot; Unit {lesson.unitNumber} &middot;{' '}
                    {lesson.exercises.length} drills &middot; {lesson.durationMinutes} min
                    {isCached ? ' · Saved offline' : ''}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function EditProfileModal({
  user,
  onSave,
  onClose,
}: {
  user: UserProfile;
  onSave: (updates: {
    name: string;
    targetLanguage: TargetLanguage;
    cefrLevel: CEFRLevel;
    dailyLessonGoal: 1 | 3 | 5;
    reminderTime: '8:00 AM' | '12:30 PM' | '7:00 PM' | '9:00 PM';
  }) => Promise<void> | void;
  onClose: () => void;
}) {
  const [name, setName] = useState(user.name);
  const [targetLanguage, setTargetLanguage] = useState<TargetLanguage>(user.targetLanguage);
  const [cefrLevel, setCefrLevel] = useState<CEFRLevel>(user.cefrLevel);
  const [dailyLessonGoal, setDailyLessonGoal] = useState<1 | 3 | 5>(
    (user.dailyLessonGoal === 1 || user.dailyLessonGoal === 5 ? user.dailyLessonGoal : 3) as 1 | 3 | 5
  );
  const [reminderTime, setReminderTime] = useState<'8:00 AM' | '12:30 PM' | '7:00 PM' | '9:00 PM'>(
    (['8:00 AM', '12:30 PM', '7:00 PM', '9:00 PM'].includes(user.reminderTime)
      ? user.reminderTime
      : '7:00 PM') as '8:00 AM' | '12:30 PM' | '7:00 PM' | '9:00 PM'
  );
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  return (
    <ModalBackdrop title="Edit Profile" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          setErrMsg('');
          try {
            await onSave({
              name: name.trim() || user.name,
              targetLanguage,
              cefrLevel,
              dailyLessonGoal,
              reminderTime,
            });
            onClose();
          } catch (err) {
            setErrMsg(err instanceof Error ? err.message : 'Unable to save profile.');
          } finally {
            setSaving(false);
          }
        }}
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-on-surface-variant">Display Name</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-11 rounded-xl border border-outline-variant bg-surface px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none"
          />
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-on-surface-variant">Language</span>
            <select
              value={targetLanguage}
              onChange={(e) => setTargetLanguage(e.target.value as TargetLanguage)}
              className="h-11 rounded-xl border border-outline-variant bg-surface px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none"
            >
              <option value="Spanish">Spanish</option>
              <option value="English">English</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-on-surface-variant">CEFR Level</span>
            <select
              value={cefrLevel}
              onChange={(e) => setCefrLevel(e.target.value as CEFRLevel)}
              className="h-11 rounded-xl border border-outline-variant bg-surface px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none"
            >
              <option value="A1">A1</option>
              <option value="A2">A2</option>
              <option value="B1">B1</option>
              <option value="B2">B2</option>
              <option value="C1">C1</option>
              <option value="C2">C2</option>
            </select>
          </label>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-on-surface-variant">Daily Lesson Goal</span>
          <select
            value={dailyLessonGoal}
            onChange={(e) => setDailyLessonGoal(Number(e.target.value) as 1 | 3 | 5)}
            className="h-11 rounded-xl border border-outline-variant bg-surface px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none"
          >
            <option value={1}>1 lesson per day</option>
            <option value={3}>3 lessons per day</option>
            <option value={5}>5 lessons per day</option>
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-on-surface-variant">Reminder Schedule</span>
          <select
            value={reminderTime}
            onChange={(e) =>
              setReminderTime(e.target.value as '8:00 AM' | '12:30 PM' | '7:00 PM' | '9:00 PM')
            }
            className="h-11 rounded-xl border border-outline-variant bg-surface px-3.5 text-sm text-on-surface focus:border-primary focus:outline-none"
          >
            <option value="8:00 AM">Daily at 8:00 AM</option>
            <option value="12:30 PM">Daily at 12:30 PM</option>
            <option value="7:00 PM">Daily at 7:00 PM</option>
            <option value="9:00 PM">Daily at 9:00 PM</option>
          </select>
        </label>

        {errMsg && <p className="text-xs text-error">{errMsg}</p>}

        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] rounded-xl bg-surface border border-outline-variant text-on-surface font-semibold text-sm hover:bg-surface-container transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 min-h-[44px] rounded-xl bg-primary text-on-primary font-semibold text-sm hover:bg-primary-hover transition-colors disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </ModalBackdrop>
  );
}

export function OfflinePacksModal({
  user,
  preferences,
  cachedPackIds = [],
  isOnline = true,
  onTogglePack,
  onClose,
}: {
  user: UserProfile;
  preferences: AppPreferences;
  cachedPackIds?: string[];
  isOnline?: boolean;
  onTogglePack: (packId: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const [packError, setPackError] = useState('');
  const [busyPackId, setBusyPackId] = useState<string | null>(null);

  const sortedPacks = [...OFFLINE_VOCAB_PACKS].sort((a, b) => {
    if (a.language === user.targetLanguage && b.language !== user.targetLanguage) return -1;
    if (a.language !== user.targetLanguage && b.language === user.targetLanguage) return 1;
    return 0;
  });

  const handlePackClick = async (packId: string) => {
    setPackError('');
    setBusyPackId(packId);
    try {
      await onTogglePack(packId);
    } catch (err) {
      setPackError(err instanceof Error ? err.message : 'Unable to update offline pack.');
    } finally {
      setBusyPackId(null);
    }
  };

  return (
    <ModalBackdrop title="Offline Lesson & Audio Packs" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-on-surface-variant">
          Download lessons, dialogue scripts, vocabulary, and exercises directly to IndexedDB for offline study.
        </p>

        {!isOnline && (
          <p className="text-xs font-medium text-warning">
            Offline mode active: already saved packs remain available; reconnect to download new packs.
          </p>
        )}

        {packError && <p className="text-xs text-error">{packError}</p>}

        <div className="rounded-xl bg-surface border border-outline-variant divide-y divide-outline-variant">
          {sortedPacks.map((pack) => {
            const downloaded =
              cachedPackIds.includes(pack.id) || preferences.downloadedPackIds.includes(pack.id);
            const isBusy = busyPackId === pack.id;
            return (
              <div key={pack.id} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-on-surface truncate">{pack.title}</p>
                  <p className="text-xs text-on-surface-variant tabular-nums">
                    {pack.language} &middot; {pack.cefrLevel} &middot; {pack.words} words &middot; {pack.sizeMb}
                    {cachedPackIds.includes(pack.id) ? ' · Stored on device' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isBusy || (!isOnline && !downloaded)}
                  onClick={() => handlePackClick(pack.id)}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold shrink-0 transition-colors disabled:opacity-45 ${
                    downloaded
                      ? 'bg-primary-container text-on-primary-container'
                      : 'bg-primary text-on-primary hover:bg-primary-hover'
                  }`}
                >
                  {isBusy ? 'Saving...' : downloaded ? 'Saved' : 'Download'}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </ModalBackdrop>
  );
}

function formatScheduledRelative(nextReviewAt?: number | null): string {
  if (!nextReviewAt) return 'Scheduled';
  const diffMs = nextReviewAt - Date.now();
  if (diffMs <= 0) return 'Due now';
  const mins = Math.round(diffMs / 60_000);
  if (mins < 60) return `In ${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `In ${hrs}h`;
  const days = Math.round(hrs / 24);
  return days === 1 ? 'Tomorrow' : `In ${days}d`;
}

export function MistakeReviewModal({
  deck,
  preferences,
  targetLanguage,
  isOnline = true,
  initialMode = 'flashcard',
  onSubmitRating,
  onOpenDeckManager,
  onClose,
}: {
  deck: ReviewDeckItem[];
  preferences: AppPreferences;
  targetLanguage: TargetLanguage;
  isOnline?: boolean;
  initialMode?: 'flashcard' | 'pronunciation';
  onSubmitRating: (
    id: string,
    rating: ReviewRating
  ) => Promise<(ReviewAttemptResultDTO & { queuedOffline?: boolean }) | null>;
  onOpenDeckManager?: () => void;
  onClose: () => void;
}) {
  const overdueItems = deck.filter((item) => item.dueState === 'overdue');
  const dueNowItems = deck.filter(
    (item) => item.dueState === 'overdue' || item.dueState === 'due' || (!item.dueState && !item.mastered)
  );
  const upcomingItems = deck.filter((item) => item.dueState === 'upcoming');
  const masteredItems = deck.filter((item) => item.mastered);

  const [reviewMode, setReviewMode] = useState<'flashcard' | 'pronunciation'>(initialMode);
  const [queueFilter, setQueueFilter] = useState<'due' | 'upcoming' | 'mastered' | 'all'>(() =>
    initialMode === 'pronunciation' && dueNowItems.length === 0 && deck.length > 0 ? 'all' : 'due'
  );
  const [idx, setIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [ratingError, setRatingError] = useState('');
  const [lastAttempt, setLastAttempt] = useState<{
    phrase: string;
    result: ReviewAttemptResultDTO & { queuedOffline?: boolean };
  } | null>(null);

  // Audio Pronunciation Quiz state
  const [quizVoiceStatus, setQuizVoiceStatus] = useState<'idle' | 'recording' | 'evaluating'>('idle');
  const [quizError, setQuizError] = useState('');
  const [quizResult, setQuizResult] = useState<PronunciationEvaluationResult | null>(null);
  const [showQuizHint, setShowQuizHint] = useState(false);
  const [showFallbackInput, setShowFallbackInput] = useState(false);
  const [fallbackSpokenText, setFallbackSpokenText] = useState('');
  const quizVoiceHandleRef = useRef<VoiceCaptureHandle | null>(null);

  const activeQueue =
    queueFilter === 'all'
      ? deck
      : queueFilter === 'due'
      ? dueNowItems
      : queueFilter === 'upcoming'
      ? upcomingItems
      : masteredItems;

  const current = activeQueue[idx] || activeQueue[0];

  const stopActiveQuizCapture = () => {
    quizVoiceHandleRef.current?.stop();
    quizVoiceHandleRef.current = null;
  };

  const resetPronunciationAttempt = () => {
    stopActiveQuizCapture();
    setQuizVoiceStatus('idle');
    setQuizError('');
    setQuizResult(null);
    setFallbackSpokenText('');
  };

  useEffect(() => {
    return () => {
      quizVoiceHandleRef.current?.stop();
      quizVoiceHandleRef.current = null;
      stopSpeaking();
    };
  }, []);

  const handleRate = async (rating: ReviewRating) => {
    if (!current || submitting) return;
    setSubmitting(true);
    setRatingError('');
    try {
      const result = await onSubmitRating(current.id, rating);
      if (result) {
        setLastAttempt({ phrase: current.phrase, result });
        setRevealed(false);
        setShowQuizHint(false);
        resetPronunciationAttempt();
        setIdx((prev) =>
          queueFilter === 'due' ? 0 : Math.min(prev + 1, Math.max(0, activeQueue.length - 1))
        );
      }
    } catch (err) {
      setRatingError(err instanceof Error ? err.message : 'Unable to save review rating.');
    } finally {
      setSubmitting(false);
    }
  };

  const evaluateTranscript = async (spokenText: string) => {
    if (!current || !spokenText.trim()) return;
    if (!isOnline) {
      setQuizResult(evaluatePronunciationMatch(current.phrase, spokenText));
      return;
    }
    try {
      const res = await apiFetch<PronunciationEvaluationResult>('/api/review/pronunciation', {
        method: 'POST',
        body: {
          targetPhrase: current.phrase,
          targetLanguage,
          spokenText: spokenText.trim(),
        },
      });
      setQuizResult(res);
    } catch {
      setQuizResult(evaluatePronunciationMatch(current.phrase, spokenText));
    }
  };

  const handleTogglePronunciationRecording = () => {
    if (!current) return;
    if (quizVoiceStatus === 'recording') {
      stopActiveQuizCapture();
      return;
    }
    if (quizVoiceStatus === 'evaluating') return;

    setQuizError('');
    setQuizResult(null);

    if (!isOnline) {
      setQuizError(
        'Audio transcription requires an internet connection. Reconnect or use the typed fallback below.'
      );
      setShowFallbackInput(true);
      return;
    }

    if (!isVoiceCaptureSupported()) {
      setQuizError(
        'Microphone capture is not supported in this browser. Use the typed fallback below.'
      );
      setShowFallbackInput(true);
      return;
    }

    quizVoiceHandleRef.current = startPronunciationCapture({
      accent: preferences.accent,
      onStatus: (status) => setQuizVoiceStatus(status),
      onAudioCaptured: async ({ audioBase64, mimeType }) => {
        const res = await apiFetch<PronunciationEvaluationResult>('/api/review/pronunciation', {
          method: 'POST',
          body: {
            targetPhrase: current.phrase,
            targetLanguage,
            audioBase64,
            mimeType,
          },
        });
        setQuizResult(res);
      },
      onTranscriptCaptured: async (transcript) => {
        await evaluateTranscript(transcript);
      },
      onError: (msg) => {
        setQuizError(msg);
        setShowFallbackInput(true);
      },
      onEnd: () => {
        setQuizVoiceStatus('idle');
        quizVoiceHandleRef.current = null;
      },
    });
  };

  const keyStateRef = useRef({
    current,
    reviewMode,
    revealed,
    quizResult,
    submitting,
    preferences,
    handleRate,
  });
  keyStateRef.current = {
    current,
    reviewMode,
    revealed,
    quizResult,
    submitting,
    preferences,
    handleRate,
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const state = keyStateRef.current;
      if (!state.current) return;

      if (state.reviewMode === 'flashcard' && event.key === ' ' && !state.revealed) {
        event.preventDefault();
        setRevealed(true);
        return;
      }

      if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        speakPhrase(state.current.phrase, {
          rate: state.preferences.playbackSpeed,
          pitch: state.preferences.voicePitch,
          accent: state.preferences.accent,
        });
        return;
      }

      const canRate =
        state.reviewMode === 'flashcard' ? state.revealed : Boolean(state.quizResult);
      if (canRate && !state.submitting) {
        const keyMap: Record<string, ReviewRating> = {
          '1': 'Again',
          '2': 'Hard',
          '3': 'Good',
          '4': 'Easy',
        };
        const mappedRating = keyMap[event.key];
        if (mappedRating) {
          event.preventDefault();
          void state.handleRate(mappedRating);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const nextUpcomingItem = upcomingItems[0] || masteredItems[0];

  return (
    <ModalBackdrop title="Spaced Repetition Review" onClose={onClose}>
      <div className="flex flex-col gap-4">
        {/* Status Summary Strip */}
        <div className="grid grid-cols-4 gap-2 rounded-xl bg-surface border border-outline-variant p-2.5 text-center">
          <div className="flex flex-col">
            <span className="font-display text-base font-bold text-error tabular-nums">
              {overdueItems.length}
            </span>
            <span className="text-[11px] font-medium text-on-surface-variant">Overdue</span>
          </div>
          <div className="flex flex-col border-x border-outline-variant">
            <span className="font-display text-base font-bold text-primary tabular-nums">
              {dueNowItems.length}
            </span>
            <span className="text-[11px] font-medium text-on-surface-variant">Due Now</span>
          </div>
          <div className="flex flex-col border-r border-outline-variant">
            <span className="font-display text-base font-bold text-on-surface tabular-nums">
              {upcomingItems.length}
            </span>
            <span className="text-[11px] font-medium text-on-surface-variant">Upcoming</span>
          </div>
          <div className="flex flex-col">
            <span className="font-display text-base font-bold text-primary-soft tabular-nums">
              {masteredItems.length}
            </span>
            <span className="text-[11px] font-medium text-on-surface-variant">Mastered</span>
          </div>
        </div>

        {/* Mode & Queue Switcher */}
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <SegmentedControl
              ariaLabel="Review study mode"
              size="sm"
              value={reviewMode}
              onChange={(mode) => {
                setReviewMode(mode);
                setRevealed(false);
                setShowQuizHint(false);
                resetPronunciationAttempt();
                if (mode === 'pronunciation' && dueNowItems.length === 0 && deck.length > 0) {
                  setQueueFilter('all');
                }
              }}
              options={[
                { value: 'flashcard', label: 'Flashcard' },
                { value: 'pronunciation', label: 'Audio Quiz' },
              ]}
            />
          </div>

          <div className="overflow-x-auto no-scrollbar">
            <SegmentedControl
              ariaLabel="Review card queue filter"
              size="sm"
              value={queueFilter}
              onChange={(val) => {
                setQueueFilter(val);
                setIdx(0);
                setRevealed(false);
                setShowQuizHint(false);
                setLastAttempt(null);
                resetPronunciationAttempt();
              }}
              options={[
                { value: 'due', label: `Due (${dueNowItems.length})` },
                { value: 'upcoming', label: `Upcoming (${upcomingItems.length})` },
                { value: 'mastered', label: `Mastered (${masteredItems.length})` },
                { value: 'all', label: `All (${deck.length})` },
              ]}
            />
          </div>
        </div>

        {/* Server-Calculated (or Offline Queued) Interval Confirmation */}
        {lastAttempt && (
          <div className="rounded-xl bg-primary-container border border-primary/20 text-on-primary-container px-4 py-3 flex items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <p className="text-xs font-semibold">
                {lastAttempt.result.queuedOffline
                  ? `Saved offline (${lastAttempt.result.rating}) · Queued to sync when online`
                  : lastAttempt.result.newlyMastered
                  ? `Mastered "${lastAttempt.phrase}"!`
                  : `Rated ${lastAttempt.result.rating} · Next review in ${lastAttempt.result.nextIntervalLabel}`}
              </p>
              <p className="text-xs opacity-90 tabular-nums">
                {lastAttempt.result.queuedOffline
                  ? `"${lastAttempt.phrase}" will update SM-2 intervals automatically once connected.`
                  : `Ease ${lastAttempt.result.easeFactor.toFixed(2)} · Streak ${lastAttempt.result.consecutiveCorrect} · ${
                      lastAttempt.result.mastered ? 'Mastered' : 'In Active Rotation'
                    }`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLastAttempt(null)}
              aria-label="Dismiss review feedback"
              className="w-7 h-7 rounded-lg hover:bg-on-surface/10 inline-flex items-center justify-center shrink-0"
            >
              <Icon name="close" className="w-4 h-4" />
            </button>
          </div>
        )}

        {activeQueue.length === 0 ? (
          <div className="flex flex-col items-center text-center gap-4 py-4">
            <div className="w-12 h-12 rounded-xl bg-primary-container text-on-primary-container flex items-center justify-center">
              <Icon name={deck.length === 0 ? 'menu_book' : 'verified'} className="w-6 h-6" />
            </div>
            <div className="flex flex-col gap-1">
              <h3 className="font-display text-lg font-semibold text-on-surface">
                {deck.length === 0
                  ? 'No Review Items Yet'
                  : queueFilter === 'due'
                  ? 'Due Queue Clear!'
                  : queueFilter === 'upcoming'
                  ? 'No Upcoming Cards'
                  : 'No Mastered Cards Yet'}
              </h3>
              <p className="text-sm text-on-surface-variant">
                {deck.length === 0
                  ? 'Save highlighted phrases in a lesson or receive tutor feedback to build your spaced-repetition deck.'
                  : queueFilter === 'due'
                  ? nextUpcomingItem
                    ? `Next review scheduled ${formatScheduledRelative(nextUpcomingItem.nextReviewAt).toLowerCase()} for "${nextUpcomingItem.phrase}".`
                    : 'All scheduled phrases are up to date.'
                  : queueFilter === 'upcoming'
                  ? 'Rate due phrases to schedule them at expanding SM-2 intervals.'
                  : 'Reach 3 consecutive successful reviews with at least a 14-day interval to master a phrase.'}
              </p>
            </div>
            <div className="w-full flex flex-col gap-2">
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[44px] rounded-xl bg-primary text-on-primary text-sm font-semibold hover:bg-primary-hover transition-colors"
              >
                Back to Hub
              </button>
              {onOpenDeckManager && deck.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDeckManager();
                  }}
                  className="w-full min-h-[40px] rounded-xl bg-surface border border-outline-variant text-on-surface text-xs font-semibold hover:bg-surface-container transition-colors"
                >
                  Manage Review Deck in Stats
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between text-xs text-on-surface-variant tabular-nums">
              <span>
                Card {Math.min(idx + 1, activeQueue.length)} of {activeQueue.length}
              </span>
              <span
                className={`font-semibold ${
                  current.dueState === 'overdue'
                    ? 'text-error'
                    : current.dueState === 'due'
                    ? 'text-primary'
                    : 'text-on-surface-variant'
                }`}
              >
                {current.dueState === 'overdue'
                  ? 'Overdue'
                  : current.dueState === 'due'
                  ? 'Due Now'
                  : current.mastered
                  ? `Mastered (${formatScheduledRelative(current.nextReviewAt)})`
                  : `Upcoming (${formatScheduledRelative(current.nextReviewAt)})`}
              </span>
            </div>

            {reviewMode === 'flashcard' ? (
              <>
                <div className="rounded-xl bg-surface border border-outline-variant p-5 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-on-surface-variant">
                    <span className="font-medium text-primary">{current.source}</span>
                    <span className="tabular-nums font-mono text-[11px]">
                      Rev {current.reviewCount ?? 0} &middot; EF {(current.easeFactor ?? 2.5).toFixed(2)}
                    </span>
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <p className="font-display text-xl font-semibold text-on-surface text-pretty">
                      {current.phrase}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        speakPhrase(current.phrase, {
                          rate: preferences.playbackSpeed,
                          pitch: preferences.voicePitch,
                          accent: preferences.accent,
                        })
                      }
                      aria-label="Listen to phrase (Shortcut: R)"
                      title="Listen (R)"
                      className="w-10 h-10 rounded-xl bg-surface-elevated border border-outline-variant text-primary flex items-center justify-center shrink-0 hover:bg-primary-container transition-colors"
                    >
                      <Icon name="volume_up" className="w-5 h-5" />
                    </button>
                  </div>

                  {revealed ? (
                    <div className="pt-3 border-t border-outline-variant flex flex-col gap-1.5">
                      <p className="text-sm font-semibold text-primary">
                        {current.translation || 'Polished expression'}
                      </p>
                      {current.note && <p className="text-xs text-on-surface-variant">{current.note}</p>}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRevealed(true)}
                      className="mt-1 min-h-[44px] rounded-xl bg-surface-elevated border border-outline-variant text-primary text-xs font-semibold hover:bg-surface-container transition-colors inline-flex items-center justify-center gap-2"
                    >
                      <span>Recall Meaning &amp; Reveal Answer</span>
                      <kbd className="hidden sm:inline px-1.5 py-0.5 rounded bg-surface border border-outline-variant font-mono text-[10px] text-on-surface-variant">
                        Space
                      </kbd>
                    </button>
                  )}
                </div>

                {ratingError && <p className="text-xs text-error">{ratingError}</p>}

                {revealed ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      [
                        {
                          keyHint: '1',
                          rating: 'Again' as const,
                          cls: 'bg-surface border-error/50 text-error hover:bg-error-container',
                        },
                        {
                          keyHint: '2',
                          rating: 'Hard' as const,
                          cls: 'bg-surface border-outline-variant text-on-surface hover:bg-surface-container',
                        },
                        {
                          keyHint: '3',
                          rating: 'Good' as const,
                          cls: 'bg-primary text-on-primary border-primary hover:bg-primary-hover',
                        },
                        {
                          keyHint: '4',
                          rating: 'Easy' as const,
                          cls: 'bg-primary-container text-on-primary-container border-primary/25 hover:bg-secondary-container',
                        },
                      ] as const
                    ).map(({ keyHint, rating, cls }) => (
                      <button
                        key={rating}
                        type="button"
                        disabled={submitting}
                        onClick={() => handleRate(rating)}
                        className={`min-h-[54px] px-2 py-1.5 rounded-xl border flex flex-col items-center justify-center gap-0.5 transition-colors disabled:opacity-50 ${cls}`}
                      >
                        <span className="text-xs font-semibold inline-flex items-center gap-1">
                          <kbd className="hidden sm:inline font-mono text-[10px] opacity-75">
                            {keyHint}
                          </kbd>
                          <span>{rating}</span>
                        </span>
                        <span className="font-mono text-[11px] opacity-85 tabular-nums">
                          {current.previewIntervals?.[rating] || ''}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 text-xs text-on-surface-variant">
                    <span>Recall the translation before revealing to rate your memory.</span>
                    {activeQueue.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setRevealed(false);
                          setIdx((prev) => (prev + 1) % activeQueue.length);
                        }}
                        className="font-semibold text-primary hover:underline shrink-0"
                      >
                        Skip card
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : (
              /* Interactive Audio Pronunciation Quiz Mode */
              <div className="flex flex-col gap-3.5">
                <div className="rounded-xl bg-surface border border-outline-variant p-5 flex flex-col gap-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-on-surface-variant">
                    <span className="font-medium text-primary">
                      Pronunciation Quiz &middot; {current.source}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowQuizHint((prev) => !prev)}
                      className="font-semibold text-on-surface-variant hover:text-primary transition-colors whitespace-nowrap"
                    >
                      {showQuizHint ? 'Hide Meaning' : 'Show Meaning'}
                    </button>
                  </div>

                  <p className="font-display text-xl font-semibold text-on-surface text-pretty">
                    {current.phrase}
                  </p>

                  {showQuizHint && (
                    <div className="pt-2 border-t border-outline-variant flex flex-col gap-0.5">
                      <p className="text-xs font-semibold text-primary">
                        {current.translation || 'Polished expression'}
                      </p>
                      {current.note && (
                        <p className="text-[11px] text-on-surface-variant">{current.note}</p>
                      )}
                    </div>
                  )}

                  {/* Reference Audio + Voice Recording Controls */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        speakPhrase(current.phrase, {
                          rate: preferences.playbackSpeed,
                          pitch: preferences.voicePitch,
                          accent: preferences.accent,
                        })
                      }
                      aria-label="Hear phrase (Shortcut: R)"
                      className="min-h-[40px] px-3.5 rounded-xl bg-surface-elevated border border-outline-variant text-xs font-semibold text-on-surface hover:border-primary/45 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Icon name="volume_up" className="w-4 h-4 text-primary" />
                      <span>Hear Phrase</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        speakPhrase(current.phrase, {
                          rate: 0.72,
                          pitch: preferences.voicePitch,
                          accent: preferences.accent,
                        })
                      }
                      aria-label="Hear phrase slowly"
                      className="min-h-[40px] px-3 rounded-xl bg-surface-elevated border border-outline-variant font-mono text-xs font-semibold text-on-surface-variant hover:text-on-surface inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Icon name="slow_motion_video" className="w-4 h-4" />
                      <span>0.7x</span>
                    </button>

                    <button
                      type="button"
                      disabled={quizVoiceStatus === 'evaluating'}
                      onClick={handleTogglePronunciationRecording}
                      aria-label={
                        quizVoiceStatus === 'recording'
                          ? 'Stop recording and score pronunciation'
                          : 'Record voice for pronunciation check'
                      }
                      className={`flex-1 min-h-[42px] px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap disabled:opacity-55 ${
                        quizVoiceStatus === 'recording'
                          ? 'bg-error text-on-error'
                          : 'bg-primary text-on-primary hover:bg-primary-hover'
                      }`}
                    >
                      <Icon
                        name={
                          quizVoiceStatus === 'recording'
                            ? 'stop'
                            : quizVoiceStatus === 'evaluating'
                            ? 'hourglass_top'
                            : 'mic'
                        }
                        className="w-4 h-4"
                      />
                      <span>
                        {quizVoiceStatus === 'recording'
                          ? 'Stop & Score'
                          : quizVoiceStatus === 'evaluating'
                          ? 'Scoring Speech...'
                          : quizResult
                          ? 'Record Again'
                          : 'Record Voice'}
                      </span>
                    </button>
                  </div>

                  {quizVoiceStatus === 'recording' && (
                    <p role="status" className="text-xs font-medium text-primary flex items-center gap-1.5">
                      <Icon name="graphic_eq" className="w-4 h-4" />
                      <span>Listening... Speak &ldquo;{current.phrase}&rdquo; then tap Stop &amp; Score.</span>
                    </p>
                  )}

                  {quizError && (
                    <p role="alert" className="text-xs text-error">
                      {quizError}
                    </p>
                  )}

                  {!showFallbackInput && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-on-surface-variant">
                      <span>Listen first, then record your voice to test speech match accuracy.</span>
                      <button
                        type="button"
                        onClick={() => setShowFallbackInput(true)}
                        className="font-semibold text-primary hover:underline shrink-0"
                      >
                        Type fallback
                      </button>
                    </div>
                  )}

                  {showFallbackInput && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!fallbackSpokenText.trim()) return;
                        setQuizVoiceStatus('evaluating');
                        void evaluateTranscript(fallbackSpokenText).finally(() =>
                          setQuizVoiceStatus('idle')
                        );
                      }}
                      className="flex flex-col sm:flex-row gap-2 pt-1"
                    >
                      <input
                        type="text"
                        value={fallbackSpokenText}
                        onChange={(e) => setFallbackSpokenText(e.target.value)}
                        placeholder={`Type what you spoke in ${targetLanguage}...`}
                        aria-label="Typed pronunciation fallback"
                        className="flex-1 h-10 rounded-xl border border-outline-variant bg-surface-container-low px-3 text-xs text-on-surface focus:bg-surface-elevated focus:border-primary focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!fallbackSpokenText.trim() || quizVoiceStatus === 'evaluating'}
                        className="min-h-[40px] px-3.5 rounded-xl bg-surface-elevated border border-outline-variant text-xs font-semibold text-on-surface hover:border-primary/45 disabled:opacity-45 whitespace-nowrap"
                      >
                        Check Match
                      </button>
                    </form>
                  )}
                </div>

                {/* Pronunciation Match Breakdown */}
                {quizResult && (
                  <div
                    role="region"
                    aria-label="Speech matching accuracy result"
                    className="rounded-xl bg-surface-container-low border border-outline-variant p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Icon
                          name={quizResult.accuracyPct >= 72 ? 'check_circle' : 'spellcheck'}
                          className={`w-5 h-5 ${
                            quizResult.accuracyPct >= 72 ? 'text-primary' : 'text-warning'
                          }`}
                        />
                        <div className="flex flex-col">
                          <span className="text-xs font-semibold text-on-surface">
                            {quizResult.verdict}
                          </span>
                          <span className="text-[11px] text-on-surface-variant tabular-nums">
                            Word match: {quizResult.wordMatchPct}% &middot; Suggested SM-2:{' '}
                            {quizResult.suggestedRating}
                          </span>
                        </div>
                      </div>
                      <span className="font-display text-2xl font-bold text-primary tabular-nums">
                        {quizResult.accuracyPct}%
                      </span>
                    </div>

                    <div className="text-xs text-on-surface-variant">
                      <span className="font-semibold text-on-surface">Heard:</span>{' '}
                      <span className="italic">
                        {quizResult.transcript ? `"${quizResult.transcript}"` : 'No clear speech detected'}
                      </span>
                    </div>

                    {quizResult.wordResults.length > 0 && (
                      <div className="flex flex-wrap gap-1.5" aria-label="Word-by-word pronunciation match">
                        {quizResult.wordResults.map((w, wordIdx) => (
                          <span
                            key={`${w.word}-${wordIdx}`}
                            className={`px-2 py-1 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 ${
                              w.status === 'matched'
                                ? 'bg-primary-container border-primary/25 text-on-primary-container'
                                : w.status === 'close'
                                ? 'bg-warning-container border-warning/30 text-on-warning-container'
                                : 'bg-error-container border-error/25 text-on-error-container'
                            }`}
                          >
                            <span className="font-mono" aria-hidden="true">
                              {w.status === 'matched' ? '✓' : w.status === 'close' ? '~' : '×'}
                            </span>
                            <span>{w.word}</span>
                            <span className="sr-only">
                              ({w.status === 'matched' ? 'matched' : w.status === 'close' ? 'close' : 'missed'})
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    <p className="text-xs text-on-surface-variant leading-relaxed">
                      {quizResult.feedback}
                    </p>

                    {ratingError && <p className="text-xs text-error">{ratingError}</p>}

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                      {(['Again', 'Hard', 'Good', 'Easy'] as const).map((rating) => {
                        const isSuggested = quizResult.suggestedRating === rating;
                        return (
                          <button
                            key={rating}
                            type="button"
                            disabled={submitting}
                            onClick={() => handleRate(rating)}
                            className={`min-h-[52px] px-2 py-1.5 rounded-xl border flex flex-col items-center justify-center gap-0.5 transition-colors disabled:opacity-50 ${
                              isSuggested
                                ? 'bg-primary text-on-primary border-primary hover:bg-primary-hover'
                                : 'bg-surface-elevated border-outline-variant text-on-surface hover:bg-surface-container'
                            }`}
                          >
                            <span className="text-xs font-semibold">
                              {rating}
                              {isSuggested ? ' · Rec' : ''}
                            </span>
                            <span className="font-mono text-[10px] opacity-85 tabular-nums">
                              {current.previewIntervals?.[rating] || ''}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeQueue.length > 1 && (
                  <div className="flex items-center justify-end text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        resetPronunciationAttempt();
                        setShowQuizHint(false);
                        setIdx((prev) => (prev + 1) % activeQueue.length);
                      }}
                      className="font-semibold text-primary hover:underline"
                    >
                      Next phrase
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-outline-variant text-[11px] text-on-surface-variant">
              <span className="font-mono hidden sm:inline">
                {reviewMode === 'flashcard'
                  ? 'Space reveal · 1–4 rate · R audio · Esc close'
                  : 'R hear phrase · 1–4 apply rating · Esc close'}
              </span>
              <span className="sm:hidden">
                {reviewMode === 'flashcard' ? 'Tap audio or reveal to rate' : 'Listen, record & rate'}
              </span>
              {onOpenDeckManager && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDeckManager();
                  }}
                  className="font-semibold text-primary hover:underline shrink-0"
                >
                  Manage Deck
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </ModalBackdrop>
  );
}

export function CalibrationModal({
  user,
  preferences,
  onApplyCalibration,
  onClose,
}: {
  user: UserProfile;
  preferences: AppPreferences;
  onApplyCalibration: (updates: {
    targetLanguage: TargetLanguage;
    learningGoal: LearningGoal;
    cefrLevel: CEFRLevel;
  }) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [language, setLanguage] = useState<TargetLanguage>(user.targetLanguage);
  const [goal, setGoal] = useState<LearningGoal>(user.learningGoal);
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [spokenResponse, setSpokenResponse] = useState('');
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [voiceError, setVoiceError] = useState('');
  const voiceHandleRef = useRef<VoiceCaptureHandle | null>(null);

  useEffect(() => {
    if (step !== 2) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step]);

  useEffect(() => {
    return () => {
      voiceHandleRef.current?.stop();
    };
  }, []);

  const challengePrompt =
    language === 'Spanish'
      ? 'Busco un hotel cerca del centro que tenga desayuno incluido.'
      : 'Could you recommend a quiet workspace near the station?';

  const mappedLevel: CEFRLevel =
    spokenResponse.trim().length > 24 ? 'B2' : spokenResponse.trim().length > 6 ? 'B1' : 'A2';

  const handleVoiceMic = () => {
    setVoiceError('');
    if (voiceStatus === 'recording') {
      voiceHandleRef.current?.stop();
      return;
    }

    if (!isVoiceCaptureSupported()) {
      setVoiceError('Microphone capture is unavailable here—type or insert a sample reply below.');
      return;
    }

    voiceHandleRef.current = startVoiceCapture({
      targetLanguage: language,
      accent: language === 'Spanish' ? 'Latin American Spanish' : 'North American English',
      onStatus: (st) => setVoiceStatus(st),
      onResult: (text) => setSpokenResponse(text),
      onError: (err) => setVoiceError(err),
      onEnd: () => setVoiceStatus('idle'),
    });
  };

  return (
    <ModalBackdrop title="60-Second Calibration & Placement" onClose={onClose}>
      {step === 1 && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-xs font-semibold text-primary">Step 1 of 3 &middot; Adaptive Setup</span>
            <p className="text-sm text-on-surface-variant">
              Choose your target language and primary real-world goal.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-on-surface-variant">Target Language</span>
            <div className="grid grid-cols-2 gap-2.5">
              {(['Spanish', 'English'] as TargetLanguage[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLanguage(lang)}
                  className={`min-h-[44px] rounded-xl border text-sm font-semibold transition-colors ${
                    language === lang
                      ? 'bg-primary-container border-primary text-on-primary-container'
                      : 'bg-surface border-outline-variant text-on-surface hover:bg-surface-container'
                  }`}
                >
                  {lang} ({lang === 'Spanish' ? 'Mateo' : 'Clara'})
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-on-surface-variant">Primary Goal</span>
            <div className="grid grid-cols-3 gap-2">
              {(['Travel', 'Career', 'Daily Life'] as LearningGoal[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGoal(g)}
                  className={`min-h-[44px] rounded-xl border text-xs font-semibold transition-colors ${
                    goal === g
                      ? 'bg-primary-container border-primary text-on-primary-container'
                      : 'bg-surface border-outline-variant text-on-surface hover:bg-surface-container'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setStep(2)}
            className="w-full min-h-[44px] rounded-xl bg-primary text-on-primary text-sm font-semibold hover:bg-primary-hover transition-colors"
          >
            Start 60s Micro-Challenge
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-semibold text-primary">
              Step 2 of 3 &middot; Speaking &amp; Listening
            </span>
            <span className="font-mono text-xs font-medium text-on-surface-variant tabular-nums">
              {secondsLeft}s remaining
            </span>
          </div>

          <div className="rounded-xl bg-surface border border-outline-variant p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-on-surface-variant">
                Listen and respond naturally in {language}:
              </span>
              <button
                type="button"
                onClick={() =>
                  speakPhrase(challengePrompt, {
                    rate: preferences.playbackSpeed,
                    accent:
                      language === 'Spanish'
                        ? 'Latin American Spanish'
                        : 'North American English',
                  })
                }
                className="min-h-[36px] px-3 rounded-lg bg-primary-container text-on-primary-container text-xs font-semibold inline-flex items-center gap-1 hover:bg-secondary-container transition-colors"
              >
                <Icon name="volume_up" className="w-4 h-4" />
                <span>Listen</span>
              </button>
            </div>
            <p className="font-display text-base font-semibold text-on-surface">{challengePrompt}</p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleVoiceMic}
              disabled={voiceStatus === 'transcribing'}
              className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                voiceStatus === 'recording'
                  ? 'bg-error text-on-error'
                  : 'bg-primary-container text-on-primary-container hover:bg-secondary-container'
              }`}
            >
              <Icon name={voiceStatus === 'recording' ? 'stop_circle' : 'mic'} className="w-4 h-4" />
              <span>
                {voiceStatus === 'recording'
                  ? 'Tap to Finish'
                  : voiceStatus === 'transcribing'
                  ? 'Transcribing...'
                  : 'Speak Reply'}
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                setSpokenResponse(
                  language === 'Spanish'
                    ? 'Prefiero un hotel tranquilo que tenga vista al parque.'
                    : 'I would appreciate a quiet table near the window.'
                )
              }
              className="min-h-[44px] px-3.5 rounded-xl bg-surface border border-outline-variant text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
            >
              Insert Sample Reply
            </button>
          </div>

          {voiceError && <p className="text-xs text-warning">{voiceError}</p>}

          <textarea
            rows={2}
            aria-label="Your calibration response"
            value={spokenResponse}
            onChange={(e) => setSpokenResponse(e.target.value)}
            placeholder={`Speak or type your ${language} response...`}
            className="w-full rounded-xl border border-outline-variant bg-surface p-3 text-sm text-on-surface focus:border-primary focus:outline-none"
          />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="min-h-[44px] px-5 rounded-xl bg-surface border border-outline-variant text-on-surface text-sm font-semibold hover:bg-surface-container transition-colors"
            >
              Back
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="flex-1 min-h-[44px] rounded-xl bg-primary text-on-primary text-sm font-semibold hover:bg-primary-hover transition-colors"
            >
              See CEFR Placement
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="flex flex-col gap-4 text-center items-center">
          <div className="w-12 h-12 rounded-xl bg-primary-container text-on-primary-container flex items-center justify-center">
            <Icon name="workspace_premium" className="w-6 h-6" />
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-mono text-xs font-semibold text-primary">CEFR Placement Complete</span>
            <h3 className="font-display text-2xl font-bold text-on-surface">
              {language} &middot; CEFR {mappedLevel}
            </h3>
            <p className="text-sm text-on-surface-variant text-pretty">
              Calibrated for {goal} fluency with AI Tutor {language === 'Spanish' ? 'Mateo' : 'Clara'}.
            </p>
          </div>

          <div className="w-full pt-2">
            <button
              type="button"
              onClick={() => {
                onApplyCalibration({
                  targetLanguage: language,
                  learningGoal: goal,
                  cefrLevel: mappedLevel,
                });
                onClose();
              }}
              className="w-full min-h-[44px] rounded-xl bg-primary text-on-primary text-sm font-semibold hover:bg-primary-hover transition-colors"
            >
              Apply &amp; Continue
            </button>
          </div>
        </div>
      )}
    </ModalBackdrop>
  );
}

export function CertificateModal({
  user,
  onClose,
}: {
  user: UserProfile;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard?.writeText(
        `LinguaFlow Verified Certificate · ${user.name} · ${user.targetLanguage} CEFR ${user.cefrLevel} (${user.unitsCompleted}/${user.totalUnits} units)`
      );
    } catch {
      // Ignore clipboard error
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <ModalBackdrop title="CEFR Milestone Certificate" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="rounded-xl bg-surface border-2 border-primary p-5 flex flex-col gap-2.5 text-center items-center">
          <span className="font-mono text-xs font-semibold text-primary">LinguaFlow Progress Summary</span>
          <h3 className="font-display text-2xl font-bold text-on-surface">{user.name}</h3>
          <p className="text-sm text-on-surface-variant">
            {user.targetLanguage} &middot; CEFR {user.cefrLevel} &middot;{' '}
            {user.accuracy !== null ? `${user.accuracy}% Accuracy` : 'No drills evaluated yet'}
          </p>
          <p className="font-mono text-xs text-on-surface-variant tabular-nums">
            {user.unitsCompleted} of {user.totalUnits} units &middot; {user.wordsLearned} words mastered
          </p>
        </div>

        <button
          type="button"
          onClick={handleCopyLink}
          className="w-full min-h-[44px] rounded-xl bg-primary text-on-primary text-sm font-semibold hover:bg-primary-hover transition-colors"
        >
          {copied ? 'Certificate Summary Copied' : 'Share CEFR Certificate'}
        </button>
      </div>
    </ModalBackdrop>
  );
}
