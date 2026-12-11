import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'linguaflow-audit-'));
const tempDbPath = path.join(tempDir, 'audit.db');
process.env.LINGUAFLOW_DB_PATH = tempDbPath;

const { AUTHORITATIVE_LESSONS, AUTHORITATIVE_MISSIONS, AUTHORITATIVE_OFFLINE_PACKS } = await import(
  './curriculumData.ts'
);
const { calculateNextSM2Schedule, classifyDueState, DAY_MS, SM2_CONSTANTS } = await import('./sm2.ts');
const {
  createRateLimiter,
  deriveCsrfTokenForWorkspace,
  sanitizeText,
  signWorkspaceId,
  timingSafeEqualStrings,
  verifyOriginOnMutation,
  verifySignedWorkspaceId,
} = await import('./security.ts');
const {
  discoverVocabularyItems,
  ensureWorkspaceExists,
  exportWorkspaceBackup,
  getAnalyticsDTO,
  getDueReviewCards,
  getLessonsForUser,
  getReviewHistoryForUser,
  getUpcomingReviewCounts,
  getUserProfileDTO,
  importWorkspaceBackup,
  recordLearningEvent,
  recordSpacedRepetitionAttempt,
  recordStudyTimeHeartbeat,
  recordVocabularyPractice,
  removeReviewCardFromQueue,
  resetReviewCardSchedule,
  upsertPhraseForReview,
} = await import('./db.ts');
const { evaluatePronunciationMatch } = await import('../src/utils/pronunciation.ts');
const { buildStudyAnalyticsCsv } = await import('../src/utils/csvExport.ts');

test.after(() => {
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
  }
});

test('Curriculum covers Spanish and English across CEFR A1-B2 with offline packs and missions', () => {
  const spanish = AUTHORITATIVE_LESSONS.filter((l) => l.language === 'Spanish');
  const english = AUTHORITATIVE_LESSONS.filter((l) => l.language === 'English');
  assert.equal(spanish.length, 10);
  assert.equal(english.length, 10);

  for (const track of [spanish, english]) {
    const levels = new Set(track.map((l) => l.cefrLevel));
    for (const lvl of ['A1', 'A2', 'B1', 'B2'] as const) {
      assert.ok(levels.has(lvl), `Missing CEFR ${lvl}`);
    }
    for (const lesson of track) {
      assert.ok(lesson.vocabulary.length >= 1, `${lesson.id} missing vocabulary`);
      assert.ok(lesson.exercises.length >= 3, `${lesson.id} missing exercises`);
    }
  }

  assert.equal(AUTHORITATIVE_MISSIONS.Spanish.length, 6);
  assert.equal(AUTHORITATIVE_MISSIONS.English.length, 6);
  assert.equal(AUTHORITATIVE_OFFLINE_PACKS.length, 12);
});

test('SM-2 scheduler enforces intervals, ease factor floor 1.30, mastery rules, and lapse revocation', () => {
  const t0 = Date.UTC(2026, 5, 1, 12, 0, 0);
  let state: {
    intervalDays: number;
    easeFactor: number;
    reviewCount: number;
    consecutiveCorrect: number;
    mastered: boolean;
    nextReviewAt: number | null;
    lastReviewedAt: number | null;
    lastRating: 'Again' | 'Hard' | 'Good' | 'Easy' | null;
  } = {
    intervalDays: 0,
    easeFactor: SM2_CONSTANTS.DEFAULT_EASE_FACTOR,
    reviewCount: 0,
    consecutiveCorrect: 0,
    mastered: false,
    nextReviewAt: null,
    lastReviewedAt: null,
    lastRating: null,
  };

  // Rep 1 Good -> 1 day
  const r1 = calculateNextSM2Schedule(state, 'Good', t0);
  assert.equal(r1.newIntervalDays, 1);
  assert.equal(r1.mastered, false);

  // Rep 2 Good -> 6 days
  state = {
    intervalDays: r1.newIntervalDays,
    easeFactor: r1.newEaseFactor,
    reviewCount: r1.reviewCount,
    consecutiveCorrect: r1.consecutiveCorrect,
    mastered: r1.mastered,
    nextReviewAt: r1.newNextReviewAt,
    lastReviewedAt: t0,
    lastRating: 'Good',
  };
  const r2 = calculateNextSM2Schedule(state, 'Good', t0 + DAY_MS);
  assert.equal(r2.newIntervalDays, 6);
  assert.equal(r2.mastered, false);

  // Rep 3 Good -> 15 days (>=14d, >=3 streak, EF>=1.8 => mastered)
  state = {
    ...state,
    intervalDays: r2.newIntervalDays,
    easeFactor: r2.newEaseFactor,
    reviewCount: r2.reviewCount,
    consecutiveCorrect: r2.consecutiveCorrect,
    mastered: r2.mastered,
    nextReviewAt: r2.newNextReviewAt,
  };
  const r3 = calculateNextSM2Schedule(state, 'Good', t0 + 7 * DAY_MS);
  assert.ok(r3.newIntervalDays >= 14);
  assert.equal(r3.mastered, true);
  assert.equal(r3.newlyMastered, true);

  // Lapse ('Again') revokes mastery and lowers EF
  state = {
    ...state,
    intervalDays: r3.newIntervalDays,
    easeFactor: r3.newEaseFactor,
    reviewCount: r3.reviewCount,
    consecutiveCorrect: r3.consecutiveCorrect,
    mastered: r3.mastered,
    nextReviewAt: r3.newNextReviewAt,
  };
  const lapse = calculateNextSM2Schedule(state, 'Again', t0 + 22 * DAY_MS);
  assert.equal(lapse.mastered, false);
  assert.equal(lapse.consecutiveCorrect, 0);
  assert.equal(lapse.newIntervalDays, 0);
  assert.equal(lapse.nextIntervalLabel, '10 min');

  // Repeated Again never drops EF below 1.30
  let lowEf = 1.35;
  for (let i = 0; i < 5; i += 1) {
    const res = calculateNextSM2Schedule(
      {
        intervalDays: 1,
        easeFactor: lowEf,
        reviewCount: i + 1,
        consecutiveCorrect: 0,
        mastered: false,
        nextReviewAt: t0,
        lastReviewedAt: t0,
        lastRating: 'Again',
      },
      'Again',
      t0
    );
    lowEf = res.newEaseFactor;
  }
  assert.equal(lowEf, 1.3);

  // Due state classification
  assert.equal(
    classifyDueState({
      nextReviewAt: t0 - 2 * DAY_MS,
      mastered: false,
      nowMs: t0,
      todayDateKey: '2026-06-01',
      dueDateKey: '2026-05-30',
    }),
    'overdue'
  );
});

test('SQLite persistence: study-time idempotency, vocab funnel, SM-2 DB transitions, reset/remove, 7D/30D analytics, and backup roundtrip', () => {
  const wsId = 'ws-audit-user-1';
  const nowMs = Date.UTC(2026, 5, 10, 15, 0, 0);
  ensureWorkspaceExists(wsId, { timezone: 'UTC' });

  // Study-time heartbeat idempotency
  const h1 = recordStudyTimeHeartbeat({
    workspaceId: wsId,
    seconds: 120,
    entityId: 'lesson-subjunctive',
    idempotencyKey: 'hb-1',
    nowMs,
    timezone: 'UTC',
  });
  assert.equal(h1.deduplicated, false);
  assert.equal(h1.recordedSeconds, 120);

  const hDup = recordStudyTimeHeartbeat({
    workspaceId: wsId,
    seconds: 120,
    entityId: 'lesson-subjunctive',
    idempotencyKey: 'hb-1',
    nowMs,
    timezone: 'UTC',
  });
  assert.equal(hDup.deduplicated, true);
  assert.equal(hDup.recordedSeconds, 0);

  // Discover -> Save -> Practice -> SM-2 Master funnel
  discoverVocabularyItems({
    workspaceId: wsId,
    items: [
      {
        phrase: 'Ojalá que venga',
        translation: 'I hope they come',
        note: 'Subjunctive trigger',
        source: 'lesson',
      },
    ],
    entityId: 'lesson-subjunctive',
    nowMs,
    timezone: 'UTC',
  });

  const savedCardId = upsertPhraseForReview({
    workspaceId: wsId,
    phrase: 'Ojalá que venga',
    translation: 'I hope they come',
    note: 'Subjunctive trigger',
    source: 'Saved Phrase',
    markSaved: true,
    nowMs,
  });
  assert.ok(savedCardId);

  recordVocabularyPractice({
    workspaceId: wsId,
    phrase: 'Ojalá que venga',
    entityId: 'lesson-subjunctive',
    idempotencyKey: 'prac-1',
    nowMs,
    timezone: 'UTC',
  });

  // Perform 3 Good SM-2 attempts across intervals to achieve mastery
  const a1 = recordSpacedRepetitionAttempt({
    workspaceId: wsId,
    cardId: savedCardId,
    rating: 'Good',
    idempotencyKey: 'sm2-1',
    nowMs,
    timezone: 'UTC',
  });
  assert.equal(a1.found, true);
  assert.equal(a1.reviewResult?.mastered, false);

  // Idempotent duplicate SM-2 attempt must not advance reviewCount again
  const a1Dup = recordSpacedRepetitionAttempt({
    workspaceId: wsId,
    cardId: savedCardId,
    rating: 'Good',
    idempotencyKey: 'sm2-1',
    nowMs,
    timezone: 'UTC',
  });
  assert.equal(a1Dup.card?.reviewCount, a1.card?.reviewCount);

  const a2 = recordSpacedRepetitionAttempt({
    workspaceId: wsId,
    cardId: savedCardId,
    rating: 'Good',
    nowMs: nowMs + DAY_MS,
    timezone: 'UTC',
  });
  assert.equal(a2.card?.intervalDays, 6);

  const a3 = recordSpacedRepetitionAttempt({
    workspaceId: wsId,
    cardId: savedCardId,
    rating: 'Good',
    nowMs: nowMs + 7 * DAY_MS,
    timezone: 'UTC',
  });
  assert.equal(a3.reviewResult?.newlyMastered, true);
  assert.equal(a3.card?.mastered, true);

  // Analytics 7D vs 30D + Forecast + History
  const analytics = getAnalyticsDTO(wsId, nowMs + 7 * DAY_MS);
  assert.equal(analytics.last7Days.length, 7);
  assert.equal(analytics.last30Days.length, 30);
  assert.ok(analytics.vocabulary.discovered >= 1);
  assert.ok(analytics.vocabulary.saved >= 1);
  assert.ok(analytics.vocabulary.practiced >= 1);
  assert.ok(analytics.vocabulary.mastered >= 1);

  const history = getReviewHistoryForUser(wsId, 20);
  assert.ok(history.entries.length >= 3);
  const forecast = getUpcomingReviewCounts(wsId, nowMs + 7 * DAY_MS);
  assert.equal(forecast.byDate.length, 7);

  // Reset & Remove card
  const resetMs = nowMs + 7 * DAY_MS;
  const reset = resetReviewCardSchedule(wsId, savedCardId, resetMs);
  assert.equal(reset.found, true);
  assert.equal(reset.card?.mastered, false);
  assert.equal(reset.card?.intervalDays, 0);
  assert.equal(reset.card?.consecutiveCorrect, 0);
  assert.equal(reset.card?.easeFactor, 2.5);
  assert.equal(reset.card?.reviewCount, 3);

  const dueAfterReset = getDueReviewCards(wsId, resetMs + 1000);
  assert.ok(dueAfterReset.cards.some((c) => c.id === savedCardId));

  const removed = removeReviewCardFromQueue(wsId, savedCardId);
  assert.equal(removed.found, true);

  // Record a learning event and verify backup export -> import into fresh workspace
  recordLearningEvent({
    workspaceId: wsId,
    eventType: 'lesson_completed',
    entityId: 'lesson-subjunctive',
    idempotencyKey: 'complete-subj',
    createdAt: nowMs,
    timezone: 'UTC',
  });
  const backup = exportWorkspaceBackup(wsId);
  assert.ok(backup);
  assert.equal(backup.format, 'linguaflow-workspace-backup');
  assert.equal(backup.version, 1);

  const wsId2 = 'ws-audit-user-2';
  ensureWorkspaceExists(wsId2, { timezone: 'UTC' });
  const imported = importWorkspaceBackup(wsId2, backup);
  assert.ok(imported.importedEvents >= 1);
  const restoredProfile = getUserProfileDTO(wsId2);
  assert.equal(restoredProfile?.name, getUserProfileDTO(wsId)?.name);
  assert.equal(getLessonsForUser(wsId2).length, getLessonsForUser(wsId).length);
});

test('Security module: signed workspace cookies, CSRF tokens, XSS sanitization, origin check, rate limiter, and prod SESSION_SECRET enforcement', () => {
  const wsId = 'ws-sec-123';
  const signed = signWorkspaceId(wsId);
  assert.equal(verifySignedWorkspaceId(signed), wsId);

  // Tamper rejection
  assert.equal(verifySignedWorkspaceId(`${wsId}.0000`), null);
  assert.equal(verifySignedWorkspaceId('ws-other' + signed.slice(wsId.length)), null);
  assert.equal(verifySignedWorkspaceId('invalid'), null);

  // CSRF timing-safe check
  const csrf = deriveCsrfTokenForWorkspace(wsId);
  assert.equal(timingSafeEqualStrings(csrf, deriveCsrfTokenForWorkspace(wsId)), true);
  assert.equal(timingSafeEqualStrings(csrf, 'wrong'), false);

  // XSS sanitization strips HTML tags, null bytes, and caps length
  assert.equal(sanitizeText('<script>alert(1)</script>Hola <b>mundo</b>\0', 100), 'alert(1)Hola mundo');
  assert.equal(sanitizeText('a'.repeat(50), 10), 'a'.repeat(10));

  // Cross-site origin rejection
  const fakeReqSame = {
    get: (header: string) => {
      const h = header.toLowerCase();
      if (h === 'origin') return 'https://example.com';
      if (h === 'host') return 'example.com';
      if (h === 'x-forwarded-proto') return 'https';
      return undefined;
    },
    protocol: 'https',
  };
  assert.equal(verifyOriginOnMutation(fakeReqSame as never), true);

  const fakeReqCross = {
    get: (header: string) => {
      const h = header.toLowerCase();
      if (h === 'origin') return 'https://evil.attacker';
      if (h === 'host') return 'example.com';
      if (h === 'x-forwarded-proto') return 'https';
      return undefined;
    },
    protocol: 'https',
  };
  assert.equal(verifyOriginOnMutation(fakeReqCross as never), false);

  // Rate limiter 429 enforcement
  const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2, keyPrefix: 'test' });
  let nextCount = 0;
  let lastStatus = 200;
  const headers: Record<string, string> = {};
  const mockRes = {
    setHeader: (k: string, v: string) => {
      headers[k] = v;
    },
    status: (code: number) => {
      lastStatus = code;
      return { json: () => {} };
    },
  };
  const mockReq = { ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' } };
  limiter(mockReq as never, mockRes as never, () => {
    nextCount += 1;
  });
  limiter(mockReq as never, mockRes as never, () => {
    nextCount += 1;
  });
  limiter(mockReq as never, mockRes as never, () => {
    nextCount += 1;
  });
  assert.equal(nextCount, 2);
  assert.equal(lastStatus, 429);
  assert.ok(Number(headers['Retry-After']) >= 1);

  // Production SESSION_SECRET fail-closed checks via isolated child processes
  const missingSecret = spawnSync(
    process.execPath,
    ['--import', 'tsx', '-e', "import('./server/security.ts').then(m => m.signWorkspaceId('ws-1'))"],
    {
      cwd: process.cwd(),
      env: { ...process.env, NODE_ENV: 'production', SESSION_SECRET: '', LINGUAFLOW_DB_PATH: tempDbPath },
      encoding: 'utf8',
    }
  );
  assert.notEqual(missingSecret.status, 0);

  const shortSecret = spawnSync(
    process.execPath,
    ['--import', 'tsx', '-e', "import('./server/security.ts').then(m => m.signWorkspaceId('ws-1'))"],
    {
      cwd: process.cwd(),
      env: { ...process.env, NODE_ENV: 'production', SESSION_SECRET: 'too-short-under-32ch', LINGUAFLOW_DB_PATH: tempDbPath },
      encoding: 'utf8',
    }
  );
  assert.notEqual(shortSecret.status, 0);

  const validSecret = spawnSync(
    process.execPath,
    ['--import', 'tsx', '-e', "import('./server/security.ts').then(m => console.log(m.signWorkspaceId('ws-1')))"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        SESSION_SECRET: 'audit-ephemeral-secret-32-bytes-ok',
        LINGUAFLOW_DB_PATH: tempDbPath,
      },
      encoding: 'utf8',
    }
  );
  assert.equal(validSecret.status, 0);
  assert.match(validSecret.stdout, /^ws-1\.[0-9a-f]{64}/);
});

test('Production HTTP server: security headers, CSRF enforcement, lessons, SM-2 review, export, demo chat, and 503 when GEMINI_API_KEY missing', async () => {
  const { spawn } = await import('node:child_process');
  const httpDbPath = path.join(tempDir, 'http-integration.db');
  const port = 3198;
  const baseUrl = `http://127.0.0.1:${port}`;
  const ephemeralSecret = 'ephemeral-prod-secret-for-audit-test-only-1234';

  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      SESSION_SECRET: ephemeralSecret,
      GEMINI_API_KEY: '',
      LINGUAFLOW_DB_PATH: httpDbPath,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    // Wait until /api/health responds
    let healthy = false;
    let healthRes: globalThis.Response | null = null;
    for (let i = 0; i < 40; i += 1) {
      try {
        healthRes = await fetch(`${baseUrl}/api/health`);
        if (healthRes.ok) {
          healthy = true;
          break;
        }
      } catch {
        // Server still starting
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(healthy, true, 'Production server failed to become healthy');
    const healthJson = (await healthRes?.json()) as { ok: boolean; service: string; database: string };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.database, 'ok');
    assert.equal(healthRes?.headers.get('x-content-type-options'), 'nosniff');
    assert.match(healthRes?.headers.get('content-security-policy') || '', /frame-ancestors/);

    // Root HTML check
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const htmlBody = await htmlRes.text();
    assert.match(htmlBody, /<title>LinguaFlow/i);

    // Bootstrap workspace cookie + CSRF token
    const dashRes = await fetch(`${baseUrl}/api/learn/dashboard`);
    assert.equal(dashRes.status, 200);
    const setCookieHeader = dashRes.headers.get('set-cookie') || '';
    assert.match(setCookieHeader, /lf_workspace=/);
    assert.match(setCookieHeader, /HttpOnly/i);
    const cookiePair = setCookieHeader.split(';')[0];
    const dashData = (await dashRes.json()) as {
      csrfToken: string;
      user: { unitsCompleted: number };
      reviewDeck: Array<{ id: string }>;
    };
    assert.ok(dashData.csrfToken.length >= 32);

    // Reject missing CSRF on mutation
    const missingCsrfRes = await fetch(`${baseUrl}/api/lessons/lesson-es-a1-greetings/complete`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'LinguaFlow',
      },
      body: JSON.stringify({}),
    });
    assert.equal(missingCsrfRes.status, 403);

    // Reject cross-site Origin
    const crossSiteRes = await fetch(`${baseUrl}/api/public/demo-chat`, {
      method: 'POST',
      headers: {
        Origin: 'https://malicious.example',
        'Content-Type': 'application/json',
        'X-Requested-With': 'LinguaFlow',
      },
      body: JSON.stringify({ message: 'hi', turnIndex: 1 }),
    });
    assert.equal(crossSiteRes.status, 403);

    // Grade fill-blank step with valid cookie + CSRF
    const greetLesson = AUTHORITATIVE_LESSONS.find((l) => l.id === 'lesson-es-a1-greetings')!;
    const greetEx = greetLesson.exercises[0];
    const stepRes = await fetch(`${baseUrl}/api/lessons/lesson-es-a1-greetings/exercise-step`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'LinguaFlow',
        'X-CSRF-Token': dashData.csrfToken,
      },
      body: JSON.stringify({
        stepId: greetEx.id,
        answer: greetEx.acceptableAnswers?.[0] || String(greetEx.correctOptionIndex ?? 0),
        progressAfter: 40,
        idempotencyKey: 'http-step-1',
      }),
    });
    assert.equal(stepRes.status, 200);
    const stepData = (await stepRes.json()) as { isCorrect: boolean };
    assert.equal(stepData.isCorrect, true);

    // Complete lesson
    const completeRes = await fetch(`${baseUrl}/api/lessons/lesson-es-a1-greetings/complete`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'LinguaFlow',
        'X-CSRF-Token': dashData.csrfToken,
      },
      body: JSON.stringify({}),
    });
    assert.equal(completeRes.status, 200);
    const completeData = (await completeRes.json()) as { user: { unitsCompleted: number } };
    assert.equal(completeData.user.unitsCompleted, 1);

    // Save a phrase into the review deck and run SM-2 review attempt
    const toggleRes = await fetch(`${baseUrl}/api/review-deck/toggle`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'LinguaFlow',
        'X-CSRF-Token': dashData.csrfToken,
      },
      body: JSON.stringify({
        phrase: 'Mucho gusto',
        translation: 'Nice to meet you',
        note: 'Polite greeting',
      }),
    });
    assert.equal(toggleRes.status, 200);
    const toggleData = (await toggleRes.json()) as { reviewDeck: Array<{ id: string }> };
    const firstCardId = toggleData.reviewDeck[0]?.id;
    assert.ok(firstCardId);
    const revRes = await fetch(`${baseUrl}/api/review/${encodeURIComponent(firstCardId)}/attempt`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'LinguaFlow',
        'X-CSRF-Token': dashData.csrfToken,
      },
      body: JSON.stringify({ rating: 'Good', idempotencyKey: 'http-sm2-1' }),
    });
    assert.equal(revRes.status, 200);
    const revData = (await revRes.json()) as { reviewResult: { newIntervalDays: number } };
    assert.equal(revData.reviewResult.newIntervalDays, 1);

    // Tutor message returns explicit 503 when GEMINI_API_KEY is unset (no generic failure or silent hang)
    const tutorRes = await fetch(`${baseUrl}/api/tutor/message`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'LinguaFlow',
        'X-CSRF-Token': dashData.csrfToken,
      },
      body: JSON.stringify({
        userMessage: 'hi',
        conversationId: 'default',
        idempotencyKey: 'http-tutor-1',
      }),
    });
    assert.equal(tutorRes.status, 503);
    const tutorErr = (await tutorRes.json()) as { error: string };
    assert.match(tutorErr.error, /GEMINI_API_KEY/);

    // Public demo fallback works accurately for 'hi'
    const demoRes = await fetch(`${baseUrl}/api/public/demo-chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'LinguaFlow',
      },
      body: JSON.stringify({ message: 'hi', turnIndex: 1 }),
    });
    assert.equal(demoRes.status, 200);
    const demoData = (await demoRes.json()) as { reply: string };
    assert.match(demoData.reply, /Hola/i);
    assert.doesNotMatch(demoData.reply, /aguacate|cocinar|ingrediente/i);

    // Backup export contains persisted lesson & zero secrets
    const exportRes = await fetch(`${baseUrl}/api/profile/export`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(exportRes.status, 200);
    const exportText = await exportRes.text();
    assert.doesNotMatch(exportText, new RegExp(ephemeralSecret));
    assert.match(exportText, /lesson-es-a1-greetings/);

    // Pronunciation quiz scoring endpoint: validates payload, evaluates text match, and returns 503 for audio without GEMINI_API_KEY
    const pronInvalidRes = await fetch(`${baseUrl}/api/review/pronunciation`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'LinguaFlow',
        'X-CSRF-Token': dashData.csrfToken,
      },
      body: JSON.stringify({ targetPhrase: 'Mucho gusto' }),
    });
    assert.equal(pronInvalidRes.status, 400);

    const pronTextRes = await fetch(`${baseUrl}/api/review/pronunciation`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'LinguaFlow',
        'X-CSRF-Token': dashData.csrfToken,
      },
      body: JSON.stringify({
        targetPhrase: 'Mucho gusto',
        targetLanguage: 'Spanish',
        spokenText: 'mucho gusto',
      }),
    });
    assert.equal(pronTextRes.status, 200);
    const pronTextData = (await pronTextRes.json()) as {
      accuracyPct: number;
      suggestedRating: string;
      usedGeminiTranscription: boolean;
      wordResults: Array<{ status: string }>;
    };
    assert.equal(pronTextData.accuracyPct, 100);
    assert.equal(pronTextData.suggestedRating, 'Easy');
    assert.equal(pronTextData.usedGeminiTranscription, false);
    assert.equal(pronTextData.wordResults.length, 2);

    const pronAudioRes = await fetch(`${baseUrl}/api/review/pronunciation`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'LinguaFlow',
        'X-CSRF-Token': dashData.csrfToken,
      },
      body: JSON.stringify({
        targetPhrase: 'Mucho gusto',
        targetLanguage: 'Spanish',
        audioBase64: Buffer.from('fake-audio').toString('base64'),
        mimeType: 'audio/webm',
      }),
    });
    assert.equal(pronAudioRes.status, 503);
    const pronAudioErr = (await pronAudioRes.json()) as { error: string };
    assert.match(pronAudioErr.error, /GEMINI_API_KEY/);

    // Switching targetLanguage between Spanish (Mateo) and English (Clara) clears previous tutor messages so contexts never mix
    const switchToEnRes = await fetch(`${baseUrl}/api/preferences`, {
      method: 'PATCH',
      headers: {
        Cookie: cookiePair,
        'Content-Type': 'application/json',
        'X-Requested-With': 'LinguaFlow',
        'X-CSRF-Token': dashData.csrfToken,
      },
      body: JSON.stringify({ targetLanguage: 'English' }),
    });
    assert.equal(switchToEnRes.status, 200);
    const switchToEnData = (await switchToEnRes.json()) as {
      user: { targetLanguage: string };
      messages: Array<{ sender: string; text: string }>;
    };
    assert.equal(switchToEnData.user.targetLanguage, 'English');
    assert.equal(switchToEnData.messages.length, 1);
    assert.equal(switchToEnData.messages[0].sender, 'tutor');
    assert.doesNotMatch(switchToEnData.messages[0].text, /Mateo|Mercado/i);

    // Unknown /api/* route returns 404 JSON, never HTML
    const notFoundRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
    assert.match(notFoundRes.headers.get('content-type') || '', /application\/json/);
  } finally {
    child.kill('SIGTERM');
  }
});

test('evaluatePronunciationMatch scores exact diacritic matches, partial phrases, and empty transcripts', () => {
  const exact = evaluatePronunciationMatch('¿Cómo estás?', 'como estas');
  assert.equal(exact.accuracyPct, 100);
  assert.equal(exact.wordMatchPct, 100);
  assert.equal(exact.suggestedRating, 'Easy');
  assert.equal(exact.verdict, 'Excellent match');
  assert.deepEqual(
    exact.wordResults.map((w) => w.status),
    ['matched', 'matched']
  );

  const partial = evaluatePronunciationMatch('Quisiera un café por favor', 'quisiera café favor');
  assert.ok(partial.accuracyPct >= 50 && partial.accuracyPct < 90);
  assert.equal(partial.wordResults.filter((w) => w.status === 'matched').length, 3);
  assert.equal(partial.wordResults.filter((w) => w.status === 'missed').length, 2);
  assert.ok(partial.suggestedRating === 'Good' || partial.suggestedRating === 'Hard');

  const empty = evaluatePronunciationMatch('Buenos días', '   ');
  assert.equal(empty.accuracyPct, 0);
  assert.equal(empty.suggestedRating, 'Again');
  assert.equal(empty.verdict, 'Needs another try');
  assert.deepEqual(
    empty.wordResults.map((w) => w.status),
    ['missed', 'missed']
  );
});

test('buildStudyAnalyticsCsv generates UTF-8 BOM RFC-4180 CSV and neutralizes spreadsheet formula injection', () => {
  const result = buildStudyAnalyticsCsv({
    user: {
      id: 'ws-test',
      name: '=HYPERLINK("https://evil.example","Learner")',
      targetLanguage: 'Spanish',
      learningGoal: 'Travel',
      cefrLevel: 'A1',
      level: 'Beginner',
      targetProficiency: 'B1',
      dailyLessonGoal: 1,
      dailyStudyGoalMinutes: 15,
      todayStudyMinutes: 15,
      reminderTime: '09:00',
      streakDays: 4,
      longestStreakDays: 4,
      wordsLearned: 1,
      unitsCompleted: 2,
      totalUnits: 10,
      accuracy: 92,
      evaluatedExercisesCount: 12,
      activeTopic: 'Greetings',
      timezone: 'UTC',
    },
    analytics: {
      vocabulary: { discovered: 5, saved: 2, practiced: 2, mastered: 1 },
      accuracyPct: 92,
      evaluatedExercisesCount: 12,
      correctExercisesCount: 11,
      reviewAccuracyPct: 88,
      evaluatedReviewsCount: 8,
      correctReviewsCount: 7,
      dueReviewCount: 1,
      overdueReviewCount: 0,
      upcomingReviewCount: 1,
      streak: {
        currentDays: 4,
        longestDays: 4,
        todayQualified: true,
        timezone: 'UTC',
        weekDays: [],
      },
      last7Days: [
        {
          dateKey: '2026-12-10',
          dayLabel: 'Thu',
          dateLabel: 'Dec 10',
          studyMinutes: 27,
          studySeconds: 1620,
          wordsDiscovered: 3,
          wordsPracticed: 2,
          wordsMastered: 1,
          cumulativeMastered: 1,
          lessonsCompleted: 1,
          exercisesEvaluated: 6,
          exercisesCorrect: 5,
          accuracyPct: 83,
          qualified: true,
        },
      ],
      last30Days: [],
      dailyStudyLog: [],
    },
    reviewDeck: [
      {
        id: 'card-1',
        phrase: '+SUM(1,2) "Hola"',
        translation: 'Hello, friend',
        note: '@macro\tcheck',
        source: 'Saved Phrase',
        intervalDays: 6,
        easeFactor: 2.5,
        reviewCount: 3,
        consecutiveCorrect: 3,
        lastRating: 'Good',
        nextReviewAt: 1797000000000,
        lastReviewedAt: 1796900000000,
        mastered: true,
        dueState: 'mastered',
      },
    ],
    range: '7d',
  });

  assert.equal(result.dailyRowsCount, 1);
  assert.equal(result.vocabRowsCount, 1);
  assert.match(result.filename, /^linguaflow-analytics-spanish-7d-\d{4}-\d{2}-\d{2}\.csv$/);
  assert.equal(result.csvContent.startsWith('\uFEFF'), true);
  assert.match(result.csvContent, /"Summary Metric","Value"/);
  assert.match(result.csvContent, /"Daily Study Analytics \(7D\)"/);
  assert.match(result.csvContent, /"Vocabulary Mastery & SM-2 Review Deck"/);
  assert.match(result.csvContent, /"'=HYPERLINK\(""https:\/\/evil\.example"",""Learner""\)"/);
  assert.match(result.csvContent, /"'\+SUM\(1,2\) ""Hola"""/);
  assert.match(result.csvContent, /"2026-12-10","Thu","27","1","6","5","83","3","2","1","1","Yes"/);
  assert.match(result.csvContent, /"mastered","Yes","6","2\.50","3","3","Good"/);
});
