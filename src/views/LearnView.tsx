import { useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { TutorPortrait } from '../components/Illustrations';
import { ScaleProgressBar, SegmentedControl, StatusBanner } from '../components/ui';
import {
  AppPreferences,
  CEFRLevel,
  LearningAnalyticsDTO,
  LessonItem,
  ReviewDeckItem,
  UserProfile,
} from '../types';

interface LearnViewProps {
  user: UserProfile;
  preferences: AppPreferences;
  lessons: LessonItem[];
  reviewDeck: ReviewDeckItem[];
  analytics: LearningAnalyticsDTO;
  isOffline: boolean;
  cachedLessonIds: string[];
  pendingOfflineCount: number;
  unreadNotifications: number;
  onStartChat: (missionTopic?: string) => void;
  onSelectLesson: (lessonId: string) => void;
  onBrowseUnits: () => void;
  onOpenMistakeReview: () => void;
  onOpenCalibration: () => void;
  onOpenStreak: () => void;
  onOpenNotifications: () => void;
}

function formatSpeedLabel(speed: number): string {
  if (speed < 0.9) return `Slow (${speed.toFixed(1)}x)`;
  if (speed > 1.1) return `Fast (${speed.toFixed(1)}x)`;
  return 'Normal (1.0x)';
}

export function LearnView({
  user,
  lessons,
  preferences,
  reviewDeck,
  analytics,
  isOffline,
  cachedLessonIds,
  pendingOfflineCount,
  onStartChat,
  onSelectLesson,
  onBrowseUnits,
  onOpenMistakeReview,
  onOpenCalibration,
}: LearnViewProps) {
  const [cefrFilter, setCefrFilter] = useState<'ALL' | CEFRLevel>('ALL');
  const [unitSearch, setUnitSearch] = useState('');

  const tutorKey = user.targetLanguage === 'English' ? 'clara' : 'mateo';
  const tutorName = tutorKey === 'clara' ? 'Clara' : 'Mateo';
  const dueReviewCount =
    analytics.dueReviewCount ??
    reviewDeck.filter(
      (item) =>
        item.dueState === 'overdue' ||
        item.dueState === 'due' ||
        (!item.dueState && !item.mastered)
    ).length;
  const overdueReviewCount = analytics.overdueReviewCount ?? 0;

  const langLessons = useMemo(
    () => lessons.filter((l) => l.language === user.targetLanguage),
    [lessons, user.targetLanguage]
  );

  const filteredLessons = useMemo(() => {
    const query = unitSearch.trim().toLowerCase();
    return langLessons.filter((l) => {
      if (cefrFilter !== 'ALL' && l.cefrLevel !== cefrFilter) return false;
      if (!query) return true;
      return (
        l.title.toLowerCase().includes(query) ||
        l.subtitle.toLowerCase().includes(query) ||
        l.category.toLowerCase().includes(query)
      );
    });
  }, [langLessons, cefrFilter, unitSearch]);

  const primaryLesson =
    langLessons.find((l) => l.cefrLevel === user.cefrLevel && l.progress < 100) ||
    langLessons.find((l) => l.progress < 100) ||
    langLessons[0] ||
    lessons[0];

  const todayGoalPct = Math.min(
    100,
    Math.round((user.todayStudyMinutes / Math.max(1, user.dailyStudyGoalMinutes)) * 100)
  );
  const masteredRatioPct =
    analytics.vocabulary.discovered > 0
      ? Math.min(
          100,
          Math.round((analytics.vocabulary.mastered / analytics.vocabulary.discovered) * 100)
        )
      : 0;
  const todayPoint = analytics.last7Days[analytics.last7Days.length - 1];

  return (
    <div className="flex flex-col flex-1 px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:pb-14 gap-8 lf-view-enter">
      {/* Studio Greeting Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium text-on-surface-variant tabular-nums">
            {user.targetLanguage} &middot; CEFR {user.cefrLevel} &middot; {user.unitsCompleted} of{' '}
            {user.totalUnits} units completed
          </p>
          <h1 className="font-display text-2xl sm:text-[30px] leading-tight font-bold text-on-surface">
            Welcome back, {user.name}
          </h1>
          <p className="text-sm text-on-surface-variant">
            {dueReviewCount > 0
              ? `${dueReviewCount} spaced-repetition card${dueReviewCount === 1 ? '' : 's'} ready for review today.`
              : `Continue your ${user.learningGoal.toLowerCase()} track with ${tutorName}.`}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenCalibration}
          className="self-start sm:self-auto min-h-[42px] px-4 rounded-xl bg-surface-elevated border border-outline-variant text-on-surface hover:border-primary/45 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shadow-sheet"
        >
          <Icon name="tune" className="w-4 h-4 text-primary" />
          <span>60s Placement</span>
        </button>
      </div>

      {/* Offline Readiness Notice */}
      {isOffline && (
        <StatusBanner
          tone="warning"
          message={`You are offline · ${cachedLessonIds.length} lesson bundle${
            cachedLessonIds.length === 1 ? '' : 's'
          } available locally${pendingOfflineCount > 0 ? ` · ${pendingOfflineCount} queued to sync` : ''}`}
          actionLabel="Open Units"
          onAction={onBrowseUnits}
        />
      )}

      {/* Primary Two-Column Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Focal Active Studio Sheet */}
        <article className="lg:col-span-7 rounded-2xl bg-surface-elevated border border-outline-variant p-6 sm:p-7 shadow-sheet flex flex-col justify-between gap-6">
          <div className="flex flex-col gap-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <TutorPortrait tutor={tutorKey} size="md" />
                <div className="min-w-0 flex flex-col gap-0.5">
                  <span className="font-mono text-xs font-medium text-primary">
                    Active Coaching Studio
                  </span>
                  <h2 className="font-display text-xl sm:text-2xl leading-tight font-bold text-on-surface truncate">
                    Conversation with {tutorName}
                  </h2>
                </div>
              </div>
              <span className="hidden sm:inline font-mono text-xs font-medium text-on-surface-variant shrink-0 tabular-nums">
                {user.cefrLevel} &middot; {user.learningGoal}
              </span>
            </div>

            <p className="text-sm sm:text-base text-on-surface-variant leading-relaxed max-w-[56ch]">
              {user.targetLanguage === 'English'
                ? 'Practice workplace phrasal verbs, introductions, and hospitality dialogues at your CEFR pace without freezing.'
                : 'Practice beginner foundations, travel scenarios, and subjunctive moods in natural Spanish without speaking freeze.'}
            </p>

            {/* Hairline Spec Row */}
            <div className="py-3.5 border-y border-outline-variant grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="flex items-center justify-between sm:justify-start sm:gap-2">
                <span className="text-on-surface-variant">Voice Speed</span>
                <span className="font-mono font-semibold text-on-surface tabular-nums">
                  {formatSpeedLabel(preferences.playbackSpeed)}
                </span>
              </div>
              <div className="flex items-center justify-between sm:justify-start sm:gap-2">
                <span className="text-on-surface-variant">Accent</span>
                <span className="font-semibold text-on-surface truncate">
                  {preferences.accent}
                </span>
              </div>
              <div className="flex items-center justify-between sm:justify-start sm:gap-2">
                <span className="text-on-surface-variant">Topic</span>
                <span className="font-semibold text-primary truncate">
                  {user.activeTopic}
                </span>
              </div>
            </div>
          </div>

          <footer className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => onStartChat()}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[46px] px-6 rounded-xl bg-primary text-on-primary text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
            >
              <Icon name="chat_bubble" className="w-4 h-4" />
              <span>Continue Session</span>
            </button>

            {primaryLesson && (
              <button
                type="button"
                onClick={() => onSelectLesson(primaryLesson.id)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[46px] px-5 rounded-xl bg-surface-container-low border border-outline-variant text-on-surface text-xs sm:text-sm font-semibold hover:bg-surface-container transition-colors whitespace-nowrap"
              >
                <Icon name="play_arrow" filled className="w-4 h-4 text-primary" />
                <span className="truncate max-w-[200px]">
                  Unit {primaryLesson.unitNumber}: {primaryLesson.title}
                </span>
              </button>
            )}
          </footer>
        </article>

        {/* Right Column: Consistency Meters + Today's Plan */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          {/* Consistency & Vocab Sand Ledger */}
          <div className="rounded-2xl bg-surface-container-low border border-outline-variant p-5 grid grid-cols-2 gap-4">
            <div className="flex flex-col justify-between gap-2.5 pr-2 border-r border-outline-variant">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-medium text-on-surface-variant">Daily Study Goal</span>
                <span className="font-display text-2xl font-bold text-on-surface tabular-nums">
                  {user.todayStudyMinutes}
                  <span className="text-sm font-medium text-on-surface-variant">
                    /{user.dailyStudyGoalMinutes}m
                  </span>
                </span>
                <span className="font-mono text-[11px] font-medium text-primary tabular-nums">
                  Streak: {user.streakDays}d (Best {user.longestStreakDays}d)
                </span>
              </div>
              <ScaleProgressBar
                pct={todayGoalPct}
                ariaLabel="Today's study goal progress"
                barClassName="bg-primary"
              />
            </div>

            <div className="flex flex-col justify-between gap-2.5 pl-1">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-medium text-on-surface-variant">Words Mastered</span>
                <span className="font-display text-2xl font-bold text-on-surface tabular-nums">
                  {analytics.vocabulary.mastered}
                </span>
                <span className="font-mono text-[11px] font-medium text-primary-soft tabular-nums">
                  {analytics.vocabulary.discovered} discovered &middot; {analytics.vocabulary.practiced} practiced
                </span>
              </div>
              <ScaleProgressBar
                pct={masteredRatioPct}
                ariaLabel="Vocabulary mastery ratio"
                barClassName="bg-primary-soft"
              />
            </div>
          </div>

          {/* Today's Plan Checklist */}
          <div className="rounded-2xl bg-surface-elevated border border-outline-variant shadow-sheet overflow-hidden flex-1 flex flex-col">
            <div className="px-5 py-3.5 border-b border-outline-variant flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h2 className="font-display text-sm font-semibold text-on-surface">
                  Today&apos;s Plan
                </h2>
                <span className="font-mono text-xs text-on-surface-variant tabular-nums">3 steps</span>
              </div>
              <button
                type="button"
                onClick={onBrowseUnits}
                className="text-xs font-semibold text-primary hover:underline underline-offset-4 min-h-[32px] px-1"
              >
                All units
              </button>
            </div>

            <div className="divide-y divide-outline-variant flex-1">
              {primaryLesson && (
                <button
                  type="button"
                  onClick={() => onSelectLesson(primaryLesson.id)}
                  className="w-full px-5 py-3.5 flex items-center gap-3.5 text-left hover:bg-surface-container-low transition-colors"
                >
                  <div className="w-9 h-9 rounded-xl bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                    <Icon name="play_arrow" filled className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-on-surface truncate">
                        {primaryLesson.title}
                      </span>
                      <span className="font-mono text-xs font-semibold text-primary tabular-nums shrink-0">
                        {primaryLesson.progress}%
                      </span>
                    </div>
                    <p className="text-xs text-on-surface-variant truncate tabular-nums">
                      {primaryLesson.cefrLevel} &middot; {primaryLesson.exercises.length} drills &middot;{' '}
                      {primaryLesson.durationMinutes} min
                    </p>
                  </div>
                </button>
              )}

              <button
                type="button"
                onClick={() => onStartChat(user.activeTopic)}
                className="w-full px-5 py-3.5 flex items-center gap-3.5 text-left hover:bg-surface-container-low transition-colors"
              >
                <div className="w-9 h-9 rounded-xl bg-secondary-container text-on-secondary-container flex items-center justify-center shrink-0">
                  <Icon name="forum" className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-on-surface truncate">
                      AI Roleplay with {tutorName}
                    </span>
                    <span className="font-mono text-xs font-semibold text-primary tabular-nums shrink-0">
                      {todayPoint?.qualified ? 'Active' : user.cefrLevel}
                    </span>
                  </div>
                  <p className="text-xs text-on-surface-variant truncate">
                    {dueReviewCount > 0
                      ? `Reinforcing ${Math.min(5, dueReviewCount)} due phrase${dueReviewCount === 1 ? '' : 's'} live`
                      : user.activeTopic}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={onOpenMistakeReview}
                className="w-full px-5 py-3.5 flex items-center gap-3.5 text-left hover:bg-surface-container-low transition-colors"
              >
                <div className="w-9 h-9 rounded-xl bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                  <Icon name="bolt" filled className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-on-surface truncate">
                      Spaced-Repetition Recall
                    </span>
                    <span className="font-mono text-xs font-semibold text-primary tabular-nums shrink-0">
                      {dueReviewCount} due{overdueReviewCount > 0 ? ` · ${overdueReviewCount}!` : ''}
                    </span>
                  </div>
                  <p className="text-xs text-on-surface-variant truncate">
                    SM-2 deck &middot; Keys Space / 1–4
                  </p>
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Notion-structured Curriculum Directory */}
      <section className="flex flex-col gap-4" aria-label={`${user.targetLanguage} Curriculum`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5">
            <h2 className="font-display text-xl font-bold text-on-surface">
              {user.targetLanguage} Curriculum
            </h2>
            <span className="font-mono text-xs font-medium text-on-surface-variant tabular-nums">
              {filteredLessons.length} of {langLessons.length} units
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="overflow-x-auto no-scrollbar">
              <SegmentedControl
                size="sm"
                ariaLabel="Filter units by CEFR level"
                value={cefrFilter}
                onChange={setCefrFilter}
                options={[
                  { value: 'ALL', label: 'All' },
                  { value: 'A1', label: 'A1' },
                  { value: 'A2', label: 'A2' },
                  { value: 'B1', label: 'B1' },
                  { value: 'B2', label: 'B2' },
                ]}
              />
            </div>

            <div className="relative flex-1 sm:flex-none sm:w-52 min-w-[160px]">
              <Icon
                name="search"
                className="w-4 h-4 text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="search"
                value={unitSearch}
                onChange={(e) => setUnitSearch(e.target.value)}
                placeholder="Search units..."
                aria-label="Filter curriculum units"
                className="w-full h-10 rounded-xl border border-outline-variant bg-surface-elevated pl-9 pr-3 text-xs sm:text-sm text-on-surface placeholder:text-on-surface-variant/85 focus:border-primary focus:outline-none"
              />
            </div>
          </div>
        </div>

        {filteredLessons.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-outline-variant bg-surface-elevated p-8 text-center flex flex-col items-center gap-3">
            <p className="text-sm text-on-surface-variant">
              No {user.targetLanguage} units match your current filter.
            </p>
            {(cefrFilter !== 'ALL' || unitSearch.trim() !== '') && (
              <button
                type="button"
                onClick={() => {
                  setCefrFilter('ALL');
                  setUnitSearch('');
                }}
                className="min-h-[38px] px-4 rounded-xl bg-surface-container-low border border-outline-variant text-xs font-semibold text-on-surface hover:bg-surface-container transition-colors"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredLessons.map((item) => {
              const isCached = cachedLessonIds.includes(item.id);
              const isComplete = item.progress === 100;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectLesson(item.id)}
                  className="group rounded-2xl bg-surface-elevated border border-outline-variant hover:border-primary/55 p-4 sm:p-5 flex items-start gap-4 text-left transition-colors shadow-sheet"
                >
                  <div className="w-12 sm:w-14 pr-3.5 border-r border-outline-variant flex flex-col items-start justify-between self-stretch shrink-0">
                    <span className="font-display text-xl sm:text-2xl font-bold text-on-surface-variant group-hover:text-primary transition-colors tabular-nums leading-none">
                      {String(item.unitNumber).padStart(2, '0')}
                    </span>
                    <Icon
                      name={item.iconName}
                      className="w-4 h-4 text-on-surface-variant group-hover:text-primary transition-colors mt-2"
                    />
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs font-semibold text-primary tabular-nums shrink-0">
                          {item.cefrLevel}
                        </span>
                        <span className="text-outline-variant" aria-hidden="true">&middot;</span>
                        <span className="text-xs text-on-surface-variant truncate">
                          {item.category}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isCached && (
                          <span title="Available offline" aria-label="Available offline" className="text-primary inline-flex">
                            <Icon name="cloud_done" className="w-4 h-4" />
                          </span>
                        )}
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            isComplete ? 'text-primary' : 'text-on-surface-variant'
                          }`}
                        >
                          {item.progress}%
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <h3 className="font-display text-base font-semibold text-on-surface group-hover:text-primary transition-colors truncate">
                        {item.title}
                      </h3>
                      <p className="text-xs text-on-surface-variant line-clamp-1">
                        {item.subtitle}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <div className="flex-1">
                        <ScaleProgressBar
                          pct={item.progress}
                          heightClassName="h-1"
                          barClassName={isComplete ? 'bg-primary' : 'bg-primary-soft'}
                        />
                      </div>
                      <span className="font-mono text-[11px] text-on-surface-variant tabular-nums whitespace-nowrap shrink-0">
                        {item.exercises.length} drills &middot; {item.newWordsCount} words &middot;{' '}
                        {item.durationMinutes}m
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
