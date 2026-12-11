# PAGE_PLAN.md — LinguaFlow Redesign Architecture

## Visitor & Learner Journey
1. **Editorial Overview & Live Demo (`/` | `/curriculum` | `/demo` | `/faq`):** Visitors inspect the bilingual CEFR A1–B2 structure, interact with a native-DOM studio specimen and real audio playback, browse the full curriculum track, and run a 3-turn Madrid market conversation with Mateo before opening the workspace.
2. **Guided Studio Workspace (`/app/learn` & `/app/lesson`):** Learners launch their active study unit or due queue, filter Spanish/English A1–B2 lessons, listen to synced audio transcripts on the sticky left workbench, practice Listen & Repeat, complete 3–5 step guided exercises (`fill_blank`, `listening`, `production`), and save phrases to SM-2.
3. **Analytical Spaced Repetition (`/app/stats` & `MistakeReviewModal`):** Learners inspect verified mastery growth (`recharts` 7D/30D Mastery Progress & Daily Activity), 7-day SM-2 review forecast (`/api/review/upcoming`), review history (`/api/review/history`), and the Review Deck Manager (search, filter, reset, remove) or run keyboard-assisted review sprints (`Space`, `1–4`, `R`, `Esc`).
4. **Conversational Coaching (`/app/tutor`):** Learners practice live roleplays with Mateo (Spanish) or Clara (English), weave in due/lapsed vocabulary focus phrases, view collapsible grammar/pronunciation cards, and toggle opt-in Hands-Free Voice Loop.
5. **Preferences, Offline Resilience & Portability (`/app/profile`):** Learners tune daily study goals and voice speed/pitch/accent, install the PWA, store IndexedDB offline lesson bundles with FIFO outbox sync, and export/restore portable JSON progress backups.

---

## Route & Component Plan

| Order | Route / Component | Learner Question / Job | Key Visual Structure | Primary Interaction | Next Step |
|---|---|---|---|---|---|
| 1 | `Shell` + `PublicShell` | How do I orient cleanly across overview and study tools? | Desktop: `240px` grouped rail + `48px` utility top bar; Mobile: `64px` bottom tab bar + frosted public drawer | Navigate views, open Streak/Notifications, install PWA | Enter active view |
| 2 | `LandingView` + `CurriculumView` + `DemoView` + `FaqView` | Why LinguaFlow and how does CEFR + SM-2 work? | Split editorial hero with bespoke CSS/SVG live studio specimen, hairline proof strip, interactive audio sample, CEFR track explorer, 3-turn Mateo sandbox | Switch Spanish/English, hear audio, run 3-turn live demo | Open Workspace |
| 3 | `LearnView` (`/app/learn`) | What should I study next and which units are available? | Focal Continue Studio sheet, 3-item Today's Focus strip, Today's Plan checklist, filterable CEFR unit cards with bespoke SVG unit artwork | Filter A1–B2 / search, launch Tutor, Review, or Unit | Open `LessonView` |
| 4 | `LessonView` (`/app/lesson`) | How do I read, listen, and finish guided drills? | Sticky left Audio + Listen & Repeat + Synced Dialogue (`col-span-5`); right Guided Drills / Reading Notes (`col-span-7`) | Play/seek audio, switch speed, submit 3–5 drills, bookmark/save phrases | Complete lesson or Tutor |
| 5 | `StatsView` (`/app/stats`) + `ReviewDeckManager` | How is mastery progressing and what reviews are due? | Milestone + 4-KPI block, 4-stage vocabulary pipeline, `recharts` 7D/30D Mastery/Activity chart, 7-day Forecast + Review History, Deck Manager | Toggle 7D/30D & Mastery/Activity, search/filter/reset/remove cards | Study due queue |
| 6 | `TutorView` (`/app/tutor`) | How do I speak and reinforce weak phrases? | Mission bar + due-phrase chips, centered reading-width dialogue with Mateo/Clara SVG portraits, collapsible grammar cards, composer & Hands-Free HUD | Send message, request Hint, capture mic clip, toggle Hands-Free | Sync mistakes to SM-2 |
| 7 | `ProfileView` (`/app/profile`) | How do I adjust audio, offline packs, and backups? | Left identity monogram, consistency ring & retention tools; Right IndexedDB offline packs/PWA, JSON export/import, Audio/App switches, badges/log | Adjust speed/pitch/accent, save offline packs, export/import JSON | Continue studying |

---

## Asset & Graphic Register (100% Inline SVG, CSS & Typography)
- `src/components/Icon.tsx` — Unified crisp `1.75px`-stroke inline SVG icon library across every route, control, and badge.
- `src/components/BrandMark.tsx` — LinguaFlow botanical-green speech/dialogue vector emblem.
- `src/components/Illustrations.tsx` — Bespoke CSS/SVG studio hero showcase, Mateo & Clara geometric SVG portraits, learner initials avatar, and CEFR unit SVG artwork (zero AI-generated `.jpg` assets).
- `/public/icon.svg`, `/public/pwa-192x192.png`, `/public/pwa-512x512.png`, `/public/pwa-maskable-512x512.png`, `/public/apple-touch-icon.png` — PWA manifest icons.
