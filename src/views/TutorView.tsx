import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { TutorPortrait } from '../components/Illustrations';
import { ROLEPLAY_MISSIONS } from '../data/curriculum';
import {
  AppPreferences,
  BadgeItem,
  LearningAnalyticsDTO,
  ReviewDeckItem,
  RoleplayMission,
  TutorDueFocusPhrase,
  TutorMessage,
  UserProfile,
} from '../types';
import { ApiError, apiFetch } from '../utils/api';
import {
  isSpeechSynthesisSupported,
  isVoiceCaptureSupported,
  speakPhrase,
  startVoiceCapture,
  stopSpeaking,
  type VoiceCaptureHandle,
} from '../utils/speech';

interface TutorViewProps {
  user: UserProfile;
  preferences: AppPreferences;
  messages: TutorMessage[];
  activeTopic: string;
  dueFocusPhrases: TutorDueFocusPhrase[];
  isOffline: boolean;
  onMessagesReplaced: (msgs: TutorMessage[], updatedUser?: UserProfile) => void;
  onTurnCompleted: (data: {
    userMessage: TutorMessage;
    tutorMessage: TutorMessage;
    user: UserProfile;
    reviewDeck: ReviewDeckItem[];
    dueFocusPhrases?: TutorDueFocusPhrase[];
    analytics?: LearningAnalyticsDTO;
    badges?: BadgeItem[];
  }) => void;
  onOpenStreak: () => void;
  onOpenNotifications: () => void;
}

type HandsFreePhase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

/**
 * Serializes only the most recent `maxMessages` (strictly capped at 10 messages)
 * so Gemini stays within context limits while preserving immediate conversation order.
 */
export function serializeConversationWindow(
  messages: TutorMessage[],
  maxMessages = 10
): Array<{ sender: 'user' | 'tutor'; text: string }> {
  const boundedMax = Math.max(1, Math.min(10, Math.floor(maxMessages)));
  return messages
    .map((m) => ({
      sender: m.sender,
      text: m.text.trim(),
    }))
    .filter((m) => m.text.length > 0)
    .slice(-boundedMax);
}

export function TutorView({
  user,
  preferences,
  messages,
  activeTopic,
  dueFocusPhrases,
  isOffline,
  onMessagesReplaced,
  onTurnCompleted,
}: TutorViewProps) {
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [pendingUserText, setPendingUserText] = useState('');
  const [isReloadingSkeleton, setIsReloadingSkeleton] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [failedText, setFailedText] = useState('');
  const [showTranslations, setShowTranslations] = useState(false);
  const [expandedTips, setExpandedTips] = useState<Record<string, boolean>>({});
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [voiceNotice, setVoiceNotice] = useState('');
  const [hintLoading, setHintLoading] = useState(false);
  const [hintTranslation, setHintTranslation] = useState('');

  // Explicit opt-in Hands-Free Voice Loop state
  const [handsFreeActive, setHandsFreeActive] = useState(false);
  const [handsFreePhase, setHandsFreePhase] = useState<HandsFreePhase>('idle');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const voiceHandleRef = useRef<VoiceCaptureHandle | null>(null);
  const pendingIdempRef = useRef<string>('');
  const handsFreeRef = useRef(false);
  const handsFreeLoopTimerRef = useRef<number | null>(null);
  const cancelSpeakRef = useRef<(() => void) | null>(null);

  const tutorKey = user.targetLanguage === 'English' ? 'clara' : 'mateo';
  const tutorName = tutorKey === 'clara' ? 'Clara' : 'Mateo';
  const missions = ROLEPLAY_MISSIONS[user.targetLanguage];

  const stopHandsFree = useCallback(() => {
    handsFreeRef.current = false;
    setHandsFreeActive(false);
    setHandsFreePhase('idle');
    if (handsFreeLoopTimerRef.current !== null) {
      window.clearTimeout(handsFreeLoopTimerRef.current);
      handsFreeLoopTimerRef.current = null;
    }
    voiceHandleRef.current?.stop();
    voiceHandleRef.current = null;
    cancelSpeakRef.current?.();
    cancelSpeakRef.current = null;
    stopSpeaking();
  }, []);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    bottomRef.current?.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' });
  }, [messages.length, isSending, pendingUserText]);

  useEffect(() => {
    return () => {
      stopHandsFree();
    };
  }, [stopHandsFree]);

  useEffect(() => {
    if (isOffline && handsFreeRef.current) {
      stopHandsFree();
      setVoiceNotice('Hands-free voice paused because you went offline.');
    }
  }, [isOffline, stopHandsFree]);

  const sendMessageText = useCallback(
    async (
      textToSend: string,
      reusePendingKey = false
    ): Promise<{ ok: boolean; tutorMessage?: TutorMessage; error?: string }> => {
      const trimmed = textToSend.trim();
      if (!trimmed || isSending) return { ok: false };

      if (isOffline) {
        const msg = 'You are offline. Reconnect to send live messages to your AI tutor.';
        setErrorMsg(msg);
        return { ok: false, error: msg };
      }

      const serializedHistory = serializeConversationWindow(messages, 10);
      setErrorMsg('');
      setFailedText('');
      setPendingUserText(trimmed);
      if (!reusePendingKey) {
        setInput('');
      }
      setIsSending(true);
      if (!reusePendingKey || !pendingIdempRef.current) {
        pendingIdempRef.current =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? `tutor-${crypto.randomUUID()}`
            : `tutor-${Date.now()}`;
      }

      try {
        const data = await apiFetch<{
          userMessage: TutorMessage;
          tutorMessage: TutorMessage;
          user: UserProfile;
          reviewDeck: ReviewDeckItem[];
          dueFocusPhrases?: TutorDueFocusPhrase[];
          analytics?: LearningAnalyticsDTO;
          badges?: BadgeItem[];
        }>('/api/tutor/message', {
          method: 'POST',
          body: {
            conversationId: 'default',
            userMessage: trimmed,
            idempotencyKey: pendingIdempRef.current,
            history: serializedHistory,
          },
        });

        pendingIdempRef.current = '';
        setPendingUserText('');
        setHintTranslation('');
        onTurnCompleted(data);
        return { ok: true, tutorMessage: data.tutorMessage };
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : `Unable to reach ${tutorName}. Please try again.`;
        const isRetryable = err instanceof ApiError ? err.retryable !== false : true;
        setPendingUserText('');
        setErrorMsg(msg);
        setFailedText(isRetryable ? trimmed : '');
        return { ok: false, error: msg };
      } finally {
        setIsSending(false);
      }
    },
    [isSending, isOffline, messages, onTurnCompleted, tutorName]
  );

  const runHandsFreeTurn = useCallback(() => {
    if (!handsFreeRef.current) return;
    if (isOffline) {
      stopHandsFree();
      setVoiceNotice('Hands-free mode requires an internet connection.');
      return;
    }
    if (!isVoiceCaptureSupported()) {
      stopHandsFree();
      setVoiceNotice('Voice capture is unavailable in this browser. Type your reply or tap Hint.');
      return;
    }

    setVoiceNotice('');
    setHandsFreePhase('listening');

    voiceHandleRef.current = startVoiceCapture({
      targetLanguage: user.targetLanguage,
      accent: preferences.accent,
      onStatus: (st) => {
        setVoiceStatus(st);
        if (handsFreeRef.current) {
          setHandsFreePhase(st === 'recording' ? 'listening' : 'transcribing');
        }
      },
      onResult: (transcript) => {
        const clean = transcript.trim();
        if (!clean || !handsFreeRef.current) {
          if (handsFreeRef.current) {
            stopHandsFree();
            setVoiceNotice('No speech detected. Tap Hands-Free Voice when ready to continue.');
          }
          return;
        }

        void (async () => {
          if (!handsFreeRef.current) return;
          setHandsFreePhase('thinking');
          const res = await sendMessageText(clean, false);
          if (!handsFreeRef.current) return;

          if (!res.ok || !res.tutorMessage) {
            stopHandsFree();
            setVoiceNotice(res.error || `Stopped hands-free loop: unable to reach ${tutorName}.`);
            return;
          }

          if (!isSpeechSynthesisSupported()) {
            handsFreeLoopTimerRef.current = window.setTimeout(() => {
              if (handsFreeRef.current) runHandsFreeTurn();
            }, 600);
            return;
          }

          setHandsFreePhase('speaking');
          cancelSpeakRef.current = speakPhrase(res.tutorMessage.text, {
            rate: preferences.playbackSpeed,
            pitch: preferences.voicePitch,
            accent: preferences.accent,
            onEnd: () => {
              if (!handsFreeRef.current) return;
              handsFreeLoopTimerRef.current = window.setTimeout(() => {
                if (handsFreeRef.current) runHandsFreeTurn();
              }, 350);
            },
            onError: () => {
              if (!handsFreeRef.current) return;
              handsFreeLoopTimerRef.current = window.setTimeout(() => {
                if (handsFreeRef.current) runHandsFreeTurn();
              }, 350);
            },
          });
        })();
      },
      onError: (msg) => {
        if (handsFreeRef.current) {
          stopHandsFree();
        }
        setVoiceNotice(msg);
      },
      onEnd: () => {
        setVoiceStatus('idle');
      },
    });
  }, [
    isOffline,
    preferences.accent,
    preferences.playbackSpeed,
    preferences.voicePitch,
    sendMessageText,
    stopHandsFree,
    tutorName,
    user.targetLanguage,
  ]);

  const handleToggleHandsFree = () => {
    if (handsFreeActive) {
      stopHandsFree();
      return;
    }
    if (isOffline) {
      setVoiceNotice('Connect to the internet to start Hands-Free Voice mode.');
      return;
    }
    if (!isVoiceCaptureSupported()) {
      setVoiceNotice('Voice capture is unavailable in this browser. Type your reply or tap Hint.');
      return;
    }
    if (voiceStatus === 'recording') {
      voiceHandleRef.current?.stop();
    }
    handsFreeRef.current = true;
    setHandsFreeActive(true);
    setErrorMsg('');
    runHandsFreeTurn();
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendMessageText(input, false);
  };

  const handleRetry = async () => {
    if (!failedText) return;
    await sendMessageText(failedText, true);
  };

  const handleMissionSwitch = async (mission: RoleplayMission) => {
    stopHandsFree();
    setErrorMsg('');
    setFailedText('');
    setHintTranslation('');
    setIsReloadingSkeleton(true);
    try {
      const data = await apiFetch<{ user: UserProfile; messages: TutorMessage[] }>(
        '/api/tutor/mission',
        {
          method: 'POST',
          body: { missionId: mission.id },
        }
      );
      onMessagesReplaced(data.messages, data.user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to switch roleplay mission.');
    } finally {
      setIsReloadingSkeleton(false);
    }
  };

  const handleClearChat = async () => {
    stopHandsFree();
    try {
      const data = await apiFetch<{ messages: TutorMessage[] }>('/api/tutor/messages', {
        method: 'DELETE',
      });
      onMessagesReplaced(data.messages);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to clear messages.');
    }
  };

  const handleResetChat = async () => {
    const firstMission = missions.find((m) => m.scenario === activeTopic) || missions[0];
    await handleMissionSwitch(firstMission);
  };

  const handleSlowAudio = () => {
    const latestTutorMsg = [...messages].reverse().find((m) => m.sender === 'tutor');
    const textToSpeak =
      latestTutorMsg?.text ||
      (user.targetLanguage === 'English'
        ? 'Hello! Ready whenever you want to begin speaking practice.'
        : '¡Hola! Estoy listo cuando quieras practicar español.');
    speakPhrase(textToSpeak, {
      rate: 0.75,
      pitch: preferences.voicePitch,
      accent: preferences.accent,
    });
  };

  const handleHint = async () => {
    if (hintLoading || isOffline) return;
    setHintLoading(true);
    setVoiceNotice('');
    try {
      const data = await apiFetch<{ hintPhrase: string; hintTranslation: string }>(
        '/api/tutor/hint',
        {
          method: 'POST',
          body: { conversationId: 'default' },
        }
      );
      if (data.hintPhrase) {
        setInput(data.hintPhrase);
        setHintTranslation(data.hintTranslation || '');
      }
    } catch (err) {
      setVoiceNotice(
        err instanceof Error ? err.message : 'Hint unavailable right now. Try typing a short greeting.'
      );
    } finally {
      setHintLoading(false);
    }
  };

  const handleToggleVoice = () => {
    setVoiceNotice('');
    if (handsFreeActive) {
      stopHandsFree();
      return;
    }
    if (voiceStatus === 'recording') {
      voiceHandleRef.current?.stop();
      return;
    }
    if (voiceStatus === 'transcribing') return;

    if (isOffline) {
      setVoiceNotice('Voice transcription requires an active internet connection.');
      return;
    }

    if (!isVoiceCaptureSupported()) {
      setVoiceNotice('Voice recording is unavailable in this browser. Type your reply or tap Hint.');
      return;
    }

    voiceHandleRef.current = startVoiceCapture({
      targetLanguage: user.targetLanguage,
      accent: preferences.accent,
      onStatus: (st) => setVoiceStatus(st),
      onResult: (transcript) => {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      },
      onError: (msg) => {
        setVoiceNotice(msg);
      },
      onEnd: () => {
        setVoiceStatus('idle');
      },
    });
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden lf-view-enter">
      {/* Studio Sub-Header */}
      <div className="shrink-0 bg-surface-elevated px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between border-b border-outline-variant gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <TutorPortrait tutor={tutorKey} size="sm" />
          <div className="flex flex-col min-w-0">
            <h1 className="font-display text-base font-bold text-on-surface truncate leading-tight">
              Conversation with {tutorName}
            </h1>
            <span className="font-mono text-[11px] text-primary font-semibold truncate leading-tight">
              {user.level} &middot; {handsFreeActive ? 'Hands-Free Voice Active' : activeTopic}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleClearChat}
            aria-label="Clear chat"
            title="Clear chat"
            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-surface border border-outline-variant text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:border-primary/40 transition-colors"
          >
            <Icon name="delete_sweep" className="w-4 h-4" />
            <span className="hidden sm:inline">Clear</span>
          </button>
          <button
            type="button"
            onClick={handleResetChat}
            aria-label="Reset conversation"
            title="Reset conversation"
            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-surface border border-outline-variant text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:border-primary/40 transition-colors"
          >
            <Icon name="refresh" className="w-4 h-4" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      {/* Roleplay Mission Selector */}
      <div className="shrink-0 px-4 sm:px-6 lg:px-8 py-2 border-b border-outline-variant bg-surface-container-low flex items-center gap-2 overflow-x-auto no-scrollbar">
        {missions.map((mission) => {
          const active = activeTopic === mission.scenario;
          return (
            <button
              key={mission.id}
              type="button"
              onClick={() => handleMissionSwitch(mission)}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors inline-flex items-center gap-1.5 ${
                active
                  ? 'bg-primary-container border-primary/40 text-on-primary-container'
                  : 'bg-surface-elevated/70 border-outline-variant text-on-surface-variant hover:bg-surface-elevated hover:text-on-surface'
              }`}
            >
              <span>{mission.title}</span>
              <span className="font-mono text-[11px] opacity-75 font-normal">
                {mission.levelTag}
              </span>
            </button>
          );
        })}
      </div>

      {/* Subtle Due/Lapsed Vocabulary Reinforcement Strip */}
      {dueFocusPhrases.length > 0 && (
        <div className="shrink-0 px-4 sm:px-6 lg:px-8 py-1.5 border-b border-outline-variant bg-surface flex items-center gap-2 overflow-x-auto no-scrollbar">
          <span className="font-mono text-[11px] font-semibold text-on-surface-variant shrink-0 whitespace-nowrap">
            Deck cues:
          </span>
          {dueFocusPhrases.map((item) => (
            <button
              key={item.phrase}
              type="button"
              onClick={() =>
                setInput((prev) => (prev ? `${prev} ${item.phrase}` : item.phrase))
              }
              title={item.translation ? `${item.translation} — tap to insert` : 'Tap to insert'}
              className={`px-2.5 py-0.5 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors ${
                item.isLapsed
                  ? 'border-error/35 bg-error-container text-on-error-container hover:opacity-90'
                  : 'border-outline-variant bg-surface-elevated text-on-surface hover:border-primary/50'
              }`}
            >
              {item.phrase}
              {item.isLapsed ? ' · lapsed' : ''}
            </button>
          ))}
        </div>
      )}

      {/* Centered Reading-Width Chat Thread */}
      {isReloadingSkeleton ? (
        <main
          className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6"
          aria-busy="true"
          aria-label="Loading conversation"
        >
          <div className="max-w-3xl mx-auto flex items-end gap-3 animate-pulse">
            <div className="w-8 h-8 rounded-xl bg-surface-container-highest shrink-0" />
            <div className="flex-1 max-w-md rounded-2xl rounded-bl-sm bg-surface-elevated border border-outline-variant p-4 flex flex-col gap-2">
              <div className="h-3.5 w-48 rounded-full bg-surface-container-highest" />
              <div className="h-3.5 w-36 rounded-full bg-surface-container-highest" />
            </div>
          </div>
        </main>
      ) : messages.length === 0 && !isSending && !pendingUserText && !errorMsg ? (
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col items-center justify-center text-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-primary-container text-on-primary-container flex items-center justify-center">
            <Icon name="forum" className="w-7 h-7" />
          </div>
          <div className="flex flex-col gap-1 max-w-sm">
            <h2 className="font-display text-lg font-semibold text-on-surface">
              Start a Roleplay Mission with {tutorName}
            </h2>
            <p className="text-sm text-on-surface-variant text-pretty">
              Pick a scenario below or toggle Hands-Free Voice to practice naturally in {user.targetLanguage}.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 max-w-lg">
            {missions.map((mission) => (
              <button
                key={mission.id}
                type="button"
                onClick={() => handleMissionSwitch(mission)}
                className="min-h-[40px] px-4 rounded-xl bg-surface-elevated border border-outline-variant text-xs font-semibold text-on-surface hover:border-primary/50 transition-colors shadow-sheet"
              >
                {mission.title}
              </button>
            ))}
          </div>
        </main>
      ) : (
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="max-w-3xl mx-auto flex flex-col gap-4">
            {messages.map((msg) =>
              msg.sender === 'tutor' ? (
                <div
                  key={msg.id}
                  className="flex items-end gap-2.5 max-w-[92%] sm:max-w-[82%] lf-view-enter"
                >
                  <TutorPortrait tutor={tutorKey} size="xs" />
                  <div className="rounded-2xl rounded-bl-sm bg-surface-elevated border border-outline-variant p-4 shadow-sheet text-on-surface flex flex-col gap-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm sm:text-[15px] text-pretty leading-relaxed">
                        {msg.text}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          speakPhrase(msg.text, {
                            rate: preferences.playbackSpeed,
                            pitch: preferences.voicePitch,
                            accent: preferences.accent,
                          })
                        }
                        aria-label={`Listen to ${tutorName}`}
                        className="w-9 h-9 rounded-xl text-on-surface-variant hover:text-primary hover:bg-surface-container-low inline-flex items-center justify-center shrink-0 transition-colors"
                      >
                        <Icon name="volume_up" className="w-4 h-4" />
                      </button>
                    </div>

                    {showTranslations && msg.translation && (
                      <p className="text-xs text-on-surface-variant border-t border-outline-variant pt-2 leading-relaxed">
                        {msg.translation}
                      </p>
                    )}

                    {msg.groundingSources && msg.groundingSources.length > 0 && (
                      <div className="pt-2 border-t border-outline-variant flex flex-col gap-1.5">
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
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container-low border border-outline-variant text-[11px] font-medium text-primary hover:border-primary/50 transition-colors max-w-[220px] truncate"
                            >
                              <span className="truncate">{src.title}</span>
                              <Icon name="open_in_new" className="w-3 h-3 shrink-0" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                    {(msg.grammarTip || msg.pronunciationTip) && (() => {
                      const isTipOpen =
                        msg.id in expandedTips
                          ? Boolean(expandedTips[msg.id])
                          : Boolean(msg.correctedPhrase);
                      return (
                      <div className="pt-2 border-t border-outline-variant">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTips((prev) => ({
                              ...prev,
                              [msg.id]: !isTipOpen,
                            }))
                          }
                          aria-expanded={isTipOpen}
                          className="w-full min-h-[36px] flex items-center justify-between gap-2 text-left text-primary hover:opacity-80 transition-opacity"
                        >
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                            <Icon name="spellcheck" className="w-4 h-4" />
                            <span>Grammar &amp; Pronunciation Tip</span>
                          </span>
                          <Icon
                            name="expand_more"
                            className={`w-4 h-4 transition-transform ${
                              isTipOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        {isTipOpen && (
                          <div className="pt-2 flex flex-col gap-1.5 text-xs text-on-surface-variant leading-relaxed">
                            {msg.grammarTip && (
                              <p className="text-on-surface">
                                <span className="font-semibold text-primary">Grammar: </span>
                                {msg.grammarTip}
                              </p>
                            )}
                            {msg.pronunciationTip && (
                              <p>
                                <span className="font-semibold text-primary-soft">Pronunciation: </span>
                                {msg.pronunciationTip}
                              </p>
                            )}
                            {msg.correctedPhrase && (
                              <p className="text-xs text-primary font-semibold inline-flex items-center gap-1">
                                <Icon name="sync" className="w-3.5 h-3.5" />
                                <span>
                                  Synced &ldquo;{msg.correctedPhrase}&rdquo; to Review Deck
                                </span>
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                      );
                    })()}
                  </div>
                </div>
              ) : (
                <div
                  key={msg.id}
                  className="flex items-end justify-end gap-2 self-end max-w-[85%] sm:max-w-[72%] lf-view-enter"
                >
                  <div className="rounded-2xl rounded-br-sm bg-primary text-on-primary px-4 py-3">
                    <p className="text-sm sm:text-[15px] text-pretty leading-relaxed">{msg.text}</p>
                  </div>
                </div>
              )
            )}

            {pendingUserText && (
              <div className="flex items-end justify-end gap-2 self-end max-w-[85%] sm:max-w-[72%] lf-view-enter">
                <div className="rounded-2xl rounded-br-sm bg-primary/90 text-on-primary px-4 py-3">
                  <p className="text-sm sm:text-[15px] text-pretty leading-relaxed">{pendingUserText}</p>
                </div>
              </div>
            )}

            {isSending && (
              <div
                role="status"
                aria-label={`${tutorName} is replying`}
                className="flex items-end gap-2.5 max-w-[82%] lf-view-enter"
              >
                <TutorPortrait tutor={tutorKey} size="xs" />
                <div className="rounded-2xl rounded-bl-sm bg-surface-elevated border border-outline-variant px-4 py-3 shadow-sheet flex items-center gap-2 text-xs font-medium text-on-surface-variant">
                  <Icon name="hourglass_top" className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span>{tutorName} is replying…</span>
                </div>
              </div>
            )}

            {errorMsg && (
              <div role="alert" className="rounded-xl bg-error-container border border-error/30 p-3 flex items-center justify-between gap-3">
                <span className="text-xs text-on-error-container">{errorMsg}</span>
                {failedText && (
                  <button
                    type="button"
                    onClick={handleRetry}
                    className="min-h-[34px] px-3.5 rounded-lg bg-error text-on-error text-xs font-semibold shrink-0"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </main>
      )}

      {/* Docked Studio Composer */}
      <div className="shrink-0 bg-surface-elevated border-t border-outline-variant px-4 sm:px-6 lg:px-8 py-3">
        <div className="max-w-3xl mx-auto w-full flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleHandsFree}
                aria-pressed={handsFreeActive}
                disabled={isOffline && !handsFreeActive}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors disabled:opacity-50 whitespace-nowrap ${
                  handsFreeActive
                    ? 'bg-error text-on-error'
                    : 'bg-primary-container text-on-primary-container hover:bg-secondary-container'
                }`}
              >
                <Icon
                  name={handsFreeActive ? 'stop_circle' : 'graphic_eq'}
                  className="w-4 h-4"
                />
                <span>{handsFreeActive ? 'Stop Hands-Free' : 'Hands-Free Voice'}</span>
              </button>

              <button
                type="button"
                onClick={handleSlowAudio}
                className="min-h-[36px] px-3 rounded-xl bg-surface-container-low border border-outline-variant text-xs font-semibold text-on-surface hover:border-primary/40 inline-flex items-center gap-1.5 shrink-0 transition-colors whitespace-nowrap"
              >
                <Icon name="slow_motion_video" className="w-4 h-4 text-primary" />
                <span>Slow</span>
              </button>
              <button
                type="button"
                onClick={handleHint}
                disabled={hintLoading || isOffline}
                className="min-h-[36px] px-3 rounded-xl bg-surface-container-low border border-outline-variant text-xs font-semibold text-on-surface hover:border-primary/40 inline-flex items-center gap-1.5 shrink-0 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Icon name="lightbulb" className="w-4 h-4 text-primary" />
                <span>{hintLoading ? 'Thinking...' : 'Hint'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowTranslations((v) => !v)}
                aria-pressed={showTranslations}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors whitespace-nowrap border ${
                  showTranslations
                    ? 'bg-secondary-container border-primary/35 text-on-secondary-container'
                    : 'bg-surface-container-low border-outline-variant text-on-surface hover:border-primary/40'
                }`}
              >
                <Icon name="translate" className="w-4 h-4" />
                <span>Translate</span>
              </button>
            </div>

            {preferences.noiseReduction && (
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-on-surface-variant shrink-0">
                <Icon name="noise_aware" className="w-3.5 h-3.5 text-primary" />
                <span>Noise Filter</span>
              </span>
            )}
          </div>

          {handsFreeActive && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl bg-primary-container border border-primary/25 text-on-primary-container px-3.5 py-2 flex items-center justify-between gap-2 text-xs font-semibold"
            >
              <span className="inline-flex items-center gap-2">
                <Icon
                  name={
                    handsFreePhase === 'listening'
                      ? 'mic'
                      : handsFreePhase === 'speaking'
                      ? 'volume_up'
                      : 'hourglass_top'
                  }
                  className="w-4 h-4"
                />
                <span>
                  {handsFreePhase === 'listening'
                    ? 'Hands-Free: Listening for your reply (stops automatically after pause)...'
                    : handsFreePhase === 'transcribing'
                    ? 'Hands-Free: Transcribing speech...'
                    : handsFreePhase === 'thinking'
                    ? `Hands-Free: ${tutorName} is replying...`
                    : `Hands-Free: ${tutorName} is speaking...`}
                </span>
              </span>
              <button
                type="button"
                onClick={stopHandsFree}
                className="px-2.5 py-1 rounded-lg bg-surface-elevated text-on-surface text-xs font-semibold shrink-0"
              >
                Stop
              </button>
            </div>
          )}

          {!handsFreeActive && (voiceStatus !== 'idle' || hintTranslation || voiceNotice) && (
            <p className="text-xs text-primary px-1">
              {voiceStatus === 'recording'
                ? 'Listening... Tap the microphone button again when you finish speaking.'
                : voiceStatus === 'transcribing'
                ? 'Transcribing your voice clip...'
                : voiceNotice || `Hint meaning: ${hintTranslation}`}
            </p>
          )}

          <form className="flex items-center gap-2" onSubmit={handleSend}>
            <button
              type="button"
              onClick={handleToggleVoice}
              disabled={voiceStatus === 'transcribing' || handsFreeActive}
              aria-label={voiceStatus === 'recording' ? 'Stop voice recording' : 'Start voice recording'}
              className={`w-11 h-11 rounded-xl border inline-flex items-center justify-center shrink-0 transition-colors disabled:opacity-50 ${
                voiceStatus === 'recording'
                  ? 'bg-error border-error text-on-error ring-4 ring-error/20 lf-pulse-active'
                  : voiceStatus === 'transcribing'
                  ? 'bg-secondary-container border-primary/30 text-on-secondary-container'
                  : 'bg-surface-container-low border-outline-variant text-primary hover:bg-primary-container'
              }`}
            >
              <Icon
                name={
                  voiceStatus === 'recording'
                    ? 'stop'
                    : voiceStatus === 'transcribing'
                    ? 'hourglass_top'
                    : 'mic'
                }
                className="w-5 h-5"
              />
            </button>

            <input
              type="text"
              aria-label={
                user.targetLanguage === 'English'
                  ? 'Speak or type your reply in English'
                  : 'Speak or type your reply in Spanish'
              }
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                user.targetLanguage === 'English'
                  ? 'Speak or type your reply in English...'
                  : 'Habla o escribe tu mensaje en español...'
              }
              className="flex-1 h-11 rounded-xl border border-outline-variant bg-surface-container-low px-4 text-sm text-on-surface placeholder:text-on-surface-variant/85 focus:bg-surface-elevated focus:border-primary focus:outline-none transition-colors"
            />

            <button
              type="submit"
              disabled={isSending || !input.trim()}
              aria-label="Send message"
              className="w-11 h-11 rounded-xl bg-primary text-on-primary inline-flex items-center justify-center shrink-0 hover:bg-primary-hover disabled:opacity-45 transition-colors"
            >
              <Icon name="send" className="w-5 h-5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
