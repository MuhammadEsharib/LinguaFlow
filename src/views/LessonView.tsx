import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { ScaleProgressBar, SegmentedControl, Switch } from '../components/ui';
import { OFFLINE_VOCAB_PACKS } from '../data/curriculum';
import {
  AppPreferences,
  HighlightedPhrase,
  LessonItem,
  ReviewDeckItem,
  UserProfile,
} from '../types';
import {
  isSpeechSynthesisSupported,
  speakPhrase,
  stopSpeaking,
} from '../utils/speech';

export interface ExerciseStepFeedback {
  stepId: string;
  isCorrect: boolean;
  correctedText: string;
  feedback: string;
  queuedOffline?: boolean;
}

interface LessonViewProps {
  lesson: LessonItem;
  user: UserProfile;
  preferences: AppPreferences;
  reviewDeck: ReviewDeckItem[];
  isOnline: boolean;
  isCachedOffline: boolean;
  onBack: () => void;
  onToggleSave: (lessonId: string) => void;
  onToggleBookmark: (lessonId: string) => void;
  onCompleteLesson: (lessonId: string) => Promise<void> | void;
  onDownloadOfflinePack?: (packId: string) => Promise<void>;
  onChangePlaybackSpeed: (speed: number) => void;
  onToggleSavedPhrase: (phrase: HighlightedPhrase) => void;
  onDiscoverUnitVocab?: (unitId: string) => void;
  onPracticeVocab?: (params: {
    phrase: string;
    translation?: string;
    note?: string;
    unitId?: string;
    idempotencyKey?: string;
  }) => void;
  onSubmitExerciseStep: (params: {
    unitId: string;
    stepId: string;
    answer: string;
    progressAfter: number;
    idempotencyKey?: string;
  }) => Promise<ExerciseStepFeedback>;
  onOpenStreak: () => void;
  onOpenNotifications: () => void;
  onGoTutor: (topic: string) => void;
}

function formatTime(seconds: number): string {
  const clamped = Math.max(0, Math.round(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const QUICK_SPEEDS = [0.75, 1.0, 1.25, 1.5];
const REPEAT_PAUSE_MS = 2600;

export function LessonView({
  lesson,
  user,
  preferences,
  reviewDeck,
  isOnline,
  isCachedOffline,
  onBack,
  onToggleSave,
  onToggleBookmark,
  onCompleteLesson,
  onDownloadOfflinePack,
  onChangePlaybackSpeed,
  onToggleSavedPhrase,
  onDiscoverUnitVocab,
  onPracticeVocab,
  onSubmitExerciseStep,
  onGoTutor,
}: LessonViewProps) {
  const [subTab, setSubTab] = useState<'overview' | 'notes'>('overview');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(() =>
    Math.round((lesson.progress / 100) * lesson.durationSeconds)
  );
  const [shareNotice, setShareNotice] = useState(false);
  const [packSaving, setPackSaving] = useState(false);
  const [completingUnit, setCompletingUnit] = useState(false);

  // Listen & Repeat state
  const [listenAndRepeat, setListenAndRepeat] = useState(false);
  const [repeatPhase, setRepeatPhase] = useState<'idle' | 'speaking' | 'repeating'>('idle');
  const [repeatIdx, setRepeatIdx] = useState(0);
  const [speechNotice, setSpeechNotice] = useState('');

  const listenRepeatActiveRef = useRef(false);
  const repeatTimerRef = useRef<number | null>(null);
  const cancelSpeakRef = useRef<(() => void) | null>(null);
  const discoveredUnitsRef = useRef<Set<string>>(new Set());
  const stepIdempRef = useRef<string>('');

  // Multi-step Guided Exercise state
  const exercises = useMemo(() => lesson.exercises || [], [lesson.exercises]);
  const [stepIdx, setStepIdx] = useState(0);
  const [stepAnswer, setStepAnswer] = useState('');
  const [stepLoading, setStepLoading] = useState(false);
  const [stepError, setStepError] = useState('');
  const [stepResults, setStepResults] = useState<Record<string, ExerciseStepFeedback>>({});

  const activeExercise = exercises[stepIdx] || exercises[0];
  const currentStepResult = activeExercise ? stepResults[activeExercise.id] : undefined;
  const completedStepsCount = exercises.filter((ex) => Boolean(stepResults[ex.id])).length;

  const matchingPack = useMemo(
    () => OFFLINE_VOCAB_PACKS.find((p) => p.lessonId === lesson.id),
    [lesson.id]
  );

  const tutorName = lesson.language === 'English' ? 'Clara' : 'Mateo';
  const lessonPhrases =
    lesson.audioTranscript.length > 0 ? lesson.audioTranscript : [lesson.title];

  const clearRepeatTimersAndSpeech = useCallback(() => {
    if (repeatTimerRef.current !== null) {
      window.clearTimeout(repeatTimerRef.current);
      repeatTimerRef.current = null;
    }
    cancelSpeakRef.current?.();
    cancelSpeakRef.current = null;
    stopSpeaking();
  }, []);

  const speakPhraseAt = useCallback(
    (index: number) => {
      if (!listenRepeatActiveRef.current) return;
      const safeIndex =
        ((index % lessonPhrases.length) + lessonPhrases.length) % lessonPhrases.length;
      const phrase = lessonPhrases[safeIndex];
      if (!phrase) return;

      if (repeatTimerRef.current !== null) {
        window.clearTimeout(repeatTimerRef.current);
        repeatTimerRef.current = null;
      }

      setRepeatIdx(safeIndex);
      setRepeatPhase('speaking');
      setCurrentSec(Math.round((safeIndex / lessonPhrases.length) * lesson.durationSeconds));

      cancelSpeakRef.current = speakPhrase(phrase, {
        rate: preferences.playbackSpeed,
        pitch: preferences.voicePitch,
        accent: preferences.accent,
        onEnd: () => {
          if (!listenRepeatActiveRef.current) return;
          setRepeatPhase('repeating');
          repeatTimerRef.current = window.setTimeout(() => {
            if (!listenRepeatActiveRef.current) return;
            speakPhraseAt(safeIndex + 1);
          }, REPEAT_PAUSE_MS);
        },
        onError: () => {
          if (!listenRepeatActiveRef.current) return;
          setSpeechNotice('Browser audio output is unavailable here. Showing phrase highlights instead.');
          setRepeatPhase('repeating');
          repeatTimerRef.current = window.setTimeout(() => {
            if (!listenRepeatActiveRef.current) return;
            speakPhraseAt(safeIndex + 1);
          }, REPEAT_PAUSE_MS);
        },
      });
    },
    [lesson.durationSeconds, lessonPhrases, preferences.accent, preferences.playbackSpeed, preferences.voicePitch]
  );

  const initialProgressRef = useRef(lesson.progress);
  const initialDurationRef = useRef(lesson.durationSeconds);
  initialProgressRef.current = lesson.progress;
  initialDurationRef.current = lesson.durationSeconds;

  useEffect(() => {
    listenRepeatActiveRef.current = false;
    clearRepeatTimersAndSpeech();
    setListenAndRepeat(false);
    setRepeatPhase('idle');
    setRepeatIdx(0);
    setSpeechNotice('');
    setCurrentSec(Math.round((initialProgressRef.current / 100) * initialDurationRef.current));
    setIsPlaying(false);
    setStepIdx(0);
    setStepAnswer('');
    setStepError('');
    setStepResults({});
    stepIdempRef.current = '';

    if (!discoveredUnitsRef.current.has(lesson.id)) {
      discoveredUnitsRef.current.add(lesson.id);
      onDiscoverUnitVocab?.(lesson.id);
    }

    return () => {
      listenRepeatActiveRef.current = false;
      clearRepeatTimersAndSpeech();
    };
  }, [lesson.id, clearRepeatTimersAndSpeech, onDiscoverUnitVocab]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setCurrentSec((prev) => {
        if (prev + 1 >= lesson.durationSeconds) {
          setIsPlaying(false);
          stopSpeaking();
          return lesson.durationSeconds;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPlaying, lesson.durationSeconds]);

  const activeTranscriptIdx = Math.min(
    lessonPhrases.length - 1,
    Math.floor((currentSec / Math.max(1, lesson.durationSeconds)) * lessonPhrases.length)
  );

  const handleToggleListenAndRepeat = () => {
    setSpeechNotice('');
    if (listenAndRepeat) {
      listenRepeatActiveRef.current = false;
      setListenAndRepeat(false);
      setRepeatPhase('idle');
      clearRepeatTimersAndSpeech();
      return;
    }

    if (!isSpeechSynthesisSupported()) {
      setSpeechNotice('Your browser does not support SpeechSynthesis playback.');
      return;
    }

    setIsPlaying(false);
    clearRepeatTimersAndSpeech();
    listenRepeatActiveRef.current = true;
    setListenAndRepeat(true);
    speakPhraseAt(activeTranscriptIdx);
  };

  const handleReplayCurrentPhrase = () => {
    if (!listenAndRepeat) return;
    clearRepeatTimersAndSpeech();
    speakPhraseAt(repeatIdx);
  };

  const handleNextRepeatPhrase = () => {
    if (!listenAndRepeat) return;
    clearRepeatTimersAndSpeech();
    speakPhraseAt(repeatIdx + 1);
  };

  const togglePlay = () => {
    if (listenAndRepeat) {
      listenRepeatActiveRef.current = false;
      setListenAndRepeat(false);
      setRepeatPhase('idle');
      clearRepeatTimersAndSpeech();
    }

    if (isPlaying) {
      setIsPlaying(false);
      stopSpeaking();
    } else {
      setIsPlaying(true);
      const linesToSpeak = lessonPhrases.slice(activeTranscriptIdx).join(' ');
      speakPhrase(linesToSpeak, {
        rate: preferences.playbackSpeed,
        pitch: preferences.voicePitch,
        accent: preferences.accent,
        onEnd: () => setIsPlaying(false),
      });
    }
  };

  const handleSeekDelta = (delta: number) => {
    setCurrentSec((prev) => Math.max(0, Math.min(lesson.durationSeconds, prev + delta)));
  };

  const handleShare = async () => {
    const shareText = `${lesson.title} (${lesson.cefrLevel} · Unit ${lesson.unitNumber}) on LinguaFlow`;
    try {
      await navigator.clipboard?.writeText(shareText);
    } catch {
      // Ignore clipboard restriction
    }
    setShareNotice(true);
    window.setTimeout(() => setShareNotice(false), 2200);
  };

  const handleSaveOfflineClick = async () => {
    if (!matchingPack || !onDownloadOfflinePack || packSaving) return;
    setPackSaving(true);
    try {
      await onDownloadOfflinePack(matchingPack.id);
    } finally {
      setPackSaving(false);
    }
  };

  const handleCompleteUnitClick = async () => {
    if (completingUnit) return;
    setCompletingUnit(true);
    try {
      await onCompleteLesson(lesson.id);
    } finally {
      setCompletingUnit(false);
    }
  };

  const submitCurrentStep = async (answerOverride?: string) => {
    if (!activeExercise || stepLoading) return;
    const answerToSubmit = (answerOverride ?? stepAnswer).trim();
    if (!answerToSubmit) return;

    setStepLoading(true);
    setStepError('');

    if (!stepIdempRef.current) {
      stepIdempRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `step-${lesson.id}-${activeExercise.id}-${crypto.randomUUID()}`
          : `step-${lesson.id}-${activeExercise.id}-${Date.now()}`;
    }

    const totalSteps = Math.max(1, exercises.length);
    const nextCompletedEstimate = Object.keys(stepResults).includes(activeExercise.id)
      ? completedStepsCount
      : completedStepsCount + 1;
    const progressAfter = Math.min(
      95,
      Math.max(20, Math.round((nextCompletedEstimate / totalSteps) * 90))
    );

    try {
      const result = await onSubmitExerciseStep({
        unitId: lesson.id,
        stepId: activeExercise.id,
        answer: answerToSubmit,
        progressAfter,
        idempotencyKey: stepIdempRef.current,
      });
      stepIdempRef.current = '';
      setStepResults((prev) => ({ ...prev, [activeExercise.id]: result }));
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'Unable to grade this step right now.');
    } finally {
      setStepLoading(false);
    }
  };

  const selectStep = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(exercises.length - 1, nextIdx));
    setStepIdx(clamped);
    setStepAnswer('');
    setStepError('');
    stepIdempRef.current = '';
  };

  const progressPct = Math.min(
    100,
    Math.round((currentSec / Math.max(1, lesson.durationSeconds)) * 100)
  );
  const remainingSec = Math.max(0, lesson.durationSeconds - currentSec);
  const highlightedLineIdx = listenAndRepeat ? repeatIdx : activeTranscriptIdx;

  return (
    <div className="flex flex-col flex-1 px-4 sm:px-6 lg:px-8 pt-5 pb-24 lg:pb-14 gap-7 lf-view-enter">
      {/* Contextual Action Bar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-surface-elevated border border-outline-variant text-xs font-semibold text-on-surface hover:border-primary/45 transition-colors"
        >
          <Icon name="arrow_back" className="w-4 h-4" />
          <span>All Units</span>
        </button>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onToggleSave(lesson.id)}
            aria-label="Save lesson"
            aria-pressed={lesson.saved}
            className={`w-10 h-10 rounded-xl border inline-flex items-center justify-center transition-colors ${
              lesson.saved
                ? 'bg-primary-container border-primary/30 text-on-primary-container'
                : 'bg-surface-elevated border-outline-variant text-on-surface-variant hover:text-primary'
            }`}
          >
            <Icon name="favorite" filled={lesson.saved} className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onToggleBookmark(lesson.id)}
            aria-label="Bookmark lesson"
            aria-pressed={lesson.bookmarked}
            className={`w-10 h-10 rounded-xl border inline-flex items-center justify-center transition-colors ${
              lesson.bookmarked
                ? 'bg-primary-container border-primary/30 text-on-primary-container'
                : 'bg-surface-elevated border-outline-variant text-on-surface-variant hover:text-primary'
            }`}
          >
            <Icon name="bookmark" filled={lesson.bookmarked} className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleShare}
            aria-label="Share lesson"
            className="w-10 h-10 rounded-xl bg-surface-elevated border border-outline-variant text-on-surface-variant hover:text-primary inline-flex items-center justify-center transition-colors"
          >
            <Icon name="share" className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              speakPhrase(lessonPhrases[0] || lesson.title, {
                rate: preferences.playbackSpeed,
                pitch: preferences.voicePitch,
                accent: preferences.accent,
              })
            }
            aria-label="Hear opening phrase"
            className="min-h-[40px] px-3.5 rounded-xl bg-primary-container text-on-primary-container inline-flex items-center gap-1.5 text-xs font-semibold hover:bg-secondary-container transition-colors whitespace-nowrap"
          >
            <Icon name="volume_up" className="w-4 h-4" />
            <span>Preview</span>
          </button>
          {matchingPack && onDownloadOfflinePack && (
            <button
              type="button"
              disabled={packSaving || (!isOnline && !isCachedOffline)}
              onClick={handleSaveOfflineClick}
              className={`min-h-[40px] px-3.5 rounded-xl border inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-45 ${
                isCachedOffline
                  ? 'bg-secondary-container border-primary/25 text-on-secondary-container'
                  : 'bg-surface-elevated border-outline-variant text-on-surface hover:border-primary/45'
              }`}
            >
              <Icon
                name={isCachedOffline ? 'cloud_done' : 'download_for_offline'}
                className="w-4 h-4"
              />
              <span>
                {packSaving ? 'Saving...' : isCachedOffline ? 'Saved Offline' : 'Save Offline'}
              </span>
            </button>
          )}
          {shareNotice && (
            <span className="text-xs font-semibold text-primary">Link copied</span>
          )}
        </div>
      </div>

      {/* Editorial Lesson Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-outline-variant">
        <div className="flex flex-col gap-2 max-w-2xl">
          <p className="text-xs font-medium text-on-surface-variant tabular-nums">
            {lesson.language} &middot; CEFR {lesson.cefrLevel} &middot; Unit {lesson.unitNumber} &middot;{' '}
            {lesson.category}
          </p>
          <h1 className="font-display text-2xl sm:text-[34px] leading-[1.12] font-bold text-on-surface">
            {lesson.title}
          </h1>
          <p className="text-sm sm:text-base text-on-surface-variant leading-relaxed">
            {lesson.subtitle}
          </p>
        </div>

        <div className="grid grid-cols-3 divide-x divide-outline-variant py-1 w-full lg:w-72 shrink-0">
          <div className="flex flex-col items-center px-2">
            <span className="font-display text-xl font-bold text-on-surface tabular-nums">
              {exercises.length}
            </span>
            <span className="text-[11px] text-on-surface-variant">Drills</span>
          </div>
          <div className="flex flex-col items-center px-2">
            <span className="font-display text-xl font-bold text-on-surface tabular-nums">
              {lesson.newWordsCount}
            </span>
            <span className="text-[11px] text-on-surface-variant">Words</span>
          </div>
          <div className="flex flex-col items-center px-2">
            <span className="font-display text-xl font-bold text-on-surface tabular-nums">
              {lesson.durationMinutes}m
            </span>
            <span className="text-[11px] text-on-surface-variant">Duration</span>
          </div>
        </div>
      </div>

      {/* Two-Column Desktop Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* Left Sticky Panel: Audio Studio + Listen & Repeat + Synced Dialogue */}
        <div className="lg:col-span-5 lg:sticky lg:top-[72px]">
          <section className="rounded-2xl bg-surface-elevated border border-outline-variant p-5 sm:p-6 shadow-sheet flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-surface-container-low border border-outline-variant text-primary flex items-center justify-center shrink-0">
                  <Icon name={lesson.iconName} className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-semibold text-on-surface truncate">
                    {lesson.audioTitle}
                  </h2>
                  <p className="font-mono text-xs text-on-surface-variant truncate tabular-nums">
                    {preferences.accent} &middot; {preferences.playbackSpeed.toFixed(2).replace(/0$/, '')}x
                  </p>
                </div>
              </div>
              <span className="font-mono text-[11px] font-semibold text-primary tabular-nums shrink-0">
                U{String(lesson.unitNumber).padStart(2, '0')}
              </span>
            </div>

            {/* Listen & Repeat Switch */}
            <div className="py-3.5 border-y border-outline-variant flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                      listenAndRepeat
                        ? 'bg-primary text-on-primary'
                        : 'bg-primary-container text-on-primary-container'
                    }`}
                  >
                    <Icon name="record_voice_over" className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-semibold text-on-surface">
                      Listen &amp; Repeat
                    </p>
                    <p className="text-xs text-on-surface-variant truncate">
                      {listenAndRepeat
                        ? repeatPhase === 'repeating'
                          ? 'Your turn — repeat aloud'
                          : `Phrase ${repeatIdx + 1} of ${lessonPhrases.length}`
                        : 'Read phrases with repeat pauses'}
                    </p>
                  </div>
                </div>

                <Switch
                  checked={listenAndRepeat}
                  onChange={handleToggleListenAndRepeat}
                  ariaLabel="Toggle Listen and Repeat"
                />
              </div>

              {listenAndRepeat && (
                <div className="pt-2 flex flex-col gap-2.5 lf-view-enter">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
                      <Icon
                        name={repeatPhase === 'speaking' ? 'volume_up' : 'mic'}
                        className="w-4 h-4"
                      />
                      <span>
                        {repeatPhase === 'speaking'
                          ? 'Listen carefully...'
                          : 'Repeat aloud (advancing next)'}
                      </span>
                    </span>
                    <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                      {repeatIdx + 1}/{lessonPhrases.length}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-on-surface leading-snug bg-surface-container-low border border-outline-variant rounded-xl px-3.5 py-2.5">
                    &ldquo;{lessonPhrases[repeatIdx]}&rdquo;
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleReplayCurrentPhrase}
                      className="min-h-[38px] px-3.5 rounded-xl bg-primary-container text-on-primary-container text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap hover:bg-secondary-container transition-colors"
                    >
                      <Icon name="replay" className="w-4 h-4" />
                      <span>Replay</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleNextRepeatPhrase}
                      className="min-h-[38px] px-3.5 rounded-xl border border-outline-variant bg-surface-elevated text-on-surface text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-surface-container-low transition-colors whitespace-nowrap"
                    >
                      <span>Next Phrase</span>
                      <Icon name="skip_next" className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {speechNotice && (
                <p role="status" className="text-xs text-warning">
                  {speechNotice}
                </p>
              )}
            </div>

            {/* Scrubber & Transport */}
            <div className="flex flex-col gap-1">
              <div className="h-5 flex items-center">
                <input
                  type="range"
                  min={0}
                  max={lesson.durationSeconds}
                  value={currentSec}
                  aria-label="Audio progress"
                  onChange={(e) => setCurrentSec(Number(e.target.value))}
                  className="w-full lf-slider cursor-pointer"
                />
              </div>
              <div className="flex items-center justify-between font-mono text-[11px] font-medium text-on-surface-variant tabular-nums">
                <span>{formatTime(currentSec)}</span>
                <span>-{formatTime(remainingSec)}</span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1">
                {QUICK_SPEEDS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => onChangePlaybackSpeed(spd)}
                    className={`min-h-[36px] px-2.5 rounded-lg font-mono text-xs font-semibold tabular-nums whitespace-nowrap transition-colors ${
                      Math.abs(preferences.playbackSpeed - spd) < 0.06
                        ? 'bg-primary-container text-on-primary-container'
                        : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleSeekDelta(-10)}
                  aria-label="Rewind 10 seconds"
                  className="w-10 h-10 rounded-xl text-on-surface-variant hover:bg-surface-container-low inline-flex items-center justify-center transition-colors"
                >
                  <Icon name="replay_10" className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
                  className="w-11 h-11 rounded-xl bg-primary text-on-primary inline-flex items-center justify-center hover:bg-primary-hover transition-colors"
                >
                  <Icon name={isPlaying ? 'pause' : 'play_arrow'} filled className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleSeekDelta(10)}
                  aria-label="Forward 10 seconds"
                  className="w-10 h-10 rounded-xl text-on-surface-variant hover:bg-surface-container-low inline-flex items-center justify-center transition-colors"
                >
                  <Icon name="forward_10" className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Synced Dialogue Transcript */}
            <div className="pt-3 border-t border-outline-variant flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono font-semibold text-primary tabular-nums">
                  Synced Dialogue ({progressPct}%)
                </span>
                <span className="text-[11px] text-on-surface-variant">Tap any line to hear</span>
              </div>
              <div className="flex flex-col gap-1 max-h-56 overflow-y-auto pr-1">
                {lessonPhrases.map((line, i) => {
                  const isActive = i === highlightedLineIdx;
                  return (
                    <button
                      key={line}
                      type="button"
                      onClick={() => {
                        setCurrentSec(
                          Math.round((i / lessonPhrases.length) * lesson.durationSeconds)
                        );
                        if (listenAndRepeat) {
                          clearRepeatTimersAndSpeech();
                          speakPhraseAt(i);
                        } else {
                          speakPhrase(line, {
                            rate: preferences.playbackSpeed,
                            pitch: preferences.voicePitch,
                            accent: preferences.accent,
                          });
                        }
                      }}
                      className={`text-left text-xs sm:text-sm leading-relaxed px-3 py-2.5 rounded-xl border transition-colors flex items-start justify-between gap-2 min-h-[42px] ${
                        isActive
                          ? 'bg-primary-container border-primary/30 text-on-primary-container font-medium'
                          : 'bg-transparent border-transparent text-on-surface-variant hover:bg-surface-container-low'
                      }`}
                    >
                      <span>{line}</span>
                      <Icon
                        name="volume_up"
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          isActive ? 'text-primary' : 'text-on-surface-variant/60'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        {/* Right Panel: Segmented Practice & Vocabulary | Reading & Notes */}
        <div className="lg:col-span-7 flex flex-col gap-6 min-w-0">
          <div className="self-start">
            <SegmentedControl
              ariaLabel="Lesson view sections"
              value={subTab}
              onChange={setSubTab}
              options={[
                { value: 'overview', label: 'Practice & Vocabulary' },
                { value: 'notes', label: 'Reading & Notes' },
              ]}
            />
          </div>

          {subTab === 'overview' ? (
            <div key="tab-overview" className="flex flex-col gap-7 lf-view-enter">
              {/* Multi-Step Guided Exercise Studio */}
              {activeExercise && (
                <section
                  aria-label="Guided Lesson Exercises"
                  className="rounded-2xl bg-surface-elevated border border-outline-variant p-5 sm:p-6 shadow-sheet flex flex-col gap-5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-outline-variant">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-mono text-xs font-semibold text-primary tabular-nums">
                        Step {stepIdx + 1}/{exercises.length} &middot;{' '}
                        {activeExercise.type === 'fill_blank'
                          ? 'Fill in the Blank'
                          : activeExercise.type === 'listening'
                          ? 'Listening Comprehension'
                          : `AI Writing with ${tutorName}`}
                      </span>
                      <h2 className="font-display text-base sm:text-lg font-semibold text-on-surface">
                        {activeExercise.instruction}
                      </h2>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {exercises.map((ex, idx) => {
                        const res = stepResults[ex.id];
                        const active = idx === stepIdx;
                        return (
                          <button
                            key={ex.id}
                            type="button"
                            onClick={() => selectStep(idx)}
                            aria-label={`Step ${idx + 1}${res ? (res.isCorrect ? ' (Correct)' : ' (Reviewed)') : ''}`}
                            className={`w-10 h-10 sm:w-9 sm:h-9 rounded-xl font-mono text-xs font-semibold tabular-nums inline-flex items-center justify-center border transition-colors ${
                              active
                                ? 'bg-primary text-on-primary border-primary'
                                : res?.isCorrect
                                ? 'bg-primary-container text-on-primary-container border-primary/25'
                                : res
                                ? 'bg-warning-container text-on-warning-container border-warning/25'
                                : 'bg-surface-container-low border-outline-variant text-on-surface-variant hover:text-on-surface'
                            }`}
                          >
                            {res?.isCorrect ? <Icon name="check" className="w-4 h-4" /> : idx + 1}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Step Body */}
                  {activeExercise.type === 'fill_blank' && (
                    <div className="flex flex-col gap-4">
                      <p className="text-sm text-on-surface-variant">{activeExercise.prompt}</p>
                      <div className="rounded-xl bg-surface-container-low border border-outline-variant p-4 text-sm sm:text-base leading-relaxed text-on-surface">
                        <span>{activeExercise.sentenceBefore} </span>
                        <span className="inline-block min-w-[84px] px-2.5 py-0.5 mx-0.5 rounded-lg bg-surface-elevated text-primary font-semibold text-center border border-primary/40 shadow-sheet">
                          {stepAnswer || '______'}
                        </span>
                        <span> {activeExercise.sentenceAfter}</span>
                      </div>

                      {activeExercise.wordBank && activeExercise.wordBank.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {activeExercise.wordBank.map((word) => (
                            <button
                              key={word}
                              type="button"
                              onClick={() => setStepAnswer(word)}
                              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition-colors border ${
                                stepAnswer.toLowerCase() === word.toLowerCase()
                                  ? 'bg-primary-container border-primary text-on-primary-container'
                                  : 'bg-surface-elevated border-outline-variant text-on-surface hover:border-primary/45'
                              }`}
                            >
                              {word}
                            </button>
                          ))}
                        </div>
                      )}

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void submitCurrentStep();
                        }}
                        className="flex flex-col sm:flex-row gap-2.5"
                      >
                        <input
                          type="text"
                          value={stepAnswer}
                          onChange={(e) => setStepAnswer(e.target.value)}
                          placeholder="Type or select the missing word..."
                          aria-label="Fill in the blank answer"
                          className="flex-1 h-11 rounded-xl border border-outline-variant bg-surface-container-low px-4 text-sm text-on-surface focus:bg-surface-elevated focus:border-primary focus:outline-none transition-colors"
                        />
                        <button
                          type="submit"
                          disabled={stepLoading || !stepAnswer.trim()}
                          className="min-h-[44px] px-5 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary-hover disabled:opacity-50 transition-colors whitespace-nowrap"
                        >
                          {stepLoading ? 'Checking...' : 'Check Answer'}
                        </button>
                      </form>
                    </div>
                  )}

                  {activeExercise.type === 'listening' && (
                    <div className="flex flex-col gap-4">
                      <div className="rounded-xl bg-surface-container-low border border-outline-variant p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <p className="text-sm font-medium text-on-surface">
                          {activeExercise.prompt}
                        </p>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              speakPhrase(activeExercise.audioText || lessonPhrases[0], {
                                rate: preferences.playbackSpeed,
                                pitch: preferences.voicePitch,
                                accent: preferences.accent,
                              })
                            }
                            className="min-h-[38px] px-3.5 rounded-xl bg-primary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-primary-hover transition-colors"
                          >
                            <Icon name="volume_up" className="w-4 h-4" />
                            <span>Play Audio</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              speakPhrase(activeExercise.audioText || lessonPhrases[0], {
                                rate: 0.72,
                                pitch: preferences.voicePitch,
                                accent: preferences.accent,
                              })
                            }
                            className="min-h-[38px] px-3 rounded-xl bg-surface-elevated border border-outline-variant font-mono text-xs font-semibold text-on-surface-variant hover:text-on-surface"
                          >
                            0.7x
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2">
                        {(activeExercise.options || []).map((opt, idx) => {
                          const selected = stepAnswer === String(idx);
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setStepAnswer(String(idx))}
                              className={`w-full min-h-[46px] px-4 py-2.5 rounded-xl border text-left text-sm transition-colors flex items-center gap-3 ${
                                selected
                                  ? 'bg-primary-container border-primary text-on-primary-container font-semibold'
                                  : 'bg-surface-elevated border-outline-variant text-on-surface hover:bg-surface-container-low'
                              }`}
                            >
                              <span className="font-mono text-xs opacity-75 shrink-0">
                                {String.fromCharCode(65 + idx)}.
                              </span>
                              <span>{opt}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div>
                        <button
                          type="button"
                          disabled={stepLoading || stepAnswer === ''}
                          onClick={() => void submitCurrentStep()}
                          className="min-h-[44px] px-5 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary-hover disabled:opacity-50 transition-colors"
                        >
                          {stepLoading ? 'Checking...' : 'Verify Listening'}
                        </button>
                      </div>
                    </div>
                  )}

                  {activeExercise.type === 'production' && (
                    <div className="flex flex-col gap-3.5">
                      <p className="text-sm text-on-surface leading-relaxed">
                        {activeExercise.prompt}
                      </p>
                      {activeExercise.targetPhrase && (
                        <p className="text-xs text-primary font-medium">
                          Target phrase:{' '}
                          <strong className="font-semibold">{activeExercise.targetPhrase}</strong>
                        </p>
                      )}

                      {!isOnline && (
                        <div className="rounded-xl bg-warning-container border border-warning/25 text-on-warning-container px-3.5 py-2.5 text-xs font-medium">
                          AI feedback for open-ended writing requires an internet connection. Fill-in-the-Blank and Listening steps remain available offline.
                        </div>
                      )}

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void submitCurrentStep();
                        }}
                        className="flex flex-col gap-3"
                      >
                        <textarea
                          rows={3}
                          aria-label="Your written exercise response"
                          value={stepAnswer}
                          onChange={(e) => setStepAnswer(e.target.value)}
                          placeholder={
                            activeExercise.sampleAnswer
                              ? `Example structure: ${activeExercise.sampleAnswer}`
                              : `Write your response in ${lesson.language}...`
                          }
                          className="w-full rounded-xl border border-outline-variant bg-surface-container-low p-3.5 text-sm text-on-surface placeholder:text-on-surface-variant/85 focus:bg-surface-elevated focus:border-primary focus:outline-none transition-colors"
                        />
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <button
                            type="submit"
                            disabled={stepLoading || !stepAnswer.trim() || !isOnline}
                            className="min-h-[44px] px-5 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary-hover disabled:opacity-50 transition-colors whitespace-nowrap"
                          >
                            {stepLoading ? `Evaluating with ${tutorName}...` : `Check with ${tutorName}`}
                          </button>
                          <button
                            type="button"
                            onClick={() => onGoTutor(lesson.title)}
                            className="min-h-[44px] px-4 rounded-xl bg-surface-container-low border border-outline-variant text-on-surface text-xs font-semibold hover:bg-surface-container transition-colors whitespace-nowrap"
                          >
                            Discuss in Tutor Chat
                          </button>
                        </div>
                      </form>
                    </div>
                  )}

                  {stepError && (
                    <div role="alert" className="rounded-xl bg-error-container border border-error/25 p-3 flex items-center justify-between gap-2">
                      <span className="text-xs text-on-error-container">{stepError}</span>
                      <button
                        type="button"
                        onClick={() => void submitCurrentStep()}
                        className="min-h-[32px] px-2 text-xs font-semibold text-on-error-container underline shrink-0"
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {currentStepResult && (
                    <div className="pt-4 border-t border-outline-variant flex flex-col gap-2 lf-view-enter">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <Icon
                            name={currentStepResult.isCorrect ? 'check_circle' : 'spellcheck'}
                            className={`w-5 h-5 ${
                              currentStepResult.isCorrect ? 'text-primary' : 'text-warning'
                            }`}
                          />
                          <span className="text-sm font-semibold text-on-surface">
                            {currentStepResult.isCorrect ? 'Well done!' : 'Review this answer'}
                          </span>
                        </div>
                        {currentStepResult.queuedOffline && (
                          <span className="text-[11px] font-semibold text-warning">
                            Saved offline &middot; queued to sync
                          </span>
                        )}
                      </div>
                      {currentStepResult.correctedText && (
                        <p className="text-sm font-semibold text-primary">
                          {currentStepResult.correctedText}
                        </p>
                      )}
                      <p className="text-xs text-on-surface-variant leading-relaxed">
                        {currentStepResult.feedback}
                      </p>
                      {stepIdx < exercises.length - 1 && (
                        <button
                          type="button"
                          onClick={() => selectStep(stepIdx + 1)}
                          className="self-start mt-1 min-h-[38px] px-4 rounded-xl bg-primary-container text-on-primary-container text-xs font-semibold inline-flex items-center gap-1 hover:bg-secondary-container transition-colors"
                        >
                          <span>
                            Next Step ({stepIdx + 2}/{exercises.length})
                          </span>
                          <Icon name="arrow_forward" className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* Unit Vocabulary Grid */}
              <section className="flex flex-col gap-3" aria-label="Unit Vocabulary">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-semibold text-on-surface">
                    Unit Vocabulary
                  </h3>
                  <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                    {lesson.vocabulary.length} key terms
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {lesson.vocabulary.map((v) => (
                    <div
                      key={v.spanish}
                      className="rounded-xl bg-surface-elevated border border-outline-variant p-4 flex items-start justify-between gap-3 shadow-sheet"
                    >
                      <div className="flex flex-col gap-1 min-w-0">
                        <span className="text-sm font-semibold text-on-surface">{v.spanish}</span>
                        <span className="text-xs text-primary font-semibold">{v.english}</span>
                        <span className="text-xs text-on-surface-variant leading-relaxed">
                          {v.example}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Pronounce ${v.spanish}`}
                        onClick={() => {
                          speakPhrase(v.spanish, {
                            rate: preferences.playbackSpeed,
                            pitch: preferences.voicePitch,
                            accent: preferences.accent,
                          });
                          onPracticeVocab?.({
                            phrase: v.spanish,
                            translation: v.english,
                            note: v.example,
                            unitId: lesson.id,
                          });
                        }}
                        className="w-10 h-10 rounded-xl bg-surface-container-low text-primary hover:bg-primary-container flex items-center justify-center shrink-0 transition-colors"
                      >
                        <Icon name="volume_up" className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>

              {/* Unit Details */}
              <div className="rounded-2xl bg-surface-elevated border border-outline-variant divide-y divide-outline-variant shadow-sheet overflow-hidden">
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <span className="text-xs text-on-surface-variant">CEFR Track</span>
                  <span className="font-mono text-xs font-semibold text-on-surface tabular-nums">
                    {lesson.language} {lesson.cefrLevel} &middot; Unit {lesson.unitNumber} of{' '}
                    {user.totalUnits}
                  </span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <span className="text-xs text-on-surface-variant">AI Coach</span>
                  <span className="text-xs font-semibold text-on-surface">{tutorName}</span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <span className="text-xs text-on-surface-variant">Offline Bundle</span>
                  <span className="text-xs font-semibold text-primary">
                    {isCachedOffline ? 'Saved in IndexedDB' : 'Online · Open Access'}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <article
              key="tab-notes"
              className="rounded-2xl bg-surface-elevated border border-outline-variant p-6 sm:p-8 shadow-sheet flex flex-col gap-8 max-w-[65ch] lf-view-enter"
            >
              <div className="flex flex-col gap-3">
                <h2 className="font-display text-2xl font-bold text-on-surface">
                  {lesson.title}
                </h2>
                <p className="text-base leading-[1.7] text-on-surface-variant text-pretty">
                  {lesson.articleIntro}
                </p>
              </div>

              <div className="flex flex-col gap-3">
                <h3 className="font-display text-xl font-semibold text-on-surface">
                  {lesson.articleSectionTitle}
                </h3>
                <p className="text-base leading-[1.7] text-on-surface-variant text-pretty">
                  {lesson.articleSectionBody}
                </p>
              </div>

              <div className="pt-6 border-t border-outline-variant flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="font-display text-sm font-semibold text-primary">
                    Highlighted Phrases for Review
                  </h4>
                  <span className="text-xs text-on-surface-variant">
                    Save directly to SM-2 deck
                  </span>
                </div>
                <div className="divide-y divide-outline-variant">
                  {lesson.highlightedPhrases.map((hp) => {
                    const isSaved = reviewDeck.some((d) => d.phrase === hp.phrase);
                    return (
                      <div
                        key={hp.id}
                        className={`py-3.5 px-2.5 rounded-xl flex items-start justify-between gap-3 transition-colors ${
                          isSaved ? 'bg-primary-container/50' : ''
                        }`}
                      >
                        <div className="flex flex-col gap-1 min-w-0">
                          <span className="text-sm font-semibold text-on-surface">{hp.phrase}</span>
                          <span className="text-xs text-primary font-semibold">{hp.translation}</span>
                          <span className="text-xs text-on-surface-variant leading-relaxed">
                            {hp.contextNote}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            aria-label={`Listen to ${hp.phrase}`}
                            onClick={() => {
                              speakPhrase(hp.phrase, {
                                rate: preferences.playbackSpeed,
                                pitch: preferences.voicePitch,
                                accent: preferences.accent,
                              });
                              onPracticeVocab?.({
                                phrase: hp.phrase,
                                translation: hp.translation,
                                note: hp.contextNote,
                                unitId: lesson.id,
                              });
                            }}
                            className="w-10 h-10 rounded-xl bg-surface-container-low text-primary hover:bg-primary-container inline-flex items-center justify-center transition-colors"
                          >
                            <Icon name="volume_up" className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleSavedPhrase(hp)}
                            className="min-h-[40px] px-3 rounded-xl bg-surface-container-low text-xs font-semibold text-primary hover:bg-primary-container inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                          >
                            <Icon name={isSaved ? 'bookmark_added' : 'bookmark_add'} className="w-4 h-4" />
                            <span>{isSaved ? 'Saved' : 'Save'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-6 border-t border-outline-variant flex flex-col gap-3">
                <h4 className="font-display text-sm font-semibold text-primary">Key Takeaways</h4>
                <ul className="flex flex-col gap-2.5">
                  {lesson.keyTakeaways.map((point) => (
                    <li key={point} className="flex items-start gap-2.5">
                      <Icon name="check_circle" className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                      <span className="text-sm leading-relaxed text-on-surface text-pretty">
                        {point}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          )}

          {/* Lesson Completion Strip */}
          <div className="rounded-2xl bg-surface-elevated border border-outline-variant p-4 sm:px-5 shadow-sheet flex items-center justify-between gap-4 flex-wrap">
            <div className="flex-1 min-w-[200px] flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-on-surface-variant tabular-nums">
                <span>
                  Unit Progress &middot; {completedStepsCount}/{exercises.length} drills checked
                </span>
                <span className="font-mono font-semibold text-primary">{lesson.progress}%</span>
              </div>
              <ScaleProgressBar pct={lesson.progress} heightClassName="h-1.5" />
            </div>

            <button
              type="button"
              disabled={completingUnit}
              onClick={() => void handleCompleteUnitClick()}
              className="min-h-[44px] px-6 rounded-xl bg-primary text-on-primary text-sm font-semibold inline-flex items-center gap-2 hover:bg-primary-hover disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Icon name={lesson.progress === 100 ? 'verified' : 'check'} className="w-4 h-4" />
              <span>
                {completingUnit
                  ? 'Saving...'
                  : lesson.progress === 100
                  ? 'Lesson Completed'
                  : 'Complete Lesson'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
