# LinguaFlow Engineering Audit & Release Walkthrough

## Overview
LinguaFlow is a Spanish and English CEFR A1–B2 learning studio built on React 19, Vite, Tailwind CSS, Express, SQLite (`node:sqlite`), and `@google/genai` (server-side).

## Key Fixes Applied During Final Audit
- **Async Error & Database Isolation (`server.ts`):** Separated Gemini API error handling from SQLite transaction commits in `/api/lesson/drill`, `/api/tutor/message`, and `/api/lessons/:unitId/exercise-step`, ensuring database errors return clean `500` JSON responses rather than unhandled promise rejections or misclassified Gemini error messages.
- **Tutor Idempotent Retries (`server.ts`):** Added an idempotency replay check in `/api/tutor/message` using `workspace_learning_events` (`tutor:<idempotencyKey>`) so retrying after a transient network drop does not duplicate user/tutor messages in SQLite or consume extra Gemini quota.
- **Modal Focus & Listener Stability (`src/components/Modals.tsx`):** Stored modal callbacks and review keyboard state in refs so form inputs keep focus while typing and `MistakeReviewModal` no longer re-binds window `keydown` listeners on every render.
- **IndexedDB Empty-Store Handling (`src/utils/offlineStore.ts`):** Fixed `getAllOfflinePacks` and `getPendingOutboxActions` so empty IndexedDB results (`[]`) are respected instead of falling back to stale in-memory maps.
- **Tutor Layout & Runtime Recovery (`src/components/Shell.tsx`, `src/views/TutorView.tsx`, `src/components/ErrorBoundary.tsx`, `src/main.tsx`):** Bounded the workspace shell height only on the tutor view so status or offline banners never push the chat composer below the viewport, and wrapped the app root in an `ErrorBoundary`.
- **Bundle & Dead-Code Cleanup (`package.json`, `src/App.tsx`, `src/utils/speech.ts`):** Removed unused dependencies (`lenis`, `motion`), unused `Avatar.tsx`, unused speech aliases, and 3.4 MB of unreferenced `.jpg` assets, and code-split `StatsView`, `LessonView`, `TutorView`, `ProfileView`, and `PublicPages` via `React.lazy` (cutting initial gzip JS payload from 344.34 kB to 187.59 kB).

---

# Security Summary

LinguaFlow protects learner workspaces and server-side AI credentials across four layers:

1. **Secret & Key Isolation:** `GEMINI_API_KEY` and `SESSION_SECRET` are read strictly on the Node/Express backend and never included in frontend bundles, workspace exports, or error messages. Production startup (`NODE_ENV=production`) fails closed if `SESSION_SECRET` is missing or shorter than 16 characters.
2. **Signed Loginless Sessions & CSRF Protection:** Workspaces use an `HttpOnly` HMAC-SHA256 signed cookie (`lf_workspace`, with `SameSite=None; Secure; Partitioned` over HTTPS) paired with a workspace-bound CSRF token verified via timing-safe comparison (`X-CSRF-Token`), custom header check (`X-Requested-With: LinguaFlow`), and strict origin/referer validation on state-changing requests.
3. **Input Validation, XSS Sanitization & SQL Safety:** Every API body is validated with strict Zod schemas, user strings are stripped of HTML tags and control characters via `sanitizeText`, and all SQLite queries use parameterized statements.
4. **Security Headers & Rate Limiting:** Responses include `Content-Security-Policy` (supporting AI Studio framing while blocking inline production scripts and restricting `connect-src` to `'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and per-workspace rate limits (`20 req/min` on AI routes, `25 req/min` on public demo, `120 req/min` overall).

## PoC Verification

- **Tampered Session & Missing CSRF Rejected:** Verified via automated test suite (`server/auditSuite.test.ts`) that modifying any character of `lf_workspace` fails HMAC verification (`verifySignedWorkspaceId` returns `null`) and mutating `/api/lessons/lesson-es-a1-greetings/complete` without `X-CSRF-Token` returns HTTP `403`.
- **Cross-Origin Mutation Blocked:** Verified that `POST /api/public/demo-chat` with a foreign `Origin` header returns HTTP `403`.
- **Production Secret Enforcement:** Verified in isolated child-process runs that `NODE_ENV=production` refuses to sign sessions when `SESSION_SECRET` is empty or `<16` characters, and succeeds with a `>=16`-character secret.
- **No Secrets in Production Bundle or Exports:** Scanned `dist/assets/*` and verified `/api/profile/export` output; zero server secrets or `@google/genai` keys appear in client artifacts.
