import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import {
  AUTHORITATIVE_LESSONS,
  AUTHORITATIVE_MISSIONS,
  AUTHORITATIVE_OFFLINE_PACKS,
} from './server/curriculumData.ts';
import {
  db,
  discoverVocabularyItems,
  ensureWorkspaceExists,
  exportWorkspaceBackup,
  getActivitiesForUser,
  getAnalyticsDTO,
  getBadgesForUser,
  getDueReviewCards,
  getLessonsForUser,
  getMessagesForUser,
  getNotificationsForUser,
  getPreferencesDTO,
  getPriorityDuePhrasesForTutor,
  getReviewDeckForUser,
  getReviewHistoryForUser,
  getReviewProgressForUser,
  getUpcomingReviewCounts,
  getUserProfileDTO,
  importWorkspaceBackup,
  normalizeTimezone,
  recordLearningEvent,
  recordSpacedRepetitionAttempt,
  recordStudyTimeHeartbeat,
  recordVocabularyPractice,
  removeReviewCardFromQueue,
  resetReviewCardSchedule,
  resolveBoundedEventTimestamp,
  syncWorkspaceDerivedFields,
  unsaveVocabularyPhrase,
  updateWorkspaceTimezoneIfProvided,
  upsertPhraseForReview,
} from './server/db.ts';
import {
  createRateLimiter,
  deriveCsrfTokenForWorkspace,
  getSessionSigningSecret,
  sanitizeText,
  securityHeadersMiddleware,
  signWorkspaceId,
  strictCorsMiddleware,
  timingSafeEqualStrings,
  verifyOriginOnMutation,
  verifySignedWorkspaceId,
} from './server/security.ts';
import {
  buildDemoSystemInstruction,
  buildIntentAwareDemoFallback,
  buildMultiTurnContents,
  buildTutorSystemInstruction,
  classifyGeminiApiError,
  extractGroundingSources,
  generateContentWithModelFallback,
  MAX_CONTEXT_MESSAGES,
  parseStructuredJson,
  parseTutorJsonResponse,
  preprocessTutorMessage,
  windowHistoryToMaxMessages,
} from './server/tutorIntelligence.ts';
import type { AccentOption, CEFRLevel, LearningGoal, TargetLanguage } from './src/types.ts';
import { evaluatePronunciationMatch } from './src/utils/pronunciation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;
const WORKSPACE_COOKIE_NAME = 'lf_workspace';

interface WorkspaceRequest extends Request {
  workspace?: {
    userId: string;
    csrfToken: string;
  };
}

function getGeminiProjectScope(): string {
  const projectId = (
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT ||
    process.env.GCP_PROJECT_ID ||
    process.env.FIREBASE_PROJECT_ID ||
    'default-project'
  ).trim();
  return projectId || 'default-project';
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function callTutorGeminiWithGroundingFallback(params: {
  ai: GoogleGenAI;
  contents: ReturnType<typeof buildMultiTurnContents>;
  systemInstruction: string;
  needsSearchGrounding: boolean;
  responseSchema: Record<string, unknown>;
}) {
  const projectScope = getGeminiProjectScope();

  if (params.needsSearchGrounding) {
    try {
      const { result: grounded, modelUsed } = await generateContentWithModelFallback({
        projectScope: `${projectScope}:search`,
        invoke: (model) =>
          params.ai.models.generateContent({
            model,
            contents: params.contents,
            config: {
              systemInstruction: params.systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              tools: [{ googleSearch: {} }],
            },
          }),
      });
      return { response: grounded, usedSearchGrounding: true, modelUsed };
    } catch (groundingErr) {
      const classified = classifyGeminiApiError(groundingErr);
      if (classified.isAuthOrKeyError) {
        throw groundingErr;
      }
      console.warn(
        'Google Search grounding skipped; falling back to structured tutor response:',
        groundingErr instanceof Error ? groundingErr.message : String(groundingErr)
      );
    }
  }

  const { result: structured, modelUsed } = await generateContentWithModelFallback({
    projectScope,
    invoke: (model) =>
      params.ai.models.generateContent({
        model,
        contents: params.contents,
        config: {
          systemInstruction: params.systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema,
        },
      }),
  });
  return { response: structured, usedSearchGrounding: false, modelUsed };
}

function setWorkspaceCookie(req: Request, res: Response, workspaceId: string): void {
  const signed = signWorkspaceId(workspaceId);
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
  const isHttps = req.secure || proto === 'https';

  const parts = [
    `${WORKSPACE_COOKIE_NAME}=${encodeURIComponent(signed)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${30 * 24 * 60 * 60}`,
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function resolveWorkspace(req: WorkspaceRequest, res: Response, next: NextFunction): void {
  const rawCookie = req.cookies?.[WORKSPACE_COOKIE_NAME];
  let workspaceId =
    typeof rawCookie === 'string' && rawCookie ? verifySignedWorkspaceId(rawCookie) : null;
  const hadValidCookie = Boolean(workspaceId);

  if (!workspaceId) {
    workspaceId = `ws-${crypto.randomUUID()}`;
    setWorkspaceCookie(req, res, workspaceId);
  }

  const requestedTz = req.get('x-timezone') || (typeof req.query.tz === 'string' ? req.query.tz : undefined);
  ensureWorkspaceExists(workspaceId, {
    timezone: requestedTz ? normalizeTimezone(requestedTz) : undefined,
  });
  if (requestedTz) {
    updateWorkspaceTimezoneIfProvided(workspaceId, requestedTz);
  }
  const csrfToken = deriveCsrfTokenForWorkspace(workspaceId);

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    if (!verifyOriginOnMutation(req)) {
      res.status(403).json({ error: 'Cross-site mutation blocked.' });
      return;
    }
    if (req.get('x-requested-with') !== 'LinguaFlow') {
      res.status(403).json({ error: 'Missing required request header.' });
      return;
    }
    const providedCsrf = req.get('x-csrf-token') || '';
    if (hadValidCookie && (!providedCsrf || !timingSafeEqualStrings(providedCsrf, csrfToken))) {
      res.status(403).json({ error: 'Invalid CSRF token. Please refresh and try again.' });
      return;
    }
  }

  req.workspace = { userId: workspaceId, csrfToken };
  next();
}

function requirePublicDemoOrigin(req: Request, res: Response, next: NextFunction): void {
  if (!verifyOriginOnMutation(req)) {
    res.status(403).json({ error: 'Cross-site request blocked.' });
    return;
  }
  if (req.get('x-requested-with') !== 'LinguaFlow') {
    res.status(403).json({ error: 'Missing required request header.' });
    return;
  }
  next();
}

// Global security headers & strict CORS
app.use(securityHeadersMiddleware);
app.use(strictCorsMiddleware);
app.use(cookieParser());
app.use(express.json({ limit: '4mb' }));

// Rate Limiters
const generalApiLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 120,
  keyPrefix: 'api',
});

const publicDemoLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  keyPrefix: 'demo',
});

const aiLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyPrefix: 'ai',
  keyExtractor: (req) => (req as WorkspaceRequest).workspace?.userId || req.ip || 'anon',
});

app.use('/api', generalApiLimiter);

// Zod Schemas
const TargetLanguageSchema = z.enum(['Spanish', 'English']);
const LearningGoalSchema = z.enum(['Travel', 'Career', 'Daily Life']);
const CEFRSchema = z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
const AccentSchema = z.enum([
  'Latin American Spanish',
  'Castilian Spanish',
  'North American English',
  'British English',
]);

const PreferencesPatchSchema = z
  .object({
    playbackSpeed: z.number().min(0.5).max(1.5).optional(),
    voicePitch: z.number().min(0.8).max(1.2).optional(),
    accent: AccentSchema.optional(),
    noiseReduction: z.boolean().optional(),
    dailyReminderTime: z.enum(['8:00 AM', '12:30 PM', '7:00 PM', '9:00 PM']).optional(),
    wifiOnlyDownloads: z.boolean().optional(),
    offlineModeSimulated: z.boolean().optional(),
    streakFreezeProtection: z.boolean().optional(),
    dailyStudyGoalMinutes: z.union([z.literal(10), z.literal(20), z.literal(30)]).optional(),
    dailyLessonGoal: z.union([z.literal(1), z.literal(3), z.literal(5)]).optional(),
    targetLanguage: TargetLanguageSchema.optional(),
    timezone: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

const ProfilePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    targetLanguage: TargetLanguageSchema.optional(),
    learningGoal: LearningGoalSchema.optional(),
    cefrLevel: CEFRSchema.optional(),
    dailyLessonGoal: z.union([z.literal(1), z.literal(3), z.literal(5)]).optional(),
    dailyStudyGoalMinutes: z.union([z.literal(10), z.literal(20), z.literal(30)]).optional(),
    reminderTime: z.enum(['8:00 AM', '12:30 PM', '7:00 PM', '9:00 PM']).optional(),
    timezone: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

const TutorMessageSchema = z
  .object({
    conversationId: z.string().trim().min(1).max(64).default('default'),
    userMessage: z.string().trim().min(1).max(800),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    history: z
      .array(
        z
          .object({
            sender: z.enum(['user', 'tutor']),
            text: z.string().trim().min(1).max(1000),
          })
          .strict()
      )
      .max(20)
      .optional(),
  })
  .strict();

const TutorHintSchema = z
  .object({
    conversationId: z.string().trim().min(1).max(64).default('default'),
  })
  .strict();

const TutorTranscribeSchema = z
  .object({
    audioBase64: z.string().min(10).max(4_000_000),
    mimeType: z.string().regex(/^audio\/[a-z0-9.+-]+$/i).max(60),
    targetLanguage: TargetLanguageSchema.optional(),
  })
  .strict();

const ReviewPronunciationSchema = z
  .object({
    targetPhrase: z.string().trim().min(1).max(240),
    targetLanguage: TargetLanguageSchema.optional(),
    audioBase64: z.string().min(10).max(4_000_000).optional(),
    mimeType: z.string().regex(/^audio\/[a-z0-9.+-]+$/i).max(60).optional(),
    spokenText: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .refine(
    (data) => Boolean((data.audioBase64 && data.mimeType) || data.spokenText),
    { message: 'Provide either an audio recording or spoken transcript.' }
  );

const DrillSchema = z
  .object({
    unitId: z.string().trim().min(1).max(64),
    userSentence: z.string().trim().min(1).max(500),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  })
  .strict();

const MissionSwitchSchema = z
  .object({
    missionId: z.string().trim().min(1).max(64),
  })
  .strict();

const PhraseToggleSchema = z
  .object({
    phrase: z.string().trim().min(1).max(240),
    translation: z.string().trim().min(1).max(240),
    note: z.string().trim().min(1).max(400),
  })
  .strict();

const LessonToggleSchema = z
  .object({
    field: z.enum(['saved', 'bookmarked']),
  })
  .strict();

const LessonCompleteSchema = z
  .object({
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    clientTimestamp: z.number().finite().optional(),
    timezone: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

const LessonExerciseStepSchema = z
  .object({
    stepId: z.string().trim().min(1).max(80),
    answer: z.string().trim().min(1).max(500),
    progressAfter: z.number().int().min(10).max(99).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    clientTimestamp: z.number().finite().optional(),
    timezone: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

const LessonProgressSchema = z
  .object({
    progress: z.number().int().min(1).max(99),
  })
  .strict();

const StudyTimeSchema = z
  .object({
    seconds: z.number().int().min(1).max(120),
    entityId: z.string().trim().min(1).max(64).optional(),
    idempotencyKey: z.string().trim().min(4).max(120),
    timezone: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

const VocabDiscoverSchema = z
  .object({
    unitId: z.string().trim().min(1).max(64),
  })
  .strict();

const VocabPracticeSchema = z
  .object({
    phrase: z.string().trim().min(1).max(240),
    translation: z.string().trim().max(240).optional(),
    note: z.string().trim().max(400).optional(),
    unitId: z.string().trim().max(64).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  })
  .strict();

const ReviewActionSchema = z
  .object({
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  })
  .strict();

const ReviewAttemptSchema = z
  .object({
    rating: z.enum(['Again', 'Hard', 'Good', 'Easy']),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    clientTimestamp: z.number().finite().optional(),
    timezone: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

const PortableBackupSchema = z
  .object({
    format: z.literal('linguaflow-workspace-backup'),
    version: z.literal(1),
    exportedAt: z.string().max(64),
    profile: z
      .object({
        name: z.string().trim().min(1).max(60),
        targetLanguage: TargetLanguageSchema,
        learningGoal: LearningGoalSchema,
        cefrLevel: CEFRSchema,
        dailyLessonGoal: z.number().int().min(1).max(10),
        dailyStudyGoalMinutes: z.number().int().min(5).max(180),
        reminderTime: z.string().trim().min(1).max(32),
        timezone: z.string().trim().min(1).max(80),
        activeTopic: z.string().trim().min(1).max(160),
      })
      .strict(),
    preferences: z
      .object({
        playbackSpeed: z.number().min(0.5).max(1.5),
        voicePitch: z.number().min(0.8).max(1.2),
        accent: AccentSchema,
        noiseReduction: z.boolean(),
        dailyReminderTime: z.string().trim().min(1).max(32),
        wifiOnlyDownloads: z.boolean(),
        offlineModeSimulated: z.boolean().optional(),
        streakFreezeProtection: z.boolean(),
        downloadedPackIds: z.array(z.string().max(64)).max(50),
      })
      .strict(),
    lessonProgress: z
      .array(
        z
          .object({
            lessonId: z.string().max(80),
            progress: z.number().min(0).max(100),
            saved: z.boolean(),
            bookmarked: z.boolean(),
            completedAt: z.string().max(64).nullable(),
          })
          .strict()
      )
      .max(200),
    vocabularyStates: z
      .array(
        z
          .object({
            phrase: z.string().trim().min(1).max(240),
            translation: z.string().max(240),
            note: z.string().max(400),
            source: z.string().max(64),
            discoveredAt: z.number().nullable(),
            saved: z.boolean(),
            savedAt: z.number().nullable(),
            practicedCount: z.number().min(0),
            lastPracticedAt: z.number().nullable(),
            mastered: z.boolean(),
            masteredAt: z.number().nullable(),
            nextReviewAt: z.number().nullable(),
            lastReviewedAt: z.number().nullable(),
            intervalDays: z.number().min(0),
            easeFactor: z.number().min(1.3),
            reviewCount: z.number().min(0),
            consecutiveCorrect: z.number().min(0),
            lastRating: z.enum(['Again', 'Hard', 'Good', 'Easy']).nullable(),
          })
          .strict()
      )
      .max(2000),
    reviewHistory: z
      .array(
        z
          .object({
            phrase: z.string().trim().min(1).max(240),
            rating: z.enum(['Again', 'Hard', 'Good', 'Easy']),
            wasCorrect: z.boolean(),
            previousIntervalDays: z.number().min(0),
            newIntervalDays: z.number().min(0),
            previousEaseFactor: z.number().min(1.3),
            newEaseFactor: z.number().min(1.3),
            previousNextReviewAt: z.number().nullable(),
            newNextReviewAt: z.number(),
            localDate: z.string().max(16),
            reviewedAt: z.number(),
          })
          .strict()
      )
      .max(5000),
    learningEvents: z
      .array(
        z
          .object({
            eventType: z.string().max(40),
            entityId: z.string().max(120).nullable(),
            durationSeconds: z.number().min(0).max(3600),
            isCorrect: z.boolean().nullable(),
            localDate: z.string().max(16),
            createdAt: z.number(),
            idempotencyKey: z.string().max(160).nullable(),
          })
          .strict()
      )
      .max(10000),
  })
  .strict();

const PublicDemoChatSchema = z
  .object({
    message: z.string().trim().min(1).max(300),
    turnIndex: z.number().int().min(1).max(3),
    history: z
      .array(
        z
          .object({
            sender: z.enum(['user', 'tutor']),
            text: z.string().trim().min(1).max(600),
          })
          .strict()
      )
      .max(10)
      .optional(),
  })
  .strict();

// Public Health
app.get('/api/health', (_req, res) => {
  try {
    const row = db.prepare('SELECT 1 AS ok').get() as { ok?: number } | undefined;
    if (row?.ok !== 1) {
      res.status(503).json({ ok: false, service: 'linguaflow-api', database: 'unavailable' });
      return;
    }
    res.json({ ok: true, service: 'linguaflow-api', database: 'ok' });
  } catch {
    res.status(503).json({ ok: false, service: 'linguaflow-api', database: 'unavailable' });
  }
});

// Sandboxed Public 3-Turn Demo with Mateo
app.post('/api/public/demo-chat', publicDemoLimiter, requirePublicDemoOrigin, async (req, res) => {
  const parsed = PublicDemoChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please send a short Spanish or English message (1–300 chars).' });
    return;
  }

  const cleanMsg = sanitizeText(parsed.data.message, 300);
  const turn = parsed.data.turnIndex;
  const cleanHistory = windowHistoryToMaxMessages(
    (parsed.data.history ?? []).map((h) => ({
      sender: h.sender,
      text: sanitizeText(h.text, 600),
    })),
    MAX_CONTEXT_MESSAGES
  );
  const analysis = preprocessTutorMessage({
    message: cleanMsg,
    history: cleanHistory,
    activeTopic: 'Madrid Central Market',
    targetLanguage: 'Spanish',
  });
  const ai = getGeminiClient();

  if (ai) {
    try {
      const contents = buildMultiTurnContents(cleanHistory, cleanMsg, MAX_CONTEXT_MESSAGES);
      const systemInstruction = buildDemoSystemInstruction(analysis);
      const { response, usedSearchGrounding, modelUsed } = await callTutorGeminiWithGroundingFallback({
        ai,
        contents,
        systemInstruction,
        needsSearchGrounding: analysis.needsSearchGrounding,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: { type: Type.STRING },
            translation: { type: Type.STRING },
            grammarTip: { type: Type.STRING },
            pronunciationTip: { type: Type.STRING },
          },
          required: ['reply', 'translation', 'grammarTip', 'pronunciationTip'],
        },
      });
      console.info(`[Gemini] public/demo-chat served by ${modelUsed}`);

      const out = parseTutorJsonResponse<{
        reply?: string;
        translation?: string;
        grammarTip?: string;
        pronunciationTip?: string;
      }>(response.text);
      const groundingSources = usedSearchGrounding ? extractGroundingSources(response) : [];

      if (out.reply) {
        res.json({
          reply: sanitizeText(out.reply, 600),
          translation: sanitizeText(out.translation || '', 600),
          grammarTip: sanitizeText(out.grammarTip || '', 300),
          pronunciationTip: sanitizeText(out.pronunciationTip || '', 240),
          groundingSources: groundingSources.length > 0 ? groundingSources : undefined,
        });
        return;
      }
    } catch (err) {
      console.error(
        'Public demo Gemini fallback triggered:',
        err instanceof Error ? err.message : 'Unexpected error'
      );
    }
  }

  res.json(buildIntentAwareDemoFallback(cleanMsg, turn, analysis));
});

// Learn Dashboard DTO (No login required — auto-provisions persistent workspace cookie)
app.get('/api/learn/dashboard', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const userId = req.workspace!.userId;
  const user = getUserProfileDTO(userId)!;
  const preferences = getPreferencesDTO(userId);
  const lessons = getLessonsForUser(userId);
  const reviewDeck = getReviewDeckForUser(userId);
  const messages = getMessagesForUser(userId);
  const notifications = getNotificationsForUser(userId);
  const activities = getActivitiesForUser(userId);
  const analytics = getAnalyticsDTO(userId);
  const badges = getBadgesForUser(user, analytics);
  const dueFocusPhrases = getPriorityDuePhrasesForTutor(userId, 5);

  res.json({
    user,
    preferences,
    lessons,
    reviewDeck,
    messages,
    notifications,
    activities,
    badges,
    analytics,
    dueFocusPhrases,
    csrfToken: req.workspace!.csrfToken,
  });
});

// Real Study-Time & Vocabulary Discovery/Practice Tracking (Idempotent)
app.post('/api/analytics/study-time', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const parsed = StudyTimeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid study time payload.' });
    return;
  }

  const userId = req.workspace!.userId;
  const result = recordStudyTimeHeartbeat({
    workspaceId: userId,
    seconds: parsed.data.seconds,
    entityId: parsed.data.entityId,
    idempotencyKey: parsed.data.idempotencyKey,
    timezone: parsed.data.timezone,
  });

  const analytics = getAnalyticsDTO(userId);
  const user = getUserProfileDTO(userId)!;
  res.json({
    ...result,
    user,
    analytics,
    badges: getBadgesForUser(user, analytics),
  });
});

app.post('/api/analytics/vocab/discover', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const parsed = VocabDiscoverSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid unitId.' });
    return;
  }

  const userId = req.workspace!.userId;
  const lesson = AUTHORITATIVE_LESSONS.find((l) => l.id === parsed.data.unitId);
  if (!lesson) {
    res.status(404).json({ error: 'Lesson unit not found.' });
    return;
  }

  const items = [
    ...lesson.vocabulary.map((v) => ({
      phrase: v.spanish,
      translation: v.english,
      note: v.example,
      source: 'lesson',
    })),
    ...lesson.highlightedPhrases.map((hp) => ({
      phrase: hp.phrase,
      translation: hp.translation,
      note: hp.contextNote,
      source: 'lesson',
    })),
  ];

  let discoveredCount = 0;
  db.exec('BEGIN');
  try {
    discoveredCount = discoverVocabularyItems({
      workspaceId: userId,
      items,
      entityId: lesson.id,
    });
    db.prepare(
      `INSERT INTO workspace_lesson_progress (workspace_id, lesson_id, progress)
       VALUES (?, ?, 10)
       ON CONFLICT(workspace_id, lesson_id) DO UPDATE SET progress = MAX(progress, 10)`
    ).run(userId, lesson.id);
    syncWorkspaceDerivedFields(userId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const analytics = getAnalyticsDTO(userId);
  const user = getUserProfileDTO(userId)!;
  res.json({
    discoveredCount,
    lessons: getLessonsForUser(userId),
    user,
    analytics,
  });
});

app.post('/api/analytics/vocab/practice', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const parsed = VocabPracticeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid vocabulary practice payload.' });
    return;
  }

  const userId = req.workspace!.userId;
  const { practiced } = recordVocabularyPractice({
    workspaceId: userId,
    phrase: sanitizeText(parsed.data.phrase, 240),
    translation: sanitizeText(parsed.data.translation || '', 240),
    note: sanitizeText(parsed.data.note || '', 400),
    entityId: parsed.data.unitId ? sanitizeText(parsed.data.unitId, 64) : undefined,
    idempotencyKey: parsed.data.idempotencyKey,
  });

  const analytics = getAnalyticsDTO(userId);
  const user = getUserProfileDTO(userId)!;
  res.json({
    practiced,
    user,
    analytics,
    badges: getBadgesForUser(user, analytics),
  });
});

// Lesson Partial Progress & Idempotent Completion (No Fake Study-Minute Jumps)
app.post('/api/lessons/:unitId/progress', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const parsed = LessonProgressSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid progress value.' });
    return;
  }
  const userId = req.workspace!.userId;
  const unitId = sanitizeText(req.params.unitId, 64);
  const lesson = AUTHORITATIVE_LESSONS.find((l) => l.id === unitId);
  if (!lesson) {
    res.status(404).json({ error: 'Lesson unit not found.' });
    return;
  }

  db.prepare(
    `INSERT INTO workspace_lesson_progress (workspace_id, lesson_id, progress)
     VALUES (?, ?, ?)
     ON CONFLICT(workspace_id, lesson_id) DO UPDATE SET progress = MAX(progress, excluded.progress)`
  ).run(userId, unitId, parsed.data.progress);

  res.json({ lessons: getLessonsForUser(userId) });
});

app.post('/api/lessons/:unitId/complete', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const parsed = LessonCompleteSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid lesson completion payload.' });
    return;
  }

  const userId = req.workspace!.userId;
  const unitId = sanitizeText(req.params.unitId, 64);
  const lesson = AUTHORITATIVE_LESSONS.find((l) => l.id === unitId);
  if (!lesson) {
    res.status(404).json({ error: 'Lesson unit not found.' });
    return;
  }

  const user = getUserProfileDTO(userId)!;
  const existing = db
    .prepare('SELECT progress FROM workspace_lesson_progress WHERE workspace_id = ? AND lesson_id = ?')
    .get(userId, unitId) as { progress: number } | undefined;

  const alreadyCompleted = existing?.progress === 100;
  const eventMs = resolveBoundedEventTimestamp(parsed.data.clientTimestamp);

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO workspace_lesson_progress (workspace_id, lesson_id, progress, completed_at)
       VALUES (?, ?, 100, ?)
       ON CONFLICT(workspace_id, lesson_id) DO UPDATE SET progress = 100, completed_at = COALESCE(completed_at, excluded.completed_at)`
    ).run(userId, unitId, new Date(eventMs).toISOString());

    const vocabItems = [
      ...lesson.vocabulary.map((v) => ({
        phrase: v.spanish,
        translation: v.english,
        note: v.example,
        source: 'lesson',
      })),
      ...lesson.highlightedPhrases.map((hp) => ({
        phrase: hp.phrase,
        translation: hp.translation,
        note: hp.contextNote,
        source: 'lesson',
      })),
    ];

    discoverVocabularyItems({
      workspaceId: userId,
      items: vocabItems,
      entityId: unitId,
      nowMs: eventMs,
      timezone: parsed.data.timezone,
    });

    const evt = recordLearningEvent({
      workspaceId: userId,
      eventType: 'lesson_completed',
      entityId: unitId,
      idempotencyKey: `lesson_complete:${unitId}`,
      createdAt: eventMs,
      timezone: parsed.data.timezone,
    });

    if (!alreadyCompleted && evt.inserted) {
      db.prepare('INSERT INTO workspace_activities (id, workspace_id, text, created_at) VALUES (?, ?, ?, ?)').run(
        `act-${crypto.randomUUID()}`,
        userId,
        `${user.name} completed unit ${lesson.title}`,
        eventMs
      );
    }

    syncWorkspaceDerivedFields(userId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const nextUser = getUserProfileDTO(userId)!;
  const analytics = getAnalyticsDTO(userId);
  res.json({
    user: nextUser,
    lessons: getLessonsForUser(userId),
    activities: getActivitiesForUser(userId),
    analytics,
    badges: getBadgesForUser(nextUser, analytics),
  });
});

// Guided Multi-Step Lesson Exercise Grading (Fill-Blank, Listening, AI Production)
app.post('/api/lessons/:unitId/exercise-step', resolveWorkspace, async (req: WorkspaceRequest, res) => {
  const parsed = LessonExerciseStepSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide an answer before submitting this step.' });
    return;
  }

  const userId = req.workspace!.userId;
  const unitId = sanitizeText(req.params.unitId, 64);
  const lesson = AUTHORITATIVE_LESSONS.find((l) => l.id === unitId);
  if (!lesson) {
    res.status(404).json({ error: 'Lesson unit not found.' });
    return;
  }

  const exercise = lesson.exercises.find((e) => e.id === parsed.data.stepId);
  if (!exercise) {
    res.status(404).json({ error: 'Exercise step not found.' });
    return;
  }

  const user = getUserProfileDTO(userId)!;
  const cleanAnswer = sanitizeText(parsed.data.answer, 500);
  const eventMs = resolveBoundedEventTimestamp(parsed.data.clientTimestamp);
  const idempKey = parsed.data.idempotencyKey
    ? `step:${parsed.data.idempotencyKey}`
    : null;

  let isCorrect = false;
  let correctedText = '';
  let feedback = exercise.explanation;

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

    isCorrect = exactMatch || foldMatch;
    correctedText = exercise.acceptableAnswers?.[0] || cleanAnswer;
    if (exactMatch) {
      feedback = `Exact match! ${exercise.explanation}`;
    } else if (foldMatch) {
      feedback = `Correct choice (watch the accent mark: "${correctedText}"). ${exercise.explanation}`;
    } else {
      feedback = `Expected "${correctedText}". ${exercise.explanation}`;
    }
  } else if (exercise.type === 'listening') {
    const options = exercise.options || [];
    const expectedIndex = Number(exercise.correctOptionIndex ?? 0);
    const expectedOption = options[expectedIndex] || '';
    const parsedIdx = Number(cleanAnswer);
    if (Number.isInteger(parsedIdx) && String(parsedIdx) === cleanAnswer) {
      isCorrect = parsedIdx === expectedIndex;
    } else {
      isCorrect = cleanAnswer.toLowerCase() === expectedOption.toLowerCase();
    }
    correctedText = expectedOption;
    feedback = isCorrect
      ? `Spot on! ${exercise.explanation}`
      : `Not quite — the audio corresponds to "${expectedOption}". ${exercise.explanation}`;
  } else {
    // 'production' step evaluated via Gemini
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }
    const tutorName = lesson.language === 'English' ? 'Clara' : 'Mateo';
    try {
      const { result: response, modelUsed } = await generateContentWithModelFallback({
        projectScope: getGeminiProjectScope(),
        invoke: (model) =>
          ai.models.generateContent({
            model,
            contents: `Lesson: ${lesson.title} (${lesson.cefrLevel}, ${lesson.language}). Prompt: "${exercise.prompt}". Target structure: "${exercise.targetPhrase || ''}". Student response: "${cleanAnswer}".`,
            config: {
              systemInstruction: `You are ${tutorName}, a ${lesson.language} coach. Evaluate whether the student sentence answers the prompt clearly and grammatically at ${lesson.cefrLevel} level. Return JSON with isCorrect (boolean), correctedPhrase (polished natural ${lesson.language} version), and feedback (1 concise coaching sentence).`,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  isCorrect: { type: Type.BOOLEAN },
                  correctedPhrase: { type: Type.STRING },
                  feedback: { type: Type.STRING },
                },
                required: ['isCorrect', 'correctedPhrase', 'feedback'],
              },
            },
          }),
      });
      console.info(`[Gemini] lessons/evaluate-exercise served by ${modelUsed}`);
      const raw = parseStructuredJson<{
        isCorrect?: boolean;
        correctedPhrase?: string;
        feedback?: string;
      }>(response.text);
      if (!raw) {
        res.status(502).json({ error: `${tutorName} returned an incomplete evaluation. Please try again.` });
        return;
      }
      isCorrect = Boolean(raw.isCorrect);
      correctedText = sanitizeText(raw.correctedPhrase || cleanAnswer, 400);
      feedback = sanitizeText(raw.feedback || exercise.explanation, 400);
    } catch (err) {
      const mapped = classifyGeminiApiError(err, tutorName);
      console.error('Exercise production evaluation error:', mapped.message);
      res.status(mapped.status).json({ error: mapped.message });
      return;
    }
  }

  const practicePhrase = sanitizeText(
    exercise.targetPhrase || correctedText || cleanAnswer,
    240
  );

  db.exec('BEGIN');
  try {
    recordLearningEvent({
      workspaceId: userId,
      eventType: 'exercise_attempt',
      entityId: `${lesson.id}:${exercise.id}`,
      isCorrect,
      idempotencyKey: idempKey,
      createdAt: eventMs,
      timezone: parsed.data.timezone,
    });

    if (practicePhrase) {
      recordVocabularyPractice({
        workspaceId: userId,
        phrase: practicePhrase,
        note: feedback,
        entityId: lesson.id,
        idempotencyKey: parsed.data.idempotencyKey
          ? `step_prac:${parsed.data.idempotencyKey}`
          : undefined,
        queueForReview: !isCorrect,
        nowMs: eventMs,
        timezone: parsed.data.timezone,
      });
    }

    if (parsed.data.progressAfter) {
      db.prepare(
        `INSERT INTO workspace_lesson_progress (workspace_id, lesson_id, progress)
         VALUES (?, ?, ?)
         ON CONFLICT(workspace_id, lesson_id) DO UPDATE SET progress = MAX(progress, excluded.progress)`
      ).run(userId, lesson.id, parsed.data.progressAfter);
    }

    syncWorkspaceDerivedFields(userId);
    db.exec('COMMIT');
  } catch (dbErr) {
    db.exec('ROLLBACK');
    console.error('Exercise step persistence error:', dbErr);
    res.status(500).json({ error: 'Unable to save exercise progress right now. Please try again.' });
    return;
  }

  const analytics = getAnalyticsDTO(userId);
  const nextUser = getUserProfileDTO(userId)!;
  res.json({
    stepId: exercise.id,
    isCorrect,
    correctedText,
    feedback,
    lessons: getLessonsForUser(userId),
    user: nextUser,
    analytics,
    badges: getBadgesForUser(nextUser, analytics),
  });
});

app.post('/api/lessons/:unitId/toggle', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const userId = req.workspace!.userId;
  const unitId = sanitizeText(req.params.unitId, 64);
  const parsed = LessonToggleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid toggle field.' });
    return;
  }

  const lesson = AUTHORITATIVE_LESSONS.find((l) => l.id === unitId);
  if (!lesson) {
    res.status(404).json({ error: 'Lesson not found.' });
    return;
  }

  const col = parsed.data.field === 'saved' ? 'saved' : 'bookmarked';
  db.prepare(
    `INSERT INTO workspace_lesson_progress (workspace_id, lesson_id, ${col})
     VALUES (?, ?, 1)
     ON CONFLICT(workspace_id, lesson_id) DO UPDATE SET ${col} = CASE WHEN ${col} = 1 THEN 0 ELSE 1 END`
  ).run(userId, unitId);

  res.json({ lessons: getLessonsForUser(userId) });
});

// Lesson AI Drill
app.post('/api/lesson/drill', resolveWorkspace, aiLimiter, async (req: WorkspaceRequest, res) => {
  const parsed = DrillSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please write a practice sentence before submitting.' });
    return;
  }

  const userId = req.workspace!.userId;
  const user = getUserProfileDTO(userId)!;
  const lesson = AUTHORITATIVE_LESSONS.find((l) => l.id === parsed.data.unitId);
  if (!lesson) {
    res.status(404).json({ error: 'Lesson unit not found.' });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const tutorName = user.targetLanguage === 'English' ? 'Clara' : 'Mateo';
  const userSentence = sanitizeText(parsed.data.userSentence, 500);
  let isCorrect = false;
  let correctedPhrase = userSentence;
  let feedback = 'Nice effort! Keep practicing this structure.';

  try {
    const { result: response, modelUsed } = await generateContentWithModelFallback({
      projectScope: getGeminiProjectScope(),
      invoke: (model) =>
        ai.models.generateContent({
          model,
          contents: `Lesson: ${lesson.title} (${user.level}, ${user.targetLanguage}). Student practice sentence: "${userSentence}". Evaluate grammar, mood/tense choice, and naturalness.`,
          config: {
            systemInstruction: `You are ${tutorName}, a ${user.targetLanguage} grammar coach. Evaluate the student sentence concisely, noting whether it is accurate, giving a corrected/polished version in ${user.targetLanguage}, and a 1-sentence explanation.`,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                isCorrect: { type: Type.BOOLEAN },
                correctedSpanish: { type: Type.STRING },
                feedback: { type: Type.STRING },
              },
              required: ['isCorrect', 'correctedSpanish', 'feedback'],
            },
          },
        }),
    });
    console.info(`[Gemini] lessons/practice-sentence served by ${modelUsed}`);

    const raw = parseStructuredJson<{
      isCorrect?: boolean;
      correctedSpanish?: string;
      feedback?: string;
    }>(response.text);
    if (!raw) {
      res.status(502).json({ error: `${tutorName} returned an incomplete drill check. Please try again.` });
      return;
    }

    isCorrect = Boolean(raw.isCorrect);
    correctedPhrase = sanitizeText(raw.correctedSpanish || userSentence, 400);
    feedback = sanitizeText(raw.feedback || 'Nice effort! Keep practicing this structure.', 400);
  } catch (err) {
    const mapped = classifyGeminiApiError(err, tutorName);
    console.error('Lesson drill error:', mapped.message);
    res.status(mapped.status).json({ error: mapped.message });
    return;
  }

  const nowMs = Date.now();
  const idemp = parsed.data.idempotencyKey ? `drill:${parsed.data.idempotencyKey}` : null;

  db.exec('BEGIN');
  try {
    recordLearningEvent({
      workspaceId: userId,
      eventType: 'exercise_attempt',
      entityId: lesson.id,
      isCorrect,
      idempotencyKey: idemp,
      createdAt: nowMs,
    });

    recordVocabularyPractice({
      workspaceId: userId,
      phrase: correctedPhrase,
      note: feedback,
      entityId: lesson.id,
      idempotencyKey: parsed.data.idempotencyKey ? `drill_prac:${parsed.data.idempotencyKey}` : undefined,
      queueForReview: !isCorrect,
      nowMs,
    });

    syncWorkspaceDerivedFields(userId, nowMs);
    db.exec('COMMIT');
  } catch (dbErr) {
    db.exec('ROLLBACK');
    console.error('Lesson drill persistence error:', dbErr);
    res.status(500).json({ error: 'Unable to save drill result right now. Please try again.' });
    return;
  }

  const analytics = getAnalyticsDTO(userId, nowMs);
  const nextUser = getUserProfileDTO(userId, nowMs)!;
  res.json({
    isCorrect,
    correctedSpanish: correctedPhrase,
    feedback,
    user: nextUser,
    analytics,
    badges: getBadgesForUser(nextUser, analytics),
  });
});

// Unlimited AI Tutor Messaging
app.post('/api/tutor/message', resolveWorkspace, aiLimiter, async (req: WorkspaceRequest, res) => {
  const parsed = TutorMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid message.', retryable: false });
    return;
  }

  const userId = req.workspace!.userId;
  const tutorIdempKey = parsed.data.idempotencyKey ? `tutor:${parsed.data.idempotencyKey}` : null;

  // Idempotent replay check: avoid duplicate Gemini calls or chat bubbles on network retry
  if (tutorIdempKey) {
    const alreadyRecorded = db
      .prepare('SELECT 1 FROM workspace_learning_events WHERE workspace_id = ? AND idempotency_key = ?')
      .get(userId, tutorIdempKey);
    if (alreadyRecorded) {
      const existingMsgs = getMessagesForUser(userId, parsed.data.conversationId);
      const lastTutor = [...existingMsgs].reverse().find((m) => m.sender === 'tutor');
      const lastUser = [...existingMsgs].reverse().find((m) => m.sender === 'user');
      if (lastUser && lastTutor) {
        const analytics = getAnalyticsDTO(userId);
        const nextUser = getUserProfileDTO(userId)!;
        res.json({
          userMessage: lastUser,
          tutorMessage: lastTutor,
          user: nextUser,
          reviewDeck: getReviewDeckForUser(userId),
          dueFocusPhrases: getPriorityDuePhrasesForTutor(userId, 5),
          analytics,
          badges: getBadgesForUser(nextUser, analytics),
        });
        return;
      }
    }
  }

  const user = getUserProfileDTO(userId)!;
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets.',
      retryable: false,
    });
    return;
  }

  const cleanUserText = sanitizeText(parsed.data.userMessage, 800);
  const prefs = getPreferencesDTO(userId);
  const tutorName: 'Mateo' | 'Clara' = user.targetLanguage === 'English' ? 'Clara' : 'Mateo';
  const storedHistory = getMessagesForUser(userId, parsed.data.conversationId).map((m) => ({
    sender: m.sender,
    text: m.text,
  }));
  const clientHistory = (parsed.data.history ?? []).map((m) => ({
    sender: m.sender,
    text: sanitizeText(m.text, 1000),
  }));
  const recentHistory = windowHistoryToMaxMessages(
    storedHistory.length > 0 ? storedHistory : clientHistory,
    MAX_CONTEXT_MESSAGES
  );
  const dueFocusPhrases = getPriorityDuePhrasesForTutor(userId, 5);

  // Message Pre-processor: classify user intent & inject dynamic system instruction at top
  const analysis = preprocessTutorMessage({
    message: cleanUserText,
    history: recentHistory,
    activeTopic: user.activeTopic,
    targetLanguage: user.targetLanguage,
  });

  const contents = buildMultiTurnContents(recentHistory, cleanUserText, MAX_CONTEXT_MESSAGES);

  const systemInstruction = buildTutorSystemInstruction({
    tutorName,
    learnerName: user.name,
    targetLanguage: user.targetLanguage,
    levelLabel: user.level,
    cefrLevel: user.cefrLevel,
    accent: prefs.accent,
    activeTopic: user.activeTopic,
    dueFocusPhrases,
    analysis,
  });

  let replyText = '';
  let grammarTip = '';
  let pronunciationTip = '';
  let correctedPhrase = '';
  let translation = '';
  let groundingSources: ReturnType<typeof extractGroundingSources> = [];

  try {
    const { response, usedSearchGrounding, modelUsed } = await callTutorGeminiWithGroundingFallback({
      ai,
      contents,
      systemInstruction,
      needsSearchGrounding: analysis.needsSearchGrounding,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: { type: Type.STRING },
          grammarTip: { type: Type.STRING },
          pronunciationTip: { type: Type.STRING },
          correctedPhrase: { type: Type.STRING },
          translation: { type: Type.STRING },
        },
        required: ['reply', 'grammarTip', 'pronunciationTip', 'correctedPhrase', 'translation'],
      },
    });
    console.info(`[Gemini] tutor/message served by ${modelUsed}`);

    const parsedAi = parseTutorJsonResponse<{
      reply?: string;
      grammarTip?: string;
      pronunciationTip?: string;
      correctedPhrase?: string;
      translation?: string;
    }>(response.text);
    groundingSources = usedSearchGrounding ? extractGroundingSources(response) : [];

    replyText = sanitizeText(
      parsedAi.reply ||
        (user.targetLanguage === 'English'
          ? 'That sounds great! Could you tell me a little more?'
          : '¡Muy bien! Cuéntame un poco más sobre eso en español.'),
      1000
    );
    grammarTip = sanitizeText(parsedAi.grammarTip || '', 400);
    pronunciationTip = sanitizeText(parsedAi.pronunciationTip || '', 300);
    correctedPhrase = sanitizeText(parsedAi.correctedPhrase || '', 240);
    translation = sanitizeText(parsedAi.translation || '', 1000);
  } catch (err) {
    const mapped = classifyGeminiApiError(err, tutorName);
    console.error('Tutor chat error:', mapped.message);
    res.status(mapped.status).json({ error: mapped.message, retryable: mapped.retryable });
    return;
  }

  const nowMs = Date.now();
  const timeLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const userMsgId = `u-${crypto.randomUUID()}`;
  const tutorMsgId = `t-${crypto.randomUUID()}`;

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO workspace_tutor_messages (id, workspace_id, conversation_id, sender, text, timestamp_label, created_at)
       VALUES (?, ?, ?, 'user', ?, ?, ?)`
    ).run(userMsgId, userId, parsed.data.conversationId, cleanUserText, timeLabel, nowMs);

    db.prepare(
      `INSERT INTO workspace_tutor_messages (id, workspace_id, conversation_id, sender, text, grammar_tip, pronunciation_tip, corrected_phrase, translation, grounding_sources, timestamp_label, created_at)
       VALUES (?, ?, ?, 'tutor', ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      tutorMsgId,
      userId,
      parsed.data.conversationId,
      replyText,
      grammarTip || null,
      pronunciationTip || null,
      correctedPhrase || null,
      translation || null,
      groundingSources.length > 0 ? JSON.stringify(groundingSources) : null,
      timeLabel,
      nowMs + 1
    );

    recordLearningEvent({
      workspaceId: userId,
      eventType: 'tutor_turn',
      entityId: parsed.data.conversationId,
      idempotencyKey: tutorIdempKey,
      createdAt: nowMs,
    });

    if (correctedPhrase) {
      const existingRev = db
        .prepare('SELECT id FROM workspace_review_deck WHERE workspace_id = ? AND lower(phrase) = lower(?)')
        .get(userId, correctedPhrase) as { id: string } | undefined;

      if (existingRev) {
        db.prepare('UPDATE workspace_review_deck SET mastered = 0, note = ? WHERE id = ? AND workspace_id = ?').run(
          grammarTip || pronunciationTip || 'Synced from live Tutor feedback.',
          existingRev.id,
          userId
        );
      } else {
        db.prepare(
          `INSERT INTO workspace_review_deck (id, workspace_id, phrase, translation, note, source, mastered, created_at)
           VALUES (?, ?, ?, ?, ?, 'Tutor Correction', 0, ?)`
        ).run(
          `rev-${crypto.randomUUID()}`,
          userId,
          correctedPhrase,
          translation || 'Polished expression from Tutor session',
          grammarTip || pronunciationTip || 'Synced from live Tutor feedback.',
          nowMs
        );
      }

      // Track corrected phrase as discovered/reviewable only — NEVER automatically mastered
      upsertPhraseForReview({
        workspaceId: userId,
        phrase: correctedPhrase,
        translation: translation || 'Polished expression from Tutor session',
        note: grammarTip || pronunciationTip || 'Synced from live Tutor feedback.',
        source: 'Tutor Correction',
        markSaved: false,
        resetForReview: true,
        nowMs,
      });
    }

    syncWorkspaceDerivedFields(userId, nowMs);
    db.exec('COMMIT');
  } catch (dbErr) {
    db.exec('ROLLBACK');
    console.error('Tutor persistence error:', dbErr);
    res.status(500).json({ error: 'Unable to save tutor conversation right now. Please try again.' });
    return;
  }

  const analytics = getAnalyticsDTO(userId);
  const nextUser = getUserProfileDTO(userId)!;
  res.json({
    userMessage: {
      id: userMsgId,
      sender: 'user',
      text: cleanUserText,
      timestamp: timeLabel,
    },
    tutorMessage: {
      id: tutorMsgId,
      sender: 'tutor',
      text: replyText,
      grammarTip: grammarTip || undefined,
      pronunciationTip: pronunciationTip || undefined,
      correctedPhrase: correctedPhrase || undefined,
      translation: translation || undefined,
      groundingSources: groundingSources.length > 0 ? groundingSources : undefined,
      timestamp: timeLabel,
    },
    user: nextUser,
    reviewDeck: getReviewDeckForUser(userId),
    dueFocusPhrases: getPriorityDuePhrasesForTutor(userId, 5),
    analytics,
    badges: getBadgesForUser(nextUser, analytics),
  });
});

app.post('/api/tutor/hint', resolveWorkspace, aiLimiter, async (req: WorkspaceRequest, res) => {
  const parsed = TutorHintSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid hint request.' });
    return;
  }

  const userId = req.workspace!.userId;
  const user = getUserProfileDTO(userId)!;
  const tutorName: 'Mateo' | 'Clara' = user.targetLanguage === 'English' ? 'Clara' : 'Mateo';
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  try {
    const history = getMessagesForUser(userId, parsed.data.conversationId).slice(-6);
    const recentSummary = history
      .map((m) => `${m.sender === 'user' ? user.name : 'Tutor'}: ${m.text}`)
      .join('\n');
    const { result: response, modelUsed } = await generateContentWithModelFallback({
      projectScope: getGeminiProjectScope(),
      invoke: (model) =>
        ai.models.generateContent({
          model,
          contents: `Target language: ${user.targetLanguage} (${user.level}). Scenario: ${user.activeTopic}.\nRecent conversation:\n${recentSummary || '(New conversation)'}\n\nProvide one natural, context-appropriate reply the student could send next.`,
          config: {
            systemInstruction:
              'Return JSON with "hintPhrase" (a natural 1-sentence response in the target language) and "hintTranslation" (short meaning).',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                hintPhrase: { type: Type.STRING },
                hintTranslation: { type: Type.STRING },
              },
              required: ['hintPhrase', 'hintTranslation'],
            },
          },
        }),
    });
    console.info(`[Gemini] tutor/hint served by ${modelUsed}`);

    const parsedHint = parseStructuredJson<{
      hintPhrase?: string;
      hintTranslation?: string;
    }>(response.text);
    if (!parsedHint) {
      res.status(502).json({ error: 'Could not generate a hint right now. Please try again.' });
      return;
    }
    res.json({
      hintPhrase: sanitizeText(parsedHint.hintPhrase || '', 300),
      hintTranslation: sanitizeText(parsedHint.hintTranslation || '', 300),
    });
  } catch (err) {
    const mapped = classifyGeminiApiError(err, tutorName);
    console.error('Tutor hint error:', mapped.message);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post(
  '/api/tutor/transcribe',
  resolveWorkspace,
  aiLimiter,
  async (req: WorkspaceRequest, res) => {
    const parsed = TutorTranscribeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid audio recording payload.' });
      return;
    }

    const userId = req.workspace!.userId;
    const user = getUserProfileDTO(userId)!;
    const tutorName: 'Mateo' | 'Clara' = user.targetLanguage === 'English' ? 'Clara' : 'Mateo';
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Voice transcription requires GEMINI_API_KEY configured in Settings > Secrets.',
      });
      return;
    }

    try {
      const lang = parsed.data.targetLanguage || user.targetLanguage;
      const { result: response, modelUsed } = await generateContentWithModelFallback({
        projectScope: getGeminiProjectScope(),
        invoke: (model) =>
          ai.models.generateContent({
            model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: parsed.data.mimeType,
                    data: parsed.data.audioBase64,
                  },
                },
                {
                  text: `Transcribe the spoken ${lang} audio accurately into plain text only. If there is silence or no recognizable speech, return an empty string.`,
                },
              ],
            },
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
      });
      console.info(`[Gemini] tutor/transcribe served by ${modelUsed}`);

      res.json({ transcript: sanitizeText((response.text ?? '').trim(), 600) });
    } catch (err) {
      const mapped = classifyGeminiApiError(err, tutorName);
      console.error('Audio transcription error:', mapped.message);
      res.status(mapped.status).json({ error: mapped.message });
    }
  }
);

app.post(
  '/api/review/pronunciation',
  resolveWorkspace,
  aiLimiter,
  async (req: WorkspaceRequest, res) => {
    const parsed = ReviewPronunciationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid pronunciation quiz payload.' });
      return;
    }

    const userId = req.workspace!.userId;
    const user = getUserProfileDTO(userId)!;
    const tutorName: 'Mateo' | 'Clara' = user.targetLanguage === 'English' ? 'Clara' : 'Mateo';
    const targetPhrase = sanitizeText(parsed.data.targetPhrase, 240);

    let transcript = '';
    let usedGeminiTranscription = false;

    if (parsed.data.audioBase64 && parsed.data.mimeType) {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Pronunciation evaluation requires GEMINI_API_KEY configured in Settings > Secrets.',
        });
        return;
      }

      try {
        const lang = parsed.data.targetLanguage || user.targetLanguage;
        const { result: response, modelUsed } = await generateContentWithModelFallback({
          projectScope: getGeminiProjectScope(),
          invoke: (model) =>
            ai.models.generateContent({
              model,
              contents: {
                parts: [
                  {
                    inlineData: {
                      mimeType: parsed.data.mimeType!,
                      data: parsed.data.audioBase64!,
                    },
                  },
                  {
                    text: `Transcribe verbatim only the exact words spoken in ${lang} in this audio clip. Do not auto-correct mispronunciations. Return plain text only, or an empty string if silent.`,
                  },
                ],
              },
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            }),
        });
        console.info(`[Gemini] review/pronunciation served by ${modelUsed}`);
        transcript = sanitizeText((response.text ?? '').trim(), 500);
        usedGeminiTranscription = true;
      } catch (err) {
        const mapped = classifyGeminiApiError(err, tutorName);
        console.error('Pronunciation audio transcription error:', mapped.message);
        res.status(mapped.status).json({ error: mapped.message });
        return;
      }
    } else if (parsed.data.spokenText) {
      transcript = sanitizeText(parsed.data.spokenText, 500);
    }

    const evaluation = evaluatePronunciationMatch(targetPhrase, transcript);
    res.json({
      ...evaluation,
      usedGeminiTranscription,
    });
  }
);

app.post('/api/tutor/mission', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const parsed = MissionSwitchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid mission ID.' });
    return;
  }

  const userId = req.workspace!.userId;
  const allMissions = [
    ...AUTHORITATIVE_MISSIONS.Spanish,
    ...AUTHORITATIVE_MISSIONS.English,
  ];
  const mission = allMissions.find((m) => m.id === parsed.data.missionId);
  if (!mission) {
    res.status(404).json({ error: 'Roleplay mission not found.' });
    return;
  }

  const nowMs = Date.now();
  const timeLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE workspaces SET active_topic = ? WHERE id = ?').run(mission.scenario, userId);
    db.prepare('DELETE FROM workspace_tutor_messages WHERE workspace_id = ?').run(userId);
    db.prepare(
      `INSERT INTO workspace_tutor_messages (id, workspace_id, conversation_id, sender, text, translation, timestamp_label, created_at)
       VALUES (?, ?, 'default', 'tutor', ?, ?, ?, ?)`
    ).run(
      `mission-${mission.id}-${crypto.randomUUID()}`,
      userId,
      mission.openingPrompt,
      mission.openingTranslation,
      timeLabel,
      nowMs
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.json({
    user: getUserProfileDTO(userId),
    messages: getMessagesForUser(userId),
  });
});

app.delete('/api/tutor/messages', resolveWorkspace, (req: WorkspaceRequest, res) => {
  db.prepare('DELETE FROM workspace_tutor_messages WHERE workspace_id = ?').run(req.workspace!.userId);
  res.json({ messages: [] });
});

// Spaced Repetition Review API (SM-2 Scheduling, Due Queue, History & Mastery Progress)
app.get('/api/review/due', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const userId = req.workspace!.userId;
  const nowMs = Date.now();
  const dueData = getDueReviewCards(userId, nowMs);
  const analytics = getAnalyticsDTO(userId, nowMs);
  res.json({
    cards: dueData.cards,
    upcomingCards: dueData.upcomingCards,
    masteredCards: dueData.masteredCards,
    allCards: dueData.allCards,
    summary: dueData.summary,
    analytics,
  });
});

app.get('/api/review/upcoming', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const userId = req.workspace!.userId;
  res.json(getUpcomingReviewCounts(userId));
});

app.get('/api/review/history', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const userId = req.workspace!.userId;
  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, rawLimit)) : 30;
  res.json(getReviewHistoryForUser(userId, limit));
});

app.get('/api/review/progress', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const userId = req.workspace!.userId;
  res.json(getReviewProgressForUser(userId));
});

app.post('/api/review/:id/attempt', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const parsed = ReviewAttemptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid review attempt payload. Rating must be Again, Hard, Good, or Easy.' });
    return;
  }

  const userId = req.workspace!.userId;
  const cardId = sanitizeText(req.params.id, 80);
  if (!cardId) {
    res.status(400).json({ error: 'Invalid review card ID.' });
    return;
  }

  const nowMs = resolveBoundedEventTimestamp(parsed.data.clientTimestamp);
  let attemptResult: ReturnType<typeof recordSpacedRepetitionAttempt>;

  db.exec('BEGIN');
  try {
    attemptResult = recordSpacedRepetitionAttempt({
      workspaceId: userId,
      cardId,
      rating: parsed.data.rating,
      idempotencyKey: parsed.data.idempotencyKey,
      nowMs,
      timezone: parsed.data.timezone,
    });
    if (!attemptResult.found) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Review card not found.' });
      return;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const dueData = getDueReviewCards(userId);
  const analytics = getAnalyticsDTO(userId);
  const user = getUserProfileDTO(userId)!;

  res.json({
    card: attemptResult.card,
    reviewResult: attemptResult.reviewResult,
    reviewDeck: dueData.allCards,
    dueCards: dueData.cards,
    summary: dueData.summary,
    dueFocusPhrases: getPriorityDuePhrasesForTutor(userId, 5),
    user,
    analytics,
    badges: getBadgesForUser(user, analytics),
    activities: getActivitiesForUser(userId),
  });
});

app.post('/api/review/:id/reset', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const userId = req.workspace!.userId;
  const cardId = sanitizeText(req.params.id, 80);
  if (!cardId) {
    res.status(400).json({ error: 'Invalid review card ID.' });
    return;
  }

  let result: ReturnType<typeof resetReviewCardSchedule>;
  db.exec('BEGIN');
  try {
    result = resetReviewCardSchedule(userId, cardId);
    if (!result.found) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Review card not found.' });
      return;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const analytics = getAnalyticsDTO(userId);
  const user = getUserProfileDTO(userId)!;
  res.json({
    card: result.card,
    reviewDeck: getReviewDeckForUser(userId),
    progress: getReviewProgressForUser(userId),
    upcoming: getUpcomingReviewCounts(userId),
    dueFocusPhrases: getPriorityDuePhrasesForTutor(userId, 5),
    user,
    analytics,
    badges: getBadgesForUser(user, analytics),
  });
});

app.delete('/api/review/:id', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const userId = req.workspace!.userId;
  const cardId = sanitizeText(req.params.id, 80);
  if (!cardId) {
    res.status(400).json({ error: 'Invalid review card ID.' });
    return;
  }

  let result: ReturnType<typeof removeReviewCardFromQueue>;
  db.exec('BEGIN');
  try {
    result = removeReviewCardFromQueue(userId, cardId);
    if (!result.found) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Review card not found.' });
      return;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const analytics = getAnalyticsDTO(userId);
  const user = getUserProfileDTO(userId)!;
  res.json({
    removedPhrase: result.phrase,
    reviewDeck: getReviewDeckForUser(userId),
    progress: getReviewProgressForUser(userId),
    upcoming: getUpcomingReviewCounts(userId),
    dueFocusPhrases: getPriorityDuePhrasesForTutor(userId, 5),
    user,
    analytics,
    badges: getBadgesForUser(user, analytics),
  });
});

// Spaced Repetition Review Deck (Discovered / Saved / Practiced / Mastered)
app.post('/api/review-deck/toggle', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const parsed = PhraseToggleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid phrase payload.' });
    return;
  }

  const userId = req.workspace!.userId;
  const phrase = sanitizeText(parsed.data.phrase, 240);
  const translation = sanitizeText(parsed.data.translation, 240);
  const note = sanitizeText(parsed.data.note, 400);
  const nowMs = Date.now();

  const existing = db
    .prepare('SELECT id FROM workspace_review_deck WHERE workspace_id = ? AND lower(phrase) = lower(?)')
    .get(userId, phrase) as { id: string } | undefined;

  db.exec('BEGIN');
  try {
    if (existing) {
      db.prepare('DELETE FROM workspace_review_deck WHERE id = ? AND workspace_id = ?').run(existing.id, userId);
      unsaveVocabularyPhrase(userId, phrase, nowMs);
    } else {
      db.prepare(
        `INSERT INTO workspace_review_deck (id, workspace_id, phrase, translation, note, source, mastered, created_at)
         VALUES (?, ?, ?, ?, ?, 'Saved Phrase', 0, ?)`
      ).run(`rev-${crypto.randomUUID()}`, userId, phrase, translation, note, nowMs);

      upsertPhraseForReview({
        workspaceId: userId,
        phrase,
        translation,
        note,
        source: 'Saved Phrase',
        markSaved: true,
        nowMs,
      });
    }
    syncWorkspaceDerivedFields(userId, nowMs);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const analytics = getAnalyticsDTO(userId, nowMs);
  const user = getUserProfileDTO(userId, nowMs)!;
  res.json({
    reviewDeck: getReviewDeckForUser(userId, nowMs),
    user,
    analytics,
  });
});

app.post('/api/review-deck/:id/practice', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const parsed = ReviewActionSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid practice payload.' });
    return;
  }

  const userId = req.workspace!.userId;
  const itemId = sanitizeText(req.params.id, 80);
  const nowMs = Date.now();

  let attemptResult: ReturnType<typeof recordSpacedRepetitionAttempt>;
  db.exec('BEGIN');
  try {
    attemptResult = recordSpacedRepetitionAttempt({
      workspaceId: userId,
      cardId: itemId,
      rating: 'Again',
      idempotencyKey: parsed.data.idempotencyKey ? `rev_prac:${parsed.data.idempotencyKey}` : undefined,
      nowMs,
    });
    if (!attemptResult.found) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Review card not found.' });
      return;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const analytics = getAnalyticsDTO(userId, nowMs);
  const user = getUserProfileDTO(userId, nowMs)!;
  res.json({
    user,
    reviewDeck: getReviewDeckForUser(userId, nowMs),
    reviewResult: attemptResult.reviewResult,
    analytics,
    badges: getBadgesForUser(user, analytics),
  });
});

app.post('/api/review-deck/:id/master', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const parsed = ReviewActionSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid review master payload.' });
    return;
  }

  const userId = req.workspace!.userId;
  const itemId = sanitizeText(req.params.id, 80);

  const nowMs = Date.now();
  let result: { newlyMastered: boolean } = { newlyMastered: false };
  db.exec('BEGIN');
  try {
    const attempt = recordSpacedRepetitionAttempt({
      workspaceId: userId,
      cardId: itemId,
      rating: 'Good',
      idempotencyKey: parsed.data.idempotencyKey ? `legacy_master:${parsed.data.idempotencyKey}` : undefined,
      nowMs,
    });
    if (!attempt.found) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Review card not found.' });
      return;
    }
    result = { newlyMastered: Boolean(attempt.reviewResult?.newlyMastered) };
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const analytics = getAnalyticsDTO(userId, nowMs);
  const nextUser = getUserProfileDTO(userId, nowMs)!;
  res.json({
    user: nextUser,
    reviewDeck: getReviewDeckForUser(userId, nowMs),
    activities: getActivitiesForUser(userId),
    newlyMastered: result.newlyMastered,
    analytics,
    badges: getBadgesForUser(nextUser, analytics),
  });
});

// Read-only Stats & Profile Endpoints
app.get('/api/stats', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const userId = req.workspace!.userId;
  const nowMs = Date.now();
  const user = getUserProfileDTO(userId, nowMs)!;
  const dueData = getDueReviewCards(userId, nowMs);
  const analytics = getAnalyticsDTO(userId, nowMs);
  res.json({
    user,
    reviewSummary: dueData.summary,
    analytics,
  });
});

app.get('/api/profile', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const userId = req.workspace!.userId;
  const user = getUserProfileDTO(userId)!;
  const analytics = getAnalyticsDTO(userId);
  res.json({
    user,
    preferences: getPreferencesDTO(userId),
    badges: getBadgesForUser(user, analytics),
    activities: getActivitiesForUser(userId),
    analytics,
  });
});

// Safe Profile & Preferences Mutations
app.patch('/api/profile', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const parsed = ProfilePatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile update payload.' });
    return;
  }

  const userId = req.workspace!.userId;
  const data = parsed.data;
  if (data.timezone) {
    updateWorkspaceTimezoneIfProvided(userId, data.timezone);
  }
  const current = getUserProfileDTO(userId)!;

  const nextLang: TargetLanguage = data.targetLanguage || current.targetLanguage;
  const nextCefr: CEFRLevel = data.cefrLevel || current.cefrLevel;
  const nextGoal: LearningGoal = data.learningGoal || current.learningGoal;
  const nextName = data.name ? sanitizeText(data.name, 60) : current.name;

  db.prepare(
    `UPDATE workspaces
     SET name = ?, target_language = ?, learning_goal = ?, cefr_level = ?,
         daily_lesson_goal = ?, daily_study_goal_minutes = ?, reminder_time = ?
     WHERE id = ?`
  ).run(
    nextName || current.name,
    nextLang,
    nextGoal,
    nextCefr,
    data.dailyLessonGoal ?? current.dailyLessonGoal,
    data.dailyStudyGoalMinutes ?? current.dailyStudyGoalMinutes,
    data.reminderTime ?? current.reminderTime,
    userId
  );

  if (data.reminderTime) {
    db.prepare('UPDATE workspace_preferences SET daily_reminder_time = ? WHERE workspace_id = ?').run(
      data.reminderTime,
      userId
    );
  }

  if (data.targetLanguage && data.targetLanguage !== current.targetLanguage) {
    const defaultAccent: AccentOption =
      nextLang === 'English' ? 'North American English' : 'Latin American Spanish';
    const firstMission = AUTHORITATIVE_MISSIONS[nextLang][0];
    db.prepare('UPDATE workspace_preferences SET accent = ? WHERE workspace_id = ?').run(
      defaultAccent,
      userId
    );
    db.prepare('UPDATE workspaces SET active_topic = ? WHERE id = ?').run(
      firstMission.scenario,
      userId
    );
    db.prepare('DELETE FROM workspace_tutor_messages WHERE workspace_id = ?').run(userId);
    db.prepare(
      `INSERT INTO workspace_tutor_messages (id, workspace_id, conversation_id, sender, text, translation, timestamp_label, created_at)
       VALUES (?, ?, 'default', 'tutor', ?, ?, ?, ?)`
    ).run(
      `mission-lang-${crypto.randomUUID()}`,
      userId,
      firstMission.openingPrompt,
      firstMission.openingTranslation,
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      Date.now()
    );
    syncWorkspaceDerivedFields(userId);
  }

  const analytics = getAnalyticsDTO(userId);
  const nextUser = getUserProfileDTO(userId)!;
  res.json({
    user: nextUser,
    preferences: getPreferencesDTO(userId),
    messages: getMessagesForUser(userId),
    analytics,
    badges: getBadgesForUser(nextUser, analytics),
  });
});

app.patch('/api/preferences', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const parsed = PreferencesPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preferences update payload.' });
    return;
  }

  const userId = req.workspace!.userId;
  const data = parsed.data;
  if (data.timezone) {
    updateWorkspaceTimezoneIfProvided(userId, data.timezone);
  }
  const currentPrefs = getPreferencesDTO(userId);
  const currentUser = getUserProfileDTO(userId)!;

  let nextAccent = data.accent ?? currentPrefs.accent;
  const nextLang = data.targetLanguage ?? currentUser.targetLanguage;

  if (data.targetLanguage && data.targetLanguage !== currentUser.targetLanguage) {
    nextAccent =
      nextLang === 'English' ? 'North American English' : 'Latin American Spanish';
    const firstMission = AUTHORITATIVE_MISSIONS[nextLang][0];
    db.prepare('UPDATE workspaces SET target_language = ?, active_topic = ? WHERE id = ?').run(
      nextLang,
      firstMission.scenario,
      userId
    );
    db.prepare('DELETE FROM workspace_tutor_messages WHERE workspace_id = ?').run(userId);
    db.prepare(
      `INSERT INTO workspace_tutor_messages (id, workspace_id, conversation_id, sender, text, translation, timestamp_label, created_at)
       VALUES (?, ?, 'default', 'tutor', ?, ?, ?, ?)`
    ).run(
      `mission-lang-${crypto.randomUUID()}`,
      userId,
      firstMission.openingPrompt,
      firstMission.openingTranslation,
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      Date.now()
    );
    syncWorkspaceDerivedFields(userId);
  }

  db.prepare(
    `UPDATE workspace_preferences
     SET playback_speed = ?, voice_pitch = ?, accent = ?, noise_reduction = ?,
         daily_reminder_time = ?, wifi_only_downloads = ?, offline_mode_simulated = ?,
         streak_freeze_protection = ?
     WHERE workspace_id = ?`
  ).run(
    data.playbackSpeed ?? currentPrefs.playbackSpeed,
    data.voicePitch ?? currentPrefs.voicePitch,
    nextAccent,
    (data.noiseReduction ?? currentPrefs.noiseReduction) ? 1 : 0,
    data.dailyReminderTime ?? currentPrefs.dailyReminderTime,
    (data.wifiOnlyDownloads ?? currentPrefs.wifiOnlyDownloads) ? 1 : 0,
    (data.offlineModeSimulated ?? currentPrefs.offlineModeSimulated) ? 1 : 0,
    (data.streakFreezeProtection ?? currentPrefs.streakFreezeProtection) ? 1 : 0,
    userId
  );

  if (
    data.dailyReminderTime !== undefined ||
    data.dailyStudyGoalMinutes !== undefined ||
    data.dailyLessonGoal !== undefined
  ) {
    db.prepare(
      `UPDATE workspaces
       SET reminder_time = ?, daily_study_goal_minutes = ?, daily_lesson_goal = ?
       WHERE id = ?`
    ).run(
      data.dailyReminderTime ?? currentUser.reminderTime,
      data.dailyStudyGoalMinutes ?? currentUser.dailyStudyGoalMinutes,
      data.dailyLessonGoal ?? currentUser.dailyLessonGoal,
      userId
    );
  }

  const analytics = getAnalyticsDTO(userId);
  const nextUser = getUserProfileDTO(userId)!;
  res.json({
    user: nextUser,
    preferences: getPreferencesDTO(userId),
    messages: getMessagesForUser(userId),
    analytics,
    badges: getBadgesForUser(nextUser, analytics),
  });
});

// 100% Free Offline Pack Bundle & Downloads (Real IndexedDB Support)
app.get('/api/offline-packs/:packId', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const packId = sanitizeText(req.params.packId, 64);
  const pack = AUTHORITATIVE_OFFLINE_PACKS.find((p) => p.id === packId);
  if (!pack) {
    res.status(404).json({ error: 'Offline pack not found.' });
    return;
  }
  const lessons = getLessonsForUser(req.workspace!.userId);
  const lesson = lessons.find((l) => l.id === pack.lessonId);
  if (!lesson) {
    res.status(404).json({ error: 'Associated lesson not found for pack.' });
    return;
  }
  res.json({
    pack,
    lesson,
    savedAt: Date.now(),
  });
});

app.post('/api/offline-packs/:packId/toggle', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const userId = req.workspace!.userId;
  const packId = sanitizeText(req.params.packId, 64);
  if (!AUTHORITATIVE_OFFLINE_PACKS.some((p) => p.id === packId)) {
    res.status(404).json({ error: 'Offline pack not found.' });
    return;
  }

  const prefs = getPreferencesDTO(userId);
  const exists = prefs.downloadedPackIds.includes(packId);
  const nextIds = exists
    ? prefs.downloadedPackIds.filter((id) => id !== packId)
    : [...prefs.downloadedPackIds, packId];

  db.prepare('UPDATE workspace_preferences SET downloaded_pack_ids = ? WHERE workspace_id = ?').run(
    JSON.stringify(nextIds),
    userId
  );

  res.json({ preferences: getPreferencesDTO(userId) });
});

// Portable JSON Progress Backup (Zero Secrets)
app.get('/api/profile/export', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const backup = exportWorkspaceBackup(req.workspace!.userId);
  if (!backup) {
    res.status(404).json({ error: 'Workspace not found.' });
    return;
  }
  const datePart = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Disposition', `attachment; filename="linguaflow-backup-${datePart}.json"`);
  res.json(backup);
});

app.post('/api/profile/import', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const parsed = PortableBackupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid backup file format. Please select a valid LinguaFlow JSON backup.',
    });
    return;
  }

  const userId = req.workspace!.userId;
  const summary = importWorkspaceBackup(userId, parsed.data);
  const user = getUserProfileDTO(userId)!;
  const analytics = getAnalyticsDTO(userId);

  res.json({
    imported: summary,
    user,
    preferences: getPreferencesDTO(userId),
    lessons: getLessonsForUser(userId),
    reviewDeck: getReviewDeckForUser(userId),
    messages: getMessagesForUser(userId),
    notifications: getNotificationsForUser(userId),
    activities: getActivitiesForUser(userId),
    badges: getBadgesForUser(user, analytics),
    analytics,
    dueFocusPhrases: getPriorityDuePhrasesForTutor(userId, 5),
  });
});

app.post('/api/notifications/read-all', resolveWorkspace, (req: WorkspaceRequest, res) => {
  const userId = req.workspace!.userId;
  db.prepare('UPDATE workspace_notifications SET read = 1 WHERE workspace_id = ?').run(userId);
  res.json({ notifications: getNotificationsForUser(userId) });
});

// Ensure NO /api/* route ever falls through to HTML SPA fallback!
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Safe JSON error handler for /api/*
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (req.path.startsWith('/api')) {
    console.error('API Error:', err instanceof Error ? err.message : 'Unexpected server error');
    res.status(500).json({ error: 'An internal server error occurred.' });
    return;
  }
  next(err);
});

async function startServer() {
  getSessionSigningSecret();
  const distPath = path.resolve(__dirname, 'dist');
  const distIndexPath = path.join(distPath, 'index.html');
  const isProduction =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' && fs.existsSync(distIndexPath));

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    if (!fs.existsSync(distIndexPath)) {
      throw new Error(`Missing production build at ${distIndexPath}. Run "npm run build" first.`);
    }
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      if (!fs.existsSync(distIndexPath)) {
        res.status(503).send('Application build is unavailable. Please rebuild and retry.');
        return;
      }
      res.sendFile(distIndexPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LinguaFlow server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start LinguaFlow server:', err);
  process.exit(1);
});
