import {
  ActivityItem,
  AppPreferences,
  BadgeItem,
  LearningAnalyticsDTO,
  NotificationItem,
  ReviewDeckItem,
  TutorMessage,
  UserProfile,
} from '../types';
import {
  CURRICULUM_LESSONS,
  CURRICULUM_MISSIONS,
  CURRICULUM_OFFLINE_PACKS,
} from './curriculumCatalog';

export const INITIAL_LESSONS = CURRICULUM_LESSONS;
export const ROLEPLAY_MISSIONS = CURRICULUM_MISSIONS;
export const OFFLINE_VOCAB_PACKS = CURRICULUM_OFFLINE_PACKS;

export const INITIAL_USER: UserProfile = {
  id: 'ws-default',
  name: 'Learner',
  targetLanguage: 'Spanish',
  learningGoal: 'Travel',
  cefrLevel: 'B1',
  level: 'Spanish Level 3',
  targetProficiency: 'Spanish Level 3 (B1)',
  dailyLessonGoal: 3,
  dailyStudyGoalMinutes: 20,
  todayStudyMinutes: 0,
  reminderTime: '7:00 PM',
  streakDays: 0,
  longestStreakDays: 0,
  wordsLearned: 0,
  unitsCompleted: 0,
  totalUnits: CURRICULUM_LESSONS.filter((l) => l.language === 'Spanish').length,
  accuracy: null,
  evaluatedExercisesCount: 0,
  activeTopic: 'Everyday Conversation & Subjunctive Mood',
  timezone: 'UTC',
};

export const INITIAL_ANALYTICS: LearningAnalyticsDTO = {
  vocabulary: {
    discovered: 0,
    saved: 0,
    practiced: 0,
    mastered: 0,
  },
  accuracyPct: null,
  evaluatedExercisesCount: 0,
  correctExercisesCount: 0,
  reviewAccuracyPct: null,
  evaluatedReviewsCount: 0,
  correctReviewsCount: 0,
  dueReviewCount: 0,
  overdueReviewCount: 0,
  upcomingReviewCount: 0,
  streak: {
    currentDays: 0,
    longestDays: 0,
    todayQualified: false,
    timezone: 'UTC',
    weekDays: [],
  },
  last7Days: [],
  last30Days: [],
  dailyStudyLog: [],
};

export const INITIAL_PREFERENCES: AppPreferences = {
  playbackSpeed: 1.0,
  voicePitch: 1.0,
  accent: 'Latin American Spanish',
  noiseReduction: true,
  dailyReminderTime: '7:00 PM',
  wifiOnlyDownloads: true,
  offlineModeSimulated: false,
  streakFreezeProtection: true,
  downloadedPackIds: [],
};

export const INITIAL_REVIEW_DECK: ReviewDeckItem[] = [];

export const INITIAL_TUTOR_MESSAGES: TutorMessage[] = [
  {
    id: 'm1',
    sender: 'tutor',
    text: '¡Hola! ¿Cómo te fue hoy en el mercado central?',
    translation: 'Hi! How did your trip to the central market go today?',
    timestamp: 'Ready',
  },
];

export const INITIAL_BADGES: BadgeItem[] = [];
export const INITIAL_NOTIFICATIONS: NotificationItem[] = [];
export const INITIAL_ACTIVITIES: ActivityItem[] = [];
