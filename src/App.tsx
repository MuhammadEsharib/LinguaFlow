import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './components/Icon';
import {
  BrowseUnitsModal,
  CalibrationModal,
  CertificateModal,
  EditProfileModal,
  MistakeReviewModal,
  NotificationsModal,
  OfflinePacksModal,
  StreakModal,
} from './components/Modals';
import { PublicShell } from './components/PublicShell';
import { Shell } from './components/Shell';
import { StatusBanner } from './components/ui';
import {
  INITIAL_ACTIVITIES,
  INITIAL_ANALYTICS,
  INITIAL_BADGES,
  INITIAL_LESSONS,
  INITIAL_NOTIFICATIONS,
  INITIAL_PREFERENCES,
  INITIAL_REVIEW_DECK,
  INITIAL_TUTOR_MESSAGES,
  INITIAL_USER,
} from './data/curriculum';
import {
  ActivityItem,
  AppPreferences,
  AppRoute,
  BadgeItem,
  HighlightedPhrase,
  LearningAnalyticsDTO,
  LessonItem,
  NotificationItem,
  OfflineLessonBundle,
  PublicRoute,
  ReviewAttemptResultDTO,
  ReviewDeckItem,
  ReviewRating,
  TargetLanguage,
  TutorDueFocusPhrase,
  TutorMessage,
  UserProfile,
} from './types';
import { ApiError, apiFetch, getClientTimezone, setMemoryCsrfToken } from './utils/api';
import {
  cacheWorkspaceSnapshot,
  deleteOfflinePack,
  enqueueOfflineAction,
  getAllOfflinePacks,
  getCachedWorkspaceSnapshot,
  getOfflineStorageMetrics,
  getPendingOutboxActions,
  removeOutboxAction,
  saveOfflinePack,
} from './utils/offlineStore';
import {
  applyRouteSeo,
  isPublicRoute,
  parseLocationToRoute,
  ROUTE_TO_PATH,
} from './utils/seo';
import { LearnView } from './views/LearnView';
import type { ExerciseStepFeedback } from './views/LessonView';

const LessonView = lazy(() =>
  import('./views/LessonView').then((m) => ({ default: m.LessonView }))
);
const ProfileView = lazy(() =>
  import('./views/ProfileView').then((m) => ({ default: m.ProfileView }))
);
const StatsView = lazy(() =>
  import('./views/StatsView').then((m) => ({ default: m.StatsView }))
);
const TutorView = lazy(() =>
  import('./views/TutorView').then((m) => ({ default: m.TutorView }))
);
const LandingView = lazy(() =>
  import('./views/PublicPages').then((m) => ({ default: m.LandingView }))
);
const CurriculumView = lazy(() =>
  import('./views/PublicPages').then((m) => ({ default: m.CurriculumView }))
);
const DemoView = lazy(() =>
  import('./views/PublicPages').then((m) => ({ default: m.DemoView }))
);
const FaqView = lazy(() =>
  import('./views/PublicPages').then((m) => ({ default: m.FaqView }))
);

function ViewFallback() {
  return (
    <div className="px-4 sm:px-6 lg:px-8 py-8 flex flex-col gap-5" aria-busy="true" aria-label="Loading view">
      <div className="h-7 w-48 rounded-xl bg-surface-container animate-pulse" />
      <div className="h-56 rounded-2xl bg-surface-container animate-pulse" />
    </div>
  );
}

interface DashboardDTO {
  user: UserProfile;
  preferences: AppPreferences;
  lessons: LessonItem[];
  reviewDeck: ReviewDeckItem[];
  messages: TutorMessage[];
  notifications: NotificationItem[];
  activities: ActivityItem[];
  badges: BadgeItem[];
  analytics: LearningAnalyticsDTO;
  dueFocusPhrases?: TutorDueFocusPhrase[];
  csrfToken: string;
}

type DashboardStatus = 'loading' | 'ready' | 'offline-cache' | 'error';

function createIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function gradeExerciseOffline(
  lesson: LessonItem,
  stepId: string,
  answer: string
): ExerciseStepFeedback {
  const exercise = lesson.exercises.find((e) => e.id === stepId);
  if (!exercise) {
    throw new Error('Exercise step not found in offline bundle.');
  }
  if (exercise.type === 'production') {
    throw new Error('AI writing evaluation requires an internet connection.');
  }

  const cleanAnswer = answer.trim();
  if (exercise.type === 'fill_blank') {
    const stripDiacritics = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[.,!?¿¡]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    const normInput = cleanAnswer
      .toLowerCase()
      .replace(/[.,!?¿¡]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const acceptable = (exercise.acceptableAnswers || []).map((a) => a.toLowerCase().trim());
    const exactMatch = acceptable.includes(normInput);
    const foldMatch = acceptable.some((a) => stripDiacritics(a) === stripDiacritics(normInput));
    const isCorrect = exactMatch || foldMatch;
    const correctedText = exercise.acceptableAnswers?.[0] || cleanAnswer;

    const feedback = exactMatch
      ? `Exact match! ${exercise.explanation}`
      : foldMatch
      ? `Correct choice (watch the accent mark: "${correctedText}"). ${exercise.explanation}`
      : `Expected "${correctedText}". ${exercise.explanation}`;

    return {
      stepId,
      isCorrect,
      correctedText,
      feedback,
      queuedOffline: true,
    };
  }

  const options = exercise.options || [];
  const expectedIndex = Number(exercise.correctOptionIndex ?? 0);
  const expectedOption = options[expectedIndex] || '';
  const parsedIdx = Number(cleanAnswer);
  const isCorrect =
    Number.isInteger(parsedIdx) && String(parsedIdx) === cleanAnswer
      ? parsedIdx === expectedIndex
      : cleanAnswer.toLowerCase() === expectedOption.toLowerCase();

  return {
    stepId,
    isCorrect,
    correctedText: expectedOption,
    feedback: isCorrect
      ? `Spot on! ${exercise.explanation}`
      : `Not quite — the audio corresponds to "${expectedOption}". ${exercise.explanation}`,
    queuedOffline: true,
  };
}

export default function App() {
  const initialParsed = parseLocationToRoute(
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );

  const [route, setRoute] = useState<AppRoute>(initialParsed.route);
  const [preferencesOpenRequest, setPreferencesOpenRequest] = useState<number>(
    initialParsed.openPreferences ? 1 : 0
  );

  const [dashboardStatus, setDashboardStatus] = useState<DashboardStatus>('loading');
  const [user, setUser] = useState<UserProfile>(INITIAL_USER);
  const [preferences, setPreferences] = useState<AppPreferences>(INITIAL_PREFERENCES);
  const [lessons, setLessons] = useState<LessonItem[]>(INITIAL_LESSONS);
  const [reviewDeck, setReviewDeck] = useState<ReviewDeckItem[]>(INITIAL_REVIEW_DECK);
  const [selectedLessonId, setSelectedLessonId] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem('lf-selected-lesson') || 'lesson-subjunctive';
    } catch {
      return 'lesson-subjunctive';
    }
  });
  const [messages, setMessages] = useState<TutorMessage[]>(INITIAL_TUTOR_MESSAGES);
  const [notifications, setNotifications] = useState<NotificationItem[]>(INITIAL_NOTIFICATIONS);
  const [activities, setActivities] = useState<ActivityItem[]>(INITIAL_ACTIVITIES);
  const [badges, setBadges] = useState<BadgeItem[]>(INITIAL_BADGES);
  const [analytics, setAnalytics] = useState<LearningAnalyticsDTO>(INITIAL_ANALYTICS);
  const [dueFocusPhrases, setDueFocusPhrases] = useState<TutorDueFocusPhrase[]>([]);
  const [bannerError, setBannerError] = useState('');

  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [cachedPackIds, setCachedPackIds] = useState<string[]>([]);
  const [cachedLessonIds, setCachedLessonIds] = useState<string[]>([]);
  const [offlineMetrics, setOfflineMetrics] = useState<{
    packCount: number;
    queuedCount: number;
    estimatedKb: number;
  }>({ packCount: 0, queuedCount: 0, estimatedKb: 0 });
  const [isSyncingOffline, setIsSyncingOffline] = useState(false);
  const [statsRefreshTick, setStatsRefreshTick] = useState(0);

  // Modal states
  const [showStreakModal, setShowStreakModal] = useState(false);
  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [showBrowseUnitsModal, setShowBrowseUnitsModal] = useState(false);
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [showOfflinePacksModal, setShowOfflinePacksModal] = useState(false);
  const [showMistakeReviewModal, setShowMistakeReviewModal] = useState(false);
  const [reviewModalMode, setReviewModalMode] = useState<'flashcard' | 'pronunciation'>('flashcard');
  const [showCalibrationModal, setShowCalibrationModal] = useState(false);
  const [showCertificateModal, setShowCertificateModal] = useState(false);

  const syncLockRef = useRef(false);

  const refreshOfflineState = useCallback(async () => {
    const [packs, metrics] = await Promise.all([
      getAllOfflinePacks(),
      getOfflineStorageMetrics(),
    ]);
    setCachedPackIds(packs.map((b) => b.pack.id));
    setCachedLessonIds(packs.map((b) => b.lesson.id));
    setOfflineMetrics(metrics);
  }, []);

  const syncUrl = useCallback((nextRoute: AppRoute, replace = false) => {
    if (typeof window === 'undefined') return;
    const targetPath = ROUTE_TO_PATH[nextRoute];
    if (window.location.pathname !== targetPath) {
      if (replace) {
        window.history.replaceState({ route: nextRoute }, '', targetPath);
      } else {
        window.history.pushState({ route: nextRoute }, '', targetPath);
      }
    }
    applyRouteSeo(nextRoute);
  }, []);

  const navigateTo = useCallback(
    (nextRoute: AppRoute, options?: { openPrefs?: boolean; replace?: boolean }) => {
      if (options?.openPrefs) {
        setPreferencesOpenRequest((n) => n + 1);
      }
      setRoute(nextRoute);
      setBannerError('');
      syncUrl(nextRoute, options?.replace);
    },
    [syncUrl]
  );

  const loadDashboard = useCallback(async () => {
    setDashboardStatus((prev) => (prev === 'ready' ? 'ready' : 'loading'));
    try {
      const data = await apiFetch<DashboardDTO>('/api/learn/dashboard');
      setMemoryCsrfToken(data.csrfToken);
      setUser(data.user);
      setPreferences(data.preferences);
      setLessons(data.lessons);
      setReviewDeck(data.reviewDeck);
      setMessages(data.messages);
      setNotifications(data.notifications);
      setActivities(data.activities);
      setBadges(data.badges);
      if (data.analytics) setAnalytics(data.analytics);
      if (Array.isArray(data.dueFocusPhrases)) setDueFocusPhrases(data.dueFocusPhrases);
      setSelectedLessonId((prev) => {
        if (prev && data.lessons.some((l) => l.id === prev)) return prev;
        return data.user.targetLanguage === 'English'
          ? 'lesson-en-phrasal'
          : 'lesson-subjunctive';
      });
      setBannerError('');
      setDashboardStatus('ready');
      await cacheWorkspaceSnapshot({
        lessons: data.lessons,
        reviewDeck: data.reviewDeck,
        savedAt: Date.now(),
      });
    } catch {
      const [snapshot, packs] = await Promise.all([
        getCachedWorkspaceSnapshot(),
        getAllOfflinePacks(),
      ]);
      if (snapshot || packs.length > 0) {
        if (snapshot) {
          if (snapshot.lessons?.length) setLessons(snapshot.lessons);
          if (snapshot.reviewDeck?.length) setReviewDeck(snapshot.reviewDeck);
        } else if (packs.length > 0) {
          setLessons((prev) =>
            prev.map((l) => packs.find((b) => b.lesson.id === l.id)?.lesson || l)
          );
        }
        setDashboardStatus('offline-cache');
      } else {
        setDashboardStatus('error');
      }
    }
  }, []);

  const flushOfflineQueue = useCallback(async () => {
    if (syncLockRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    syncLockRef.current = true;
    setIsSyncingOffline(true);
    try {
      const actions = await getPendingOutboxActions();
      if (actions.length === 0) return;

      for (const action of actions) {
        try {
          if (action.kind === 'review_attempt') {
            await apiFetch(`/api/review/${encodeURIComponent(action.cardId)}/attempt`, {
              method: 'POST',
              body: {
                rating: action.rating,
                idempotencyKey: action.idempotencyKey,
                clientTimestamp: action.clientTimestamp,
                timezone: action.timezone,
              },
            });
          } else if (action.kind === 'lesson_exercise') {
            await apiFetch(
              `/api/lessons/${encodeURIComponent(action.unitId)}/exercise-step`,
              {
                method: 'POST',
                body: {
                  stepId: action.stepId,
                  answer: action.answer,
                  idempotencyKey: action.idempotencyKey,
                  clientTimestamp: action.clientTimestamp,
                  timezone: action.timezone,
                },
              }
            );
          } else if (action.kind === 'lesson_complete') {
            await apiFetch(
              `/api/lessons/${encodeURIComponent(action.unitId)}/complete`,
              {
                method: 'POST',
                body: {
                  idempotencyKey: action.idempotencyKey,
                  clientTimestamp: action.clientTimestamp,
                  timezone: action.timezone,
                },
              }
            );
          }
          await removeOutboxAction(action.id);
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) {
            await removeOutboxAction(action.id);
            continue;
          }
          if (err instanceof ApiError && err.status === 0) {
            break;
          }
          // Skip unrecoverable 4xx items cleanly so queue does not wedge forever
          if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
            await removeOutboxAction(action.id);
            continue;
          }
          break;
        }
      }

      await loadDashboard();
      setStatsRefreshTick((t) => t + 1);
    } finally {
      await refreshOfflineState();
      setIsSyncingOffline(false);
      syncLockRef.current = false;
    }
  }, [loadDashboard, refreshOfflineState]);

  useEffect(() => {
    applyRouteSeo(initialParsed.route);
    void refreshOfflineState();
    void loadDashboard().then(() => {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void flushOfflineQueue();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseLocationToRoute(window.location.pathname);
      if (parsed.openPreferences) {
        setPreferencesOpenRequest((n) => n + 1);
      }
      setRoute(parsed.route);
      applyRouteSeo(parsed.route);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    applyRouteSeo(route);
  }, [route]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem('lf-selected-lesson', selectedLessonId);
    } catch {
      // Ignore storage quota or restricted sessionStorage
    }
  }, [selectedLessonId]);

  useEffect(() => {
    const onOnline = () => {
      setBrowserOnline(true);
      void loadDashboard();
      void flushOfflineQueue();
    };
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushOfflineQueue, loadDashboard]);

  // Real active study-time tracking (only counts visible active time on study views/review modal)
  const studySessionRef = useRef<{
    activeMs: number;
    lastTickMs: number;
    sessionKey: string;
    flushCount: number;
  }>({
    activeMs: 0,
    lastTickMs: Date.now(),
    sessionKey: createIdempotencyKey('study'),
    flushCount: 0,
  });

  const isActiveStudyContext =
    route === 'lesson' || route === 'tutor' || showMistakeReviewModal;
  const activeEntityId =
    showMistakeReviewModal
      ? 'review-sprint'
      : route === 'lesson'
      ? selectedLessonId
      : route === 'tutor'
      ? 'tutor-chat'
      : 'workspace';

  useEffect(() => {
    if (!isActiveStudyContext) return;

    const session = studySessionRef.current;
    session.lastTickMs = Date.now();
    session.activeMs = 0;

    const flushElapsed = async (minSeconds: number) => {
      if (!browserOnline) return;
      const now = Date.now();
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        session.activeMs += Math.max(0, Math.min(35_000, now - session.lastTickMs));
      }
      session.lastTickMs = now;

      const seconds = Math.floor(session.activeMs / 1000);
      if (seconds < minSeconds) return;

      const clampedSeconds = Math.min(120, seconds);
      session.activeMs -= clampedSeconds * 1000;
      session.flushCount += 1;
      const idempotencyKey = `${session.sessionKey}-${session.flushCount}`;

      try {
        const data = await apiFetch<{
          user?: UserProfile;
          analytics?: LearningAnalyticsDTO;
          badges?: BadgeItem[];
        }>('/api/analytics/study-time', {
          method: 'POST',
          body: {
            seconds: clampedSeconds,
            entityId: activeEntityId,
            idempotencyKey,
            timezone: getClientTimezone(),
          },
        });
        if (data.user) setUser(data.user);
        if (data.analytics) setAnalytics(data.analytics);
        if (data.badges) setBadges(data.badges);
      } catch {
        // Non-blocking heartbeat failure
      }
    };

    const intervalId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        session.lastTickMs = Date.now();
        return;
      }
      const now = Date.now();
      session.activeMs += Math.max(0, Math.min(5000, now - session.lastTickMs));
      session.lastTickMs = now;
      if (session.activeMs >= 30_000) {
        void flushElapsed(30);
      }
    }, 1000);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushElapsed(5);
      } else {
        session.lastTickMs = Date.now();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void flushElapsed(5);
    };
  }, [isActiveStudyContext, activeEntityId, browserOnline]);

  const handleSelectLesson = (lessonId: string) => {
    setSelectedLessonId(lessonId);
    navigateTo('lesson');
  };

  const handleToggleLessonField = async (lessonId: string, field: 'saved' | 'bookmarked') => {
    try {
      const data = await apiFetch<{ lessons: LessonItem[] }>(
        `/api/lessons/${encodeURIComponent(lessonId)}/toggle`,
        {
          method: 'POST',
          body: { field },
        }
      );
      setLessons(data.lessons);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to update lesson bookmark.');
    }
  };

  const handleCompleteLesson = async (lessonId: string) => {
    const clientTs = Date.now();
    const tz = getClientTimezone();
    const idempotencyKey = `complete-${lessonId}`;

    const queueCompletion = async () => {
      await enqueueOfflineAction({
        id: createIdempotencyKey('outbox-comp'),
        kind: 'lesson_complete',
        unitId: lessonId,
        idempotencyKey,
        clientTimestamp: clientTs,
        timezone: tz,
        createdAt: clientTs,
        label: `Complete lesson ${lessonId}`,
      });
      setLessons((prev) =>
        prev.map((l) => (l.id === lessonId ? { ...l, progress: 100 } : l))
      );
      await refreshOfflineState();
    };

    if (!browserOnline) {
      await queueCompletion();
      return;
    }

    try {
      const data = await apiFetch<{
        user: UserProfile;
        lessons: LessonItem[];
        activities: ActivityItem[];
        analytics?: LearningAnalyticsDTO;
        badges?: BadgeItem[];
      }>(`/api/lessons/${encodeURIComponent(lessonId)}/complete`, {
        method: 'POST',
        body: { idempotencyKey, clientTimestamp: clientTs, timezone: tz },
      });
      setUser(data.user);
      setLessons(data.lessons);
      setActivities(data.activities);
      if (data.analytics) setAnalytics(data.analytics);
      if (data.badges) setBadges(data.badges);
      setBannerError('');
      setStatsRefreshTick((t) => t + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        await queueCompletion();
      } else {
        setBannerError(err instanceof Error ? err.message : 'Unable to complete lesson right now.');
      }
    }
  };

  const handleSubmitExerciseStep = async (params: {
    unitId: string;
    stepId: string;
    answer: string;
    progressAfter: number;
    idempotencyKey?: string;
  }): Promise<ExerciseStepFeedback> => {
    const clientTs = Date.now();
    const tz = getClientTimezone();
    const idemp = params.idempotencyKey || createIdempotencyKey(`step-${params.unitId}`);
    const targetLesson = lessons.find((l) => l.id === params.unitId);

    const runOfflineFallback = async (): Promise<ExerciseStepFeedback> => {
      if (!targetLesson) {
        throw new Error('Lesson bundle not found offline.');
      }
      const localFeedback = gradeExerciseOffline(targetLesson, params.stepId, params.answer);
      await enqueueOfflineAction({
        id: createIdempotencyKey('outbox-step'),
        kind: 'lesson_exercise',
        unitId: params.unitId,
        stepId: params.stepId,
        answer: params.answer,
        idempotencyKey: idemp,
        clientTimestamp: clientTs,
        timezone: tz,
        createdAt: clientTs,
        label: `Exercise ${params.stepId}`,
      });
      setLessons((prev) =>
        prev.map((l) =>
          l.id === params.unitId
            ? { ...l, progress: Math.max(l.progress, params.progressAfter) }
            : l
        )
      );
      await refreshOfflineState();
      return localFeedback;
    };

    if (!browserOnline) {
      return runOfflineFallback();
    }

    try {
      const data = await apiFetch<{
        stepId: string;
        isCorrect: boolean;
        correctedText: string;
        feedback: string;
        lessons?: LessonItem[];
        user?: UserProfile;
        analytics?: LearningAnalyticsDTO;
        badges?: BadgeItem[];
      }>(`/api/lessons/${encodeURIComponent(params.unitId)}/exercise-step`, {
        method: 'POST',
        body: {
          stepId: params.stepId,
          answer: params.answer,
          progressAfter: params.progressAfter,
          idempotencyKey: idemp,
          clientTimestamp: clientTs,
          timezone: tz,
        },
      });
      if (data.lessons) setLessons(data.lessons);
      if (data.user) setUser(data.user);
      if (data.analytics) setAnalytics(data.analytics);
      if (data.badges) setBadges(data.badges);
      setStatsRefreshTick((t) => t + 1);
      return {
        stepId: data.stepId,
        isCorrect: data.isCorrect,
        correctedText: data.correctedText,
        feedback: data.feedback,
      };
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        return runOfflineFallback();
      }
      throw err;
    }
  };

  const handleDiscoverUnitVocab = useCallback(async (unitId: string) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      const data = await apiFetch<{
        lessons?: LessonItem[];
        user?: UserProfile;
        analytics?: LearningAnalyticsDTO;
      }>('/api/analytics/vocab/discover', {
        method: 'POST',
        body: { unitId },
      });
      if (data.lessons) setLessons(data.lessons);
      if (data.user) setUser(data.user);
      if (data.analytics) setAnalytics(data.analytics);
    } catch {
      // Non-blocking discovery sync
    }
  }, []);

  const handlePracticeVocab = useCallback(
    async (params: {
      phrase: string;
      translation?: string;
      note?: string;
      unitId?: string;
      idempotencyKey?: string;
    }) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      try {
        const data = await apiFetch<{
          user?: UserProfile;
          analytics?: LearningAnalyticsDTO;
          badges?: BadgeItem[];
        }>('/api/analytics/vocab/practice', {
          method: 'POST',
          body: {
            phrase: params.phrase,
            translation: params.translation,
            note: params.note,
            unitId: params.unitId,
            idempotencyKey: params.idempotencyKey || createIdempotencyKey('vprac'),
          },
        });
        if (data.user) setUser(data.user);
        if (data.analytics) setAnalytics(data.analytics);
        if (data.badges) setBadges(data.badges);
      } catch {
        // Non-blocking practice sync
      }
    },
    []
  );

  const handleUpdatePreferences = async (
    updates: Partial<AppPreferences> & {
      dailyStudyGoalMinutes?: 10 | 20 | 30;
      dailyLessonGoal?: 1 | 3 | 5;
      targetLanguage?: TargetLanguage;
    }
  ) => {
    const data = await apiFetch<{
      user: UserProfile;
      preferences: AppPreferences;
      messages: TutorMessage[];
      analytics?: LearningAnalyticsDTO;
      badges?: BadgeItem[];
    }>('/api/preferences', {
      method: 'PATCH',
      body: updates,
    });
    setUser(data.user);
    setPreferences(data.preferences);
    if (data.messages) {
      setMessages(data.messages);
    }
    if (data.analytics) setAnalytics(data.analytics);
    if (data.badges) setBadges(data.badges);
    if (updates.targetLanguage) {
      setSelectedLessonId(
        updates.targetLanguage === 'English' ? 'lesson-en-phrasal' : 'lesson-subjunctive'
      );
    }
  };

  const handleTogglePack = async (packId: string) => {
    const currentlyCached =
      cachedPackIds.includes(packId) || preferences.downloadedPackIds.includes(packId);

    if (currentlyCached) {
      await deleteOfflinePack(packId);
      if (browserOnline && preferences.downloadedPackIds.includes(packId)) {
        const data = await apiFetch<{ preferences: AppPreferences }>(
          `/api/offline-packs/${encodeURIComponent(packId)}/toggle`,
          { method: 'POST' }
        );
        setPreferences(data.preferences);
      }
      await refreshOfflineState();
      return;
    }

    if (!browserOnline) {
      throw new Error('Reconnect to download this offline lesson pack.');
    }

    const bundle = await apiFetch<OfflineLessonBundle>(
      `/api/offline-packs/${encodeURIComponent(packId)}`
    );
    await saveOfflinePack(bundle);

    if (!preferences.downloadedPackIds.includes(packId)) {
      const data = await apiFetch<{ preferences: AppPreferences }>(
        `/api/offline-packs/${encodeURIComponent(packId)}/toggle`,
        { method: 'POST' }
      );
      setPreferences(data.preferences);
    }
    await refreshOfflineState();
  };

  const handleToggleSavedPhrase = async (hp: HighlightedPhrase) => {
    try {
      const data = await apiFetch<{
        reviewDeck: ReviewDeckItem[];
        user?: UserProfile;
        analytics?: LearningAnalyticsDTO;
      }>('/api/review-deck/toggle', {
        method: 'POST',
        body: {
          phrase: hp.phrase,
          translation: hp.translation,
          note: hp.contextNote,
        },
      });
      setReviewDeck(data.reviewDeck);
      if (data.user) setUser(data.user);
      if (data.analytics) setAnalytics(data.analytics);
      setStatsRefreshTick((t) => t + 1);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to save phrase.');
    }
  };

  const handleOpenMistakeReview = useCallback(
    async (mode: 'flashcard' | 'pronunciation' = 'flashcard') => {
      setReviewModalMode(mode);
      setShowMistakeReviewModal(true);
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      try {
        const data = await apiFetch<{
          allCards?: ReviewDeckItem[];
          analytics?: LearningAnalyticsDTO;
        }>('/api/review/due');
        if (data.allCards) setReviewDeck(data.allCards);
        if (data.analytics) setAnalytics(data.analytics);
      } catch {
        // Keep cached reviewDeck if offline
      }
    },
    []
  );

  const handleSubmitReviewRating = async (
    cardId: string,
    rating: ReviewRating
  ): Promise<(ReviewAttemptResultDTO & { queuedOffline?: boolean }) | null> => {
    const clientTs = Date.now();
    const tz = getClientTimezone();
    const idemp = createIdempotencyKey(`rev-${cardId}-${rating}`);

    const queueOfflineRating = async (): Promise<
      ReviewAttemptResultDTO & { queuedOffline: true }
    > => {
      await enqueueOfflineAction({
        id: createIdempotencyKey('outbox-rev'),
        kind: 'review_attempt',
        cardId,
        rating,
        idempotencyKey: idemp,
        clientTimestamp: clientTs,
        timezone: tz,
        createdAt: clientTs,
        label: `Review ${cardId} (${rating})`,
      });
      setReviewDeck((prev) =>
        prev.map((item) =>
          item.id === cardId
            ? {
                ...item,
                dueState: rating === 'Again' ? 'due' : 'upcoming',
                nextReviewAt: clientTs + (rating === 'Again' ? 600_000 : 86_400_000),
                lastReviewedAt: clientTs,
                lastRating: rating,
                reviewCount: (item.reviewCount ?? 0) + 1,
              }
            : item
        )
      );
      await refreshOfflineState();
      return {
        deduplicated: false,
        rating,
        wasCorrect: rating !== 'Again',
        previousIntervalDays: 0,
        newIntervalDays: rating === 'Again' ? 0 : 1,
        nextIntervalLabel: 'Queued',
        easeFactor: 2.5,
        consecutiveCorrect: rating === 'Again' ? 0 : 1,
        reviewCount: 1,
        mastered: false,
        newlyMastered: false,
        nextReviewAt: clientTs + (rating === 'Again' ? 600_000 : 86_400_000),
        queuedOffline: true,
      };
    };

    if (!browserOnline) {
      return queueOfflineRating();
    }

    try {
      const data = await apiFetch<{
        reviewResult: ReviewAttemptResultDTO;
        reviewDeck: ReviewDeckItem[];
        dueFocusPhrases?: TutorDueFocusPhrase[];
        user?: UserProfile;
        analytics?: LearningAnalyticsDTO;
        badges?: BadgeItem[];
        activities?: ActivityItem[];
      }>(`/api/review/${encodeURIComponent(cardId)}/attempt`, {
        method: 'POST',
        body: {
          rating,
          idempotencyKey: idemp,
          clientTimestamp: clientTs,
          timezone: tz,
        },
      });
      setReviewDeck(data.reviewDeck);
      if (data.dueFocusPhrases) setDueFocusPhrases(data.dueFocusPhrases);
      if (data.user) setUser(data.user);
      if (data.analytics) setAnalytics(data.analytics);
      if (data.badges) setBadges(data.badges);
      if (data.activities) setActivities(data.activities);
      setStatsRefreshTick((t) => t + 1);
      return data.reviewResult;
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        return queueOfflineRating();
      }
      throw err;
    }
  };

  const handleResetReviewCard = async (cardId: string) => {
    const data = await apiFetch<{
      reviewDeck: ReviewDeckItem[];
      dueFocusPhrases?: TutorDueFocusPhrase[];
      user?: UserProfile;
      analytics?: LearningAnalyticsDTO;
      badges?: BadgeItem[];
    }>(`/api/review/${encodeURIComponent(cardId)}/reset`, { method: 'POST' });
    setReviewDeck(data.reviewDeck);
    if (data.dueFocusPhrases) setDueFocusPhrases(data.dueFocusPhrases);
    if (data.user) setUser(data.user);
    if (data.analytics) setAnalytics(data.analytics);
    if (data.badges) setBadges(data.badges);
    setStatsRefreshTick((t) => t + 1);
  };

  const handleRemoveReviewCard = async (cardId: string) => {
    const data = await apiFetch<{
      reviewDeck: ReviewDeckItem[];
      dueFocusPhrases?: TutorDueFocusPhrase[];
      user?: UserProfile;
      analytics?: LearningAnalyticsDTO;
      badges?: BadgeItem[];
    }>(`/api/review/${encodeURIComponent(cardId)}`, { method: 'DELETE' });
    setReviewDeck(data.reviewDeck);
    if (data.dueFocusPhrases) setDueFocusPhrases(data.dueFocusPhrases);
    if (data.user) setUser(data.user);
    if (data.analytics) setAnalytics(data.analytics);
    if (data.badges) setBadges(data.badges);
    setStatsRefreshTick((t) => t + 1);
  };

  const handleImportBackup = async (backup: unknown) => {
    const data = await apiFetch<{
      imported: {
        importedLessons: number;
        importedVocab: number;
        importedEvents: number;
      };
      user: UserProfile;
      preferences: AppPreferences;
      lessons: LessonItem[];
      reviewDeck: ReviewDeckItem[];
      messages: TutorMessage[];
      notifications: NotificationItem[];
      activities: ActivityItem[];
      badges: BadgeItem[];
      analytics: LearningAnalyticsDTO;
      dueFocusPhrases?: TutorDueFocusPhrase[];
    }>('/api/profile/import', {
      method: 'POST',
      body: backup,
    });
    setUser(data.user);
    setPreferences(data.preferences);
    setLessons(data.lessons);
    setReviewDeck(data.reviewDeck);
    setMessages(data.messages);
    setNotifications(data.notifications);
    setActivities(data.activities);
    setBadges(data.badges);
    setAnalytics(data.analytics);
    if (data.dueFocusPhrases) setDueFocusPhrases(data.dueFocusPhrases);
    setStatsRefreshTick((t) => t + 1);
    return data.imported;
  };

  const isOffline = !browserOnline;
  const unreadCount = notifications.filter((n) => !n.read).length;
  const dueReviewCount = useMemo(
    () =>
      analytics.dueReviewCount ??
      reviewDeck.filter(
        (d) => d.dueState === 'overdue' || d.dueState === 'due' || (!d.dueState && !d.mastered)
      ).length,
    [analytics.dueReviewCount, reviewDeck]
  );
  const activeLesson = lessons.find((l) => l.id === selectedLessonId) || lessons[0];

  if (isPublicRoute(route)) {
    return (
      <PublicShell route={route as PublicRoute} onNavigate={(next) => navigateTo(next)}>
        <Suspense fallback={<ViewFallback />}>
          <div key={route} className="lf-view-enter">
            {route === 'home' && <LandingView onNavigate={(next) => navigateTo(next)} />}
            {route === 'curriculum' && (
              <CurriculumView
                onNavigate={(next) => navigateTo(next)}
                onOpenLesson={handleSelectLesson}
              />
            )}
            {route === 'demo' && <DemoView onNavigate={(next) => navigateTo(next)} />}
            {route === 'faq' && <FaqView onNavigate={(next) => navigateTo(next)} />}
          </div>
        </Suspense>
      </PublicShell>
    );
  }

  return (
    <Shell
      route={route}
      onNavigate={(next) => navigateTo(next)}
      onOpenPreferencesInProfile={() => navigateTo('profile', { openPrefs: true })}
      user={user}
      unreadNotifications={unreadCount}
      dueReviewCount={dueReviewCount}
      isOnline={browserOnline}
      pendingOfflineCount={offlineMetrics.queuedCount}
      isSyncingOffline={isSyncingOffline}
      onSyncOfflineNow={() => {
        void flushOfflineQueue();
      }}
      onOpenMistakeReview={() => {
        void handleOpenMistakeReview();
      }}
      onOpenStreak={() => setShowStreakModal(true)}
      onOpenNotifications={() => setShowNotificationsModal(true)}
    >
      {dashboardStatus === 'error' && (
        <div className="px-4 sm:px-6 lg:px-8 pt-4">
          <StatusBanner
            tone="error"
            title="Unable to load saved workspace"
            message="Could not reach the LinguaFlow server and no offline cache is stored yet."
            actionLabel="Retry"
            onAction={() => void loadDashboard()}
          />
        </div>
      )}

      {dashboardStatus === 'offline-cache' && browserOnline && (
        <div className="px-4 sm:px-6 lg:px-8 pt-4">
          <StatusBanner
            tone="warning"
            message="Showing cached workspace progress. Refresh to sync with your live session."
            actionLabel="Reconnect"
            onAction={() => void loadDashboard()}
          />
        </div>
      )}

      {bannerError && (
        <div
          role="alert"
          className="mx-4 sm:mx-6 lg:mx-8 mt-4 rounded-xl bg-error-container border border-error/25 px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-on-error-container"
        >
          <span>{bannerError}</span>
          <button
            type="button"
            onClick={() => setBannerError('')}
            aria-label="Dismiss error"
            className="w-9 h-9 rounded-lg hover:bg-on-error-container/10 inline-flex items-center justify-center shrink-0"
          >
            <Icon name="close" className="w-4 h-4" />
          </button>
        </div>
      )}

      {dashboardStatus === 'loading' ? (
        <div className="px-4 sm:px-6 lg:px-8 py-8 flex flex-col gap-6" aria-busy="true" aria-label="Loading workspace">
          <div className="h-8 w-56 rounded-xl bg-surface-container animate-pulse" />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 h-64 rounded-2xl bg-surface-container animate-pulse" />
            <div className="lg:col-span-5 h-64 rounded-2xl bg-surface-container animate-pulse" />
          </div>
        </div>
      ) : (
        <Suspense fallback={<ViewFallback />}>
          <div key={route} className="flex-1 min-h-0 flex flex-col lf-view-enter">
          {route === 'learn' && (
            <LearnView
              user={user}
              preferences={preferences}
              lessons={lessons}
              reviewDeck={reviewDeck}
              analytics={analytics}
              isOffline={isOffline}
              cachedLessonIds={cachedLessonIds}
              pendingOfflineCount={offlineMetrics.queuedCount}
              unreadNotifications={unreadCount}
              onStartChat={() => navigateTo('tutor')}
              onSelectLesson={handleSelectLesson}
              onBrowseUnits={() => setShowBrowseUnitsModal(true)}
              onOpenMistakeReview={() => {
                void handleOpenMistakeReview();
              }}
              onOpenCalibration={() => setShowCalibrationModal(true)}
              onOpenStreak={() => setShowStreakModal(true)}
              onOpenNotifications={() => setShowNotificationsModal(true)}
            />
          )}

          {route === 'lesson' && activeLesson && (
            <LessonView
              lesson={activeLesson}
              user={user}
              preferences={preferences}
              reviewDeck={reviewDeck}
              isOnline={browserOnline}
              isCachedOffline={cachedLessonIds.includes(activeLesson.id)}
              onBack={() => navigateTo('learn')}
              onToggleSave={(id) => handleToggleLessonField(id, 'saved')}
              onToggleBookmark={(id) => handleToggleLessonField(id, 'bookmarked')}
              onCompleteLesson={handleCompleteLesson}
              onDownloadOfflinePack={handleTogglePack}
              onChangePlaybackSpeed={(speed) => {
                void handleUpdatePreferences({ playbackSpeed: speed });
              }}
              onToggleSavedPhrase={handleToggleSavedPhrase}
              onDiscoverUnitVocab={handleDiscoverUnitVocab}
              onPracticeVocab={handlePracticeVocab}
              onSubmitExerciseStep={handleSubmitExerciseStep}
              onOpenStreak={() => setShowStreakModal(true)}
              onOpenNotifications={() => setShowNotificationsModal(true)}
              onGoTutor={() => navigateTo('tutor')}
            />
          )}

          {route === 'stats' && (
            <StatsView
              user={user}
              reviewDeck={reviewDeck}
              analytics={analytics}
              isOnline={browserOnline}
              statsRefreshTick={statsRefreshTick}
              onReviewUnits={() => setShowBrowseUnitsModal(true)}
              onOpenMistakeReview={() => {
                void handleOpenMistakeReview('flashcard');
              }}
              onOpenPronunciationQuiz={() => {
                void handleOpenMistakeReview('pronunciation');
              }}
              onOpenCertificate={() => setShowCertificateModal(true)}
              onOpenStreak={() => setShowStreakModal(true)}
              onOpenNotifications={() => setShowNotificationsModal(true)}
              onResetReviewCard={handleResetReviewCard}
              onRemoveReviewCard={handleRemoveReviewCard}
            />
          )}

          {route === 'tutor' && (
            <TutorView
              user={user}
              preferences={preferences}
              messages={messages}
              activeTopic={user.activeTopic}
              dueFocusPhrases={dueFocusPhrases}
              isOffline={isOffline}
              onMessagesReplaced={(nextMsgs, updatedUser) => {
                setMessages(nextMsgs);
                if (updatedUser) setUser(updatedUser);
              }}
              onTurnCompleted={({
                userMessage,
                tutorMessage,
                user: nextUser,
                reviewDeck: nextDeck,
                dueFocusPhrases: nextFocus,
                analytics: nextAnalytics,
                badges: nextBadges,
              }) => {
                setMessages((prev) => [...prev, userMessage, tutorMessage]);
                setUser(nextUser);
                setReviewDeck(nextDeck);
                if (nextFocus) setDueFocusPhrases(nextFocus);
                if (nextAnalytics) setAnalytics(nextAnalytics);
                if (nextBadges) setBadges(nextBadges);
                setStatsRefreshTick((t) => t + 1);
              }}
              onOpenStreak={() => setShowStreakModal(true)}
              onOpenNotifications={() => setShowNotificationsModal(true)}
            />
          )}

          {route === 'profile' && (
            <ProfileView
              user={user}
              preferences={preferences}
              badges={badges}
              activities={activities}
              analytics={analytics}
              dueReviewCount={dueReviewCount}
              preferencesOpenRequest={preferencesOpenRequest}
              isOnline={browserOnline}
              offlineMetrics={offlineMetrics}
              isSyncingOffline={isSyncingOffline}
              onSyncOfflineNow={() => {
                void flushOfflineQueue();
              }}
              onImportBackup={handleImportBackup}
              onEditProfile={() => setShowEditProfileModal(true)}
              onUpdatePreferences={(updates) => {
                void handleUpdatePreferences(updates);
              }}
              onSwitchLanguage={(lang) => {
                void handleUpdatePreferences({ targetLanguage: lang });
              }}
              onOpenOfflinePacks={() => setShowOfflinePacksModal(true)}
              onOpenMistakeReview={() => {
                void handleOpenMistakeReview();
              }}
              onOpenCalibration={() => setShowCalibrationModal(true)}
              onOpenCertificate={() => setShowCertificateModal(true)}
              onOpenStreak={() => setShowStreakModal(true)}
              onOpenNotifications={() => setShowNotificationsModal(true)}
            />
          )}
          </div>
        </Suspense>
      )}

      {showStreakModal && (
        <StreakModal
          user={user}
          analytics={analytics}
          onSelectDailyGoalMinutes={async (minutes) => {
            await handleUpdatePreferences({ dailyStudyGoalMinutes: minutes });
          }}
          onClose={() => setShowStreakModal(false)}
        />
      )}

      {showNotificationsModal && (
        <NotificationsModal
          notifications={notifications}
          onMarkAllRead={async () => {
            try {
              const data = await apiFetch<{ notifications: NotificationItem[] }>(
                '/api/notifications/read-all',
                { method: 'POST' }
              );
              setNotifications(data.notifications);
            } catch {
              // Ignore
            }
          }}
          onClose={() => setShowNotificationsModal(false)}
        />
      )}

      {showBrowseUnitsModal && (
        <BrowseUnitsModal
          lessons={lessons}
          cachedLessonIds={cachedLessonIds}
          onSelectLesson={handleSelectLesson}
          onClose={() => setShowBrowseUnitsModal(false)}
        />
      )}

      {showEditProfileModal && (
        <EditProfileModal
          user={user}
          onSave={async (updates) => {
            const data = await apiFetch<{
              user: UserProfile;
              preferences: AppPreferences;
              messages: TutorMessage[];
              analytics?: LearningAnalyticsDTO;
              badges?: BadgeItem[];
            }>('/api/profile', {
              method: 'PATCH',
              body: updates,
            });
            setUser(data.user);
            setPreferences(data.preferences);
            if (data.messages) setMessages(data.messages);
            if (data.analytics) setAnalytics(data.analytics);
            if (data.badges) setBadges(data.badges);
          }}
          onClose={() => setShowEditProfileModal(false)}
        />
      )}

      {showOfflinePacksModal && (
        <OfflinePacksModal
          user={user}
          preferences={preferences}
          cachedPackIds={cachedPackIds}
          isOnline={browserOnline}
          onTogglePack={handleTogglePack}
          onClose={() => setShowOfflinePacksModal(false)}
        />
      )}

      {showMistakeReviewModal && (
        <MistakeReviewModal
          deck={reviewDeck}
          preferences={preferences}
          targetLanguage={user.targetLanguage}
          isOnline={browserOnline}
          initialMode={reviewModalMode}
          onSubmitRating={handleSubmitReviewRating}
          onOpenDeckManager={() => navigateTo('stats')}
          onClose={() => setShowMistakeReviewModal(false)}
        />
      )}

      {showCalibrationModal && (
        <CalibrationModal
          user={user}
          preferences={preferences}
          onApplyCalibration={async ({ targetLanguage, learningGoal, cefrLevel }) => {
            try {
              const data = await apiFetch<{
                user: UserProfile;
                preferences: AppPreferences;
                messages: TutorMessage[];
                analytics?: LearningAnalyticsDTO;
                badges?: BadgeItem[];
              }>('/api/profile', {
                method: 'PATCH',
                body: { targetLanguage, learningGoal, cefrLevel },
              });
              setUser(data.user);
              setPreferences(data.preferences);
              if (data.messages) setMessages(data.messages);
              if (data.analytics) setAnalytics(data.analytics);
              if (data.badges) setBadges(data.badges);
              setSelectedLessonId(
                targetLanguage === 'English' ? 'lesson-en-phrasal' : 'lesson-subjunctive'
              );
            } catch (err) {
              setBannerError(
                err instanceof Error ? err.message : 'Unable to save calibration.'
              );
            }
          }}
          onClose={() => setShowCalibrationModal(false)}
        />
      )}

      {showCertificateModal && (
        <CertificateModal
          user={user}
          onClose={() => setShowCertificateModal(false)}
        />
      )}
    </Shell>
  );
}
