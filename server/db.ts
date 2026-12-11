import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AccentOption,
  ActivityItem,
  AppPreferences,
  BadgeItem,
  CEFRLevel,
  DailyActivityPoint,
  DailyStudyLogEntry,
  GroundingSource,
  LearningAnalyticsDTO,
  LearningGoal,
  LessonItem,
  NotificationItem,
  PortableWorkspaceBackup,
  ReviewAttemptResultDTO,
  ReviewDeckItem,
  ReviewHistoryEntry,
  ReviewRating,
  ReviewSummaryDTO,
  ReviewUpcomingDTO,
  StreakSummary,
  TargetLanguage,
  TutorDueFocusPhrase,
  TutorMessage,
  UserProfile,
  VocabularySummary,
} from '../src/types.ts';
import { AUTHORITATIVE_LESSONS, AUTHORITATIVE_MISSIONS } from './curriculumData.ts';
import { sanitizeText } from './security.ts';
import {
  calculateNextSM2Schedule,
  classifyDueState,
  DAY_MS,
  formatIntervalLabel,
  previewRatingIntervals,
  SM2_CONSTANTS,
} from './sm2.ts';

export function resolveBoundedEventTimestamp(clientTimestamp?: number, nowMs = Date.now()): number {
  if (
    typeof clientTimestamp === 'number' &&
    Number.isFinite(clientTimestamp) &&
    clientTimestamp >= nowMs - 14 * DAY_MS &&
    clientTimestamp <= nowMs + 5 * 60_000
  ) {
    return Math.round(clientTimestamp);
  }
  return nowMs;
}

function resolveWritableDbPath(): string {
  const preferredPath = path.resolve(process.cwd(), 'linguaflow.db');
  try {
    fs.accessSync(process.cwd(), fs.constants.W_OK);
    return preferredPath;
  } catch {
    return path.join(os.tmpdir(), 'linguaflow.db');
  }
}

const DB_PATH = process.env.LINGUAFLOW_DB_PATH || resolveWritableDbPath();
try {
  const dbDir = path.dirname(DB_PATH);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
} catch {
  // Ignore mkdir error if running in read-only or restricted sandbox
}
export const db = new DatabaseSync(DB_PATH);

// 1. Base Schema Creation + Safe Additive Migrations (preserving existing data)
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS workspace_system_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT 'Learner',
    target_language TEXT NOT NULL DEFAULT 'Spanish',
    learning_goal TEXT NOT NULL DEFAULT 'Travel',
    cefr_level TEXT NOT NULL DEFAULT 'B1',
    daily_lesson_goal INTEGER NOT NULL DEFAULT 3,
    daily_study_goal_minutes INTEGER NOT NULL DEFAULT 20,
    today_study_minutes INTEGER NOT NULL DEFAULT 0,
    reminder_time TEXT NOT NULL DEFAULT '7:00 PM',
    streak_days INTEGER NOT NULL DEFAULT 0,
    longest_streak_days INTEGER NOT NULL DEFAULT 0,
    streak_freeze_available INTEGER NOT NULL DEFAULT 1,
    words_learned INTEGER NOT NULL DEFAULT 0,
    units_completed INTEGER NOT NULL DEFAULT 0,
    total_units INTEGER NOT NULL DEFAULT 6,
    accuracy INTEGER DEFAULT NULL,
    quota_date TEXT NOT NULL,
    timezone TEXT NOT NULL DEFAULT 'UTC',
    active_topic TEXT NOT NULL DEFAULT 'Everyday Conversation & Subjunctive Mood',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workspace_preferences (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    playback_speed REAL NOT NULL DEFAULT 1.0,
    voice_pitch REAL NOT NULL DEFAULT 1.0,
    accent TEXT NOT NULL DEFAULT 'Latin American Spanish',
    noise_reduction INTEGER NOT NULL DEFAULT 1,
    daily_reminder_time TEXT NOT NULL DEFAULT '7:00 PM',
    wifi_only_downloads INTEGER NOT NULL DEFAULT 1,
    offline_mode_simulated INTEGER NOT NULL DEFAULT 0,
    streak_freeze_protection INTEGER NOT NULL DEFAULT 1,
    downloaded_pack_ids TEXT NOT NULL DEFAULT '[]'
  );

  CREATE TABLE IF NOT EXISTS workspace_lesson_progress (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    lesson_id TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    saved INTEGER NOT NULL DEFAULT 0,
    bookmarked INTEGER NOT NULL DEFAULT 0,
    completed_at TEXT,
    PRIMARY KEY (workspace_id, lesson_id)
  );

  CREATE TABLE IF NOT EXISTS workspace_tutor_messages (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    conversation_id TEXT NOT NULL DEFAULT 'default',
    sender TEXT NOT NULL,
    text TEXT NOT NULL,
    grammar_tip TEXT,
    pronunciation_tip TEXT,
    corrected_phrase TEXT,
    translation TEXT,
    timestamp_label TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workspace_review_deck (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    phrase TEXT NOT NULL,
    translation TEXT NOT NULL,
    note TEXT NOT NULL,
    source TEXT NOT NULL,
    mastered INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workspace_activities (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workspace_notifications (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    detail TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workspace_learning_events (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    idempotency_key TEXT,
    event_type TEXT NOT NULL,
    entity_id TEXT,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    is_correct INTEGER,
    local_date TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(workspace_id, idempotency_key)
  );

  CREATE INDEX IF NOT EXISTS idx_learning_events_ws_date
    ON workspace_learning_events(workspace_id, local_date, created_at);

  CREATE TABLE IF NOT EXISTS workspace_vocabulary_states (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    phrase_key TEXT NOT NULL,
    phrase TEXT NOT NULL,
    translation TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'lesson',
    discovered_at INTEGER,
    saved INTEGER NOT NULL DEFAULT 0,
    saved_at INTEGER,
    practiced_count INTEGER NOT NULL DEFAULT 0,
    last_practiced_at INTEGER,
    mastered INTEGER NOT NULL DEFAULT 0,
    mastered_at INTEGER,
    next_review_at INTEGER,
    last_reviewed_at INTEGER,
    interval_days REAL NOT NULL DEFAULT 0 CHECK (interval_days >= 0),
    ease_factor REAL NOT NULL DEFAULT 2.5 CHECK (ease_factor >= 1.3),
    review_count INTEGER NOT NULL DEFAULT 0 CHECK (review_count >= 0),
    consecutive_correct INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_correct >= 0),
    last_rating TEXT CHECK (last_rating IN ('Again', 'Hard', 'Good', 'Easy') OR last_rating IS NULL),
    created_at INTEGER,
    updated_at INTEGER,
    UNIQUE(workspace_id, phrase_key)
  );

  CREATE TABLE IF NOT EXISTS workspace_review_history (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    vocab_id TEXT NOT NULL REFERENCES workspace_vocabulary_states(id) ON DELETE CASCADE,
    phrase_key TEXT NOT NULL,
    idempotency_key TEXT,
    rating TEXT NOT NULL CHECK (rating IN ('Again', 'Hard', 'Good', 'Easy')),
    was_correct INTEGER NOT NULL CHECK (was_correct IN (0, 1)),
    previous_interval_days REAL NOT NULL,
    new_interval_days REAL NOT NULL,
    previous_ease_factor REAL NOT NULL,
    new_ease_factor REAL NOT NULL,
    previous_next_review_at INTEGER,
    new_next_review_at INTEGER NOT NULL,
    local_date TEXT NOT NULL,
    reviewed_at INTEGER NOT NULL,
    UNIQUE(workspace_id, idempotency_key)
  );

  CREATE INDEX IF NOT EXISTS idx_vocab_states_ws
    ON workspace_vocabulary_states(workspace_id, mastered, saved);

  CREATE INDEX IF NOT EXISTS idx_review_history_ws_time
    ON workspace_review_history(workspace_id, reviewed_at DESC);

  CREATE INDEX IF NOT EXISTS idx_review_history_ws_vocab
    ON workspace_review_history(workspace_id, vocab_id, reviewed_at DESC);
`);

function ensureColumnExists(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumnExists('workspaces', 'timezone', "TEXT NOT NULL DEFAULT 'UTC'");
ensureColumnExists('workspaces', 'longest_streak_days', 'INTEGER NOT NULL DEFAULT 0');
ensureColumnExists('workspace_tutor_messages', 'grounding_sources', 'TEXT');

// Additive Phase 2A SM-2 columns on workspace_vocabulary_states (safe for pre-existing DBs)
ensureColumnExists('workspace_vocabulary_states', 'next_review_at', 'INTEGER');
ensureColumnExists('workspace_vocabulary_states', 'last_reviewed_at', 'INTEGER');
ensureColumnExists(
  'workspace_vocabulary_states',
  'interval_days',
  'REAL NOT NULL DEFAULT 0 CHECK (interval_days >= 0)'
);
ensureColumnExists(
  'workspace_vocabulary_states',
  'ease_factor',
  'REAL NOT NULL DEFAULT 2.5 CHECK (ease_factor >= 1.3)'
);
ensureColumnExists(
  'workspace_vocabulary_states',
  'review_count',
  'INTEGER NOT NULL DEFAULT 0 CHECK (review_count >= 0)'
);
ensureColumnExists(
  'workspace_vocabulary_states',
  'consecutive_correct',
  'INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_correct >= 0)'
);
ensureColumnExists(
  'workspace_vocabulary_states',
  'last_rating',
  "TEXT CHECK (last_rating IN ('Again', 'Hard', 'Good', 'Easy') OR last_rating IS NULL)"
);
ensureColumnExists('workspace_vocabulary_states', 'created_at', 'INTEGER');
ensureColumnExists('workspace_vocabulary_states', 'updated_at', 'INTEGER');

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_vocab_states_due
    ON workspace_vocabulary_states(workspace_id, next_review_at, mastered);

  CREATE INDEX IF NOT EXISTS idx_vocab_states_review_queue
    ON workspace_vocabulary_states(workspace_id, saved, last_reviewed_at);
`);

// Safe additive migration: preserve existing review deck rows & schedule them without overwriting real progress
db.exec(`
  INSERT OR IGNORE INTO workspace_vocabulary_states (
    id, workspace_id, phrase_key, phrase, translation, note, source,
    discovered_at, saved, saved_at, practiced_count, last_practiced_at, mastered, mastered_at,
    next_review_at, last_reviewed_at, interval_days, ease_factor, review_count, consecutive_correct,
    last_rating, created_at, updated_at
  )
  SELECT
    'voc-' || id,
    workspace_id,
    lower(trim(phrase)),
    phrase,
    translation,
    note,
    source,
    created_at,
    CASE WHEN source = 'Saved Phrase' THEN 1 ELSE 0 END,
    CASE WHEN source = 'Saved Phrase' THEN created_at ELSE NULL END,
    CASE WHEN mastered = 1 THEN 3 ELSE 0 END,
    CASE WHEN mastered = 1 THEN created_at ELSE NULL END,
    mastered,
    CASE WHEN mastered = 1 THEN created_at ELSE NULL END,
    CASE WHEN mastered = 1 THEN created_at + 1814400000 ELSE created_at END,
    CASE WHEN mastered = 1 THEN created_at ELSE NULL END,
    CASE WHEN mastered = 1 THEN 21 ELSE 0 END,
    2.5,
    CASE WHEN mastered = 1 THEN 3 ELSE 0 END,
    CASE WHEN mastered = 1 THEN 3 ELSE 0 END,
    CASE WHEN mastered = 1 THEN 'Good' ELSE NULL END,
    created_at,
    created_at
  FROM workspace_review_deck;

  UPDATE workspace_vocabulary_states
  SET created_at = COALESCE(created_at, discovered_at, saved_at, last_practiced_at, mastered_at, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
      updated_at = COALESCE(updated_at, mastered_at, last_reviewed_at, last_practiced_at, saved_at, discovered_at, created_at, CAST(strftime('%s', 'now') AS INTEGER) * 1000)
  WHERE created_at IS NULL OR updated_at IS NULL;

  UPDATE workspace_vocabulary_states
  SET next_review_at = COALESCE(saved_at, discovered_at, created_at),
      updated_at = COALESCE(updated_at, created_at)
  WHERE next_review_at IS NULL
    AND mastered = 0
    AND (
      saved = 1
      OR source IN ('Tutor Correction', 'Saved Phrase', 'Lesson Drill')
      OR EXISTS (
        SELECT 1 FROM workspace_review_deck d
        WHERE d.workspace_id = workspace_vocabulary_states.workspace_id
          AND lower(trim(d.phrase)) = workspace_vocabulary_states.phrase_key
      )
    );

  UPDATE workspace_vocabulary_states
  SET interval_days = CASE WHEN interval_days < 14 THEN 21 ELSE interval_days END,
      consecutive_correct = CASE WHEN consecutive_correct < 3 THEN 3 ELSE consecutive_correct END,
      review_count = CASE WHEN review_count < 3 THEN 3 ELSE review_count END,
      last_rating = COALESCE(last_rating, 'Good'),
      last_reviewed_at = COALESCE(last_reviewed_at, mastered_at, updated_at, created_at),
      next_review_at = COALESCE(next_review_at, COALESCE(mastered_at, updated_at, created_at) + 1814400000)
  WHERE mastered = 1 AND review_count = 0;
`);

export function getOrCreateWorkspaceSigningSecret(): string {
  const existing = db
    .prepare("SELECT value FROM workspace_system_config WHERE key = 'workspace_signing_secret'")
    .get() as { value: string } | undefined;
  if (existing?.value) {
    return existing.value;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  db.prepare(
    "INSERT OR IGNORE INTO workspace_system_config (key, value) VALUES ('workspace_signing_secret', ?)"
  ).run(generated);
  const resolved = db
    .prepare("SELECT value FROM workspace_system_config WHERE key = 'workspace_signing_secret'")
    .get() as { value: string } | undefined;
  return resolved?.value || generated;
}

// Timezone & Calendar Utilities
export function normalizeTimezone(rawTz?: unknown): string {
  if (typeof rawTz !== 'string' || !rawTz.trim() || rawTz.length > 80) {
    return 'UTC';
  }
  const candidate = rawTz.trim();
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function localDateKey(epochMs: number, timeZone: string): string {
  const safeTz = normalizeTimezone(timeZone);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(epochMs));
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback to UTC ISO slice
  }
  return new Date(epochMs).toISOString().slice(0, 10);
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays);
  return new Date(utc).toISOString().slice(0, 10);
}

function diffDateKeysInDays(laterKey: string, earlierKey: string): number {
  const [y1, m1, d1] = laterKey.split('-').map(Number);
  const [y2, m2, d2] = earlierKey.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t1 - t2) / 86_400_000);
}

function formatDateLabelShort(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)));
}

function formatWeekdayShort(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)));
}

function normalizePhraseKey(phrase: string): string {
  return phrase.trim().replace(/\s+/g, ' ').toLowerCase();
}

function levelLabelFor(lang: TargetLanguage, cefr: CEFRLevel): string {
  const map: Record<CEFRLevel, string> = {
    A1: 'Level 1',
    A2: 'Level 2',
    B1: 'Level 3',
    B2: 'Level 4',
    C1: 'Level 5',
    C2: 'Level 6',
  };
  return `${lang} ${map[cefr]}`;
}

export function getTotalUnitsForLanguage(lang: TargetLanguage): number {
  return Math.max(1, AUTHORITATIVE_LESSONS.filter((l) => l.language === lang).length);
}

function formatTimeAgo(epochMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - epochMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export function updateWorkspaceTimezoneIfProvided(workspaceId: string, rawTz?: unknown): string {
  if (typeof rawTz !== 'string' || !rawTz.trim()) {
    const row = db
      .prepare('SELECT timezone FROM workspaces WHERE id = ?')
      .get(workspaceId) as { timezone?: string } | undefined;
    return normalizeTimezone(row?.timezone);
  }
  const safeTz = normalizeTimezone(rawTz);
  db.prepare('UPDATE workspaces SET timezone = ? WHERE id = ?').run(safeTz, workspaceId);
  return safeTz;
}

export function refreshDailyStudyMinutesIfNeeded(workspaceId: string): void {
  const row = db
    .prepare('SELECT quota_date, timezone FROM workspaces WHERE id = ?')
    .get(workspaceId) as { quota_date: string; timezone?: string } | undefined;
  if (!row) return;
  const tz = normalizeTimezone(row.timezone);
  const today = localDateKey(Date.now(), tz);
  if (row.quota_date !== today) {
    db.prepare('UPDATE workspaces SET quota_date = ? WHERE id = ?').run(today, workspaceId);
  }
}

// 2. Clean New Workspace Initialization (Zero Fabricated Progress or Stats)
export function ensureWorkspaceExists(
  workspaceId: string,
  options: {
    name?: string;
    targetLanguage?: TargetLanguage;
    learningGoal?: LearningGoal;
    cefrLevel?: CEFRLevel;
    timezone?: string;
  } = {}
): void {
  const existing = db
    .prepare('SELECT id FROM workspaces WHERE id = ?')
    .get(workspaceId) as { id: string } | undefined;
  if (existing) return;

  const name = options.name || 'Learner';
  const lang: TargetLanguage = options.targetLanguage || 'Spanish';
  const goal: LearningGoal = options.learningGoal || 'Travel';
  const cefr: CEFRLevel = options.cefrLevel || 'B1';
  const tz = normalizeTimezone(options.timezone);
  const accent: AccentOption =
    lang === 'English' ? 'North American English' : 'Latin American Spanish';
  const firstMission = AUTHORITATIVE_MISSIONS[lang][0];
  const today = localDateKey(Date.now(), tz);
  const nowMs = Date.now();
  const totalUnits = getTotalUnitsForLanguage(lang);

  const insertTx = () => {
    db.prepare(
      `INSERT INTO workspaces (
        id, name, target_language, learning_goal, cefr_level,
        daily_lesson_goal, daily_study_goal_minutes, today_study_minutes, reminder_time,
        streak_days, longest_streak_days, streak_freeze_available, words_learned,
        units_completed, total_units, accuracy, quota_date, timezone, active_topic, created_at
      ) VALUES (?, ?, ?, ?, ?, 3, 20, 0, '7:00 PM', 0, 0, 1, 0, 0, ?, NULL, ?, ?, ?, ?)`
    ).run(
      workspaceId,
      name,
      lang,
      goal,
      cefr,
      totalUnits,
      today,
      tz,
      firstMission.scenario,
      new Date(nowMs).toISOString()
    );

    db.prepare(
      `INSERT INTO workspace_preferences (
        workspace_id, playback_speed, voice_pitch, accent, noise_reduction,
        daily_reminder_time, wifi_only_downloads, offline_mode_simulated,
        streak_freeze_protection, downloaded_pack_ids
      ) VALUES (?, 1.0, 1.0, ?, 1, '7:00 PM', 1, 0, 1, '[]')`
    ).run(workspaceId, accent);

    const insertLesson = db.prepare(
      'INSERT INTO workspace_lesson_progress (workspace_id, lesson_id, progress, saved, bookmarked, completed_at) VALUES (?, ?, 0, 0, 0, NULL)'
    );
    for (const lesson of AUTHORITATIVE_LESSONS) {
      insertLesson.run(workspaceId, lesson.id);
    }

    // Only a clean opening greeting from Mateo/Clara — zero fabricated learner turns or errors
    db.prepare(
      `INSERT INTO workspace_tutor_messages (
        id, workspace_id, conversation_id, sender, text, grammar_tip, pronunciation_tip,
        corrected_phrase, translation, timestamp_label, created_at
      ) VALUES (?, ?, 'default', 'tutor', ?, NULL, NULL, NULL, ?, ?, ?)`
    ).run(
      `m-${crypto.randomUUID()}`,
      workspaceId,
      firstMission.openingPrompt,
      firstMission.openingTranslation,
      new Date(nowMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      nowMs
    );
  };

  db.exec('BEGIN');
  try {
    insertTx();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// 3. Idempotent Event Ledger & Vocabulary Funnel Mutations
export type LearningEventType =
  | 'study_session'
  | 'lesson_progress'
  | 'lesson_completed'
  | 'vocab_discovered'
  | 'vocab_saved'
  | 'vocab_practiced'
  | 'vocab_mastered'
  | 'exercise_attempt'
  | 'tutor_turn';

export function recordLearningEvent(params: {
  workspaceId: string;
  eventType: LearningEventType;
  entityId?: string | null;
  durationSeconds?: number;
  isCorrect?: boolean | null;
  idempotencyKey?: string | null;
  createdAt?: number;
  timezone?: string;
}): { inserted: boolean; id: string; localDate: string } {
  const createdAt = params.createdAt ?? Date.now();
  const wsRow = db
    .prepare('SELECT timezone FROM workspaces WHERE id = ?')
    .get(params.workspaceId) as { timezone?: string } | undefined;
  const tz = normalizeTimezone(params.timezone || wsRow?.timezone);
  const localDate = localDateKey(createdAt, tz);
  const id = `evt-${crypto.randomUUID()}`;
  const durationSeconds = Math.max(0, Math.min(3600, Math.round(params.durationSeconds ?? 0)));
  const isCorrectVal =
    params.isCorrect === true ? 1 : params.isCorrect === false ? 0 : null;
  const idempKey = params.idempotencyKey?.trim() || null;

  const stmt = idempKey
    ? db.prepare(
        `INSERT OR IGNORE INTO workspace_learning_events (
          id, workspace_id, idempotency_key, event_type, entity_id,
          duration_seconds, is_correct, local_date, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
    : db.prepare(
        `INSERT INTO workspace_learning_events (
          id, workspace_id, idempotency_key, event_type, entity_id,
          duration_seconds, is_correct, local_date, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

  const info = stmt.run(
    id,
    params.workspaceId,
    idempKey,
    params.eventType,
    params.entityId ?? null,
    durationSeconds,
    isCorrectVal,
    localDate,
    createdAt
  );

  return {
    inserted: Number(info.changes) > 0,
    id,
    localDate,
  };
}

export function recordStudyTimeHeartbeat(params: {
  workspaceId: string;
  seconds: number;
  entityId?: string;
  idempotencyKey: string;
  timezone?: string;
  nowMs?: number;
}): { recordedSeconds: number; deduplicated: boolean } {
  const nowMs = params.nowMs ?? Date.now();
  const clampedSeconds = Math.max(1, Math.min(120, Math.round(params.seconds)));
  const tz = params.timezone
    ? updateWorkspaceTimezoneIfProvided(params.workspaceId, params.timezone)
    : normalizeTimezone(
        (
          db.prepare('SELECT timezone FROM workspaces WHERE id = ?').get(params.workspaceId) as
            | { timezone?: string }
            | undefined
        )?.timezone
      );

  // Guard against overly dense duplicate heartbeats for same session/timestamp
  const res = recordLearningEvent({
    workspaceId: params.workspaceId,
    eventType: 'study_session',
    entityId: params.entityId || 'workspace',
    durationSeconds: clampedSeconds,
    idempotencyKey: `study:${params.idempotencyKey}`,
    createdAt: nowMs,
    timezone: tz,
  });

  syncWorkspaceDerivedFields(params.workspaceId, nowMs);
  return {
    recordedSeconds: res.inserted ? clampedSeconds : 0,
    deduplicated: !res.inserted,
  };
}

export function discoverVocabularyItems(params: {
  workspaceId: string;
  items: Array<{ phrase: string; translation?: string; note?: string; source?: string }>;
  entityId?: string;
  nowMs?: number;
  timezone?: string;
}): number {
  const nowMs = params.nowMs ?? Date.now();
  let newlyDiscovered = 0;

  for (const item of params.items) {
    const cleanPhrase = item.phrase.trim();
    const key = normalizePhraseKey(cleanPhrase);
    if (!key) continue;

    const existing = db
      .prepare('SELECT id, discovered_at FROM workspace_vocabulary_states WHERE workspace_id = ? AND phrase_key = ?')
      .get(params.workspaceId, key) as { id: string; discovered_at: number | null } | undefined;

    if (!existing) {
      db.prepare(
        `INSERT INTO workspace_vocabulary_states (
          id, workspace_id, phrase_key, phrase, translation, note, source,
          discovered_at, saved, practiced_count, mastered,
          next_review_at, last_reviewed_at, interval_days, ease_factor, review_count, consecutive_correct,
          last_rating, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, NULL, NULL, 0, 2.5, 0, 0, NULL, ?, ?)`
      ).run(
        `voc-${crypto.randomUUID()}`,
        params.workspaceId,
        key,
        cleanPhrase,
        item.translation || '',
        item.note || '',
        item.source || 'lesson',
        nowMs,
        nowMs,
        nowMs
      );
      recordLearningEvent({
        workspaceId: params.workspaceId,
        eventType: 'vocab_discovered',
        entityId: params.entityId || key,
        idempotencyKey: `discover:${key}`,
        createdAt: nowMs,
        timezone: params.timezone,
      });
      newlyDiscovered += 1;
    } else if (!existing.discovered_at) {
      db.prepare(
        'UPDATE workspace_vocabulary_states SET discovered_at = ?, updated_at = ? WHERE id = ?'
      ).run(nowMs, nowMs, existing.id);
      recordLearningEvent({
        workspaceId: params.workspaceId,
        eventType: 'vocab_discovered',
        entityId: params.entityId || key,
        idempotencyKey: `discover:${key}`,
        createdAt: nowMs,
        timezone: params.timezone,
      });
      newlyDiscovered += 1;
    }
  }

  return newlyDiscovered;
}

export function upsertPhraseForReview(params: {
  workspaceId: string;
  phrase: string;
  translation: string;
  note: string;
  source: 'Tutor Correction' | 'Saved Phrase' | 'Lesson Drill';
  markSaved: boolean;
  resetForReview?: boolean;
  nowMs?: number;
  timezone?: string;
}): string | null {
  const nowMs = params.nowMs ?? Date.now();
  const cleanPhrase = params.phrase.trim();
  const key = normalizePhraseKey(cleanPhrase);
  if (!key) return null;

  // Ensure discovered (and NEVER automatically mastered!)
  discoverVocabularyItems({
    workspaceId: params.workspaceId,
    items: [
      {
        phrase: cleanPhrase,
        translation: params.translation,
        note: params.note,
        source: params.source,
      },
    ],
    entityId: key,
    nowMs,
    timezone: params.timezone,
  });

  if (params.resetForReview) {
    db.prepare(
      `UPDATE workspace_vocabulary_states
       SET source = ?,
           translation = CASE WHEN ? != '' THEN ? ELSE translation END,
           note = CASE WHEN ? != '' THEN ? ELSE note END,
           mastered = 0,
           mastered_at = NULL,
           consecutive_correct = 0,
           interval_days = 0,
           next_review_at = ?,
           updated_at = ?
       WHERE workspace_id = ? AND phrase_key = ?`
    ).run(
      params.source,
      params.translation,
      params.translation,
      params.note,
      params.note,
      nowMs,
      nowMs,
      params.workspaceId,
      key
    );
  } else {
    db.prepare(
      `UPDATE workspace_vocabulary_states
       SET next_review_at = COALESCE(next_review_at, ?),
           translation = CASE WHEN translation = '' THEN ? ELSE translation END,
           note = CASE WHEN note = '' THEN ? ELSE note END,
           updated_at = ?
       WHERE workspace_id = ? AND phrase_key = ?`
    ).run(nowMs, params.translation, params.note, nowMs, params.workspaceId, key);
  }

  if (params.markSaved) {
    db.prepare(
      `UPDATE workspace_vocabulary_states
       SET saved = 1,
           saved_at = COALESCE(saved_at, ?),
           next_review_at = COALESCE(next_review_at, ?),
           translation = CASE WHEN translation = '' THEN ? ELSE translation END,
           note = CASE WHEN note = '' THEN ? ELSE note END,
           updated_at = ?
       WHERE workspace_id = ? AND phrase_key = ?`
    ).run(nowMs, nowMs, params.translation, params.note, nowMs, params.workspaceId, key);

    recordLearningEvent({
      workspaceId: params.workspaceId,
      eventType: 'vocab_saved',
      entityId: key,
      idempotencyKey: `save:${key}`,
      createdAt: nowMs,
      timezone: params.timezone,
    });
  }

  const row = db
    .prepare('SELECT id FROM workspace_vocabulary_states WHERE workspace_id = ? AND phrase_key = ?')
    .get(params.workspaceId, key) as { id: string } | undefined;
  return row?.id ?? null;
}

export function unsaveVocabularyPhrase(workspaceId: string, phrase: string, nowMs = Date.now()): void {
  const key = normalizePhraseKey(phrase);
  if (!key) return;
  db.prepare(
    `UPDATE workspace_vocabulary_states
     SET saved = 0,
         saved_at = NULL,
         next_review_at = CASE WHEN source = 'Saved Phrase' AND review_count = 0 THEN NULL ELSE next_review_at END,
         updated_at = ?
     WHERE workspace_id = ? AND phrase_key = ?`
  ).run(nowMs, workspaceId, key);
}

export function recordVocabularyPractice(params: {
  workspaceId: string;
  phrase: string;
  translation?: string;
  note?: string;
  entityId?: string;
  idempotencyKey?: string;
  recordAsExerciseAttempt?: boolean;
  isCorrect?: boolean;
  queueForReview?: boolean;
  nowMs?: number;
  timezone?: string;
}): { practiced: boolean } {
  const nowMs = params.nowMs ?? Date.now();
  const cleanPhrase = params.phrase.trim();
  const key = normalizePhraseKey(cleanPhrase);
  if (!key) return { practiced: false };

  discoverVocabularyItems({
    workspaceId: params.workspaceId,
    items: [
      {
        phrase: cleanPhrase,
        translation: params.translation || '',
        note: params.note || '',
        source: 'Lesson Drill',
      },
    ],
    entityId: params.entityId || key,
    nowMs,
    timezone: params.timezone,
  });

  const evt = recordLearningEvent({
    workspaceId: params.workspaceId,
    eventType: 'vocab_practiced',
    entityId: params.entityId || key,
    idempotencyKey: params.idempotencyKey || null,
    createdAt: nowMs,
    timezone: params.timezone,
  });

  if (evt.inserted) {
    db.prepare(
      `UPDATE workspace_vocabulary_states
       SET practiced_count = practiced_count + 1,
           last_practiced_at = ?,
           next_review_at = CASE WHEN ? = 1 THEN COALESCE(next_review_at, ?) ELSE next_review_at END,
           updated_at = ?
       WHERE workspace_id = ? AND phrase_key = ?`
    ).run(nowMs, params.queueForReview ? 1 : 0, nowMs, nowMs, params.workspaceId, key);

    if (params.recordAsExerciseAttempt) {
      recordLearningEvent({
        workspaceId: params.workspaceId,
        eventType: 'exercise_attempt',
        entityId: params.entityId || key,
        isCorrect: Boolean(params.isCorrect),
        idempotencyKey: params.idempotencyKey ? `ex:${params.idempotencyKey}` : null,
        createdAt: nowMs,
        timezone: params.timezone,
      });
    }
  }

  syncWorkspaceDerivedFields(params.workspaceId, nowMs);
  return { practiced: evt.inserted };
}

interface VocabStateDbRow {
  id: string;
  workspace_id: string;
  phrase_key: string;
  phrase: string;
  translation: string;
  note: string;
  source: string;
  discovered_at: number | null;
  saved: number;
  saved_at: number | null;
  practiced_count: number;
  last_practiced_at: number | null;
  mastered: number;
  mastered_at: number | null;
  next_review_at: number | null;
  last_reviewed_at: number | null;
  interval_days: number;
  ease_factor: number;
  review_count: number;
  consecutive_correct: number;
  last_rating: string | null;
  created_at: number | null;
  updated_at: number | null;
  deck_id?: string | null;
}

function getWorkspaceTimezone(workspaceId: string): string {
  const row = db
    .prepare('SELECT timezone FROM workspaces WHERE id = ?')
    .get(workspaceId) as { timezone?: string } | undefined;
  return normalizeTimezone(row?.timezone);
}

function resolveVocabularyCardForWorkspace(
  workspaceId: string,
  cardOrDeckId: string
): VocabStateDbRow | null {
  const direct = db
    .prepare(
      `SELECT v.*,
              (SELECT d.id FROM workspace_review_deck d
               WHERE d.workspace_id = v.workspace_id AND lower(trim(d.phrase)) = v.phrase_key
               ORDER BY d.created_at DESC LIMIT 1) AS deck_id
       FROM workspace_vocabulary_states v
       WHERE v.id = ? AND v.workspace_id = ?`
    )
    .get(cardOrDeckId, workspaceId) as VocabStateDbRow | undefined;

  if (direct) return direct;

  const deckRow = db
    .prepare(
      'SELECT id, workspace_id, phrase, translation, note, source, mastered, created_at FROM workspace_review_deck WHERE id = ? AND workspace_id = ?'
    )
    .get(cardOrDeckId, workspaceId) as
    | {
        id: string;
        workspace_id: string;
        phrase: string;
        translation: string;
        note: string;
        source: string;
        mastered: number;
        created_at: number;
      }
    | undefined;

  if (!deckRow) return null;

  const key = normalizePhraseKey(deckRow.phrase);
  let byKey = db
    .prepare(
      `SELECT v.*, ? AS deck_id
       FROM workspace_vocabulary_states v
       WHERE v.workspace_id = ? AND v.phrase_key = ?`
    )
    .get(deckRow.id, workspaceId, key) as VocabStateDbRow | undefined;

  if (!byKey) {
    const newId = `voc-${deckRow.id}`;
    db.prepare(
      `INSERT OR IGNORE INTO workspace_vocabulary_states (
        id, workspace_id, phrase_key, phrase, translation, note, source,
        discovered_at, saved, saved_at, practiced_count, last_practiced_at, mastered, mastered_at,
        next_review_at, last_reviewed_at, interval_days, ease_factor, review_count, consecutive_correct,
        last_rating, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newId,
      workspaceId,
      key,
      deckRow.phrase,
      deckRow.translation,
      deckRow.note,
      deckRow.source,
      deckRow.created_at,
      deckRow.source === 'Saved Phrase' ? 1 : 0,
      deckRow.source === 'Saved Phrase' ? deckRow.created_at : null,
      deckRow.mastered ? 3 : 0,
      deckRow.mastered ? deckRow.created_at : null,
      deckRow.mastered,
      deckRow.mastered ? deckRow.created_at : null,
      deckRow.mastered ? deckRow.created_at + 21 * DAY_MS : deckRow.created_at,
      deckRow.mastered ? deckRow.created_at : null,
      deckRow.mastered ? 21 : 0,
      2.5,
      deckRow.mastered ? 3 : 0,
      deckRow.mastered ? 3 : 0,
      deckRow.mastered ? 'Good' : null,
      deckRow.created_at,
      deckRow.created_at
    );
    byKey = db
      .prepare(
        `SELECT v.*, ? AS deck_id
         FROM workspace_vocabulary_states v
         WHERE v.workspace_id = ? AND v.phrase_key = ?`
      )
      .get(deckRow.id, workspaceId, key) as VocabStateDbRow | undefined;
  }

  return byKey ?? null;
}

function mapVocabRowToReviewDeckItem(
  row: VocabStateDbRow,
  tz: string,
  nowMs: number
): ReviewDeckItem {
  const todayKey = localDateKey(nowMs, tz);
  const nextReviewAt = row.next_review_at ?? null;
  const dueDateKey = nextReviewAt !== null ? localDateKey(nextReviewAt, tz) : null;
  const mastered = Boolean(row.mastered);
  const dueState = classifyDueState({
    nextReviewAt,
    mastered,
    nowMs,
    todayDateKey: todayKey,
    dueDateKey,
  });

  const sm2State = {
    intervalDays: Number(row.interval_days ?? 0),
    easeFactor: Number(row.ease_factor ?? SM2_CONSTANTS.DEFAULT_EASE_FACTOR),
    reviewCount: Number(row.review_count ?? 0),
    consecutiveCorrect: Number(row.consecutive_correct ?? 0),
    mastered,
    nextReviewAt,
    lastReviewedAt: row.last_reviewed_at ?? null,
    lastRating: (row.last_rating as ReviewRating | null) ?? null,
  };

  return {
    id: row.deck_id || row.id,
    vocabId: row.id,
    phrase: String(row.phrase),
    translation: String(row.translation || ''),
    note: String(row.note || ''),
    source: (['Tutor Correction', 'Saved Phrase', 'Lesson Drill'].includes(row.source)
      ? row.source
      : 'Saved Phrase') as ReviewDeckItem['source'],
    mastered,
    saved: Boolean(row.saved),
    nextReviewAt,
    lastReviewedAt: row.last_reviewed_at ?? null,
    intervalDays: sm2State.intervalDays,
    easeFactor: sm2State.easeFactor,
    reviewCount: sm2State.reviewCount,
    consecutiveCorrect: sm2State.consecutiveCorrect,
    lastRating: sm2State.lastRating,
    dueState,
    previewIntervals: previewRatingIntervals(sm2State, nowMs),
  };
}

export function getReviewDeckForUser(workspaceId: string, nowMs = Date.now()): ReviewDeckItem[] {
  const tz = getWorkspaceTimezone(workspaceId);
  const rows = db
    .prepare(
      `SELECT v.*,
              (SELECT d.id FROM workspace_review_deck d
               WHERE d.workspace_id = v.workspace_id AND lower(trim(d.phrase)) = v.phrase_key
               ORDER BY d.created_at DESC LIMIT 1) AS deck_id
       FROM workspace_vocabulary_states v
       WHERE v.workspace_id = ?
         AND v.next_review_at IS NOT NULL
       ORDER BY COALESCE(v.next_review_at, v.created_at, 0) ASC
       LIMIT 200`
    )
    .all(workspaceId) as unknown as VocabStateDbRow[];

  return rows.map((r) => mapVocabRowToReviewDeckItem(r, tz, nowMs));
}

export function getDueReviewCards(
  workspaceId: string,
  nowMs = Date.now()
): {
  cards: ReviewDeckItem[];
  upcomingCards: ReviewDeckItem[];
  masteredCards: ReviewDeckItem[];
  allCards: ReviewDeckItem[];
  summary: ReviewSummaryDTO;
} {
  const allCards = getReviewDeckForUser(workspaceId, nowMs);
  const cards = allCards.filter((c) => c.dueState === 'overdue' || c.dueState === 'due');
  const overdueCount = allCards.filter((c) => c.dueState === 'overdue').length;
  const upcomingCards = allCards.filter((c) => c.dueState === 'upcoming');
  const masteredCards = allCards.filter((c) => c.mastered);

  return {
    cards,
    upcomingCards,
    masteredCards,
    allCards,
    summary: {
      dueCount: cards.length,
      overdueCount,
      upcomingCount: upcomingCards.length,
      masteredCount: masteredCards.length,
      totalQueuedCount: allCards.length,
    },
  };
}

export function recordSpacedRepetitionAttempt(params: {
  workspaceId: string;
  cardId: string;
  rating: ReviewRating;
  idempotencyKey?: string;
  nowMs?: number;
  timezone?: string;
}): {
  found: boolean;
  deduplicated: boolean;
  card?: ReviewDeckItem;
  reviewResult?: ReviewAttemptResultDTO;
} {
  const nowMs = params.nowMs ?? Date.now();
  const tz = params.timezone
    ? updateWorkspaceTimezoneIfProvided(params.workspaceId, params.timezone)
    : getWorkspaceTimezone(params.workspaceId);

  const vocabRow = resolveVocabularyCardForWorkspace(params.workspaceId, params.cardId);
  if (!vocabRow) {
    return { found: false, deduplicated: false };
  }

  const cleanIdemp = params.idempotencyKey?.trim() || null;

  if (cleanIdemp) {
    const existingHistory = db
      .prepare(
        `SELECT rating, was_correct, previous_interval_days, new_interval_days,
                new_ease_factor, new_next_review_at
         FROM workspace_review_history
         WHERE workspace_id = ? AND idempotency_key = ?`
      )
      .get(params.workspaceId, cleanIdemp) as
      | {
          rating: ReviewRating;
          was_correct: number;
          previous_interval_days: number;
          new_interval_days: number;
          new_ease_factor: number;
          new_next_review_at: number;
        }
      | undefined;

    if (existingHistory) {
      const currentRow = resolveVocabularyCardForWorkspace(params.workspaceId, vocabRow.id)!;
      const mapped = mapVocabRowToReviewDeckItem(currentRow, tz, nowMs);
      return {
        found: true,
        deduplicated: true,
        card: mapped,
        reviewResult: {
          deduplicated: true,
          rating: existingHistory.rating,
          wasCorrect: Boolean(existingHistory.was_correct),
          previousIntervalDays: Number(existingHistory.previous_interval_days),
          newIntervalDays: Number(existingHistory.new_interval_days),
          nextIntervalLabel: formatIntervalLabel(Number(existingHistory.new_interval_days)),
          easeFactor: Number(existingHistory.new_ease_factor),
          consecutiveCorrect: mapped.consecutiveCorrect ?? 0,
          reviewCount: mapped.reviewCount ?? 0,
          mastered: mapped.mastered,
          newlyMastered: false,
          nextReviewAt: Number(existingHistory.new_next_review_at),
        },
      };
    }
  }

  const schedule = calculateNextSM2Schedule(
    {
      intervalDays: Number(vocabRow.interval_days ?? 0),
      easeFactor: Number(vocabRow.ease_factor ?? SM2_CONSTANTS.DEFAULT_EASE_FACTOR),
      reviewCount: Number(vocabRow.review_count ?? 0),
      consecutiveCorrect: Number(vocabRow.consecutive_correct ?? 0),
      mastered: Boolean(vocabRow.mastered),
      nextReviewAt: vocabRow.next_review_at ?? null,
      lastReviewedAt: vocabRow.last_reviewed_at ?? null,
      lastRating: (vocabRow.last_rating as ReviewRating | null) ?? null,
    },
    params.rating,
    nowMs
  );

  const historyId = `rvh-${crypto.randomUUID()}`;
  const localDate = localDateKey(nowMs, tz);
  const nextMasteredInt = schedule.mastered ? 1 : 0;
  const nextMasteredAt = schedule.mastered ? vocabRow.mastered_at ?? nowMs : null;

  db.prepare(
    `UPDATE workspace_vocabulary_states
     SET next_review_at = ?,
         last_reviewed_at = ?,
         interval_days = ?,
         ease_factor = ?,
         review_count = ?,
         consecutive_correct = ?,
         last_rating = ?,
         practiced_count = practiced_count + 1,
         last_practiced_at = ?,
         mastered = ?,
         mastered_at = ?,
         updated_at = ?
     WHERE id = ? AND workspace_id = ?`
  ).run(
    schedule.newNextReviewAt,
    nowMs,
    schedule.newIntervalDays,
    schedule.newEaseFactor,
    schedule.reviewCount,
    schedule.consecutiveCorrect,
    schedule.rating,
    nowMs,
    nextMasteredInt,
    nextMasteredAt,
    nowMs,
    vocabRow.id,
    params.workspaceId
  );

  // Sync mirrored mastered state in workspace_review_deck if present
  db.prepare(
    `UPDATE workspace_review_deck
     SET mastered = ?
     WHERE workspace_id = ? AND lower(trim(phrase)) = ?`
  ).run(nextMasteredInt, params.workspaceId, vocabRow.phrase_key);

  db.prepare(
    `INSERT INTO workspace_review_history (
      id, workspace_id, vocab_id, phrase_key, idempotency_key,
      rating, was_correct, previous_interval_days, new_interval_days,
      previous_ease_factor, new_ease_factor, previous_next_review_at, new_next_review_at,
      local_date, reviewed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    historyId,
    params.workspaceId,
    vocabRow.id,
    vocabRow.phrase_key,
    cleanIdemp,
    schedule.rating,
    schedule.wasCorrect ? 1 : 0,
    schedule.previousIntervalDays,
    schedule.newIntervalDays,
    schedule.previousEaseFactor,
    schedule.newEaseFactor,
    schedule.previousNextReviewAt,
    schedule.newNextReviewAt,
    localDate,
    nowMs
  );

  // Record review practice in learning events (NEVER double-counted as exercise_attempt)
  recordLearningEvent({
    workspaceId: params.workspaceId,
    eventType: 'vocab_practiced',
    entityId: vocabRow.id,
    idempotencyKey: `rev_prac:${cleanIdemp || historyId}`,
    createdAt: nowMs,
    timezone: tz,
  });

  if (schedule.newlyMastered) {
    recordLearningEvent({
      workspaceId: params.workspaceId,
      eventType: 'vocab_mastered',
      entityId: vocabRow.id,
      idempotencyKey: `rev_master:${vocabRow.id}:${historyId}`,
      createdAt: nowMs,
      timezone: tz,
    });
    const wsRow = db
      .prepare('SELECT name FROM workspaces WHERE id = ?')
      .get(params.workspaceId) as { name?: string } | undefined;
    db.prepare('INSERT INTO workspace_activities (id, workspace_id, text, created_at) VALUES (?, ?, ?, ?)').run(
      `act-${crypto.randomUUID()}`,
      params.workspaceId,
      `${wsRow?.name || 'Learner'} mastered "${vocabRow.phrase}"`,
      nowMs
    );
  }

  syncWorkspaceDerivedFields(params.workspaceId, nowMs);

  const updatedRow = resolveVocabularyCardForWorkspace(params.workspaceId, vocabRow.id)!;
  return {
    found: true,
    deduplicated: false,
    card: mapVocabRowToReviewDeckItem(updatedRow, tz, nowMs),
    reviewResult: {
      deduplicated: false,
      rating: schedule.rating,
      wasCorrect: schedule.wasCorrect,
      previousIntervalDays: schedule.previousIntervalDays,
      newIntervalDays: schedule.newIntervalDays,
      nextIntervalLabel: schedule.nextIntervalLabel,
      easeFactor: schedule.newEaseFactor,
      consecutiveCorrect: schedule.consecutiveCorrect,
      reviewCount: schedule.reviewCount,
      mastered: schedule.mastered,
      newlyMastered: schedule.newlyMastered,
      nextReviewAt: schedule.newNextReviewAt,
    },
  };
}

export function getUpcomingReviewCounts(
  workspaceId: string,
  nowMs = Date.now()
): ReviewUpcomingDTO {
  const tz = getWorkspaceTimezone(workspaceId);
  const todayKey = localDateKey(nowMs, tz);

  const rows = db
    .prepare(
      `SELECT next_review_at, mastered
       FROM workspace_vocabulary_states
       WHERE workspace_id = ? AND next_review_at IS NOT NULL`
    )
    .all(workspaceId) as Array<{ next_review_at: number; mastered: number }>;

  let dueNowCount = 0;
  let overdueCount = 0;
  let laterTodayCount = 0;
  let tomorrowCount = 0;
  let next7DaysCount = 0;

  const dateBuckets = new Map<string, number>();
  for (let offset = 0; offset < 7; offset += 1) {
    dateBuckets.set(shiftDateKey(todayKey, offset), 0);
  }

  for (const r of rows) {
    const nextAt = Number(r.next_review_at);
    const dueKey = localDateKey(nextAt, tz);
    if (nextAt <= nowMs) {
      dueNowCount += 1;
      if (dueKey < todayKey || nowMs - nextAt >= DAY_MS) {
        overdueCount += 1;
      }
      continue;
    }

    const dayDiff = diffDateKeysInDays(dueKey, todayKey);
    if (dayDiff === 0) {
      laterTodayCount += 1;
    } else if (dayDiff === 1) {
      tomorrowCount += 1;
    }

    if (dayDiff >= 0 && dayDiff < 7) {
      next7DaysCount += 1;
      dateBuckets.set(dueKey, (dateBuckets.get(dueKey) || 0) + 1);
    }
  }

  return {
    timezone: tz,
    dueNowCount,
    overdueCount,
    laterTodayCount,
    tomorrowCount,
    next7DaysCount,
    byDate: Array.from(dateBuckets.entries()).map(([dateKey, count]) => ({
      dateKey,
      dateLabel: formatDateLabelShort(dateKey),
      count,
    })),
  };
}

export function getReviewHistoryForUser(
  workspaceId: string,
  limit = 30
): {
  entries: ReviewHistoryEntry[];
  totalReviews: number;
  correctReviews: number;
  reviewAccuracyPct: number | null;
} {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const rows = db
    .prepare(
      `SELECT h.id, h.vocab_id, v.phrase, v.translation, v.source, h.rating, h.was_correct,
              h.previous_interval_days, h.new_interval_days, h.previous_ease_factor, h.new_ease_factor,
              h.new_next_review_at, h.local_date, h.reviewed_at
       FROM workspace_review_history h
       JOIN workspace_vocabulary_states v ON v.id = h.vocab_id
       WHERE h.workspace_id = ?
       ORDER BY h.reviewed_at DESC
       LIMIT ?`
    )
    .all(workspaceId, safeLimit) as Array<Record<string, unknown>>;

  const agg = db
    .prepare(
      `SELECT COUNT(*) AS total_reviews,
              SUM(CASE WHEN was_correct = 1 THEN 1 ELSE 0 END) AS correct_reviews
       FROM workspace_review_history
       WHERE workspace_id = ?`
    )
    .get(workspaceId) as { total_reviews: number; correct_reviews: number | null };

  const totalReviews = Number(agg?.total_reviews ?? 0);
  const correctReviews = Number(agg?.correct_reviews ?? 0);

  return {
    entries: rows.map((r) => ({
      id: String(r.id),
      vocabId: String(r.vocab_id),
      phrase: String(r.phrase),
      translation: String(r.translation || ''),
      source: String(r.source || 'Saved Phrase'),
      rating: r.rating as ReviewRating,
      wasCorrect: Boolean(r.was_correct),
      previousIntervalDays: Number(r.previous_interval_days),
      newIntervalDays: Number(r.new_interval_days),
      previousEaseFactor: Number(r.previous_ease_factor),
      newEaseFactor: Number(r.new_ease_factor),
      newNextReviewAt: Number(r.new_next_review_at),
      localDate: String(r.local_date),
      reviewedAt: Number(r.reviewed_at),
    })),
    totalReviews,
    correctReviews,
    reviewAccuracyPct: totalReviews > 0 ? Math.round((correctReviews / totalReviews) * 100) : null,
  };
}

export function getReviewProgressForUser(workspaceId: string, nowMs = Date.now()) {
  const vocabulary = getVocabularySummaryForUser(workspaceId);
  const dueData = getDueReviewCards(workspaceId, nowMs);
  const historySummary = getReviewHistoryForUser(workspaceId, 1);
  const analytics = getAnalyticsDTO(workspaceId, nowMs);

  return {
    vocabulary,
    reviewStats: {
      totalQueued: dueData.summary.totalQueuedCount,
      dueCount: dueData.summary.dueCount,
      overdueCount: dueData.summary.overdueCount,
      upcomingCount: dueData.summary.upcomingCount,
      masteredCount: dueData.summary.masteredCount,
      totalReviews: historySummary.totalReviews,
      correctReviews: historySummary.correctReviews,
      reviewAccuracyPct: historySummary.reviewAccuracyPct,
    },
    exerciseStats: {
      evaluatedExercisesCount: analytics.evaluatedExercisesCount,
      correctExercisesCount: analytics.correctExercisesCount,
      exerciseAccuracyPct: analytics.accuracyPct,
    },
    items: dueData.allCards,
  };
}

export function markReviewCardMastered(params: {
  workspaceId: string;
  reviewCardId: string;
  phrase: string;
  idempotencyKey?: string;
  nowMs?: number;
  timezone?: string;
}): { newlyMastered: boolean } {
  const res = recordSpacedRepetitionAttempt({
    workspaceId: params.workspaceId,
    cardId: params.reviewCardId,
    rating: 'Good',
    idempotencyKey: params.idempotencyKey ? `legacy_good:${params.idempotencyKey}` : undefined,
    nowMs: params.nowMs,
    timezone: params.timezone,
  });
  return { newlyMastered: Boolean(res.reviewResult?.newlyMastered) };
}

export function getPriorityDuePhrasesForTutor(
  workspaceId: string,
  limit = 5,
  nowMs = Date.now()
): TutorDueFocusPhrase[] {
  const safeLimit = Math.max(1, Math.min(8, Math.floor(limit)));
  const rows = db
    .prepare(
      `SELECT phrase, translation, review_count, consecutive_correct
       FROM workspace_vocabulary_states
       WHERE workspace_id = ?
         AND (
           (next_review_at IS NOT NULL AND next_review_at <= ?)
           OR (review_count > 0 AND consecutive_correct = 0)
         )
       ORDER BY
         CASE WHEN review_count > 0 AND consecutive_correct = 0 THEN 0 ELSE 1 END ASC,
         COALESCE(next_review_at, updated_at, created_at, 0) ASC
       LIMIT ?`
    )
    .all(workspaceId, nowMs, safeLimit) as Array<{
    phrase: string;
    translation: string;
    review_count: number;
    consecutive_correct: number;
  }>;

  return rows.map((r) => ({
    phrase: String(r.phrase),
    translation: String(r.translation || ''),
    isLapsed: Number(r.review_count || 0) > 0 && Number(r.consecutive_correct || 0) === 0,
  }));
}

export function resetReviewCardSchedule(
  workspaceId: string,
  cardId: string,
  nowMs = Date.now()
): { found: boolean; card?: ReviewDeckItem } {
  const vocabRow = resolveVocabularyCardForWorkspace(workspaceId, cardId);
  if (!vocabRow) return { found: false };

  const tz = getWorkspaceTimezone(workspaceId);

  db.prepare(
    `UPDATE workspace_vocabulary_states
     SET interval_days = 0,
         ease_factor = 2.5,
         consecutive_correct = 0,
         mastered = 0,
         mastered_at = NULL,
         last_rating = NULL,
         next_review_at = ?,
         updated_at = ?
     WHERE id = ? AND workspace_id = ?`
  ).run(nowMs, nowMs, vocabRow.id, workspaceId);

  db.prepare(
    `UPDATE workspace_review_deck
     SET mastered = 0
     WHERE workspace_id = ? AND lower(trim(phrase)) = ?`
  ).run(workspaceId, vocabRow.phrase_key);

  syncWorkspaceDerivedFields(workspaceId, nowMs);

  const updated = resolveVocabularyCardForWorkspace(workspaceId, vocabRow.id)!;
  return {
    found: true,
    card: mapVocabRowToReviewDeckItem(updated, tz, nowMs),
  };
}

export function removeReviewCardFromQueue(
  workspaceId: string,
  cardId: string,
  nowMs = Date.now()
): { found: boolean; phrase?: string } {
  const vocabRow = resolveVocabularyCardForWorkspace(workspaceId, cardId);
  if (!vocabRow) return { found: false };

  db.prepare(
    `UPDATE workspace_vocabulary_states
     SET next_review_at = NULL,
         saved = 0,
         saved_at = NULL,
         updated_at = ?
     WHERE id = ? AND workspace_id = ?`
  ).run(nowMs, vocabRow.id, workspaceId);

  db.prepare(
    `DELETE FROM workspace_review_deck
     WHERE workspace_id = ? AND lower(trim(phrase)) = ?`
  ).run(workspaceId, vocabRow.phrase_key);

  syncWorkspaceDerivedFields(workspaceId, nowMs);
  return { found: true, phrase: vocabRow.phrase };
}

// 4. Analytics Aggregation & Streak Engine (Single Source of Truth)
export function getVocabularySummaryForUser(workspaceId: string): VocabularySummary {
  const row = db
    .prepare(
      `SELECT
         SUM(CASE WHEN discovered_at IS NOT NULL THEN 1 ELSE 0 END) AS discovered,
         SUM(CASE WHEN saved = 1 THEN 1 ELSE 0 END) AS saved,
         SUM(CASE WHEN practiced_count > 0 THEN 1 ELSE 0 END) AS practiced,
         SUM(CASE WHEN mastered = 1 THEN 1 ELSE 0 END) AS mastered
       FROM workspace_vocabulary_states
       WHERE workspace_id = ?`
    )
    .get(workspaceId) as {
    discovered: number | null;
    saved: number | null;
    practiced: number | null;
    mastered: number | null;
  };

  return {
    discovered: Number(row?.discovered ?? 0),
    saved: Number(row?.saved ?? 0),
    practiced: Number(row?.practiced ?? 0),
    mastered: Number(row?.mastered ?? 0),
  };
}

interface DayAccumulator {
  studySeconds: number;
  wordsDiscovered: number;
  wordsPracticed: number;
  wordsMastered: number;
  lessonsCompleted: number;
  exercisesEvaluated: number;
  exercisesCorrect: number;
  tutorTurns: number;
}

function emptyDayAccumulator(): DayAccumulator {
  return {
    studySeconds: 0,
    wordsDiscovered: 0,
    wordsPracticed: 0,
    wordsMastered: 0,
    lessonsCompleted: 0,
    exercisesEvaluated: 0,
    exercisesCorrect: 0,
    tutorTurns: 0,
  };
}

function isDayQualified(acc: DayAccumulator): boolean {
  return (
    acc.studySeconds >= 60 ||
    acc.lessonsCompleted > 0 ||
    acc.wordsPracticed > 0 ||
    acc.wordsMastered > 0 ||
    acc.exercisesEvaluated > 0 ||
    acc.tutorTurns > 0
  );
}

export function getAnalyticsDTO(workspaceId: string, nowMs = Date.now()): LearningAnalyticsDTO {
  const wsRow = db
    .prepare('SELECT timezone, longest_streak_days FROM workspaces WHERE id = ?')
    .get(workspaceId) as { timezone?: string; longest_streak_days?: number } | undefined;

  const tz = normalizeTimezone(wsRow?.timezone);
  const todayKey = localDateKey(nowMs, tz);
  const yesterdayKey = shiftDateKey(todayKey, -1);

  const events = db
    .prepare(
      `SELECT event_type, duration_seconds, is_correct, local_date
       FROM workspace_learning_events
       WHERE workspace_id = ?
       ORDER BY local_date ASC, created_at ASC`
    )
    .all(workspaceId) as Array<{
    event_type: string;
    duration_seconds: number;
    is_correct: number | null;
    local_date: string;
  }>;

  const byDate = new Map<string, DayAccumulator>();
  let totalEvaluated = 0;
  let totalCorrect = 0;

  for (const ev of events) {
    const key = ev.local_date;
    let acc = byDate.get(key);
    if (!acc) {
      acc = emptyDayAccumulator();
      byDate.set(key, acc);
    }

    switch (ev.event_type) {
      case 'study_session':
        acc.studySeconds += Number(ev.duration_seconds || 0);
        break;
      case 'vocab_discovered':
        acc.wordsDiscovered += 1;
        break;
      case 'vocab_practiced':
        acc.wordsPracticed += 1;
        break;
      case 'vocab_mastered':
        acc.wordsMastered += 1;
        break;
      case 'lesson_completed':
        acc.lessonsCompleted += 1;
        break;
      case 'tutor_turn':
        acc.tutorTurns += 1;
        break;
      case 'exercise_attempt':
        acc.exercisesEvaluated += 1;
        totalEvaluated += 1;
        if (ev.is_correct === 1) {
          acc.exercisesCorrect += 1;
          totalCorrect += 1;
        }
        break;
      default:
        break;
    }
  }

  // Qualifying days for streaks
  const qualifyingDates = Array.from(byDate.entries())
    .filter(([, acc]) => isDayQualified(acc))
    .map(([dateKey]) => dateKey)
    .sort();

  const qualifyingSet = new Set(qualifyingDates);

  // Current consecutive-day streak (active today or grace through yesterday)
  let currentStreak = 0;
  let cursor = qualifyingSet.has(todayKey)
    ? todayKey
    : qualifyingSet.has(yesterdayKey)
    ? yesterdayKey
    : '';
  while (cursor && qualifyingSet.has(cursor)) {
    currentStreak += 1;
    cursor = shiftDateKey(cursor, -1);
  }

  // Longest consecutive-day streak across all recorded qualifying history
  let longestStreak = 0;
  let run = 0;
  let prevKey = '';
  for (const dk of qualifyingDates) {
    if (prevKey && diffDateKeysInDays(dk, prevKey) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevKey = dk;
  }
  longestStreak = Math.max(longestStreak, currentStreak);

  // Compute deduplicated cumulative mastered count over time from current mastered vocabulary rows
  const masteredRows = db
    .prepare(
      `SELECT COALESCE(mastered_at, updated_at, created_at) AS ts
       FROM workspace_vocabulary_states
       WHERE workspace_id = ? AND mastered = 1`
    )
    .all(workspaceId) as Array<{ ts: number | null }>;

  const masteredByDate = new Map<string, number>();
  let unplacedMasteredCount = 0;
  for (const r of masteredRows) {
    if (r.ts !== null && Number.isFinite(Number(r.ts))) {
      const mKey = localDateKey(Number(r.ts), tz);
      const clampedKey = mKey > todayKey ? todayKey : mKey;
      masteredByDate.set(clampedKey, (masteredByDate.get(clampedKey) || 0) + 1);
    } else {
      unplacedMasteredCount += 1;
    }
  }

  // Build 30-day & 7-day series in chronological order ending on todayKey
  const buildSeries = (daysCount: number): DailyActivityPoint[] => {
    const firstDateKey = shiftDateKey(todayKey, -(daysCount - 1));
    let runningMastered = unplacedMasteredCount;
    for (const [mKey, cnt] of masteredByDate.entries()) {
      if (mKey < firstDateKey) {
        runningMastered += cnt;
      }
    }

    const result: DailyActivityPoint[] = [];
    for (let offset = daysCount - 1; offset >= 0; offset -= 1) {
      const dateKey = shiftDateKey(todayKey, -offset);
      const acc = byDate.get(dateKey) ?? emptyDayAccumulator();
      const studyMinutes = Math.floor(acc.studySeconds / 60);
      runningMastered += masteredByDate.get(dateKey) || 0;
      result.push({
        dateKey,
        dayLabel: formatWeekdayShort(dateKey),
        dateLabel: formatDateLabelShort(dateKey),
        studyMinutes,
        studySeconds: acc.studySeconds,
        wordsDiscovered: acc.wordsDiscovered,
        wordsPracticed: acc.wordsPracticed,
        wordsMastered: acc.wordsMastered,
        cumulativeMastered: runningMastered,
        lessonsCompleted: acc.lessonsCompleted,
        exercisesEvaluated: acc.exercisesEvaluated,
        exercisesCorrect: acc.exercisesCorrect,
        accuracyPct:
          acc.exercisesEvaluated > 0
            ? Math.round((acc.exercisesCorrect / acc.exercisesEvaluated) * 100)
            : null,
        qualified: isDayQualified(acc),
      });
    }
    return result;
  };

  const last30Days = buildSeries(30);
  const last7Days = last30Days.slice(-7);

  const dailyStudyLog: DailyStudyLogEntry[] = Array.from(byDate.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 14)
    .map(([dateKey, acc]) => ({
      dateKey,
      dateLabel: formatDateLabelShort(dateKey),
      studyMinutes: Math.floor(acc.studySeconds / 60),
      lessonsCompleted: acc.lessonsCompleted,
      exercisesEvaluated: acc.exercisesEvaluated,
      wordsMastered: acc.wordsMastered,
      qualified: isDayQualified(acc),
    }));

  const streak: StreakSummary = {
    currentDays: currentStreak,
    longestDays: longestStreak,
    todayQualified: qualifyingSet.has(todayKey),
    timezone: tz,
    weekDays: last7Days.map((d) => ({
      dateKey: d.dateKey,
      dayLabel: d.dayLabel,
      studyMinutes: d.studyMinutes,
      qualified: d.qualified,
      isToday: d.dateKey === todayKey,
    })),
  };

  const vocabulary = getVocabularySummaryForUser(workspaceId);
  const accuracyPct =
    totalEvaluated > 0 ? Math.round((totalCorrect / totalEvaluated) * 100) : null;

  const reviewAgg = db
    .prepare(
      `SELECT COUNT(*) AS total_reviews,
              SUM(CASE WHEN was_correct = 1 THEN 1 ELSE 0 END) AS correct_reviews
       FROM workspace_review_history
       WHERE workspace_id = ?`
    )
    .get(workspaceId) as { total_reviews: number; correct_reviews: number | null };
  const evaluatedReviewsCount = Number(reviewAgg?.total_reviews ?? 0);
  const correctReviewsCount = Number(reviewAgg?.correct_reviews ?? 0);
  const reviewAccuracyPct =
    evaluatedReviewsCount > 0
      ? Math.round((correctReviewsCount / evaluatedReviewsCount) * 100)
      : null;

  const dueData = getDueReviewCards(workspaceId, nowMs);

  return {
    vocabulary,
    accuracyPct,
    evaluatedExercisesCount: totalEvaluated,
    correctExercisesCount: totalCorrect,
    reviewAccuracyPct,
    evaluatedReviewsCount,
    correctReviewsCount,
    dueReviewCount: dueData.summary.dueCount,
    overdueReviewCount: dueData.summary.overdueCount,
    upcomingReviewCount: dueData.summary.upcomingCount,
    streak,
    last7Days,
    last30Days,
    dailyStudyLog,
  };
}

export function syncWorkspaceDerivedFields(workspaceId: string, nowMs = Date.now()): void {
  const row = db
    .prepare('SELECT target_language, timezone FROM workspaces WHERE id = ?')
    .get(workspaceId) as { target_language?: TargetLanguage; timezone?: string } | undefined;
  if (!row) return;

  const lang = row.target_language || 'Spanish';
  const tz = normalizeTimezone(row.timezone);
  const todayKey = localDateKey(nowMs, tz);
  const analytics = getAnalyticsDTO(workspaceId, nowMs);
  const todayPoint = analytics.last7Days[analytics.last7Days.length - 1];
  const todayMinutes = todayPoint?.studyMinutes ?? 0;

  const langLessonIds = new Set(
    AUTHORITATIVE_LESSONS.filter((l) => l.language === lang).map((l) => l.id)
  );
  const completedRows = db
    .prepare(
      'SELECT lesson_id FROM workspace_lesson_progress WHERE workspace_id = ? AND progress = 100'
    )
    .all(workspaceId) as Array<{ lesson_id: string }>;

  const unitsCompleted = completedRows.filter((r) => langLessonIds.has(r.lesson_id)).length;
  const totalUnits = getTotalUnitsForLanguage(lang);

  db.prepare(
    `UPDATE workspaces
     SET streak_days = ?,
         longest_streak_days = ?,
         today_study_minutes = ?,
         words_learned = ?,
         units_completed = ?,
         total_units = ?,
         accuracy = ?,
         quota_date = ?
     WHERE id = ?`
  ).run(
    analytics.streak.currentDays,
    analytics.streak.longestDays,
    todayMinutes,
    analytics.vocabulary.mastered,
    unitsCompleted,
    totalUnits,
    analytics.accuracyPct,
    todayKey,
    workspaceId
  );
}

// 5. Sanitized DTO Read Models
export function getUserProfileDTO(workspaceId: string, nowMs = Date.now()): UserProfile | null {
  refreshDailyStudyMinutesIfNeeded(workspaceId);
  const row = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspaceId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;

  const lang = (row.target_language as TargetLanguage) || 'Spanish';
  const cefr = (row.cefr_level as CEFRLevel) || 'B1';
  const level = levelLabelFor(lang, cefr);
  const tz = normalizeTimezone(row.timezone);

  const analytics = getAnalyticsDTO(workspaceId, nowMs);
  const todayPoint = analytics.last7Days[analytics.last7Days.length - 1];
  const langLessonIds = new Set(
    AUTHORITATIVE_LESSONS.filter((l) => l.language === lang).map((l) => l.id)
  );
  const completedRows = db
    .prepare(
      'SELECT lesson_id FROM workspace_lesson_progress WHERE workspace_id = ? AND progress = 100'
    )
    .all(workspaceId) as Array<{ lesson_id: string }>;
  const unitsCompleted = completedRows.filter((r) => langLessonIds.has(r.lesson_id)).length;
  const totalUnits = getTotalUnitsForLanguage(lang);

  // Only derive stats from events if events exist OR workspace has 0 legacy stats;
  // preserve genuine pre-existing workspace counts only when no event history exists and non-zero legacy stats were explicitly stored
  const hasEventsRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM workspace_learning_events WHERE workspace_id = ?')
    .get(workspaceId) as { cnt: number };
  const hasEvents = Number(hasEventsRow?.cnt ?? 0) > 0;

  const streakDays = hasEvents
    ? analytics.streak.currentDays
    : Number(row.streak_days ?? 0);
  const longestStreakDays = hasEvents
    ? analytics.streak.longestDays
    : Math.max(Number(row.longest_streak_days ?? 0), streakDays);
  const todayStudyMinutes = hasEvents
    ? todayPoint?.studyMinutes ?? 0
    : Number(row.today_study_minutes ?? 0);
  const wordsLearned = hasEvents || analytics.vocabulary.mastered > 0
    ? analytics.vocabulary.mastered
    : Number(row.words_learned ?? 0);
  const accuracy =
    analytics.evaluatedExercisesCount > 0
      ? analytics.accuracyPct
      : row.accuracy !== null && row.accuracy !== undefined
      ? Number(row.accuracy)
      : null;

  return {
    id: String(row.id),
    name: String(row.name || 'Learner'),
    targetLanguage: lang,
    learningGoal: (row.learning_goal as LearningGoal) || 'Travel',
    cefrLevel: cefr,
    level,
    targetProficiency: `${level} (${cefr})`,
    dailyLessonGoal: Number(row.daily_lesson_goal ?? 3),
    dailyStudyGoalMinutes: Number(row.daily_study_goal_minutes ?? 20),
    todayStudyMinutes,
    reminderTime: String(row.reminder_time || '7:00 PM'),
    streakDays,
    longestStreakDays,
    wordsLearned,
    unitsCompleted: hasEvents ? unitsCompleted : Math.max(unitsCompleted, Number(row.units_completed ?? 0)),
    totalUnits,
    accuracy,
    evaluatedExercisesCount: analytics.evaluatedExercisesCount,
    activeTopic: String(row.active_topic || AUTHORITATIVE_MISSIONS[lang][0].scenario),
    timezone: tz,
  };
}

export function getPreferencesDTO(workspaceId: string): AppPreferences {
  const row = db
    .prepare('SELECT * FROM workspace_preferences WHERE workspace_id = ?')
    .get(workspaceId) as Record<string, unknown> | undefined;

  let downloadedPackIds: string[] = [];
  if (row?.downloaded_pack_ids) {
    try {
      const parsed = JSON.parse(String(row.downloaded_pack_ids));
      if (Array.isArray(parsed)) downloadedPackIds = parsed.map(String);
    } catch {
      downloadedPackIds = [];
    }
  }

  return {
    playbackSpeed: Number(row?.playback_speed ?? 1.0),
    voicePitch: Number(row?.voice_pitch ?? 1.0),
    accent: (row?.accent as AccentOption) || 'Latin American Spanish',
    noiseReduction: Boolean(row?.noise_reduction ?? 1),
    dailyReminderTime: String(row?.daily_reminder_time || '7:00 PM'),
    wifiOnlyDownloads: Boolean(row?.wifi_only_downloads ?? 1),
    offlineModeSimulated: Boolean(row?.offline_mode_simulated ?? 0),
    streakFreezeProtection: Boolean(row?.streak_freeze_protection ?? 1),
    downloadedPackIds,
  };
}

export function getLessonsForUser(workspaceId: string): LessonItem[] {
  const rows = db
    .prepare('SELECT lesson_id, progress, saved, bookmarked FROM workspace_lesson_progress WHERE workspace_id = ?')
    .all(workspaceId) as Array<{ lesson_id: string; progress: number; saved: number; bookmarked: number }>;

  const map = new Map(rows.map((r) => [r.lesson_id, r]));
  return AUTHORITATIVE_LESSONS.map((lesson) => {
    const state = map.get(lesson.id);
    if (!state) return { ...lesson, progress: 0, saved: false, bookmarked: false };
    return {
      ...lesson,
      progress: Number(state.progress ?? 0),
      saved: Boolean(state.saved),
      bookmarked: Boolean(state.bookmarked),
    };
  });
}

export function getMessagesForUser(workspaceId: string, conversationId = 'default'): TutorMessage[] {
  const rows = db
    .prepare(
      `SELECT id, sender, text, grammar_tip, pronunciation_tip, corrected_phrase, translation, grounding_sources, timestamp_label
       FROM (
         SELECT id, sender, text, grammar_tip, pronunciation_tip, corrected_phrase, translation, grounding_sources, timestamp_label, created_at
         FROM workspace_tutor_messages
         WHERE workspace_id = ? AND conversation_id = ?
         ORDER BY created_at DESC
         LIMIT 100
       )
       ORDER BY created_at ASC`
    )
    .all(workspaceId, conversationId) as Array<Record<string, unknown>>;

  return rows.map((r) => {
    let groundingSources: GroundingSource[] | undefined;
    if (typeof r.grounding_sources === 'string' && r.grounding_sources.trim()) {
      try {
        const parsed = JSON.parse(r.grounding_sources) as unknown;
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(
            (s): s is GroundingSource =>
              Boolean(s) &&
              typeof s === 'object' &&
              typeof (s as GroundingSource).title === 'string' &&
              typeof (s as GroundingSource).url === 'string'
          );
          if (valid.length > 0) {
            groundingSources = valid;
          }
        }
      } catch {
        groundingSources = undefined;
      }
    }

    return {
      id: String(r.id),
      sender: r.sender === 'user' ? 'user' : 'tutor',
      text: String(r.text),
      grammarTip: r.grammar_tip ? String(r.grammar_tip) : undefined,
      pronunciationTip: r.pronunciation_tip ? String(r.pronunciation_tip) : undefined,
      correctedPhrase: r.corrected_phrase ? String(r.corrected_phrase) : undefined,
      translation: r.translation ? String(r.translation) : undefined,
      groundingSources,
      timestamp: String(r.timestamp_label),
    };
  });
}

// getReviewDeckForUser is defined in the SM-2 section above (backed by workspace_vocabulary_states)

export function getNotificationsForUser(workspaceId: string): NotificationItem[] {
  const rows = db
    .prepare(
      'SELECT id, title, detail, read, created_at FROM workspace_notifications WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 20'
    )
    .all(workspaceId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    detail: String(r.detail),
    time: formatTimeAgo(Number(r.created_at)),
    read: Boolean(r.read),
  }));
}

export function getActivitiesForUser(workspaceId: string): ActivityItem[] {
  const rows = db
    .prepare(
      'SELECT id, text, created_at FROM workspace_activities WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 15'
    )
    .all(workspaceId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    text: String(r.text),
    timeAgo: formatTimeAgo(Number(r.created_at)),
  }));
}

export function getBadgesForUser(user: UserProfile, analytics?: LearningAnalyticsDTO): BadgeItem[] {
  const discovered = analytics?.vocabulary.discovered ?? 0;
  const mastered = analytics?.vocabulary.mastered ?? user.wordsLearned;
  const longestStreak = analytics?.streak.longestDays ?? user.longestStreakDays;

  return [
    {
      id: 'badge-first-unit',
      title: 'First Unit Mastered',
      description: 'Complete at least 1 curriculum unit',
      earnedDate: user.unitsCompleted >= 1 ? 'Earned' : 'Locked',
      tier: user.unitsCompleted >= 1 ? 'Earned' : '0/1 unit',
      icon: 'verified',
      progress: Math.min(100, user.unitsCompleted * 100),
      earned: user.unitsCompleted >= 1,
    },
    {
      id: 'badge-vocab-mastered',
      title: 'First Words Mastered',
      description: `${mastered} / 5 words mastered`,
      earnedDate: mastered >= 5 ? 'Earned' : 'Locked',
      tier: mastered >= 5 ? 'Earned' : `${mastered}/5`,
      icon: 'menu_book',
      progress: Math.min(100, Math.round((mastered / 5) * 100)),
      earned: mastered >= 5,
    },
    {
      id: 'badge-vocab-discovered',
      title: 'Active Explorer',
      description: `${discovered} / 10 phrases discovered`,
      earnedDate: discovered >= 10 ? 'Earned' : 'Locked',
      tier: discovered >= 10 ? 'Earned' : `${discovered}/10`,
      icon: 'explore',
      progress: Math.min(100, Math.round((discovered / 10) * 100)),
      earned: discovered >= 10,
    },
    {
      id: 'badge-streak-3',
      title: '3-Day Consistency',
      description: `${longestStreak} / 3 consecutive active days`,
      earnedDate: longestStreak >= 3 ? 'Earned' : 'Locked',
      tier: longestStreak >= 3 ? 'Earned' : `${longestStreak}/3d`,
      icon: 'local_fire_department',
      progress: Math.min(100, Math.round((longestStreak / 3) * 100)),
      earned: longestStreak >= 3,
    },
  ];
}

// 6. Portable JSON Progress Export & Import (Zero Secrets, Transactional Restore)
export function exportWorkspaceBackup(
  workspaceId: string,
  nowMs = Date.now()
): PortableWorkspaceBackup | null {
  const ws = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspaceId) as
    | Record<string, unknown>
    | undefined;
  if (!ws) return null;

  const prefs = getPreferencesDTO(workspaceId);
  const lessonRows = db
    .prepare(
      'SELECT lesson_id, progress, saved, bookmarked, completed_at FROM workspace_lesson_progress WHERE workspace_id = ?'
    )
    .all(workspaceId) as Array<{
    lesson_id: string;
    progress: number;
    saved: number;
    bookmarked: number;
    completed_at: string | null;
  }>;

  const vocabRows = db
    .prepare(
      `SELECT id, phrase, translation, note, source, discovered_at, saved, saved_at,
              practiced_count, last_practiced_at, mastered, mastered_at,
              next_review_at, last_reviewed_at, interval_days, ease_factor,
              review_count, consecutive_correct, last_rating
       FROM workspace_vocabulary_states
       WHERE workspace_id = ?
       ORDER BY COALESCE(created_at, 0) ASC`
    )
    .all(workspaceId) as Array<Record<string, unknown>>;

  const phraseByVocabId = new Map<string, string>(
    vocabRows.map((v) => [String(v.id), String(v.phrase)])
  );

  const historyRows = db
    .prepare(
      `SELECT vocab_id, rating, was_correct, previous_interval_days, new_interval_days,
              previous_ease_factor, new_ease_factor, previous_next_review_at, new_next_review_at,
              local_date, reviewed_at
       FROM workspace_review_history
       WHERE workspace_id = ?
       ORDER BY reviewed_at ASC`
    )
    .all(workspaceId) as Array<Record<string, unknown>>;

  const eventRows = db
    .prepare(
      `SELECT event_type, entity_id, duration_seconds, is_correct, local_date, created_at, idempotency_key
       FROM workspace_learning_events
       WHERE workspace_id = ?
       ORDER BY created_at ASC`
    )
    .all(workspaceId) as Array<Record<string, unknown>>;

  return {
    format: 'linguaflow-workspace-backup',
    version: 1,
    exportedAt: new Date(nowMs).toISOString(),
    profile: {
      name: String(ws.name || 'Learner'),
      targetLanguage: (ws.target_language as TargetLanguage) || 'Spanish',
      learningGoal: (ws.learning_goal as LearningGoal) || 'Travel',
      cefrLevel: (ws.cefr_level as CEFRLevel) || 'B1',
      dailyLessonGoal: Number(ws.daily_lesson_goal ?? 3),
      dailyStudyGoalMinutes: Number(ws.daily_study_goal_minutes ?? 20),
      reminderTime: String(ws.reminder_time || '7:00 PM'),
      timezone: normalizeTimezone(ws.timezone),
      activeTopic: String(ws.active_topic || 'Everyday Conversation & Subjunctive Mood'),
    },
    preferences: {
      playbackSpeed: prefs.playbackSpeed,
      voicePitch: prefs.voicePitch,
      accent: prefs.accent,
      noiseReduction: prefs.noiseReduction,
      dailyReminderTime: prefs.dailyReminderTime,
      wifiOnlyDownloads: prefs.wifiOnlyDownloads,
      streakFreezeProtection: prefs.streakFreezeProtection,
      downloadedPackIds: prefs.downloadedPackIds,
    },
    lessonProgress: lessonRows.map((r) => ({
      lessonId: String(r.lesson_id),
      progress: Number(r.progress ?? 0),
      saved: Boolean(r.saved),
      bookmarked: Boolean(r.bookmarked),
      completedAt: r.completed_at ? String(r.completed_at) : null,
    })),
    vocabularyStates: vocabRows.map((v) => ({
      phrase: String(v.phrase),
      translation: String(v.translation || ''),
      note: String(v.note || ''),
      source: String(v.source || 'lesson'),
      discoveredAt: v.discovered_at !== null ? Number(v.discovered_at) : null,
      saved: Boolean(v.saved),
      savedAt: v.saved_at !== null ? Number(v.saved_at) : null,
      practicedCount: Number(v.practiced_count ?? 0),
      lastPracticedAt: v.last_practiced_at !== null ? Number(v.last_practiced_at) : null,
      mastered: Boolean(v.mastered),
      masteredAt: v.mastered_at !== null ? Number(v.mastered_at) : null,
      nextReviewAt: v.next_review_at !== null ? Number(v.next_review_at) : null,
      lastReviewedAt: v.last_reviewed_at !== null ? Number(v.last_reviewed_at) : null,
      intervalDays: Number(v.interval_days ?? 0),
      easeFactor: Number(v.ease_factor ?? 2.5),
      reviewCount: Number(v.review_count ?? 0),
      consecutiveCorrect: Number(v.consecutive_correct ?? 0),
      lastRating: (v.last_rating as ReviewRating | null) ?? null,
    })),
    reviewHistory: historyRows
      .filter((h) => phraseByVocabId.has(String(h.vocab_id)))
      .map((h) => ({
        phrase: phraseByVocabId.get(String(h.vocab_id))!,
        rating: h.rating as ReviewRating,
        wasCorrect: Boolean(h.was_correct),
        previousIntervalDays: Number(h.previous_interval_days ?? 0),
        newIntervalDays: Number(h.new_interval_days ?? 0),
        previousEaseFactor: Number(h.previous_ease_factor ?? 2.5),
        newEaseFactor: Number(h.new_ease_factor ?? 2.5),
        previousNextReviewAt:
          h.previous_next_review_at !== null ? Number(h.previous_next_review_at) : null,
        newNextReviewAt: Number(h.new_next_review_at),
        localDate: String(h.local_date),
        reviewedAt: Number(h.reviewed_at),
      })),
    learningEvents: eventRows.map((e) => ({
      eventType: String(e.event_type),
      entityId: e.entity_id ? String(e.entity_id) : null,
      durationSeconds: Number(e.duration_seconds ?? 0),
      isCorrect: e.is_correct === 1 ? true : e.is_correct === 0 ? false : null,
      localDate: String(e.local_date),
      createdAt: Number(e.created_at),
      idempotencyKey: e.idempotency_key ? String(e.idempotency_key) : null,
    })),
  };
}

export function importWorkspaceBackup(
  workspaceId: string,
  backup: PortableWorkspaceBackup,
  nowMs = Date.now()
): { importedLessons: number; importedVocab: number; importedEvents: number } {
  const validLessonIds = new Set(AUTHORITATIVE_LESSONS.map((l) => l.id));
  const cleanName = sanitizeText(backup.profile.name, 60) || 'Learner';
  const safeTz = normalizeTimezone(backup.profile.timezone);
  const cleanTopic =
    sanitizeText(backup.profile.activeTopic, 140) ||
    AUTHORITATIVE_MISSIONS[backup.profile.targetLanguage][0].scenario;

  let importedLessons = 0;
  let importedVocab = 0;
  let importedEvents = 0;

  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE workspaces
       SET name = ?, target_language = ?, learning_goal = ?, cefr_level = ?,
           daily_lesson_goal = ?, daily_study_goal_minutes = ?, reminder_time = ?,
           timezone = ?, active_topic = ?
       WHERE id = ?`
    ).run(
      cleanName,
      backup.profile.targetLanguage,
      backup.profile.learningGoal,
      backup.profile.cefrLevel,
      backup.profile.dailyLessonGoal,
      backup.profile.dailyStudyGoalMinutes,
      backup.profile.reminderTime,
      safeTz,
      cleanTopic,
      workspaceId
    );

    db.prepare(
      `UPDATE workspace_preferences
       SET playback_speed = ?, voice_pitch = ?, accent = ?, noise_reduction = ?,
           daily_reminder_time = ?, wifi_only_downloads = ?, streak_freeze_protection = ?,
           downloaded_pack_ids = ?
       WHERE workspace_id = ?`
    ).run(
      backup.preferences.playbackSpeed,
      backup.preferences.voicePitch,
      backup.preferences.accent,
      backup.preferences.noiseReduction ? 1 : 0,
      backup.preferences.dailyReminderTime,
      backup.preferences.wifiOnlyDownloads ? 1 : 0,
      backup.preferences.streakFreezeProtection ? 1 : 0,
      JSON.stringify(backup.preferences.downloadedPackIds || []),
      workspaceId
    );

    db.prepare('DELETE FROM workspace_lesson_progress WHERE workspace_id = ?').run(workspaceId);
    const lessonMap = new Map(
      backup.lessonProgress
        .filter((l) => validLessonIds.has(l.lessonId))
        .map((l) => [l.lessonId, l])
    );
    const insertLessonStmt = db.prepare(
      `INSERT INTO workspace_lesson_progress (workspace_id, lesson_id, progress, saved, bookmarked, completed_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const lesson of AUTHORITATIVE_LESSONS) {
      const incoming = lessonMap.get(lesson.id);
      if (incoming) {
        importedLessons += 1;
      }
      insertLessonStmt.run(
        workspaceId,
        lesson.id,
        incoming ? Math.max(0, Math.min(100, Math.round(incoming.progress))) : 0,
        incoming?.saved ? 1 : 0,
        incoming?.bookmarked ? 1 : 0,
        incoming?.completedAt ? sanitizeText(incoming.completedAt, 64) : null
      );
    }

    db.prepare('DELETE FROM workspace_review_history WHERE workspace_id = ?').run(workspaceId);
    db.prepare('DELETE FROM workspace_review_deck WHERE workspace_id = ?').run(workspaceId);
    db.prepare('DELETE FROM workspace_vocabulary_states WHERE workspace_id = ?').run(workspaceId);

    const vocabIdByPhraseKey = new Map<string, string>();
    const insertVocabStmt = db.prepare(
      `INSERT INTO workspace_vocabulary_states (
        id, workspace_id, phrase_key, phrase, translation, note, source,
        discovered_at, saved, saved_at, practiced_count, last_practiced_at,
        mastered, mastered_at, next_review_at, last_reviewed_at,
        interval_days, ease_factor, review_count, consecutive_correct,
        last_rating, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertDeckStmt = db.prepare(
      `INSERT INTO workspace_review_deck (id, workspace_id, phrase, translation, note, source, mastered, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const item of backup.vocabularyStates) {
      const phrase = sanitizeText(item.phrase, 240);
      const key = normalizePhraseKey(phrase);
      if (!key || vocabIdByPhraseKey.has(key)) continue;

      const vocabId = `voc-${crypto.randomUUID()}`;
      vocabIdByPhraseKey.set(key, vocabId);
      const translation = sanitizeText(item.translation, 240);
      const note = sanitizeText(item.note, 400);
      const source = sanitizeText(item.source, 64) || 'Saved Phrase';
      const easeFactor = Math.max(1.3, Number(item.easeFactor) || 2.5);
      const intervalDays = Math.max(0, Number(item.intervalDays) || 0);
      const reviewCount = Math.max(0, Math.floor(Number(item.reviewCount) || 0));
      const consecutiveCorrect = Math.max(0, Math.floor(Number(item.consecutiveCorrect) || 0));
      const mastered = Boolean(item.mastered);

      insertVocabStmt.run(
        vocabId,
        workspaceId,
        key,
        phrase,
        translation,
        note,
        source,
        item.discoveredAt ?? nowMs,
        item.saved ? 1 : 0,
        item.savedAt ?? null,
        Math.max(0, Math.floor(Number(item.practicedCount) || 0)),
        item.lastPracticedAt ?? null,
        mastered ? 1 : 0,
        mastered ? item.masteredAt ?? nowMs : null,
        item.nextReviewAt ?? null,
        item.lastReviewedAt ?? null,
        intervalDays,
        easeFactor,
        reviewCount,
        consecutiveCorrect,
        item.lastRating ?? null,
        item.discoveredAt ?? nowMs,
        nowMs
      );

      if (item.nextReviewAt !== null || item.saved) {
        insertDeckStmt.run(
          `rev-${crypto.randomUUID()}`,
          workspaceId,
          phrase,
          translation,
          note,
          ['Tutor Correction', 'Saved Phrase', 'Lesson Drill'].includes(source)
            ? source
            : 'Saved Phrase',
          mastered ? 1 : 0,
          item.savedAt ?? item.discoveredAt ?? nowMs
        );
      }
      importedVocab += 1;
    }

    const insertHistoryStmt = db.prepare(
      `INSERT INTO workspace_review_history (
        id, workspace_id, vocab_id, phrase_key, idempotency_key,
        rating, was_correct, previous_interval_days, new_interval_days,
        previous_ease_factor, new_ease_factor, previous_next_review_at,
        new_next_review_at, local_date, reviewed_at
      ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const h of backup.reviewHistory) {
      const key = normalizePhraseKey(sanitizeText(h.phrase, 240));
      const vocabId = vocabIdByPhraseKey.get(key);
      if (!vocabId) continue;
      insertHistoryStmt.run(
        `rvh-${crypto.randomUUID()}`,
        workspaceId,
        vocabId,
        key,
        h.rating,
        h.wasCorrect ? 1 : 0,
        Math.max(0, Number(h.previousIntervalDays) || 0),
        Math.max(0, Number(h.newIntervalDays) || 0),
        Math.max(1.3, Number(h.previousEaseFactor) || 2.5),
        Math.max(1.3, Number(h.newEaseFactor) || 2.5),
        h.previousNextReviewAt ?? null,
        Number(h.newNextReviewAt),
        sanitizeText(h.localDate, 16) || localDateKey(Number(h.reviewedAt), safeTz),
        Number(h.reviewedAt)
      );
    }

    db.prepare('DELETE FROM workspace_learning_events WHERE workspace_id = ?').run(workspaceId);
    const insertEventStmt = db.prepare(
      `INSERT OR IGNORE INTO workspace_learning_events (
        id, workspace_id, idempotency_key, event_type, entity_id,
        duration_seconds, is_correct, local_date, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const allowedEvents = new Set([
      'study_session',
      'lesson_progress',
      'lesson_completed',
      'vocab_discovered',
      'vocab_saved',
      'vocab_practiced',
      'vocab_mastered',
      'exercise_attempt',
      'tutor_turn',
    ]);
    for (const ev of backup.learningEvents) {
      if (!allowedEvents.has(ev.eventType)) continue;
      insertEventStmt.run(
        `evt-${crypto.randomUUID()}`,
        workspaceId,
        ev.idempotencyKey ? sanitizeText(ev.idempotencyKey, 160) : null,
        ev.eventType,
        ev.entityId ? sanitizeText(ev.entityId, 120) : null,
        Math.max(0, Math.min(3600, Math.round(Number(ev.durationSeconds) || 0))),
        ev.isCorrect === true ? 1 : ev.isCorrect === false ? 0 : null,
        sanitizeText(ev.localDate, 16) || localDateKey(Number(ev.createdAt), safeTz),
        Number(ev.createdAt)
      );
      importedEvents += 1;
    }

    db.prepare('INSERT INTO workspace_activities (id, workspace_id, text, created_at) VALUES (?, ?, ?, ?)').run(
      `act-${crypto.randomUUID()}`,
      workspaceId,
      `${cleanName} restored portable learning backup`,
      nowMs
    );

    syncWorkspaceDerivedFields(workspaceId, nowMs);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { importedLessons, importedVocab, importedEvents };
}
