import { AccentOption, TargetLanguage } from '../types';
import { apiFetch } from './api';

let cachedVoices: SpeechSynthesisVoice[] = [];

function loadVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const voices = window.speechSynthesis.getVoices();
  if (voices.length > 0) {
    cachedVoices = voices;
  }
  return cachedVoices;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  loadVoices();
  window.speechSynthesis.addEventListener?.('voiceschanged', () => {
    loadVoices();
  });
}

export function getLocaleForAccent(accent?: AccentOption): string {
  switch (accent) {
    case 'Castilian Spanish':
      return 'es-ES';
    case 'North American English':
      return 'en-US';
    case 'British English':
      return 'en-GB';
    case 'Latin American Spanish':
    default:
      return 'es-MX';
  }
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function speakPhrase(
  text: string,
  options: {
    rate?: number;
    pitch?: number;
    accent?: AccentOption;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: () => void;
  } = {}
): () => void {
  if (!isSpeechSynthesisSupported() || !text.trim()) {
    options.onError?.();
    if (!options.onError) options.onEnd?.();
    return () => {};
  }

  let fallbackTimer: number | null = null;
  let settled = false;

  const finish = (cb?: () => void) => {
    if (settled) return;
    settled = true;
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    cb?.();
  };

  try {
    window.speechSynthesis.cancel();
    window.speechSynthesis.resume?.();

    const utterance = new SpeechSynthesisUtterance(text);
    const langCode = getLocaleForAccent(options.accent);
    const baseLang = langCode.split('-')[0];
    const rate = Math.min(2, Math.max(0.5, options.rate ?? 1.0));
    utterance.lang = langCode;
    utterance.rate = rate;
    utterance.pitch = Math.min(1.5, Math.max(0.7, options.pitch ?? 1.0));

    const voices = loadVoices();
    const preferredVoice =
      voices.find((v) => v.lang.toLowerCase() === langCode.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(langCode.toLowerCase())) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(baseLang));

    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }

    utterance.onstart = () => options.onStart?.();
    utterance.onend = () => finish(options.onEnd);
    utterance.onerror = () => finish(options.onError || options.onEnd);

    // Safety guard in case a browser speech engine drops the onend event
    const wordCount = text.trim().split(/\s+/).length;
    const estimatedMs = Math.max(4000, Math.round(((wordCount * 650) / rate) + 2500));
    fallbackTimer = window.setTimeout(() => finish(options.onEnd), estimatedMs);

    window.speechSynthesis.speak(utterance);

    return () => {
      settled = true;
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      window.speechSynthesis.cancel();
    };
  } catch {
    finish(options.onError || options.onEnd);
    return () => {};
  }
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export interface VoiceCaptureHandle {
  stop: () => void;
}

export function isVoiceCaptureSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const hasMediaRecorder =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';
  const win = window as unknown as Record<string, unknown>;
  const hasSpeechRec = Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
  return hasMediaRecorder || hasSpeechRec;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to process recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

export function startVoiceCapture(options: {
  targetLanguage: TargetLanguage;
  accent?: AccentOption;
  onStatus?: (status: 'recording' | 'transcribing') => void;
  onResult: (transcript: string) => void;
  onError: (msg: string) => void;
  onEnd: () => void;
}): VoiceCaptureHandle {
  let stopped = false;
  let activeRecorder: MediaRecorder | null = null;
  let activeStream: MediaStream | null = null;
  let autoStopTimer: number | null = null;
  let speechRecognitionInstance: { stop: () => void } | null = null;

  const cleanup = () => {
    if (autoStopTimer !== null) {
      window.clearTimeout(autoStopTimer);
      autoStopTimer = null;
    }
    if (activeStream) {
      activeStream.getTracks().forEach((track) => track.stop());
      activeStream = null;
    }
  };

  const runWebSpeechFallback = () => {
    const win = window as unknown as Record<
      string,
      new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      }
    >;
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      options.onError('Voice recording is unavailable in this browser. Type your reply or tap Hint.');
      options.onEnd();
      return;
    }

    const recognition = new SpeechRec();
    speechRecognitionInstance = recognition;
    recognition.lang = getLocaleForAccent(options.accent);
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        options.onResult(transcript);
      }
    };

    recognition.onerror = (event) => {
      const code = event.error || '';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        options.onError('Microphone permission denied. Enable mic access or type below.');
      } else if (code === 'no-speech') {
        options.onError('No speech detected. Speak clearly or type your reply below.');
      } else {
        options.onError('Microphone capture unavailable in this preview. Type your reply or tap Hint.');
      }
    };

    recognition.onend = () => {
      options.onEnd();
    };

    try {
      options.onStatus?.('recording');
      recognition.start();
    } catch {
      options.onError('Unable to start voice recognition. Type your reply below.');
      options.onEnd();
    }
  };

  const startMediaRecorder = async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      runWebSpeechFallback();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      activeStream = stream;

      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      activeRecorder = recorder;

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        const mimeType = (recorder.mimeType || chosenMime || 'audio/webm').split(';')[0];
        cleanup();
        if (chunks.length === 0) {
          options.onError('No audio was captured. Tap the mic and speak clearly, or type below.');
          options.onEnd();
          return;
        }
        try {
          options.onStatus?.('transcribing');
          const blob = new Blob(chunks, { type: mimeType });
          const audioBase64 = await blobToBase64(blob);
          const data = await apiFetch<{ transcript: string }>('/api/tutor/transcribe', {
            method: 'POST',
            body: {
              audioBase64,
              mimeType,
              targetLanguage: options.targetLanguage,
            },
          });
          if (data.transcript) {
            options.onResult(data.transcript);
          } else {
            options.onError('Could not detect speech in recording. Please try again or type below.');
          }
        } catch (err) {
          options.onError(
            err instanceof Error
              ? err.message
              : 'Voice transcription failed. Type your reply or tap Hint.'
          );
        } finally {
          options.onEnd();
        }
      };

      options.onStatus?.('recording');
      recorder.start();
      // Auto-stop after 12s to prevent oversized audio uploads
      autoStopTimer = window.setTimeout(() => {
        if (recorder.state === 'recording') {
          recorder.stop();
        }
      }, 12000);
    } catch (err) {
      cleanup();
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        options.onError('Microphone permission denied. Allow mic access in browser settings or type below.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        options.onError('No microphone detected on this device. Type your reply or tap Hint.');
      } else {
        // Fallback to Web Speech if MediaRecorder stream setup fails
        runWebSpeechFallback();
        return;
      }
      options.onEnd();
    }
  };

  void startMediaRecorder();

  return {
    stop: () => {
      stopped = true;
      if (activeRecorder && activeRecorder.state === 'recording') {
        activeRecorder.stop();
      } else if (speechRecognitionInstance) {
        speechRecognitionInstance.stop();
      } else {
        cleanup();
        options.onEnd();
      }
    },
  };
}

export function startPronunciationCapture(options: {
  accent?: AccentOption;
  onStatus?: (status: 'recording' | 'evaluating') => void;
  onAudioCaptured: (payload: { audioBase64: string; mimeType: string }) => Promise<void> | void;
  onTranscriptCaptured: (transcript: string) => Promise<void> | void;
  onError: (msg: string) => void;
  onEnd: () => void;
}): VoiceCaptureHandle {
  let stopped = false;
  let activeRecorder: MediaRecorder | null = null;
  let activeStream: MediaStream | null = null;
  let autoStopTimer: number | null = null;
  let speechRecognitionInstance: { stop: () => void } | null = null;

  const cleanup = () => {
    if (autoStopTimer !== null) {
      window.clearTimeout(autoStopTimer);
      autoStopTimer = null;
    }
    if (activeStream) {
      activeStream.getTracks().forEach((track) => track.stop());
      activeStream = null;
    }
  };

  const runWebSpeechFallback = () => {
    const win = window as unknown as Record<
      string,
      new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      }
    >;
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      options.onError(
        'Microphone audio recording is unavailable in this browser. Use the keyboard fallback below to test phrase matching.'
      );
      options.onEnd();
      return;
    }

    const recognition = new SpeechRec();
    speechRecognitionInstance = recognition;
    recognition.lang = getLocaleForAccent(options.accent);
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = async (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        options.onStatus?.('evaluating');
        await options.onTranscriptCaptured(transcript);
      } else {
        options.onError('No speech detected. Speak clearly near your microphone and try again.');
      }
    };

    recognition.onerror = (event) => {
      const code = event.error || '';
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        options.onError('Microphone permission denied. Allow mic access or use the text fallback below.');
      } else if (code === 'no-speech') {
        options.onError('No speech detected. Try playing the phrase slowly and speaking again.');
      } else {
        options.onError('Voice capture unavailable here. You can still test matching with the text fallback below.');
      }
    };

    recognition.onend = () => {
      options.onEnd();
    };

    try {
      options.onStatus?.('recording');
      recognition.start();
    } catch {
      options.onError('Unable to start voice recognition. Use the text fallback below.');
      options.onEnd();
    }
  };

  const startMediaRecorder = async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      runWebSpeechFallback();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      activeStream = stream;

      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      activeRecorder = recorder;

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        const mimeType = (recorder.mimeType || chosenMime || 'audio/webm').split(';')[0];
        cleanup();
        if (chunks.length === 0) {
          options.onError('No audio was captured. Tap Record Voice and speak the phrase clearly.');
          options.onEnd();
          return;
        }
        try {
          options.onStatus?.('evaluating');
          const blob = new Blob(chunks, { type: mimeType });
          const audioBase64 = await blobToBase64(blob);
          await options.onAudioCaptured({ audioBase64, mimeType });
        } catch (err) {
          options.onError(
            err instanceof Error
              ? err.message
              : 'Unable to evaluate pronunciation recording.'
          );
        } finally {
          options.onEnd();
        }
      };

      options.onStatus?.('recording');
      recorder.start();
      autoStopTimer = window.setTimeout(() => {
        if (recorder.state === 'recording') {
          recorder.stop();
        }
      }, 10000);
    } catch (err) {
      cleanup();
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        options.onError('Microphone permission denied. Enable mic access in browser settings or use the text fallback.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        options.onError('No microphone detected on this device. Use the text fallback below to test matching.');
      } else {
        runWebSpeechFallback();
        return;
      }
      options.onEnd();
    }
  };

  void startMediaRecorder();

  return {
    stop: () => {
      stopped = true;
      if (activeRecorder && activeRecorder.state === 'recording') {
        activeRecorder.stop();
      } else if (speechRecognitionInstance) {
        speechRecognitionInstance.stop();
      } else {
        cleanup();
        options.onEnd();
      }
    },
  };
}

