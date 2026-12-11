# DESIGN.md — LinguaFlow AURA Redesign Direction

## Project type
**Workspace Learning Studio & Spaced-Repetition Instrument** paired with a **focused editorial overview & interactive live demo** (`Overview`, `Curriculum`, `Live Demo`, `FAQ`).

## Audience and desired response
Adult and young-adult learners building practical Spanish or English fluency across CEFR A1–B2. Learners should experience quiet precision, clear reading hierarchy, and zero friction—working inside an unhurried, Apple-crisp and Notion-structured study studio rather than a loud gamified feed.

## Visual thesis
A warm parchment study surface (`#F7F5F0` canvas with `#FFFFFF` crisp elevated sheets and `1px` warm stone hairlines `#DEDAD0`) anchored by deep botanical forest green (`#124E3A`), bespoke inline vector craft, and tabular typography so real SM-2 spaced repetition, synchronized transcripts, and conversational roleplay operate with editorial calm.

## Creative dials
- **ENERGY:** 1 — restrained (quiet, authoritative, unhurried)
- **RHYTHM:** 2 — expressive (deliberate contrast between editorial reading, structured CEFR drills, conversational studio, and analytical telemetry)
- **MOTION:** 1 — functional feedback (`160–220ms` CSS transitions, smooth GPU-composited `scaleX` progress bars, zero scroll hijacking, zero parallax; `prefers-reduced-motion` yields an immediate static state)

## Brand personality
- Calm, scholarly, tactile, transparent, open-access.
- **Avoid:** AI-generated decorative imagery, font-ligature icon mismatch, pill-button proliferation, scroll hijacking/parallax, stacked glass/glow gradients, fabricated learner statistics, and paywalls.

## Visual register
Apple-like typographic poise and breathing room + Notion-inspired modular workspace sheets and crisp `1px` hairlines, built in warm parchment paper and deep forest green.

## Signature motif
**Warm Parchment Sheets (`#F7F5F0` -> `#FFFFFF`) framed by `1px` stone hairlines (`#DEDAD0`) and Deep Botanical Green (`#124E3A`)**, paired with `JetBrains Mono` tabular CEFR/SM-2 markers and inline geometric dialogue/waveform vector illustrations.

## Primary focal object/content
- **Public Overview (`/`):** Editorial thesis paired directly with an interactive CSS/SVG studio specimen showing live bilingual dialogue, slow-audio preview, and Spanish/English track switching.
- **Learn (`/app/learn`):** Focal Active Unit / Continue Studio card paired with today's verified study focus and a filterable CEFR A1–B2 unit directory.
- **Lesson (`/app/lesson`):** Sticky Audio & Synced Dialogue workbench paired directly with the 3–5 step Guided Drill stepper (`fill_blank`, `listening`, `production`) and Reading Notes.
- **Stats (`/app/stats`):** Decision-first due queue launch, `recharts` 7D/30D Mastery & Activity visualization, 7-day SM-2 load forecast, review history, and Review Deck Manager.
- **Tutor (`/app/tutor`):** Reading-width coaching dialogue with Mateo or Clara, due-phrase focus chips, collapsible grammar/pronunciation tips, and opt-in Hands-Free Voice HUD.
- **Profile (`/app/profile`):** Identity monogram & consistency ring alongside IndexedDB offline bundles, portable JSON export/restore, and audio/accent preferences.

## Color roles
- **Brand primary (Deep Forest Green):** `#124E3A` (`--color-primary`, on-primary `#FFFFFF`, contrast ~9.7:1; hover `#0D3B2C`)
- **Soft green surface accents:** `#DFEFE7` (`--color-primary-container`, on `#0C2F23`, contrast > 10:1)
- **Secondary neutral-sage container:** `#EAECE5` (`--color-secondary-container`, on `#18221D`)
- **Tertiary moss emerald (audio/active cues & secondary chart series):** `#2E6A4E` (`--color-tertiary`, container `#E2F0E8` on `#0F2D1F`)
- **Warm neutral backgrounds & sheets:** `#F7F5F0` (`--color-surface`), `#FFFFFF` (`--color-surface-elevated`), `#F1EFE9` (low), `#E9E6DE` (container), `#E0DDD3` (high), `#D4D0C4` (highest)
- **Near-black ink & contrast:** `#141916` (`--color-on-surface`, ~16:1 on parchment), `#4D5751` (`--color-on-surface-variant`, ~6.7:1 on parchment), `#66726B` (`--color-outline`), `#DEDAD0` (`--color-outline-variant`)
- **Semantic states:** Error `#B42318` / `#FEECEB`; Warning `#92510A` / `#FEF3E2`

## Typography
- **Display & Headings:** `Bricolage Grotesque` (`-0.025em` tracking, crisp studio character with full Latin & Spanish extended diacritic coverage `á, é, í, ó, ú, ñ, ü, ¿, ¡`)
- **Body & UI Controls:** `DM Sans` (`16px` base / `14px` workspace UI, relaxed reading measure)
- **Tabular Metrics & Keycaps:** `JetBrains Mono` (exact SM-2 intervals, CEFR levels, numeric scores, keyboard hints `Space`, `1–4`, `R`, `Esc`)

## Layout system
- **Workspace Shell:** Calm `240px` (`lg:w-60`) grouped navigation rail (`Study` / `Workspace`) + `48px` (`h-12`) context top bar + `64px` (`h-16`) mobile bottom tab bar (`< 15%` viewport height on mobile).
- **Public Shell:** Clean 3-zone sticky frosted parchment bar (`Overview`, `Curriculum`, `Live Demo`, `FAQ` + single `Open Workspace` CTA).
- **Radius Family:** Unified `8px` (`rounded-md`), `10px` (`rounded-lg`), `14px` (`rounded-xl`), `18px` (`rounded-2xl`) across buttons, cards, segmented controls, and inputs; circular radius reserved strictly for switches, avatars, and progress tracks.

## Graphics, Icons & Motion
- **Icons:** Single unified crisp `1.75px` inline SVG icon system (`src/components/Icon.tsx`) across every view, sidebar, modal, and badge—zero external icon font dependencies.
- **Graphics & Portraits:** Pure CSS, typography, and bespoke inline SVG compositions (`src/components/Illustrations.tsx`) for the hero studio showcase, Mateo/Clara vector portraits, learner initials monogram, and lesson unit motifs—zero AI-generated raster images.
- **Motion & Scroll:** 100% native browser scrolling (no Lenis, no scroll trapping, no parallax). Subtle CSS transitions (`160–220ms cubic-bezier(0.16, 1, 0.3, 1)`) and CSS `scaleX` progress bars only, collapsing cleanly under `@media (prefers-reduced-motion: reduce)`.
- **Audio:** Strictly user-initiated; never autoplayed.
