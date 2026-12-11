import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Icon } from '../components/Icon';
import { ReviewDeckManager } from '../components/ReviewDeckManager';
import { ScaleProgressBar, SegmentedControl } from '../components/ui';
import {
  DailyActivityPoint,
  LearningAnalyticsDTO,
  ReviewDeckItem,
  ReviewHistoryEntry,
  ReviewProgressDTO,
  ReviewRating,
  ReviewUpcomingDTO,
  UserProfile,
} from '../types';
import { apiFetch } from '../utils/api';
import { buildStudyAnalyticsCsv } from '../utils/csvExport';

interface StatsViewProps {
  user: UserProfile;
  reviewDeck: ReviewDeckItem[];
  analytics: LearningAnalyticsDTO;
  isOnline: boolean;
  statsRefreshTick: number;
  onReviewUnits: () => void;
  onOpenMistakeReview: () => void;
  onOpenPronunciationQuiz?: () => void;
  onOpenCertificate: () => void;
  onOpenStreak: () => void;
  onOpenNotifications: () => void;
  onResetReviewCard: (cardId: string) => Promise<void>;
  onRemoveReviewCard: (cardId: string) => Promise<void>;
}

interface ReviewHistoryApiResponse {
  entries?: ReviewHistoryEntry[];
  totalReviews?: number;
  correctReviews?: number;
  reviewAccuracyPct?: number | null;
}

function getDayTotalEvents(d: DailyActivityPoint): number {
  return d.wordsDiscovered + d.wordsPracticed + d.wordsMastered;
}

interface MasteryChartPoint {
  dateKey: string;
  label: string;
  dateLabel: string;
  totalMastered: number;
  dailyMastered: number;
  dailyPracticed: number;
}

function MasteryChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: MasteryChartPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-xl border border-outline-variant bg-surface-elevated px-3.5 py-2.5 text-xs shadow-sheet">
      <p className="font-semibold text-on-surface mb-1">{point.dateLabel}</p>
      <p className="text-primary font-medium tabular-nums">
        Total Mastered: {point.totalMastered}
      </p>
      <p className="text-on-surface-variant tabular-nums">
        Mastered that day: {point.dailyMastered}
      </p>
      <p className="text-primary-soft tabular-nums">
        Practiced that day: {point.dailyPracticed}
      </p>
    </div>
  );
}

function ratingBadgeStyle(rating: ReviewRating): string {
  switch (rating) {
    case 'Again':
      return 'bg-error-container text-on-error-container border border-error/25';
    case 'Hard':
      return 'bg-surface-container text-on-surface border border-outline-variant';
    case 'Easy':
      return 'bg-secondary-container text-on-secondary-container border border-primary/20';
    case 'Good':
    default:
      return 'bg-primary-container text-on-primary-container border border-primary/20';
  }
}

function formatHistoryTimestamp(ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return 'Recent';
  }
}

export function StatsView({
  user,
  reviewDeck,
  analytics,
  isOnline,
  statsRefreshTick,
  onReviewUnits,
  onOpenMistakeReview,
  onOpenPronunciationQuiz,
  onOpenCertificate,
  onResetReviewCard,
  onRemoveReviewCard,
}: StatsViewProps) {
  const [range, setRange] = useState<'7d' | '30d'>('7d');
  const [chartTab, setChartTab] = useState<'mastery' | 'activity'>('mastery');
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [csvNotice, setCsvNotice] = useState('');
  const [isExportingSuccess, setIsExportingSuccess] = useState(false);
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const [upcoming, setUpcoming] = useState<ReviewUpcomingDTO | null>(null);
  const [history, setHistory] = useState<ReviewHistoryEntry[]>([]);
  const [deckProgress, setDeckProgress] = useState<ReviewProgressDTO | null>(null);
  const [loadingReviewApis, setLoadingReviewApis] = useState(false);

  const loadReviewEndpoints = useCallback(async () => {
    if (!isOnline) return;
    setLoadingReviewApis(true);
    try {
      const [upData, histData, progData] = await Promise.all([
        apiFetch<ReviewUpcomingDTO>('/api/review/upcoming'),
        apiFetch<ReviewHistoryApiResponse | ReviewHistoryEntry[]>('/api/review/history?limit=15'),
        apiFetch<ReviewProgressDTO>('/api/review/progress'),
      ]);
      setUpcoming(upData);
      const normalizedHistory = Array.isArray(histData)
        ? histData
        : Array.isArray(histData?.entries)
        ? histData.entries
        : [];
      setHistory(normalizedHistory);
      setDeckProgress(progData);
    } catch {
      // Keep cached/fallback deck view when temporarily unreachable
    } finally {
      setLoadingReviewApis(false);
    }
  }, [isOnline]);

  useEffect(() => {
    void loadReviewEndpoints();
  }, [
    loadReviewEndpoints,
    statsRefreshTick,
    analytics.evaluatedReviewsCount,
    analytics.vocabulary.mastered,
    reviewDeck.length,
  ]);

  const chartData = range === '7d' ? analytics.last7Days : analytics.last30Days;
  const safeIdx =
    chartData.length > 0
      ? selectedIdx === null
        ? chartData.length - 1
        : Math.max(0, Math.min(selectedIdx, chartData.length - 1))
      : 0;
  const activePoint = chartData[safeIdx];

  const tutorName = user.targetLanguage === 'English' ? 'Clara' : 'Mateo';
  const dueReviewCount =
    analytics.dueReviewCount ??
    reviewDeck.filter(
      (item) =>
        item.dueState === 'overdue' ||
        item.dueState === 'due' ||
        (!item.dueState && !item.mastered)
    ).length;
  const overdueReviewCount = analytics.overdueReviewCount ?? 0;
  const masteryPct =
    user.totalUnits > 0 ? Math.min(100, Math.round((user.unitsCompleted / user.totalUnits) * 100)) : 0;

  const maxVocabDay = Math.max(1, ...chartData.map(getDayTotalEvents));
  const hasChartActivity = chartData.some(
    (d) =>
      getDayTotalEvents(d) > 0 ||
      d.studySeconds > 0 ||
      d.lessonsCompleted > 0 ||
      d.exercisesEvaluated > 0
  );

  const hasEvaluatedAccuracy =
    analytics.evaluatedExercisesCount > 0 && analytics.accuracyPct !== null;
  const hasEvaluatedReviews =
    analytics.evaluatedReviewsCount > 0 && analytics.reviewAccuracyPct !== null;

  const masterySeries = useMemo<MasteryChartPoint[]>(() => {
    const windowMasteredTotal = chartData.reduce((sum, d) => sum + d.wordsMastered, 0);
    let fallbackRunning = Math.max(0, analytics.vocabulary.mastered - windowMasteredTotal);
    return chartData.map((d) => {
      fallbackRunning += d.wordsMastered;
      const totalMastered =
        typeof d.cumulativeMastered === 'number' ? d.cumulativeMastered : fallbackRunning;
      return {
        dateKey: d.dateKey,
        label: range === '30d' ? d.dateLabel : d.dayLabel,
        dateLabel: d.dateLabel,
        totalMastered,
        dailyMastered: d.wordsMastered,
        dailyPracticed: d.wordsPracticed,
      };
    });
  }, [chartData, analytics.vocabulary.mastered, range]);

  const masteryByDateKey = useMemo(
    () => new Map(masterySeries.map((pt) => [pt.dateKey, pt])),
    [masterySeries]
  );

  const windowPracticedTotal = useMemo(
    () => chartData.reduce((sum, d) => sum + d.wordsPracticed, 0),
    [chartData]
  );

  const hasMasteryChartData =
    analytics.vocabulary.mastered > 0 ||
    chartData.some((d) => d.wordsMastered > 0 || d.wordsPracticed > 0);

  const forecastMax = Math.max(1, ...(upcoming?.byDate?.map((d) => d.count) || [0]));

  const handleResetAndReload = async (cardId: string) => {
    await onResetReviewCard(cardId);
    await loadReviewEndpoints();
  };

  const handleRemoveAndReload = async (cardId: string) => {
    await onRemoveReviewCard(cardId);
    await loadReviewEndpoints();
  };

  const handleExportCsvReport = () => {
    const activeDeck =
      deckProgress?.items && deckProgress.items.length >= reviewDeck.length
        ? deckProgress.items
        : deckProgress?.items ?? reviewDeck;

    const { csvContent, filename, dailyRowsCount, vocabRowsCount } = buildStudyAnalyticsCsv({
      user,
      analytics,
      reviewDeck: activeDeck,
      range,
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setIsExportingSuccess(true);
    setTimeout(() => setIsExportingSuccess(false), 2500);
    setCsvNotice(
      `Exported ${filename} (${dailyRowsCount} daily rows, ${vocabRowsCount} vocabulary cards).`
    );
  };

  return (
    <div className="flex flex-col flex-1 px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:pb-14 gap-7 lf-view-enter">
      {/* Analytical Header + Timeframe & CSV Export Controls */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <p className="text-xs font-medium text-on-surface-variant">
              {user.targetLanguage} &middot; CEFR {user.cefrLevel} &middot; SM-2 Telemetry
            </p>
            <h1 className="font-display text-2xl sm:text-[30px] leading-tight font-bold text-on-surface">
              Progress &amp; Spaced Repetition
            </h1>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={handleExportCsvReport}
              className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-all duration-300 whitespace-nowrap shrink-0 ${
                isExportingSuccess
                  ? 'bg-primary text-on-primary border-primary shadow-sm scale-105'
                  : 'bg-surface-elevated border-outline-variant text-on-surface hover:border-primary/45'
              }`}
            >
              <Icon
                name={isExportingSuccess ? 'check' : 'download'}
                className={`w-4 h-4 ${
                  isExportingSuccess ? 'text-on-primary animate-bounce' : 'text-primary'
                }`}
              />
              <span>{isExportingSuccess ? 'Downloaded!' : 'Export CSV'}</span>
            </button>

            <SegmentedControl
              size="sm"
              ariaLabel="Time range"
              value={range}
              onChange={(val) => {
                setRange(val);
                setSelectedIdx(null);
              }}
              options={[
                { value: '7d', label: '7D' },
                { value: '30d', label: '30D' },
              ]}
            />
          </div>
        </div>

        {csvNotice && (
          <p role="status" className="text-xs font-medium text-primary">
            {csvNotice}
          </p>
        )}
      </div>

      {/* Decision-First Top Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <article className="lg:col-span-5 rounded-2xl bg-surface-elevated border border-outline-variant p-6 shadow-sheet flex flex-col justify-between gap-5">
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-primary">
                CEFR {user.cefrLevel}
              </span>
              <span className="font-mono text-xs font-semibold text-primary tabular-nums">
                {user.unitsCompleted} / {user.totalUnits} units
              </span>
            </div>

            <div className="flex flex-col gap-1">
              <h2 className="font-display text-xl font-bold text-on-surface">
                {user.level} Mastery
              </h2>
              <p className="text-xs sm:text-sm text-on-surface-variant">
                {hasEvaluatedAccuracy
                  ? `${analytics.accuracyPct}% drill accuracy (${analytics.correctExercisesCount}/${analytics.evaluatedExercisesCount})`
                  : 'Complete lesson drills to measure accuracy'}
                {hasEvaluatedReviews
                  ? ` · ${analytics.reviewAccuracyPct}% review recall`
                  : ''}
              </p>
            </div>

            <ScaleProgressBar
              pct={masteryPct}
              heightClassName="h-2"
              ariaLabel="Curriculum mastery progress"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap pt-1">
            <button
              type="button"
              onClick={onOpenMistakeReview}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-primary text-on-primary text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-primary-hover transition-colors whitespace-nowrap"
            >
              <Icon name="bolt" filled className="w-4 h-4" />
              <span>Study {dueReviewCount} Due</span>
            </button>
            <button
              type="button"
              onClick={onOpenCertificate}
              className="min-h-[44px] px-4 rounded-xl bg-surface-container-low border border-outline-variant text-on-surface text-xs font-semibold hover:border-primary/45 transition-colors whitespace-nowrap"
            >
              CEFR Summary
            </button>
            <button
              type="button"
              onClick={onReviewUnits}
              className="min-h-[44px] px-4 rounded-xl bg-surface-container-low border border-outline-variant text-on-surface text-xs font-semibold hover:border-primary/45 transition-colors whitespace-nowrap"
            >
              Units
            </button>
          </div>
        </article>

        {/* Consolidated Hairline KPI + Vocabulary Pipeline Sheet */}
        <div className="lg:col-span-7 rounded-2xl bg-surface-elevated border border-outline-variant shadow-sheet flex flex-col justify-between overflow-hidden">
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-outline-variant">
            <div className="p-5 flex flex-col justify-between gap-1">
              <span className="text-xs font-medium text-on-surface-variant">Mastered</span>
              <span className="font-display text-2xl font-bold text-on-surface tabular-nums">
                {analytics.vocabulary.mastered}
              </span>
              <span className="font-mono text-[11px] text-primary font-medium tabular-nums">
                {analytics.vocabulary.discovered} discovered
              </span>
            </div>

            <div className="p-5 flex flex-col justify-between gap-1">
              <span className="text-xs font-medium text-on-surface-variant">Due Queue</span>
              <span className="font-display text-2xl font-bold text-primary tabular-nums">
                {dueReviewCount}
              </span>
              <span className="font-mono text-[11px] text-error font-medium tabular-nums">
                {overdueReviewCount} overdue
              </span>
            </div>

            <div className="p-5 flex flex-col justify-between gap-1">
              <span className="text-xs font-medium text-on-surface-variant">Drill Accuracy</span>
              <span className="font-display text-2xl font-bold text-on-surface tabular-nums">
                {hasEvaluatedAccuracy ? `${analytics.accuracyPct}%` : '—'}
              </span>
              <span className="font-mono text-[11px] text-primary-soft font-medium tabular-nums">
                {analytics.evaluatedExercisesCount} drills
              </span>
            </div>

            <div className="p-5 flex flex-col justify-between gap-1">
              <span className="text-xs font-medium text-on-surface-variant">Active Streak</span>
              <span className="font-display text-2xl font-bold text-on-surface tabular-nums">
                {user.streakDays}d
              </span>
              <span className="font-mono text-[11px] text-on-surface-variant font-medium tabular-nums">
                Today {user.todayStudyMinutes}m
              </span>
            </div>
          </div>

          <div className="border-t border-outline-variant bg-surface-container-low px-5 py-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-on-surface-variant">Discovered</span>
              <span className="font-display text-base font-bold text-on-surface tabular-nums">
                {analytics.vocabulary.discovered}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-on-surface-variant">Saved to Deck</span>
              <span className="font-display text-base font-bold text-on-surface tabular-nums">
                {analytics.vocabulary.saved}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-on-surface-variant">Practiced</span>
              <span className="font-display text-base font-bold text-primary-soft tabular-nums">
                {analytics.vocabulary.practiced}
              </span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] text-on-surface-variant">Mastered</span>
              <span className="font-display text-base font-bold text-primary tabular-nums">
                {analytics.vocabulary.mastered}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Unified Analytics Chart Sheet */}
      <section className="rounded-2xl bg-surface-elevated border border-outline-variant p-5 sm:p-6 shadow-sheet flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-display text-base sm:text-lg font-semibold text-on-surface">
              {chartTab === 'mastery'
                ? `Vocabulary Mastery Progress (${range === '7d' ? '7D' : '30D'})`
                : `Daily Learning Activity (${range === '7d' ? '7D' : '30D'})`}
            </h2>
            <p className="font-mono text-xs text-on-surface-variant tabular-nums">
              {chartData.length > 0
                ? `${chartData[0].dateLabel} – ${chartData[chartData.length - 1].dateLabel} (${analytics.streak.timezone})`
                : 'No activity recorded yet'}
            </p>
          </div>

          <SegmentedControl
            size="sm"
            ariaLabel="Analytics chart mode"
            value={chartTab}
            onChange={setChartTab}
            options={[
              { value: 'mastery', label: 'Mastery Curve' },
              { value: 'activity', label: 'Daily Activity' },
            ]}
          />
        </div>

        {chartTab === 'mastery' ? (
          <>
            {!hasMasteryChartData ? (
              <div className="h-52 rounded-xl border border-dashed border-outline-variant bg-surface-container-low flex flex-col items-center justify-center text-center px-6 gap-1.5">
                <Icon name="show_chart" className="w-6 h-6 text-on-surface-variant" />
                <p className="text-sm font-semibold text-on-surface">
                  No mastery progress recorded yet
                </p>
                <p className="text-xs text-on-surface-variant max-w-sm">
                  Practice saved phrases and complete SM-2 reviews to track your cumulative mastery curve over time.
                </p>
              </div>
            ) : (
              <div className="w-full overflow-x-auto no-scrollbar">
                <div
                  className="w-full h-56 min-w-[300px]"
                  role="img"
                  aria-label={`Vocabulary mastery line chart showing ${analytics.vocabulary.mastered} mastered words and ${windowPracticedTotal} practice events over the last ${range === '7d' ? '7 days' : '30 days'}.`}
                >
                  <ResponsiveContainer width="100%" height={224}>
                  <LineChart
                    data={masterySeries}
                    margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#E2D7C7"
                      strokeOpacity={0.9}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="dateKey"
                      tickFormatter={(dk: string) => {
                        const pt = masteryByDateKey.get(dk);
                        if (!pt) return dk;
                        return range === '30d' ? pt.dateLabel : pt.label;
                      }}
                      tick={{ fontSize: 11, fill: '#594E45' }}
                      tickLine={false}
                      axisLine={{ stroke: '#E2D7C7' }}
                      interval={range === '30d' ? 'preserveStartEnd' : 0}
                      minTickGap={range === '30d' ? 28 : 8}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#594E45' }}
                      tickLine={false}
                      axisLine={false}
                      width={36}
                    />
                    <Tooltip content={<MasteryChartTooltip />} />
                    <Line
                      type="monotone"
                      dataKey="totalMastered"
                      name="Total Mastered"
                      stroke="#A2442D"
                      strokeWidth={2.5}
                      isAnimationActive={!prefersReducedMotion}
                      dot={{ r: 3, fill: '#A2442D', strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: '#A2442D', stroke: '#FFFDF9', strokeWidth: 2 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="dailyPracticed"
                      name="Practice Events"
                      stroke="#8F4B38"
                      strokeWidth={1.75}
                      strokeDasharray="4 4"
                      isAnimationActive={!prefersReducedMotion}
                      dot={false}
                      activeDot={{ r: 4, fill: '#8F4B38', stroke: '#FFFDF9', strokeWidth: 2 }}
                    />
                  </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-5 text-xs text-on-surface-variant tabular-nums">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-primary inline-block rounded-full" />
                Total Mastered ({analytics.vocabulary.mastered})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 border-t-2 border-dashed border-primary-soft inline-block" />
                Practice Events / Day ({windowPracticedTotal} in {range === '7d' ? '7D' : '30D'})
              </span>
            </div>
          </>
        ) : (
          <>
            {!hasChartActivity ? (
              <div className="h-52 rounded-xl border border-dashed border-outline-variant bg-surface-container-low flex flex-col items-center justify-center text-center px-6 gap-1.5">
                <Icon name="bar_chart" className="w-6 h-6 text-on-surface-variant" />
                <p className="text-sm font-semibold text-on-surface">
                  No historical activity recorded yet
                </p>
                <p className="text-xs text-on-surface-variant max-w-sm">
                  Open a lesson unit, complete guided drills, or chat with {tutorName} to record real daily activity.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {activePoint && (
                  <p className="font-mono text-xs font-semibold text-primary tabular-nums">
                    {activePoint.dateLabel}: {activePoint.studyMinutes}m &middot;{' '}
                    {getDayTotalEvents(activePoint)} vocab events &middot;{' '}
                    {activePoint.exercisesEvaluated} drills
                  </p>
                )}
                <div className="w-full overflow-x-auto no-scrollbar">
                  <div
                    className={`flex items-end justify-between h-44 pt-2 px-1 border-b border-outline-variant min-w-[300px] ${
                      range === '30d' ? 'gap-[3px]' : 'gap-2'
                    }`}
                  >
                    {chartData.map((d, idx) => {
                      const selected = idx === safeIdx;
                      const totalEvents = getDayTotalEvents(d);
                      const heightPct =
                        totalEvents > 0
                          ? Math.max(12, Math.round((totalEvents / maxVocabDay) * 100))
                          : d.studySeconds > 0 || d.lessonsCompleted > 0
                          ? 10
                          : 0;
                      const showLabel =
                        range === '7d' || idx === 0 || idx === chartData.length - 1 || idx % 7 === 0;

                      return (
                        <button
                          key={`${range}-${d.dateKey}`}
                          type="button"
                          onClick={() => setSelectedIdx(idx)}
                          aria-label={`${d.dateLabel}: ${d.wordsDiscovered} discovered, ${d.wordsPracticed} practiced, ${d.wordsMastered} mastered, ${d.studyMinutes} min`}
                          className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end min-w-0"
                        >
                          <div className="w-full flex-1 flex items-end justify-center">
                            {heightPct > 0 ? (
                              <div
                                className={`w-full ${
                                  range === '30d' ? 'max-w-3' : 'max-w-7'
                                } flex flex-col rounded-t-md overflow-hidden transition-all ${
                                  selected ? 'ring-2 ring-primary/50' : ''
                                }`}
                                style={{ height: `${heightPct}%` }}
                              >
                                {d.wordsMastered > 0 && (
                                  <div className="bg-primary" style={{ flexGrow: d.wordsMastered }} />
                                )}
                                {d.wordsPracticed > 0 && (
                                  <div className="bg-primary-soft" style={{ flexGrow: d.wordsPracticed }} />
                                )}
                                {d.wordsDiscovered > 0 && (
                                  <div
                                    className="bg-primary-container"
                                    style={{ flexGrow: d.wordsDiscovered }}
                                  />
                                )}
                                {totalEvents === 0 && <div className="bg-primary/40 flex-1" />}
                              </div>
                            ) : (
                              <div
                                className={`w-full ${
                                  range === '30d' ? 'max-w-3' : 'max-w-7'
                                } h-1 rounded-full ${
                                  selected ? 'bg-primary/60' : 'bg-outline-variant'
                                }`}
                              />
                            )}
                          </div>
                          <span
                            className={`text-[11px] font-medium whitespace-nowrap ${
                              selected ? 'text-primary font-semibold' : 'text-on-surface-variant'
                            }`}
                          >
                            {showLabel
                              ? range === '30d'
                                ? d.dateLabel.replace(/[A-Za-z]+\s/, '')
                                : d.dayLabel
                              : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-5 text-xs text-on-surface-variant tabular-nums">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-primary inline-block" />
                Mastered ({activePoint?.wordsMastered ?? 0})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-primary-soft inline-block" />
                Practiced ({activePoint?.wordsPracticed ?? 0})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-primary-container border border-primary/20 inline-block" />
                Discovered ({activePoint?.wordsDiscovered ?? 0})
              </span>
            </div>
          </>
        )}
      </section>

      {/* SM-2 7-Day Forecast + Recent Review History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 rounded-2xl bg-surface-elevated border border-outline-variant p-5 sm:p-6 shadow-sheet flex flex-col gap-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <h2 className="font-display text-base font-semibold text-on-surface">
                7-Day SM-2 Review Forecast
              </h2>
              <p className="text-xs text-on-surface-variant tabular-nums">
                {upcoming
                  ? `Due now: ${upcoming.dueNowCount} (${upcoming.overdueCount} overdue) · Next 7d: ${upcoming.next7DaysCount}`
                  : 'Scheduled spaced-repetition workload'}
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-primary tabular-nums whitespace-nowrap">
              Tomorrow: {upcoming?.tomorrowCount ?? 0}
            </span>
          </div>

          {!upcoming || (upcoming.next7DaysCount === 0 && upcoming.dueNowCount === 0) ? (
            <div className="rounded-xl border border-dashed border-outline-variant bg-surface-container-low py-8 px-4 text-center text-xs text-on-surface-variant">
              No reviews scheduled in the next 7 days. Save phrases from lessons or chat with {tutorName} to populate your SM-2 schedule.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {upcoming.byDate.map((bucket) => {
                const pct = Math.round((bucket.count / forecastMax) * 100);
                return (
                  <div key={bucket.dateKey} className="grid grid-cols-12 items-center gap-2 text-xs">
                    <span className="col-span-3 text-on-surface-variant font-medium truncate tabular-nums">
                      {bucket.dateLabel}
                    </span>
                    <div className="col-span-7">
                      <ScaleProgressBar
                        pct={bucket.count > 0 ? Math.max(8, pct) : 0}
                        heightClassName="h-2"
                      />
                    </div>
                    <span className="col-span-2 text-right font-mono font-semibold text-on-surface tabular-nums">
                      {bucket.count}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-6 rounded-2xl bg-surface-elevated border border-outline-variant p-5 sm:p-6 shadow-sheet flex flex-col gap-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <h2 className="font-display text-base font-semibold text-on-surface">
                Recent Review History
              </h2>
              <p className="text-xs text-on-surface-variant tabular-nums">
                {hasEvaluatedReviews
                  ? `${analytics.reviewAccuracyPct}% recall accuracy (${analytics.correctReviewsCount}/${analytics.evaluatedReviewsCount})`
                  : 'Your rated SM-2 review attempts appear here'}
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-primary tabular-nums">
              {history.length} recent
            </span>
          </div>

          {history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-outline-variant bg-surface-container-low py-8 px-4 text-center text-xs text-on-surface-variant">
              No review attempts recorded yet. Tap &ldquo;Study Due&rdquo; to rate your first spaced-repetition cards.
            </div>
          ) : (
            <div className="rounded-xl bg-surface-container-low border border-outline-variant divide-y divide-outline-variant max-h-[260px] overflow-y-auto">
              {history.map((entry) => (
                <div key={entry.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex flex-col gap-0.5">
                    <span className="text-xs sm:text-sm font-semibold text-on-surface truncate">
                      {entry.phrase}
                    </span>
                    <span className="text-[11px] text-on-surface-variant font-mono tabular-nums">
                      {entry.previousIntervalDays}d &rarr; {entry.newIntervalDays}d &middot; Ease{' '}
                      {entry.newEaseFactor.toFixed(2)} &middot; {formatHistoryTimestamp(entry.reviewedAt)}
                    </span>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 ${ratingBadgeStyle(
                      entry.rating
                    )}`}
                  >
                    {entry.rating}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Dedicated Pronunciation Scores & Speech Matching History Summary Card */}
      <section className="rounded-2xl bg-surface-elevated border border-outline-variant p-5 sm:p-6 shadow-sheet flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
              <Icon name="mic" className="w-5 h-5 text-primary" />
            </div>
            <div className="flex flex-col gap-0.5">
              <h2 className="font-display text-base font-semibold text-on-surface">
                Audio Pronunciation Scores &amp; Speech Matching History
              </h2>
              <p className="text-xs text-on-surface-variant">
                Gemini inline audio speech transcription, phonetic accuracy scoring, and voice practice logs
              </p>
            </div>
          </div>
          {onOpenPronunciationQuiz && (
            <button
              type="button"
              onClick={onOpenPronunciationQuiz}
              className="min-h-[38px] px-4 rounded-xl bg-primary text-on-primary text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-primary-hover transition-colors whitespace-nowrap self-start sm:self-auto"
            >
              <Icon name="mic" className="w-4 h-4" />
              <span>Launch Pronunciation Quiz</span>
            </button>
          )}
        </div>

        {analytics.evaluatedReviewsCount === 0 && history.length === 0 ? (
          <div className="rounded-xl border border-dashed border-outline-variant bg-surface-container-low py-6 px-4 text-center text-xs text-on-surface-variant">
            No voice review telemetry recorded yet. Complete an audio pronunciation quiz session in the review deck to populate speech matching history.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1 border-t border-outline-variant">
            <div className="rounded-xl bg-surface-container-low p-4 border border-outline-variant flex flex-col justify-between gap-1">
              <span className="text-xs font-medium text-on-surface-variant">Speech Matching Accuracy</span>
              <span className="font-display text-2xl font-bold text-on-surface tabular-nums">
                {analytics.reviewAccuracyPct !== null ? `${analytics.reviewAccuracyPct}%` : '—'}
              </span>
              <span className="font-mono text-[11px] text-primary font-medium tabular-nums">
                {analytics.evaluatedReviewsCount} reviewed items
              </span>
            </div>
            <div className="rounded-xl bg-surface-container-low p-4 border border-outline-variant flex flex-col justify-between gap-1">
              <span className="text-xs font-medium text-on-surface-variant">Audio Engine Status</span>
              <span className="font-display text-xl font-bold text-on-surface">Active</span>
              <span className="font-mono text-[11px] text-primary-soft font-medium tabular-nums">
                model: gemini-3.5-flash-lite
              </span>
            </div>
            <div className="rounded-xl bg-surface-container-low p-4 border border-outline-variant flex flex-col justify-between gap-1">
              <span className="text-xs font-medium text-on-surface-variant">Recorded Voice Logs</span>
              <span className="font-display text-2xl font-bold text-on-surface tabular-nums">
                {history.length}
              </span>
              <span className="font-mono text-[11px] text-on-surface-variant font-medium tabular-nums">
                Real SM-2 telemetry
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Dedicated Review Deck Manager */}
      <ReviewDeckManager
        progress={deckProgress}
        fallbackDeck={reviewDeck}
        loading={loadingReviewApis}
        isOnline={isOnline}
        onOpenReviewModal={onOpenMistakeReview}
        onOpenPronunciationQuiz={onOpenPronunciationQuiz}
        onResetCard={handleResetAndReload}
        onRemoveCard={handleRemoveAndReload}
      />
    </div>
  );
}
