import type { LearningAnalyticsDTO, ReviewDeckItem, UserProfile } from '../types';

function sanitizeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '""';
  let str = String(value);

  // Defend against CSV formula injection when opened in spreadsheet tools
  if (/^[=+\-@\t\r]/.test(str) && !/^-\d+(\.\d+)?$/.test(str)) {
    str = `'${str}`;
  }

  return `"${str.replace(/"/g, '""')}"`;
}

function csvRow(cells: Array<string | number | boolean | null | undefined>): string {
  return cells.map(sanitizeCsvCell).join(',');
}

function formatIsoDate(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms)) return '';
  try {
    return new Date(ms).toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

export interface StudyCsvExportParams {
  user: UserProfile;
  analytics: LearningAnalyticsDTO;
  reviewDeck: ReviewDeckItem[];
  range: '7d' | '30d';
}

export function buildStudyAnalyticsCsv({
  user,
  analytics,
  reviewDeck,
  range,
}: StudyCsvExportParams): {
  csvContent: string;
  filename: string;
  dailyRowsCount: number;
  vocabRowsCount: number;
} {
  const exportedDate = new Date().toISOString().slice(0, 10);
  const dailyPoints = range === '30d' ? analytics.last30Days : analytics.last7Days;
  const sortedDeck = [...reviewDeck].sort((a, b) => a.phrase.localeCompare(b.phrase));

  const lines: string[] = [];

  // Section 1: Learner & Mastery Summary
  lines.push(csvRow(['LinguaFlow Study Analytics & Vocabulary Mastery Report']));
  lines.push(csvRow(['Exported Date', exportedDate]));
  lines.push(csvRow(['Learner', user.name]));
  lines.push(csvRow(['Target Language', user.targetLanguage]));
  lines.push(csvRow(['CEFR Level', user.cefrLevel]));
  lines.push(csvRow(['Analytics Timeframe', range === '30d' ? 'Last 30 Days' : 'Last 7 Days']));
  lines.push(csvRow(['Timezone', analytics.streak.timezone]));
  lines.push('');

  lines.push(csvRow(['Summary Metric', 'Value']));
  lines.push(csvRow(['Units Completed', `${user.unitsCompleted} / ${user.totalUnits}`]));
  lines.push(
    csvRow([
      'Drill Accuracy (%)',
      analytics.accuracyPct !== null ? `${analytics.accuracyPct}%` : 'Not evaluated',
    ])
  );
  lines.push(csvRow(['Exercises Evaluated', analytics.evaluatedExercisesCount]));
  lines.push(csvRow(['Exercises Correct', analytics.correctExercisesCount]));
  lines.push(
    csvRow([
      'Review Recall Accuracy (%)',
      analytics.reviewAccuracyPct !== null ? `${analytics.reviewAccuracyPct}%` : 'Not evaluated',
    ])
  );
  lines.push(csvRow(['Reviews Evaluated', analytics.evaluatedReviewsCount]));
  lines.push(csvRow(['Current Streak (Days)', analytics.streak.currentDays]));
  lines.push(csvRow(['Longest Streak (Days)', analytics.streak.longestDays]));
  lines.push(csvRow(['Vocabulary Discovered', analytics.vocabulary.discovered]));
  lines.push(csvRow(['Vocabulary Saved to Deck', analytics.vocabulary.saved]));
  lines.push(csvRow(['Vocabulary Practiced', analytics.vocabulary.practiced]));
  lines.push(csvRow(['Vocabulary Mastered', analytics.vocabulary.mastered]));
  lines.push(csvRow(['Reviews Due Now', analytics.dueReviewCount]));
  lines.push(csvRow(['Reviews Overdue', analytics.overdueReviewCount]));
  lines.push('');

  // Section 2: Daily Study Analytics
  lines.push(csvRow([`Daily Study Analytics (${range === '30d' ? '30D' : '7D'})`]));
  lines.push(
    csvRow([
      'Date',
      'Day',
      'Study Minutes',
      'Lessons Completed',
      'Exercises Evaluated',
      'Exercises Correct',
      'Drill Accuracy (%)',
      'Words Discovered',
      'Words Practiced',
      'Words Mastered',
      'Cumulative Mastered',
      'Streak Qualified',
    ])
  );

  for (const d of dailyPoints) {
    lines.push(
      csvRow([
        d.dateKey,
        d.dayLabel,
        d.studyMinutes,
        d.lessonsCompleted,
        d.exercisesEvaluated,
        d.exercisesCorrect,
        d.accuracyPct !== null ? d.accuracyPct : '',
        d.wordsDiscovered,
        d.wordsPracticed,
        d.wordsMastered,
        d.cumulativeMastered ?? '',
        d.qualified ? 'Yes' : 'No',
      ])
    );
  }
  lines.push('');

  // Section 3: Vocabulary Mastery & SM-2 Deck Breakdown
  lines.push(csvRow(['Vocabulary Mastery & SM-2 Review Deck']));
  lines.push(
    csvRow([
      'Phrase',
      'Translation',
      'Source',
      'Due Status',
      'Mastered',
      'Interval (Days)',
      'Ease Factor',
      'Review Count',
      'Consecutive Correct',
      'Last Rating',
      'Next Review Date',
    ])
  );

  for (const item of sortedDeck) {
    lines.push(
      csvRow([
        item.phrase,
        item.translation,
        item.source,
        item.dueState || (item.mastered ? 'mastered' : 'due'),
        item.mastered ? 'Yes' : 'No',
        item.intervalDays ?? 0,
        (item.easeFactor ?? 2.5).toFixed(2),
        item.reviewCount ?? 0,
        item.consecutiveCorrect ?? 0,
        item.lastRating || '',
        formatIsoDate(item.nextReviewAt),
      ])
    );
  }

  // Prefix UTF-8 BOM so accented Spanish characters render cleanly in spreadsheets
  const csvContent = `\uFEFF${lines.join('\r\n')}\r\n`;
  const langSlug = user.targetLanguage.toLowerCase();
  const filename = `linguaflow-analytics-${langSlug}-${range}-${exportedDate}.csv`;

  return {
    csvContent,
    filename,
    dailyRowsCount: dailyPoints.length,
    vocabRowsCount: sortedDeck.length,
  };
}
