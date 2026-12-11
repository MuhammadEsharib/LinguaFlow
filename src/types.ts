export type PublicRoute = 'home' | 'curriculum' | 'demo' | 'faq';

export type WorkspaceRoute = 'learn' | 'lesson' | 'stats' | 'tutor' | 'profile';

export type AppRoute = PublicRoute | WorkspaceRoute;

export type TargetLanguage = 'Spanish' | 'English';
export type LearningGoal = 'Travel' | 'Career' | 'Daily Life';
export type CEFRLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type AccentOption =
  | 'Latin American Spanish'
  | 'Castilian Spanish'
  | 'North American English'
  | 'British English';

export interface VocabularySummary {
  discovered: number;
  saved: number;
  practiced: number;
  mastered: number;
}

export interface DailyActivityPoint {
  dateKey: string; // YYYY-MM-DD in learner timezone
  dayLabel: string;
  dateLabel: string;
  studyMinutes: number;
  studySeconds: number;
  wordsDiscovered: number;
  wordsPracticed: number;
  wordsMastered: number;
  cumulativeMastered?: number;
  lessonsCompleted: number;
  exercisesEvaluated: number;
  exercisesCorrect: number;
  accuracyPct: number | null;
  qualified: boolean;
}

export interface DailyStudyLogEntry {
  dateKey: string;
  dateLabel: string;
  studyMinutes: number;
  lessonsCompleted: number;
  exercisesEvaluated: number;
  wordsMastered: number;
  qualified: boolean;
}

export interface StreakSummary {
  currentDays: number;
  longestDays: number;
  todayQualified: boolean;
  timezone: string;
  weekDays: Array<{
    dateKey: string;
    dayLabel: string;
    studyMinutes: number;
    qualified: boolean;
    isToday: boolean;
  }>;
}

export type ReviewRating = 'Again' | 'Hard' | 'Good' | 'Easy';
export type ReviewDueState = 'overdue' | 'due' | 'upcoming' | 'mastered' | 'unscheduled';

export interface LearningAnalyticsDTO {
  vocabulary: VocabularySummary;
  accuracyPct: number | null;
  evaluatedExercisesCount: number;
  correctExercisesCount: number;
  reviewAccuracyPct: number | null;
  evaluatedReviewsCount: number;
  correctReviewsCount: number;
  dueReviewCount: number;
  overdueReviewCount: number;
  upcomingReviewCount: number;
  streak: StreakSummary;
  last7Days: DailyActivityPoint[];
  last30Days: DailyActivityPoint[];
  dailyStudyLog: DailyStudyLogEntry[];
}

export interface UserProfile {
  id: string;
  name: string;
  targetLanguage: TargetLanguage;
  learningGoal: LearningGoal;
  cefrLevel: CEFRLevel;
  level: string;
  targetProficiency: string;
  dailyLessonGoal: number;
  dailyStudyGoalMinutes: number;
  todayStudyMinutes: number;
  reminderTime: string;
  streakDays: number;
  longestStreakDays: number;
  wordsLearned: number; // mastered words count
  unitsCompleted: number;
  totalUnits: number;
  accuracy: number | null;
  evaluatedExercisesCount: number;
  activeTopic: string;
  timezone: string;
}

export interface AppPreferences {
  playbackSpeed: number; // 0.5 to 1.5
  voicePitch: number; // 0.8 to 1.2
  accent: AccentOption;
  noiseReduction: boolean;
  dailyReminderTime: string;
  wifiOnlyDownloads: boolean;
  offlineModeSimulated: boolean;
  streakFreezeProtection: boolean;
  downloadedPackIds: string[];
}

export interface VocabItem {
  spanish: string;
  english: string;
  example: string;
}

export interface HighlightedPhrase {
  id: string;
  phrase: string;
  translation: string;
  contextNote: string;
}

export type LessonExerciseType = 'fill_blank' | 'listening' | 'production';

export interface LessonExercise {
  id: string;
  type: LessonExerciseType;
  prompt: string;
  instruction: string;
  audioText?: string;
  sentenceBefore?: string;
  sentenceAfter?: string;
  wordBank?: string[];
  acceptableAnswers?: string[];
  options?: string[];
  correctOptionIndex?: number;
  explanation: string;
  targetPhrase?: string;
  sampleAnswer?: string;
}

export interface OfflineVocabPack {
  id: string;
  lessonId: string;
  language: TargetLanguage;
  cefrLevel: CEFRLevel;
  title: string;
  sizeMb: string;
  words: number;
}

export interface OfflineLessonBundle {
  pack: OfflineVocabPack;
  lesson: LessonItem;
  savedAt: number;
}

export type QueuedOfflineAction =
  | {
      id: string;
      kind: 'review_attempt';
      cardId: string;
      rating: ReviewRating;
      idempotencyKey: string;
      clientTimestamp: number;
      timezone: string;
      createdAt: number;
      label: string;
    }
  | {
      id: string;
      kind: 'lesson_exercise';
      unitId: string;
      stepId: string;
      answer: string;
      idempotencyKey: string;
      clientTimestamp: number;
      timezone: string;
      createdAt: number;
      label: string;
    }
  | {
      id: string;
      kind: 'lesson_complete';
      unitId: string;
      idempotencyKey: string;
      clientTimestamp: number;
      timezone: string;
      createdAt: number;
      label: string;
    };

export type ReviewDeckFilter = 'all' | 'due' | 'upcoming' | 'mastered';

export interface ReviewProgressDTO {
  vocabulary: VocabularySummary;
  reviewStats: {
    totalQueued: number;
    dueCount: number;
    overdueCount: number;
    upcomingCount: number;
    masteredCount: number;
    totalReviews: number;
    correctReviews: number;
    reviewAccuracyPct: number | null;
  };
  exerciseStats: {
    evaluatedExercisesCount: number;
    correctExercisesCount: number;
    exerciseAccuracyPct: number | null;
  };
  items: ReviewDeckItem[];
}

export interface TutorDueFocusPhrase {
  phrase: string;
  translation: string;
  isLapsed: boolean;
}

export interface PortableWorkspaceBackup {
  format: 'linguaflow-workspace-backup';
  version: 1;
  exportedAt: string;
  profile: {
    name: string;
    targetLanguage: TargetLanguage;
    learningGoal: LearningGoal;
    cefrLevel: CEFRLevel;
    dailyLessonGoal: number;
    dailyStudyGoalMinutes: number;
    reminderTime: string;
    timezone: string;
    activeTopic: string;
  };
  preferences: Omit<AppPreferences, 'offlineModeSimulated'> & {
    offlineModeSimulated?: boolean;
  };
  lessonProgress: Array<{
    lessonId: string;
    progress: number;
    saved: boolean;
    bookmarked: boolean;
    completedAt: string | null;
  }>;
  vocabularyStates: Array<{
    phrase: string;
    translation: string;
    note: string;
    source: string;
    discoveredAt: number | null;
    saved: boolean;
    savedAt: number | null;
    practicedCount: number;
    lastPracticedAt: number | null;
    mastered: boolean;
    masteredAt: number | null;
    nextReviewAt: number | null;
    lastReviewedAt: number | null;
    intervalDays: number;
    easeFactor: number;
    reviewCount: number;
    consecutiveCorrect: number;
    lastRating: ReviewRating | null;
  }>;
  reviewHistory: Array<{
    phrase: string;
    rating: ReviewRating;
    wasCorrect: boolean;
    previousIntervalDays: number;
    newIntervalDays: number;
    previousEaseFactor: number;
    newEaseFactor: number;
    previousNextReviewAt: number | null;
    newNextReviewAt: number;
    localDate: string;
    reviewedAt: number;
  }>;
  learningEvents: Array<{
    eventType: string;
    entityId: string | null;
    durationSeconds: number;
    isCorrect: boolean | null;
    localDate: string;
    createdAt: number;
    idempotencyKey: string | null;
  }>;
}

export interface LessonItem {
  id: string;
  language: TargetLanguage;
  cefrLevel: CEFRLevel;
  unitNumber: number;
  level: string;
  title: string;
  subtitle: string;
  category: string;
  newWordsCount: number;
  durationMinutes: number;
  durationSeconds: number;
  progress: number; // 0 to 100
  badge?: 'Popular' | 'New';
  image?: string;
  iconName: string;
  audioTitle: string;
  audioTranscript: string[];
  articleIntro: string;
  articleSectionTitle: string;
  articleSectionBody: string;
  highlightedPhrases: HighlightedPhrase[];
  keyTakeaways: string[];
  vocabulary: VocabItem[];
  exercises: LessonExercise[];
  saved: boolean;
  bookmarked: boolean;
}

export interface RoleplayMission {
  id: string;
  title: string;
  scenario: string;
  levelTag: string;
  openingPrompt: string;
  openingTranslation: string;
}

export interface GroundingSource {
  title: string;
  url: string;
}

export interface TutorMessage {
  id: string;
  sender: 'tutor' | 'user';
  text: string;
  grammarTip?: string;
  pronunciationTip?: string;
  mistakeSource?: string;
  correctedPhrase?: string;
  translation?: string;
  groundingSources?: GroundingSource[];
  timestamp: string;
}

export interface ReviewDeckItem {
  id: string;
  vocabId?: string;
  phrase: string;
  translation: string;
  note: string;
  source: 'Tutor Correction' | 'Saved Phrase' | 'Lesson Drill';
  mastered: boolean;
  saved?: boolean;
  nextReviewAt?: number | null;
  lastReviewedAt?: number | null;
  intervalDays?: number;
  easeFactor?: number;
  reviewCount?: number;
  consecutiveCorrect?: number;
  lastRating?: ReviewRating | null;
  dueState?: ReviewDueState;
  previewIntervals?: Record<ReviewRating, string>;
}

export interface ReviewSummaryDTO {
  dueCount: number;
  overdueCount: number;
  upcomingCount: number;
  masteredCount: number;
  totalQueuedCount: number;
}

export interface ReviewAttemptResultDTO {
  deduplicated: boolean;
  rating: ReviewRating;
  wasCorrect: boolean;
  previousIntervalDays: number;
  newIntervalDays: number;
  nextIntervalLabel: string;
  easeFactor: number;
  consecutiveCorrect: number;
  reviewCount: number;
  mastered: boolean;
  newlyMastered: boolean;
  nextReviewAt: number;
}

export interface ReviewUpcomingDTO {
  timezone: string;
  dueNowCount: number;
  overdueCount: number;
  laterTodayCount: number;
  tomorrowCount: number;
  next7DaysCount: number;
  byDate: Array<{
    dateKey: string;
    dateLabel: string;
    count: number;
  }>;
}

export interface ReviewHistoryEntry {
  id: string;
  vocabId: string;
  phrase: string;
  translation: string;
  source: string;
  rating: ReviewRating;
  wasCorrect: boolean;
  previousIntervalDays: number;
  newIntervalDays: number;
  previousEaseFactor: number;
  newEaseFactor: number;
  newNextReviewAt: number;
  localDate: string;
  reviewedAt: number;
}

export interface BadgeItem {
  id: string;
  title: string;
  description: string;
  earnedDate: string;
  tier: string;
  icon: string;
  progress: number;
  earned: boolean;
}

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  time: string;
  read: boolean;
}

export interface ActivityItem {
  id: string;
  text: string;
  timeAgo: string;
}
