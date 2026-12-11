import { useState } from 'react';
import { Icon } from '../components/Icon';
import { HeroStudioSpecimen, TutorPortrait } from '../components/Illustrations';
import { SegmentedControl, StatusBanner } from '../components/ui';
import { INITIAL_LESSONS } from '../data/curriculum';
import { AppRoute, CEFRLevel, GroundingSource, TargetLanguage } from '../types';
import { apiFetch } from '../utils/api';
import { speakPhrase } from '../utils/speech';

interface PublicPageProps {
  onNavigate: (route: AppRoute) => void;
  onOpenLesson?: (lessonId: string) => void;
}

/* -------------------------------------------------------------------------- */
/* 1. LANDING PAGE (/)                                                        */
/* -------------------------------------------------------------------------- */

const LANDING_PRINCIPLES = [
  {
    num: '01.',
    title: 'Conversational rhythm before grammar rules',
    body: 'Mateo keeps real-world dialogue flowing at your CEFR pace first, tucking grammar and pronunciation notes quietly underneath so you never freeze mid-sentence.',
  },
  {
    num: '02.',
    title: 'Mistake-synced spaced repetition',
    body: 'Every correction from Mateo and every phrase you save from reading notes feeds directly into your 2-minute daily recall sprint.',
  },
  {
    num: '03.',
    title: 'Calm daily habit and offline audio packs',
    body: 'Choose a 10, 20, or 30-minute daily goal, tune voice playback from 0.5x to 1.5x, and download unit vocabulary packs for offline study.',
  },
];

const RECALL_STAGES = [
  {
    id: 'speak',
    step: '01',
    label: 'Speak naturally',
    heading: 'Keep conversational rhythm moving',
    spanish: '¡Buena elección! Los aguacates de hoy están muy maduros. ¿Cuántos kilos quiere llevar?',
    english: 'Good choice! Today’s avocados are very ripe. How many kilos would you like to take?',
    caption: 'Madrid Central Market · Unit 03 Audio',
    detail: 'Hear full-sentence cadence at 0.75x or 1.0x without stopping mid-turn for grammar quizzes.',
  },
  {
    id: 'cue',
    step: '02',
    label: 'Quiet cue',
    heading: 'Gender & stress notes stay tucked below',
    spanish: 'los aguacates frescos',
    english: 'Not “aguacates muy frescas” — nouns ending in -e like aguacate take masculine agreement here.',
    caption: 'Pronunciation: a-gua-CA-tes (stress 3rd syllable)',
    detail: 'Corrections appear below the reply in plain language so your speaking confidence stays intact.',
  },
  {
    id: 'sync',
    step: '03',
    label: 'SM-2 sync',
    heading: 'Automatic 2-minute daily recall',
    spanish: 'Again 10m · Hard 1d · Good 6d · Easy 10d',
    english: 'Queued automatically into your Spaced-Repetition Deck with keyboard shortcuts Space and 1–4.',
    caption: 'Retention engine · Synced across lessons & tutor',
    detail: 'Every saved reading note and tutor correction enters the same SM-2 review queue.',
  },
] as const;

export function LandingView({ onNavigate }: PublicPageProps) {
  const [sampleSlow, setSampleSlow] = useState(false);
  const [heroPlaying, setHeroPlaying] = useState(false);
  const [activeStage, setActiveStage] = useState<(typeof RECALL_STAGES)[number]['id']>('speak');

  const stage = RECALL_STAGES.find((s) => s.id === activeStage) || RECALL_STAGES[0];

  const playHeroSample = () => {
    setHeroPlaying(true);
    speakPhrase(
      '¿Buscas un hotel que tenga vista al mar, o prefieres quedarte cerca del centro?',
      {
        rate: 0.95,
        pitch: 1.0,
        accent: 'Castilian Spanish',
      }
    );
    window.setTimeout(() => setHeroPlaying(false), 3200);
  };

  const playSample = () => {
    speakPhrase(
      stage.id === 'cue'
        ? 'los aguacates frescos'
        : '¡Buena elección! Los aguacates de hoy están muy maduros. ¿Cuántos kilos quiere llevar?',
      {
        rate: sampleSlow ? 0.75 : 1.0,
        pitch: 1.0,
        accent: 'Castilian Spanish',
      }
    );
  };

  return (
    <div className="flex flex-col lf-view-enter">
      {/* Editorial Hero Split */}
      <section className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-16 lg:pt-20 lg:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          <div className="lg:col-span-6 flex flex-col justify-center gap-7">
            <div className="flex flex-col gap-4">
              <p className="text-xs font-medium text-on-surface-variant">
                Spanish &amp; English &middot; CEFR A1–C2 &middot; Open Access
              </p>
              <h1 className="font-display text-[clamp(2.25rem,4.2vw,3.5rem)] leading-[1.08] font-bold tracking-tight text-on-surface text-balance">
                Speak Spanish without freezing in real conversations
              </h1>
              <p className="text-base sm:text-lg leading-relaxed text-on-surface-variant text-pretty max-w-[52ch]">
                Structured CEFR progression paired with Mateo, an adaptive AI speaking partner that remembers your mistakes and turns them into daily mastery—free, with zero sign-up.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('learn')}
                className="min-h-[48px] px-6 rounded-xl bg-primary text-on-primary text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 hover:bg-primary-hover transition-colors"
              >
                <span>Start Learning Now</span>
                <Icon name="arrow_forward" className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('demo')}
                className="min-h-[48px] px-6 rounded-xl bg-surface-elevated border border-outline-variant text-on-surface text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 hover:bg-surface-container-low transition-colors"
              >
                <Icon name="forum" className="w-4 h-4 text-primary" />
                <span>Try 60s Chat with Mateo</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <HeroStudioSpecimen onPlaySample={playHeroSample} samplePlaying={heroPlaying} />
          </div>
        </div>

        {/* Full-Width 4-Column Proof Strip */}
        <div className="mt-16 pt-8 border-t border-outline-variant grid grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8">
          <div className="flex flex-col gap-1">
            <span className="font-display text-xl sm:text-2xl font-bold text-on-surface tabular-nums whitespace-nowrap">
              50 units
            </span>
            <span className="text-xs text-on-surface-variant">
              Spanish Level 3 B1 track
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-display text-xl sm:text-2xl font-bold text-on-surface tabular-nums whitespace-nowrap">
              CEFR A1–C2
            </span>
            <span className="text-xs text-on-surface-variant">
              Spanish &amp; English progression
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-display text-xl sm:text-2xl font-bold text-on-surface tabular-nums whitespace-nowrap">
              2-min sprint
            </span>
            <span className="text-xs text-on-surface-variant">
              Mistake-synced daily recall
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-display text-xl sm:text-2xl font-bold text-on-surface tabular-nums whitespace-nowrap">
              Open access
            </span>
            <span className="text-xs text-on-surface-variant">
              Unlimited live tutoring, zero login
            </span>
          </div>
        </div>
      </section>

      {/* Methodology Section: Warm Sand Band with Interactive 3-Stage Recall Specimen + Numbered Principles */}
      <section className="w-full bg-surface-container-low border-y border-outline-variant py-16 lg:py-24">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-12">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex flex-col gap-2 max-w-xl">
              <p className="text-xs font-medium text-on-surface-variant">
                How a single turn turns into lasting recall
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-on-surface text-balance">
                Built to eliminate speaking freeze, memory decay, and clutter
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('curriculum')}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline underline-offset-4 min-h-[44px] self-start sm:self-auto whitespace-nowrap shrink-0"
            >
              <span>Explore CEFR A1–C2 roadmap</span>
              <Icon name="arrow_forward" className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            {/* Left: Interactive 3-Stage Recall & Speed Specimen */}
            <div className="lg:col-span-6 rounded-2xl bg-surface-elevated border border-outline-variant shadow-sheet p-6 sm:p-7 flex flex-col gap-5">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="inline-flex flex-wrap max-w-full items-center p-1 rounded-xl bg-surface-container-low border border-outline-variant gap-0.5" role="tablist" aria-label="Recall workflow stages">
                  {RECALL_STAGES.map((item) => {
                    const selected = item.id === stage.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setActiveStage(item.id)}
                        className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap min-h-[34px] ${
                          selected
                            ? 'bg-surface-elevated text-on-surface border border-outline-variant shadow-sheet'
                            : 'text-on-surface-variant hover:text-on-surface border border-transparent'
                        }`}
                      >
                        <span className="font-mono text-primary mr-1.5">{item.step}</span>
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setSampleSlow((s) => !s)}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors tabular-nums border ${
                    sampleSlow
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-surface border-outline-variant text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {sampleSlow ? '0.75x Slow' : '1.0x Normal'}
                </button>
              </div>

              <div className="flex flex-col gap-3 pt-1">
                <span className="font-mono text-xs text-primary font-medium">
                  {stage.caption}
                </span>
                <h3 className="font-display text-xl font-bold text-on-surface">
                  {stage.heading}
                </h3>

                <div className="py-4 border-y border-outline-variant flex flex-col gap-2">
                  <p className="font-display text-base sm:text-lg text-on-surface leading-snug">
                    {stage.spanish}
                  </p>
                  <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
                    {stage.english}
                  </p>
                </div>

                <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
                  {stage.detail}
                </p>
              </div>

              <div className="pt-2 flex items-center justify-between gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={playSample}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-primary-container text-on-primary-container text-xs font-semibold hover:bg-secondary-container transition-colors whitespace-nowrap"
                >
                  <Icon name="volume_up" className="w-4 h-4" />
                  <span>Hear Phrase ({sampleSlow ? '0.75x' : '1.0x'})</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('tutor')}
                  className="min-h-[40px] px-2 text-xs font-semibold text-primary hover:underline underline-offset-4 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <span>Open Live Tutor</span>
                  <Icon name="arrow_forward" className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Right: Editorial Numbered Principles */}
            <div className="lg:col-span-6 flex flex-col divide-y divide-outline-variant">
              {LANDING_PRINCIPLES.map((item, idx) => (
                <div
                  key={item.num}
                  className={`flex flex-col gap-2 ${idx === 0 ? 'pb-7' : 'py-7'}`}
                >
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono text-xs font-medium text-primary tabular-nums">
                      {item.num}
                    </span>
                    <h3 className="font-display text-lg font-semibold text-on-surface">
                      {item.title}
                    </h3>
                  </div>
                  <p className="text-sm sm:text-base text-on-surface-variant leading-relaxed pl-8 max-w-[52ch]">
                    {item.body}
                  </p>
                </div>
              ))}

              <div className="pt-7 flex items-center justify-between gap-4 flex-wrap">
                <span className="text-xs font-medium text-on-surface-variant tabular-nums">
                  Spanish Level 3 &middot; Real SM-2 spacing &amp; CEFR A1–B2 units
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('learn')}
                  className="min-h-[44px] px-5 rounded-xl bg-surface-elevated border border-outline-variant text-on-surface text-sm font-semibold whitespace-nowrap shrink-0 hover:bg-surface-container transition-colors"
                >
                  Open Workspace
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Ruled Editorial Closing Callout */}
      <section className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
        <div className="py-8 border-y border-outline-variant grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 flex flex-col gap-3">
            <p className="text-xs font-medium text-on-surface-variant">
              Learner Trajectory
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-on-surface text-balance">
              From hesitant phrases to real conversational recall in Spanish Level 3
            </h2>
            <p className="text-sm sm:text-base text-on-surface-variant leading-relaxed max-w-[54ch]">
              Work through focused units—covering subjunctive triggers, airport customs, regional dining, and workplace phrasing—with unlimited live speaking practice included for everyone.
            </p>
          </div>

          <div className="lg:col-span-5 flex flex-wrap lg:justify-end gap-3">
            <button
              type="button"
              onClick={() => onNavigate('learn')}
              className="min-h-[48px] px-6 rounded-xl bg-primary text-on-primary text-sm font-semibold whitespace-nowrap shrink-0 hover:bg-primary-hover transition-colors"
            >
              Enter Learning Studio
            </button>
            <button
              type="button"
              onClick={() => onNavigate('demo')}
              className="min-h-[48px] px-6 rounded-xl bg-surface-elevated border border-outline-variant text-on-surface text-sm font-semibold whitespace-nowrap shrink-0 hover:bg-surface-container-low transition-colors"
            >
              Try 60s Demo
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. CURRICULUM PAGE (/curriculum)                                           */
/* -------------------------------------------------------------------------- */

const CEFR_LEVELS: Array<{
  level: CEFRLevel;
  title: string;
  units: number;
  summary: string;
  outcomes: string[];
}> = [
  {
    level: 'A1',
    title: 'Foundations · Level 1',
    units: 35,
    summary: 'Everyday greetings, introductions, numbers, time, and ordering simple meals.',
    outcomes: ['Present tense regular verbs', 'Core survival phrases', 'Slow 0.75x audio dialogues'],
  },
  {
    level: 'A2',
    title: 'Everyday Travel · Level 2',
    units: 40,
    summary: 'Past experiences, directions, hotel check-ins, and polite conditional requests.',
    outcomes: ['Preterite vs. imperfect basics', 'Market & transit negotiations', 'Audio speed control'],
  },
  {
    level: 'B1',
    title: 'Real-World Fluency · Spanish Level 3',
    units: 50,
    summary: 'Our flagship intermediate track: subjunctive relative clauses, customs, health, and storytelling.',
    outcomes: [
      'Subjunctive mood triggers',
      'Airport, medical & culinary scenarios',
      'Live roleplays with Mateo & mistake sync',
    ],
  },
  {
    level: 'B2',
    title: 'Professional Mastery · Level 4',
    units: 45,
    summary: 'Workplace negotiations, behavioral interviews, nuanced idioms, and rapid native cadence.',
    outcomes: ['Executive presentations & conditionals', 'Workplace phrasal mastery', '1.25x–1.5x comprehension'],
  },
  {
    level: 'C1',
    title: 'Nuanced Expression · Level 5',
    units: 40,
    summary: 'Editorial debates, regional dialects (Castilian & Latin American), and abstract reasoning.',
    outcomes: ['Subtle tone & register shifts', 'Long-form cultural articles', 'Unscripted Mateo debates'],
  },
  {
    level: 'C2',
    title: 'Near-Native Precision · Level 6',
    units: 30,
    summary: 'Literary nuance, humor, specialized briefings, and zero-hesitation spontaneous speaking.',
    outcomes: ['Idiomatic storytelling', 'Precision accent coaching', 'Full CEFR C2 Milestone Certificate'],
  },
];

const LESSON_FORMATS = [
  {
    num: '01.',
    title: 'Vocabulary',
    detail: 'High-frequency words introduced inside full sentences rather than isolated flashcards.',
  },
  {
    num: '02.',
    title: 'Listening',
    detail: 'Native dialogues with synced transcripts and instant 0.5x–1.5x playback speed control.',
  },
  {
    num: '03.',
    title: 'Reading',
    detail: 'Editorial notes at a comfortable 65ch measure where any phrase saves to your review deck.',
  },
  {
    num: '04.',
    title: 'Speaking',
    detail: 'Guided voice & text roleplays with Mateo or Clara that adapt to your CEFR level.',
  },
];

export function CurriculumView({ onNavigate, onOpenLesson }: PublicPageProps) {
  const [selectedLevel, setSelectedLevel] = useState<CEFRLevel>('B1');
  const [selectedLanguage, setSelectedLanguage] = useState<TargetLanguage>('Spanish');

  const activeLevelInfo = CEFR_LEVELS.find((l) => l.level === selectedLevel) || CEFR_LEVELS[2];
  const sampleUnits = INITIAL_LESSONS.filter((l) => l.language === selectedLanguage).slice(0, 4);

  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16 flex flex-col gap-16 lf-view-enter">
      <div className="flex flex-col gap-4 max-w-3xl">
        <p className="text-xs font-medium text-on-surface-variant">
          CEFR A1–C2 Roadmap
        </p>
        <h1 className="font-display text-[clamp(2rem,3.6vw,2.75rem)] leading-[1.12] font-bold tracking-tight text-on-surface text-balance">
          Structured progression from first greetings to spontaneous fluency
        </h1>
        <p className="text-base text-on-surface-variant leading-relaxed max-w-[58ch]">
          Every level pairs four complementary lesson formats so reading, listening, vocabulary, and live speaking reinforce one another—100% open to every learner.
        </p>

        <div className="pt-2">
          <SegmentedControl
            ariaLabel="Select language track"
            value={selectedLanguage}
            onChange={setSelectedLanguage}
            options={[
              { value: 'Spanish', label: 'Spanish (Mateo)' },
              { value: 'English', label: 'English (Clara)' },
            ]}
          />
        </div>
      </div>

      {/* CEFR Level Selector + Elevated Detail Sheet */}
      <section className="flex flex-col gap-5" aria-label="CEFR Levels">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar" role="tablist" aria-label="Choose CEFR level">
          {CEFR_LEVELS.map((item) => {
            const active = selectedLevel === item.level;
            return (
              <button
                key={item.level}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedLevel(item.level)}
                className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors tabular-nums ${
                  active
                    ? 'bg-surface-elevated border-outline-variant text-on-surface shadow-sheet'
                    : 'bg-surface-container-low text-on-surface-variant border-transparent hover:text-on-surface hover:bg-surface-container'
                }`}
              >
                {item.level} &middot; {item.units} units
              </button>
            );
          })}
        </div>

        <article
          key={`${selectedLanguage}-${activeLevelInfo.level}`}
          className="rounded-2xl bg-surface-elevated border border-outline-variant shadow-sheet p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center lf-view-enter"
        >
          <div className="lg:col-span-7 flex flex-col gap-3">
            <span className="font-mono text-xs font-medium text-primary tabular-nums">
              {selectedLanguage} &middot; CEFR {activeLevelInfo.level} &middot; {activeLevelInfo.units} units
            </span>
            <h2 className="font-display text-2xl font-bold text-on-surface">
              {activeLevelInfo.title}
            </h2>
            <p className="text-sm sm:text-base text-on-surface-variant leading-relaxed max-w-[56ch]">
              {activeLevelInfo.summary}
            </p>
            <ul className="flex flex-col gap-2 pt-2">
              {activeLevelInfo.outcomes.map((o) => (
                <li key={o} className="flex items-center gap-2.5 text-sm text-on-surface">
                  <Icon name="check_circle" className="w-4 h-4 text-primary shrink-0" />
                  <span>{o}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-5 pt-6 lg:pt-0 border-t lg:border-t-0 lg:border-l border-outline-variant lg:pl-8 flex flex-col gap-4">
            <h3 className="font-display text-base font-semibold text-on-surface">
              Jump straight into {activeLevelInfo.title}
            </h3>
            <p className="text-sm text-on-surface-variant leading-relaxed">
              Test a 60-second market dialogue with Mateo or launch directly into the workspace with all units open.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('learn')}
                className="min-h-[44px] px-5 rounded-xl bg-primary text-on-primary text-xs font-semibold whitespace-nowrap hover:bg-primary-hover transition-colors"
              >
                Open Units
              </button>
              <button
                type="button"
                onClick={() => onNavigate('demo')}
                className="min-h-[44px] px-5 rounded-xl bg-surface border border-outline-variant text-on-surface text-xs font-semibold whitespace-nowrap hover:bg-surface-container-low transition-colors"
              >
                Try Live Demo
              </button>
            </div>
          </div>
        </article>
      </section>

      {/* Four Integrated Lesson Formats */}
      <section className="flex flex-col gap-6 pt-6 border-t border-outline-variant">
        <h2 className="font-display text-2xl font-bold text-on-surface">
          Four integrated lesson formats
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {LESSON_FORMATS.map((lt) => (
            <article
              key={lt.title}
              className="flex flex-col gap-2 pt-4 border-t border-outline-variant"
            >
              <span className="font-mono text-xs font-medium text-primary tabular-nums">
                {lt.num}
              </span>
              <h3 className="font-display text-base font-semibold text-on-surface">{lt.title}</h3>
              <p className="text-sm text-on-surface-variant leading-relaxed">{lt.detail}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Sample Units Preview */}
      <section className="flex flex-col gap-5 pt-6 border-t border-outline-variant">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="font-display text-2xl font-bold text-on-surface">
            Sample {selectedLanguage} Units
          </h2>
          <span className="font-mono text-xs text-on-surface-variant tabular-nums">
            Showing {sampleUnits.length} featured units
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {sampleUnits.map((unit) => (
            <article
              key={unit.id}
              className="rounded-2xl bg-surface-elevated border border-outline-variant shadow-sheet p-5 sm:p-6 flex flex-col justify-between gap-4"
            >
              <div className="flex flex-col gap-1.5">
                <p className="font-mono text-xs text-primary font-medium tabular-nums">
                  CEFR {unit.cefrLevel} &middot; Unit {unit.unitNumber} &middot; {unit.category} &middot; {unit.newWordsCount} words &middot; {unit.durationMinutes} min
                </p>
                <h3 className="font-display text-lg font-semibold text-on-surface">{unit.title}</h3>
                <p className="text-sm text-on-surface-variant">{unit.subtitle}</p>
                <p className="text-xs text-on-surface italic pt-1 leading-relaxed">
                  &ldquo;{unit.audioTranscript[0]}&rdquo;
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    speakPhrase(unit.audioTranscript[0] || unit.title, {
                      rate: 0.95,
                      pitch: 1.0,
                      accent:
                        selectedLanguage === 'English'
                          ? 'North American English'
                          : 'Latin American Spanish',
                    })
                  }
                  className="min-h-[42px] px-4 rounded-xl bg-primary-container text-on-primary-container text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-secondary-container transition-colors whitespace-nowrap"
                >
                  <Icon name="volume_up" className="w-4 h-4" />
                  <span>Hear Sample</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenLesson) {
                      onOpenLesson(unit.id);
                    } else {
                      onNavigate('lesson');
                    }
                  }}
                  className="min-h-[42px] px-4 rounded-xl bg-surface border border-outline-variant text-on-surface text-xs font-semibold hover:bg-surface-container-low transition-colors whitespace-nowrap"
                >
                  Open Unit
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. SANDBOXED 3-TURN PUBLIC DEMO (/demo)                                    */
/* -------------------------------------------------------------------------- */

interface DemoMessage {
  id: string;
  sender: 'tutor' | 'user';
  text: string;
  translation?: string;
  grammarTip?: string;
  pronunciationTip?: string;
  groundingSources?: GroundingSource[];
}

const DEMO_QUICK_REPLIES = [
  'Compré papas y aguacates muy frescas para la cena.',
  'Busco tomates que tengan buen sabor para una ensalada.',
  '¿Me podría dar medio kilo de fruta madura, por favor?',
];

export function DemoView({ onNavigate }: PublicPageProps) {
  const [messages, setMessages] = useState<DemoMessage[]>([
    {
      id: 'demo-0',
      sender: 'tutor',
      text: '¡Hola! Soy Mateo. Podemos charlar en español, resolver cualquier duda, o practicar juntos en el Mercado Central de Madrid. ¿Cómo quieres empezar?',
      translation:
        "Hi! I'm Mateo. We can chat in Spanish, answer any questions you have, or practice together at Madrid's Central Market. How would you like to start?",
    },
  ]);
  const [input, setInput] = useState('');
  const [turnsUsed, setTurnsUsed] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [showTranslations, setShowTranslations] = useState<Record<string, boolean>>({});

  const maxTurns = 3;
  const remainingTurns = Math.max(0, maxTurns - turnsUsed);

  const sendTurn = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || sending || turnsUsed >= maxTurns) return;

    const nextTurnIdx = turnsUsed + 1;
    const priorHistory = messages
      .map((m) => ({
        sender: m.sender,
        text: m.text,
      }))
      .slice(-10);
    const userMsg: DemoMessage = {
      id: `demo-u-${nextTurnIdx}`,
      sender: 'user',
      text: clean,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);
    setError('');

    try {
      const data = await apiFetch<{
        reply: string;
        translation: string;
        grammarTip: string;
        pronunciationTip: string;
        groundingSources?: GroundingSource[];
      }>('/api/public/demo-chat', {
        method: 'POST',
        body: { message: clean, turnIndex: nextTurnIdx, history: priorHistory },
      });

      const tutorMsg: DemoMessage = {
        id: `demo-t-${nextTurnIdx}`,
        sender: 'tutor',
        text: data.reply,
        translation: data.translation,
        grammarTip: data.grammarTip,
        pronunciationTip: data.pronunciationTip,
        groundingSources: data.groundingSources,
      };
      setMessages((prev) => [...prev, tutorMsg]);
      setTurnsUsed(nextTurnIdx);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send demo message right now.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16 flex flex-col gap-8 lf-view-enter">
      <div className="flex flex-col gap-3 max-w-3xl">
        <p className="text-xs font-medium text-on-surface-variant tabular-nums">
          Madrid Central Market &middot; Spanish Level 3 &middot; {remainingTurns} of {maxTurns} demo turns left
        </p>
        <h1 className="font-display text-[clamp(1.85rem,3.4vw,2.5rem)] leading-[1.15] font-bold tracking-tight text-on-surface text-balance">
          Try a 60-Second Chat with Mateo
        </h1>
        <p className="text-sm sm:text-base text-on-surface-variant max-w-[58ch] leading-relaxed">
          Tap a suggested Spanish reply or type your own sentence below. Mateo keeps the conversation natural first, then tucks gentle grammar tips underneath.
        </p>
      </div>

      {/* Elevated Chat Stage */}
      <section className="max-w-4xl rounded-2xl bg-surface-elevated border border-outline-variant shadow-sheet p-5 sm:p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between pb-4 border-b border-outline-variant">
          <div className="flex items-center gap-3">
            <TutorPortrait tutor="mateo" size="md" />
            <div>
              <h2 className="font-display text-sm font-semibold text-on-surface">
                Mateo &middot; AI Tutor
              </h2>
              <p className="text-xs text-on-surface-variant">Castilian &amp; Latin American Spanish</p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold text-primary tabular-nums whitespace-nowrap">
            Turn {turnsUsed} / {maxTurns}
          </span>
        </div>

        <div className="flex flex-col gap-4" aria-live="polite">
          {messages.map((msg) => {
            if (msg.sender === 'user') {
              return (
                <div
                  key={msg.id}
                  className="self-end max-w-[85%] rounded-xl rounded-br-xs bg-primary text-on-primary px-4 py-3 text-sm leading-relaxed lf-view-enter"
                >
                  {msg.text}
                </div>
              );
            }
            const showTrans = Boolean(showTranslations[msg.id]);
            return (
              <div
                key={msg.id}
                className="self-start max-w-[94%] sm:max-w-[85%] rounded-xl rounded-bl-xs bg-surface-container-low border border-outline-variant p-4 flex flex-col gap-3 lf-view-enter"
              >
                <p className="text-sm sm:text-base text-on-surface leading-relaxed">{msg.text}</p>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() =>
                      speakPhrase(msg.text, {
                        rate: 1.0,
                        pitch: 1.0,
                        accent: 'Castilian Spanish',
                      })
                    }
                    className="min-h-[38px] px-3 rounded-lg bg-surface-elevated border border-outline-variant text-primary text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-primary-container transition-colors whitespace-nowrap"
                  >
                    <Icon name="volume_up" className="w-4 h-4" />
                    <span>Listen</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      speakPhrase(msg.text, {
                        rate: 0.72,
                        pitch: 1.0,
                        accent: 'Castilian Spanish',
                      })
                    }
                    className="min-h-[38px] px-3 rounded-lg bg-surface-elevated border border-outline-variant text-on-surface-variant text-xs font-semibold inline-flex items-center gap-1.5 hover:text-primary transition-colors whitespace-nowrap"
                  >
                    <Icon name="slow_motion_video" className="w-4 h-4" />
                    <span>Slow (0.7x)</span>
                  </button>
                  {msg.translation && (
                    <button
                      type="button"
                      onClick={() =>
                        setShowTranslations((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                      }
                      className="min-h-[38px] px-3 rounded-lg bg-surface-elevated border border-outline-variant text-on-surface-variant hover:text-primary text-xs font-semibold hover:bg-surface-container transition-colors whitespace-nowrap"
                    >
                      {showTrans ? 'Hide Translation' : 'Translate'}
                    </button>
                  )}
                </div>

                {showTrans && msg.translation && (
                  <p className="text-xs text-on-surface-variant border-t border-outline-variant/80 pt-2.5 leading-relaxed">
                    {msg.translation}
                  </p>
                )}

                {msg.groundingSources && msg.groundingSources.length > 0 && (
                  <div className="pt-2 border-t border-outline-variant/80 flex flex-col gap-1.5">
                    <span className="font-mono text-[11px] font-semibold text-on-surface-variant">
                      Sources
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {msg.groundingSources.map((src) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-elevated border border-outline-variant text-[11px] font-medium text-primary hover:border-primary/50 transition-colors max-w-[220px] truncate"
                        >
                          <span className="truncate">{src.title}</span>
                          <Icon name="open_in_new" className="w-3 h-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {(msg.grammarTip || msg.pronunciationTip) && (
                  <details className="pt-2 border-t border-outline-variant/80 group">
                    <summary className="flex items-center justify-between cursor-pointer list-none text-xs font-semibold text-primary min-h-[38px]">
                      <span>Grammar &amp; Pronunciation Tip</span>
                      <Icon
                        name="expand_more"
                        className="w-4 h-4 group-open:rotate-180 transition-transform"
                      />
                    </summary>
                    <div className="pt-1.5 flex flex-col gap-1 text-xs text-on-surface-variant leading-relaxed">
                      {msg.grammarTip && <p>{msg.grammarTip}</p>}
                      {msg.pronunciationTip && (
                        <p className="text-primary font-medium">Pronunciation: {msg.pronunciationTip}</p>
                      )}
                    </div>
                  </details>
                )}
              </div>
            );
          })}

          {sending && (
            <div className="self-start rounded-xl bg-surface-container-low border border-outline-variant px-4 py-3 text-xs text-on-surface-variant">
              Mateo is replying...
            </div>
          )}
        </div>

        {error && <StatusBanner tone="error" message={error} />}

        {turnsUsed < maxTurns ? (
          <div className="pt-4 border-t border-outline-variant flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              {DEMO_QUICK_REPLIES.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={sending}
                  onClick={() => sendTurn(chip)}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-primary-container text-on-primary-container text-xs font-medium text-left hover:bg-secondary-container transition-colors disabled:opacity-50"
                >
                  {chip}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendTurn(input);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                aria-label="Reply to Mateo in Spanish or English"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Type your reply in Spanish (or English)..."
                className="flex-1 h-12 rounded-xl border border-outline-variant bg-surface px-4 text-sm text-on-surface placeholder:text-on-surface-variant/85 focus:border-primary focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="h-12 px-6 rounded-xl bg-primary text-on-primary text-sm font-semibold whitespace-nowrap hover:bg-primary-hover transition-colors disabled:opacity-50"
              >
                {sending ? 'Sending...' : 'Send'}
              </button>
            </form>
          </div>
        ) : (
          <div className="pt-4 border-t border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h3 className="font-display text-base font-semibold text-on-surface">
                Great 60-second warm-up with Mateo
              </h3>
              <p className="text-xs sm:text-sm text-on-surface-variant">
                Continue in the live workspace with unlimited voice &amp; text turns, mistake sync, and all CEFR units—100% free.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('tutor')}
              className="min-h-[44px] px-6 rounded-xl bg-primary text-on-primary text-sm font-semibold whitespace-nowrap shrink-0 hover:bg-primary-hover transition-colors"
            >
              Continue Unlimited Chat
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. FAQ PAGE (/faq)                                                         */
/* -------------------------------------------------------------------------- */

const FAQ_ITEMS = [
  {
    category: 'Mateo AI',
    q: 'How does Mateo eliminate speaking freeze?',
    a: 'Mateo responds in natural, level-appropriate Spanish or English first so your conversational rhythm never stops. Any grammar or gender refinement appears in a collapsible tip below the reply and syncs automatically to your 2-minute review sprint.',
  },
  {
    category: 'Mateo AI',
    q: 'Can I speak out loud instead of typing?',
    a: 'Yes. Inside the workspace, tap the microphone button to record speech and transcribe it reliably on the server, supporting regional accents and noisy environments.',
  },
  {
    category: 'CEFR Curriculum',
    q: 'What does Spanish Level 3 cover?',
    a: 'Spanish Level 3 aligns with CEFR B1 across structured units, covering subjunctive relative clauses, airport and customs travel, regional gastronomy, folk storytelling, and health dialogues.',
  },
  {
    category: 'CEFR Curriculum',
    q: 'Can I switch between Spanish and English?',
    a: 'Yes. You can switch your target language between Spanish (coached by Mateo) and English (coached by Clara) at any time inside your Profile preferences.',
  },
  {
    category: 'Offline & Audio',
    q: 'How do Offline Vocabulary Packs and audio speed work?',
    a: 'Adjust audio speed from 0.5x to 1.5x and tune voice pitch inside Lesson View or Profile Preferences, and download any offline vocabulary pack directly for flights and commutes.',
  },
  {
    category: 'Free Access',
    q: 'Is LinguaFlow completely free without creating an account?',
    a: 'Yes. Every curriculum unit, unlimited AI Tutor conversations with Mateo and Clara, voice transcription, streak tracking, and offline vocabulary packs are 100% free with zero signup or payment required.',
  },
];

const FAQ_CATEGORIES = ['All', 'Mateo AI', 'CEFR Curriculum', 'Offline & Audio', 'Free Access'] as const;

export function FaqView({ onNavigate }: PublicPageProps) {
  const [activeCat, setActiveCat] = useState<(typeof FAQ_CATEGORIES)[number]>('All');

  const filtered =
    activeCat === 'All' ? FAQ_ITEMS : FAQ_ITEMS.filter((item) => item.category === activeCat);

  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16 flex flex-col gap-10 lf-view-enter">
      <div className="flex flex-col gap-3 max-w-3xl">
        <p className="text-xs font-medium text-on-surface-variant">
          Help &amp; Methodology
        </p>
        <h1 className="font-display text-[clamp(1.85rem,3.6vw,2.6rem)] leading-[1.15] font-bold tracking-tight text-on-surface text-balance">
          Frequently Asked Questions
        </h1>
        <p className="text-base text-on-surface-variant max-w-[58ch] leading-relaxed">
          Everything you need to know about Mateo’s conversational coaching, CEFR progression, offline audio packs, and open free access.
        </p>
      </div>

      <div className="overflow-x-auto pb-1 no-scrollbar">
        <SegmentedControl
          ariaLabel="FAQ categories"
          value={activeCat}
          onChange={setActiveCat}
          options={FAQ_CATEGORIES.map((c) => ({ value: c, label: c }))}
        />
      </div>

      {/* Hairline-Divided Warm Linen FAQ List */}
      <section className="max-w-4xl rounded-2xl bg-surface-elevated border border-outline-variant shadow-sheet divide-y divide-outline-variant">
        {filtered.map((item) => (
          <details key={item.q} className="p-5 sm:px-6 group">
            <summary className="flex items-center justify-between gap-4 cursor-pointer list-none font-display text-sm sm:text-base font-semibold text-on-surface min-h-[44px]">
              <span>{item.q}</span>
              <Icon
                name="expand_more"
                className="w-5 h-5 text-on-surface-variant group-open:rotate-180 transition-transform shrink-0"
              />
            </summary>
            <p className="pt-2 text-sm text-on-surface-variant leading-relaxed max-w-[65ch]">
              {item.a}
            </p>
          </details>
        ))}
      </section>

      <section className="max-w-4xl rounded-2xl bg-surface-elevated border border-outline-variant shadow-sheet p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-base font-semibold text-on-surface">
            Ready to start practicing right now?
          </h2>
          <p className="text-sm text-on-surface-variant">
            Jump straight into the workspace or test a 3-turn Madrid market chat.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('learn')}
            className="min-h-[44px] px-5 rounded-xl bg-primary text-on-primary text-sm font-semibold whitespace-nowrap hover:bg-primary-hover transition-colors"
          >
            Open Workspace
          </button>
          <button
            type="button"
            onClick={() => onNavigate('demo')}
            className="min-h-[44px] px-5 rounded-xl bg-surface border border-outline-variant text-on-surface text-sm font-semibold whitespace-nowrap hover:bg-surface-container-low transition-colors"
          >
            Try 60s Demo
          </button>
        </div>
      </section>
    </div>
  );
}
