import type {
  AccentOption,
  CEFRLevel,
  GroundingSource,
  TargetLanguage,
  TutorDueFocusPhrase,
} from '../src/types.ts';

export const MAX_CONTEXT_MESSAGES = 10; // Strictly cap serialized history to last 10 messages
export const MAX_CONTEXT_TURNS = 5; // 5 conversational exchanges ≈ 10 messages

export interface TutorChatTurn {
  sender: 'user' | 'tutor';
  text: string;
}

export interface GeminiContentTurn {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

export type TutorUserIntent =
  | 'greeting'
  | 'grammar_question'
  | 'roleplay_init'
  | 'translation'
  | 'question'
  | 'practice_roleplay'
  | 'general_chat';

export interface MessagePreprocessResult {
  intent: TutorUserIntent;
  learnerLanguageHint: 'english' | 'target' | 'mixed';
  isStandaloneOpener: boolean;
  needsSearchGrounding: boolean;
  dynamicSystemDirective: string;
}

/**
 * Slices conversation history strictly to at most `maxMessages` (default 10, clamped 1–10)
 * while preserving chronological order.
 */
export function windowHistoryToMaxMessages(
  history: TutorChatTurn[],
  maxMessages = MAX_CONTEXT_MESSAGES
): TutorChatTurn[] {
  const boundedMax = Math.max(1, Math.min(MAX_CONTEXT_MESSAGES, Math.floor(maxMessages)));
  const cleaned = history
    .map((m) => ({ sender: m.sender, text: m.text.trim() }))
    .filter((m) => m.text.length > 0);

  if (cleaned.length <= boundedMax) {
    return cleaned;
  }
  return cleaned.slice(-boundedMax);
}

/**
 * Backwards-compatible turn wrapper that caps total serialized messages at MAX_CONTEXT_MESSAGES (10).
 */
export function windowHistoryToMaxTurns(
  history: TutorChatTurn[],
  maxTurns = MAX_CONTEXT_TURNS
): TutorChatTurn[] {
  const requestedMessages = Math.max(1, Math.floor(maxTurns)) * 2;
  return windowHistoryToMaxMessages(history, Math.min(MAX_CONTEXT_MESSAGES, requestedMessages));
}

/**
 * Builds properly ordered multi-turn Gemini `contents` capped strictly to the last 10 messages,
 * preserving chronological order and guaranteeing that `latestUserText` is the final `'user'` entry.
 */
export function buildMultiTurnContents(
  history: TutorChatTurn[],
  latestUserText: string,
  maxMessages = MAX_CONTEXT_MESSAGES
): GeminiContentTurn[] {
  const boundedMax = Math.max(1, Math.min(MAX_CONTEXT_MESSAGES, Math.floor(maxMessages)));
  const cleanLatest = latestUserText.trim();

  const cleanedHistory = history
    .map((m) => ({ sender: m.sender, text: m.text.trim() }))
    .filter((m) => m.text.length > 0);

  const tailMatchesLatest =
    cleanLatest.length > 0 &&
    cleanedHistory.length > 0 &&
    cleanedHistory[cleanedHistory.length - 1].sender === 'user' &&
    cleanedHistory[cleanedHistory.length - 1].text === cleanLatest;

  // Reserve 1 slot for `latestUserText` if it isn't already the final user message in `history`
  const priorSliceLimit =
    cleanLatest.length > 0 && !tailMatchesLatest ? Math.max(0, boundedMax - 1) : boundedMax;

  let windowed =
    priorSliceLimit === 0
      ? []
      : cleanedHistory.length > priorSliceLimit
      ? cleanedHistory.slice(-priorSliceLimit)
      : cleanedHistory;

  // If slicing a long history landed on a leading tutor turn and we still have user turns,
  // drop that single orphaned tutor turn so the conversation starts cleanly with the learner
  // without exceeding the 10-message budget.
  if (
    windowed.length >= priorSliceLimit &&
    windowed.length > 1 &&
    windowed[0].sender === 'tutor' &&
    windowed.some((m) => m.sender === 'user')
  ) {
    windowed = windowed.slice(1);
  }

  const turns: GeminiContentTurn[] = [];
  for (const item of windowed) {
    const role: 'user' | 'model' = item.sender === 'user' ? 'user' : 'model';
    const prev = turns[turns.length - 1];
    if (prev && prev.role === role) {
      prev.parts[0].text = `${prev.parts[0].text}\n${item.text}`;
    } else {
      turns.push({ role, parts: [{ text: item.text }] });
    }
  }

  // Gemini multi-turn contents must begin with a user turn if short history begins with a tutor prompt
  if (turns.length > 0 && turns[0].role === 'model' && turns.length < boundedMax - 1) {
    turns.unshift({
      role: 'user',
      parts: [{ text: '[Learner opened the tutor chat]' }],
    });
  } else if (turns.length > 0 && turns[0].role === 'model') {
    turns.shift();
  }

  if (cleanLatest) {
    const last = turns[turns.length - 1];
    if (last && last.role === 'user') {
      const existing = last.parts[0].text;
      if (existing !== cleanLatest && !existing.endsWith(`\n${cleanLatest}`)) {
        last.parts[0].text = `${existing}\n${cleanLatest}`;
      }
    } else {
      turns.push({ role: 'user', parts: [{ text: cleanLatest }] });
    }
  }

  return turns.slice(-boundedMax);
}

const SEARCH_GROUNDING_SIGNAL_RE =
  /\b(latest|current|currently|today|nowadays|recent|recently|news|weather|price|prices|cost|hours|open|schedule|ticket|tickets|train|flight|metro|subway|museum|prado|restaurant|restaurants|festival|holiday|slang|popular|trending|recommend|what happened|who won|currency|euro|visa|tipping|madrid|barcelona|mexico|colombia|argentina|spain|london|new york|2024|2025|2026|search|look up|up to date|real[- ]world)\b/i;

/**
 * Message Pre-processor:
 * Classifies the user's latest message alongside recent history before calling Gemini
 * (e.g., 'greeting', 'grammar_question', 'roleplay_init', 'translation', 'question',
 * 'practice_roleplay', 'general_chat') and produces a dynamic system instruction
 * to be prepended at the top of Gemini's systemInstruction.
 */
export function preprocessTutorMessage(params: {
  message: string;
  history: TutorChatTurn[];
  activeTopic: string;
  targetLanguage: TargetLanguage;
}): MessagePreprocessResult {
  const clean = params.message.trim();
  const lower = clean.toLowerCase();
  const wordCount = lower.split(/\s+/).filter(Boolean).length;
  const priorUserTurns = params.history.filter((m) => m.sender === 'user').length;
  const isStandaloneOpener = priorUserTurns === 0;

  const hasSpanishSignals =
    /[¿¡áéíóúüñ]|\b(hola|buenos|buenas|gracias|por favor|quiero|quisiera|busco|tengo|estoy|soy|cómo|qué|dónde|cuánto|café|agua|tomates?|aguacates?|me gustaría|empecemos|practiquemos|mesa|personas)\b/i.test(
      lower
    );
  const hasEnglishSignals =
    /\b(hi|hello|hey|how|what|why|when|where|who|can|could|would|translate|mean|meaning|explain|help|please|thanks|thank you|good morning|i am|i'm|i have|she|he|they|we|do you|let's|roleplay|practice|react|typescript|debugging|developer)\b/i.test(
      lower
    );

  const learnerLanguageHint: 'english' | 'target' | 'mixed' =
    params.targetLanguage === 'Spanish'
      ? hasSpanishSignals && hasEnglishSignals
        ? 'mixed'
        : hasSpanishSignals
        ? 'target'
        : 'english'
      : hasEnglishSignals && hasSpanishSignals
      ? 'mixed'
      : hasEnglishSignals
      ? 'target'
      : 'english';

  const hasWebSearchSignals = SEARCH_GROUNDING_SIGNAL_RE.test(lower);

  // 1. Casual Greeting / Opener (including addressing Mateo or Clara by name)
  const isGreeting =
    /^(?:[¡!]\s*)?(?:hi+|hello+|hey+|heya|yo|sup|hola+|buenos d[ií]as|buenas tardes|buenas noches|qué tal|que tal|cómo estás|como estas|how are you|how's it going|good morning|good afternoon|good evening)(?:[,!.\s]+(?:mateo|clara))?[!?. ]*(?:(?:¿\s*)?(?:how are you(?: doing)?(?: today)?|how(?:'s| is) (?:your day|it) going|cómo estás(?: hoy)?|como estas(?: hoy)?|qué tal|que tal)[!?. ]*)?$/i.test(
      lower
    ) ||
    (/\b(hi|hello|hey|hola)\b/i.test(lower) && wordCount <= 5 && !lower.includes('?'));

  if (isGreeting) {
    return {
      intent: 'greeting',
      learnerLanguageHint,
      isStandaloneOpener,
      needsSearchGrounding: false,
      dynamicSystemDirective:
        'INTENT = greeting: The learner sent a casual greeting. Reply directly with a warm, natural greeting (1–2 short sentences), ask how they are or what they would like to do today, and DO NOT invent prior orders or jump into an unrelated lesson/script.',
    };
  }

  // 2. Translation / Vocabulary Meaning Question
  const isTranslation =
    /\b(how do you say|how to say|what does .* mean|what is .* in (spanish|english)|meaning of|translate|translation|cómo se dice|como se dice|qué significa|que significa)\b/i.test(
      lower
    );

  if (isTranslation) {
    return {
      intent: 'translation',
      learnerLanguageHint,
      isStandaloneOpener,
      needsSearchGrounding: false,
      dynamicSystemDirective:
        'INTENT = translation: If earlier turns were a roleplay, step out of character immediately. Answer the learner’s translation or word-meaning question directly and clearly first, explaining any natural vs literal nuance simply with 1 short example.',
    };
  }

  // 3. Grammar Explanation, Follow-up Examples/Exercises, or Explicit Correction Request
  const isGrammarQuestion =
    /\b(grammar|conjugate|conjugation|tense|subjunctive|preterite|imperfect|present perfect|past simple|ser vs estar|por (?:vs|and|or|versus) para|difference between|why do we (?:use|say)|why is ['"]?.+['"]? (?:incorrect|wrong)|why is it|correct my|is this right|is this correct|did i say that right|explica|gramática|diferencia entre|give me (?:one |two |a |an |some )?(?:more |short )?(?:examples?|exercises?|practice)|more examples?|another example|quiz me|test me)\b/i.test(
      lower
    );

  if (isGrammarQuestion) {
    return {
      intent: 'grammar_question',
      learnerLanguageHint,
      isStandaloneOpener,
      needsSearchGrounding: false,
      dynamicSystemDirective:
        'INTENT = grammar_question: If earlier turns were a roleplay, step out of character immediately. Answer the learner’s specific grammar, example, or exercise request directly using conversation context when referenced, with a clear beginner-friendly explanation and concise examples—do not hijack the turn with unrelated roleplay.',
    };
  }

  // 4. Explicit Roleplay Initialization
  const topicWords = params.activeTopic
    .toLowerCase()
    .split(/[^a-záéíóúüñ]+/i)
    .filter((w) => w.length >= 4);
  const mentionsTopic = topicWords.some((w) => lower.includes(w));
  const explicitRoleplayStart =
    /\b(let'?s (?:start|practice|begin|roleplay|role play)|start (?:the )?roleplay|roleplay|role play|ready to practice|can we practice|quiero practicar|vamos a practicar|empecemos|practiquemos)\b/i.test(
      lower
    );
  const customRoleplayCue =
    /\b(waiter|waitress|customer|restaurant|order(?:ing)? food|job interview|interviewer|applying for|position|doctor|patient|hotel|airport|store|shop|cafe|coffee shop)\b/i.test(
      lower
    );
  const scenarioVocabCue =
    /\b(mercado|caf[eé]s?(?=$|[\s.,!?])|mesas?|personas|pasaportes?|entrevistas?|hoteles?|subway|metro|tomates?|aguacates?|frutas?|ensaladas?|papas?|carta|men[uú]s?(?=$|[\s.,!?])|plato|cuenta|quisiera|me gustar[ií]a)\b/i.test(
      lower
    );

  if (explicitRoleplayStart) {
    const scenarioDirective = customRoleplayCue
      ? `INTENT = roleplay_init: The learner is starting a custom roleplay scenario specified in their message. Adopt the exact role they assigned you, open naturally in ${params.targetLanguage} (1–2 clear, level-appropriate sentences, asking at most ONE question/turn), and wait for the learner's response—NEVER answer both sides.`
      : `INTENT = roleplay_init: The learner is initiating practice for "${params.activeTopic}". Open the scenario naturally in ${params.targetLanguage} (1–2 welcoming sentences, ONE turn only) and wait for their reply.`;

    return {
      intent: 'roleplay_init',
      learnerLanguageHint,
      isStandaloneOpener,
      needsSearchGrounding: false,
      dynamicSystemDirective: scenarioDirective,
    };
  }

  // 5. Direct / Meta / Factual Question (including recalling earlier mistakes or questions)
  const isDirectQuestion =
    (clean.includes('?') &&
      (learnerLanguageHint !== 'target' ||
        /^(what|why|how|when|where|who|which|can|could|do|does|is|are|was|were|qué|cuál|cuándo|dónde|cómo|por qué)\b/i.test(
          lower
        ))) ||
    (hasWebSearchSignals && /\b(what|when|where|who|which|how|tell me|recommend)\b/i.test(lower));

  if (isDirectQuestion) {
    return {
      intent: 'question',
      learnerLanguageHint,
      isStandaloneOpener,
      needsSearchGrounding: hasWebSearchSignals,
      dynamicSystemDirective:
        'INTENT = question: If earlier turns were a roleplay, step out of character if the learner is asking a direct or meta question. Answer the learner’s exact question clearly and accurately using the real conversation history when referenced, without forcing an unrelated roleplay script.',
    };
  }

  // 6. Active Roleplay Continuation (only when history or message indicates an active scenario)
  const recentHistoryText = params.history
    .slice(-4)
    .map((m) => m.text.toLowerCase())
    .join(' ');
  const recentCustomRoleplayActive =
    /\b(waiter|customer|restaurant|mesa|personas|carta|men[uú]|interview|interviewer|position|developer|experience|roleplay|practice)\b/i.test(
      recentHistoryText
    );

  if (mentionsTopic || scenarioVocabCue || recentCustomRoleplayActive) {
    const continueDirective = recentCustomRoleplayActive
      ? `INTENT = practice_roleplay: Continue the active roleplay from the conversation naturally in ${params.targetLanguage}, staying in character, responding directly to what the learner just said, and waiting for their next turn (do NOT restart the scenario or overwrite it with "${params.activeTopic}").`
      : `INTENT = practice_roleplay: The learner is practicing "${params.activeTopic}". Respond naturally in ${params.targetLanguage} to what they just said without sounding scripted.`;

    return {
      intent: 'practice_roleplay',
      learnerLanguageHint,
      isStandaloneOpener,
      needsSearchGrounding: false,
      dynamicSystemDirective: continueDirective,
    };
  }

  // 7. Ordinary Conversation / Practice Sentence Evaluation
  return {
    intent: 'general_chat',
    learnerLanguageHint,
    isStandaloneOpener,
    needsSearchGrounding: hasWebSearchSignals,
    dynamicSystemDirective:
      'INTENT = general_chat: Have a natural, friendly conversation responding directly to what the learner just said. If the learner wrote an ordinary personal remark in English/native language, reply naturally and supportively—do NOT turn it into a quiz or vocabulary lesson. However, if the learner specifically wrote a practice sentence in the target language with clear grammar mistakes, gently give the corrected phrasing and a brief explanation.',
  };
}

export function buildTutorSystemInstruction(params: {
  tutorName: 'Mateo' | 'Clara';
  learnerName: string;
  targetLanguage: TargetLanguage;
  levelLabel: string;
  cefrLevel: CEFRLevel;
  accent: AccentOption;
  activeTopic: string;
  dueFocusPhrases: TutorDueFocusPhrase[];
  analysis: MessagePreprocessResult;
}): string {
  const {
    tutorName,
    learnerName,
    targetLanguage,
    levelLabel,
    cefrLevel,
    accent,
    activeTopic,
    dueFocusPhrases,
    analysis,
  } = params;

  const nativeSupportLanguage = targetLanguage === 'Spanish' ? 'English' : 'Spanish';

  const optionalVocab =
    (analysis.intent === 'practice_roleplay' || analysis.intent === 'roleplay_init') &&
    dueFocusPhrases.length > 0
      ? `\nOptional review vocabulary (weave in ONLY if genuinely natural to the reply—never force):\n${dueFocusPhrases
          .map(
            (v) =>
              `- "${v.phrase}"${v.translation ? ` (${v.translation})` : ''}${v.isLapsed ? ' [recently missed]' : ''}`
          )
          .join('\n')}`
      : '';

  const groundingGuidance = analysis.needsSearchGrounding
    ? '\nSEARCH GROUNDING ACTIVE: Use Google Search to verify up-to-date facts, cultural details, local places, schedules, or current usage, and reflect those verified details accurately. Return ONLY a raw valid JSON object (no markdown fences) with the exact keys below.'
    : '';

  return `${analysis.dynamicSystemDirective}${groundingGuidance}

You are ${tutorName}, a warm, intelligent, patient native ${targetLanguage} conversation partner and tutor inside LinguaFlow.
Learner profile: ${learnerName}, ${levelLabel} (CEFR ${cefrLevel}), ${accent}.
Optional background scenario (use ONLY when the learner is practicing it, NEVER override a custom scenario or general chat with it): "${activeTopic}".${optionalVocab}

CORE BEHAVIORAL RULES:
1. Always respond directly to the learner's latest message at the end of the conversation array.
2. Never repeat an earlier assistant message verbatim, never ignore what the learner asked, and never answer both sides of a roleplay.
3. When correcting a real grammar/phrasing mistake in ${targetLanguage}, always state the corrected sentence and briefly explain WHY directly inside "reply" (as well as setting "correctedPhrase" and "grammarTip") so the learner sees the correction immediately.
4. When the learner asks about something from earlier in the conversation (like an earlier mistake or your first question), inspect the actual conversation history and answer accurately.
5. Tone & pacing: friendly, patient, natural, and concise (1 to 4 sentences). Avoid robotic phrasing or stiff formality.
6. JSON output fields:
   - "reply": Your direct, context-aware response to the learner's latest message.
   - "translation": A natural translation of "reply" into ${nativeSupportLanguage} (or into ${targetLanguage} if "reply" was written primarily in ${nativeSupportLanguage}).
   - "grammarTip": Populate ONLY if the learner made a real mistake in ${targetLanguage} or explicitly asked for grammar help. Otherwise return "".
   - "pronunciationTip": Populate ONLY if directly useful or requested. Otherwise return "".
   - "correctedPhrase": Populate ONLY when correcting an actual mistake in the learner's ${targetLanguage} message. Otherwise return "".`;
}

export function buildDemoSystemInstruction(analysis?: MessagePreprocessResult): string {
  const directive =
    analysis?.dynamicSystemDirective ||
    'INTENT = general_chat: First understand what the visitor actually wrote and reply directly to their message.';

  const groundingGuidance = analysis?.needsSearchGrounding
    ? '\nSEARCH GROUNDING ACTIVE: Use Google Search to verify up-to-date facts, cultural context, or local Madrid/Spanish details. Return ONLY a raw valid JSON object (no markdown fences) with the keys below.'
    : '';

  return `${directive}${groundingGuidance}

You are Mateo, a friendly, patient native Spanish tutor in LinguaFlow's public 60-second demo.
Optional scenario context: Madrid Central Market (Spanish B1).

RULES:
1. Keep replies natural, concise (1 to 3 sentences), and directly responsive to the visitor's latest message.
2. JSON fields:
   - "reply": Your direct response to the visitor's latest message.
   - "translation": Natural English (or Spanish if reply is in English) translation of your reply.
   - "grammarTip": 1 helpful tip ONLY if relevant to their message or mistake (otherwise "").
   - "pronunciationTip": Short cadence/pronunciation note if helpful (otherwise "").`;
}

/**
 * Safely parses structured JSON from Gemini (stripping optional markdown fences or surrounding text).
 * Returns null if no valid JSON object can be parsed.
 */
export function parseStructuredJson<T extends Record<string, unknown>>(
  rawText: string | undefined
): T | null {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) {
    return null;
  }

  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(unfenced) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as T;
    }
  } catch {
    const jsonMatch = unfenced.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as T;
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

/**
 * Safely parses JSON from Gemini (stripping optional markdown fences when Search Grounding
 * is active without responseMimeType) and falls back cleanly to plain-text prose if needed.
 */
export function parseTutorJsonResponse<T extends { reply?: string }>(
  rawText: string | undefined
): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) {
    return {} as T;
  }

  const parsed = parseStructuredJson<Record<string, unknown>>(trimmed);
  if (parsed) {
    return parsed as T;
  }

  return { reply: trimmed } as T;
}

export interface ClassifiedGeminiError {
  status: number;
  message: string;
  retryable: boolean;
  isAuthOrKeyError: boolean;
}

export function classifyGeminiApiError(
  err: unknown,
  tutorName = 'Mateo'
): ClassifiedGeminiError {
  const obj =
    err && typeof err === 'object' ? (err as Record<string, unknown>) : undefined;
  const rawStatus =
    typeof obj?.status === 'number'
      ? obj.status
      : typeof obj?.statusCode === 'number'
      ? obj.statusCode
      : typeof obj?.code === 'number'
      ? obj.code
      : 0;
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof obj?.message === 'string'
      ? obj.message
      : String(err ?? '');
  const upper = rawMessage.toUpperCase();

  const isKeyOrAuth =
    rawStatus === 401 ||
    rawStatus === 403 ||
    (rawStatus === 400 && /API_KEY|API KEY|KEY_INVALID|KEY NOT VALID/.test(upper)) ||
    /API_KEY_INVALID|API KEY NOT VALID|PERMISSION_DENIED|UNAUTHENTICATED|INVALID API KEY/.test(
      upper
    );

  if (isKeyOrAuth) {
    return {
      status: 503,
      message:
        'Gemini API key is missing, invalid, or lacks permission. Please check GEMINI_API_KEY in Settings > Secrets.',
      retryable: false,
      isAuthOrKeyError: true,
    };
  }

  if (rawStatus === 429 || /RESOURCE_EXHAUSTED|RATE LIMIT|TOO MANY REQUESTS|QUOTA/.test(upper)) {
    const isDailyQuota = /PERDAY|PER_DAY|REQUESTS PER DAY|DAILY/.test(upper);
    return {
      status: 429,
      message: isDailyQuota
        ? `${tutorName}'s daily Gemini API free-tier request quota is exhausted. Try again after the daily reset or configure a billing-enabled GEMINI_API_KEY in Settings > Secrets.`
        : `${tutorName} is receiving too many requests right now (Gemini rate limit). Please wait a few seconds and try again.`,
      retryable: !isDailyQuota,
      isAuthOrKeyError: false,
    };
  }

  if (rawStatus === 404 || /NOT_FOUND|MODEL .* NOT FOUND|UNSUPPORTED MODEL/.test(upper)) {
    return {
      status: 502,
      message: `The configured Gemini model could not be reached for ${tutorName}. Please try again shortly.`,
      retryable: false,
      isAuthOrKeyError: false,
    };
  }

  const isTransient =
    rawStatus === 408 ||
    rawStatus === 500 ||
    rawStatus === 502 ||
    rawStatus === 503 ||
    rawStatus === 504 ||
    /ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|FETCH FAILED|UNAVAILABLE|INTERNAL|DEADLINE_EXCEEDED|NETWORK/.test(
      upper
    );

  if (isTransient) {
    return {
      status: 503,
      message: `${tutorName}'s AI service is temporarily unavailable. Please try again in a moment.`,
      retryable: true,
      isAuthOrKeyError: false,
    };
  }

  return {
    status: 502,
    message: `Unable to reach ${tutorName} right now. Please try again.`,
    retryable: false,
    isAuthOrKeyError: false,
  };
}

export const PRIMARY_GEMINI_MODEL = 'gemini-4-hydrogen';
export const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_GEMINI_MODEL_CHAIN = [
  PRIMARY_GEMINI_MODEL,
  FALLBACK_GEMINI_MODEL,
] as const;

const modelQuotaCooldowns = new Map<string, number>();

export function clearModelCooldownsForTest(): void {
  modelQuotaCooldowns.clear();
}

function getCooldownKey(model: string, projectScope = 'default-project'): string {
  return `${projectScope}:${model}`;
}

function parseQuotaCooldownMs(err: unknown): number {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
      ? String((err as { message?: unknown }).message ?? '')
      : String(err ?? '');

  // Check for explicit daily limit -> cool down primary for up to 1 hour (project change bypasses via projectScope)
  if (/PERDAY|PER_DAY|REQUESTS PER DAY|DAILY/i.test(raw)) {
    const retryMatch = raw.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
    if (retryMatch) {
      const secs = Number(retryMatch[1]);
      if (Number.isFinite(secs) && secs > 0) {
        return Math.min(60 * 60 * 1000, secs * 1000);
      }
    }
    return 60 * 60 * 1000;
  }

  return 60 * 1000;
}

export async function generateContentWithRetry<T>(
  fn: () => Promise<T>,
  options: { maxRetries?: number; baseDelayMs?: number; skip429Retry?: boolean } = {}
): Promise<T> {
  const maxRetries = Math.max(0, Math.min(3, options.maxRetries ?? 2));
  const baseDelayMs = Math.max(10, options.baseDelayMs ?? 350);

  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const classified = classifyGeminiApiError(err);
      const shouldRetry =
        classified.retryable && !(options.skip429Retry && classified.status === 429);
      if (!shouldRetry || attempt >= maxRetries) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 80);
      const delay = baseDelayMs * Math.pow(2, attempt) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastErr;
}

export async function generateContentWithModelFallback<T>(params: {
  models?: readonly string[];
  projectScope?: string;
  invoke: (model: string) => Promise<T>;
  retryOptions?: { maxRetries?: number; baseDelayMs?: number };
}): Promise<{ result: T; modelUsed: string }> {
  const models =
    params.models && params.models.length > 0 ? params.models : DEFAULT_GEMINI_MODEL_CHAIN;
  const projectScope = params.projectScope || 'default-project';
  const now = Date.now();

  const readyModels = models.filter((model) => {
    const until = modelQuotaCooldowns.get(getCooldownKey(model, projectScope)) ?? 0;
    return until <= now;
  });

  // If every model in the chain is cooled down, still attempt the fallback/last model once
  // so recovery after quota reset works without waiting forever.
  const candidates = readyModels.length > 0 ? readyModels : [models[models.length - 1]];

  let lastErr: unknown;
  for (let i = 0; i < candidates.length; i += 1) {
    const model = candidates[i];
    const hasNextFallback = i < candidates.length - 1;
    try {
      const result = await generateContentWithRetry(() => params.invoke(model), {
        ...params.retryOptions,
        skip429Retry: hasNextFallback,
      });
      return { result, modelUsed: model };
    } catch (err) {
      lastErr = err;
      const classified = classifyGeminiApiError(err);
      if (classified.isAuthOrKeyError) {
        throw err;
      }
      if (classified.status === 429) {
        modelQuotaCooldowns.set(
          getCooldownKey(model, projectScope),
          Date.now() + parseQuotaCooldownMs(err)
        );
      }
      const canFallback =
        hasNextFallback && (classified.status === 429 || classified.status === 502);
      if (!canFallback) {
        throw err;
      }
    }
  }
  throw lastErr;
}

/**
 * Extracts validated http/https grounding source links from Gemini `groundingMetadata.groundingChunks`.
 */
export function extractGroundingSources(response: {
  candidates?: Array<{
    groundingMetadata?: {
      groundingChunks?: Array<{
        web?: {
          uri?: string;
          title?: string;
        };
      }>;
    };
  }>;
}): GroundingSource[] {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks) || chunks.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const sources: GroundingSource[] = [];

  for (const chunk of chunks) {
    const rawUri = chunk?.web?.uri?.trim();
    if (!rawUri) continue;

    try {
      const parsedUrl = new URL(rawUri);
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        continue;
      }
      const normalizedUrl = parsedUrl.toString();
      if (seen.has(normalizedUrl)) continue;
      seen.add(normalizedUrl);

      const rawTitle = chunk?.web?.title?.trim() || parsedUrl.hostname.replace(/^www\./, '');
      sources.push({
        title: rawTitle.slice(0, 120),
        url: normalizedUrl,
      });

      if (sources.length >= 5) break;
    } catch {
      continue;
    }
  }

  return sources;
}

export function buildIntentAwareDemoFallback(
  message: string,
  turnIndex: number,
  analysis?: MessagePreprocessResult
): {
  reply: string;
  translation: string;
  grammarTip: string;
  pronunciationTip: string;
} {
  const resolved =
    analysis ||
    preprocessTutorMessage({
      message,
      history: [],
      activeTopic: 'Madrid Central Market',
      targetLanguage: 'Spanish',
    });
  const lower = message.trim().toLowerCase();

  if (resolved.intent === 'greeting') {
    return {
      reply:
        '¡Hola! Mucho gusto, soy Mateo. ¿Cómo estás hoy? Podemos charlar en español, resolver cualquier duda que tengas o practicar juntos en el mercado.',
      translation:
        "Hi! Nice to meet you, I'm Mateo. How are you doing today? We can chat in Spanish, answer any questions you have, or practice together at the market.",
      grammarTip:
        'In Spanish, "¿Cómo estás?" is casual and friendly for everyday greetings.',
      pronunciationTip: 'The "h" in "hola" is completely silent: say "O-la".',
    };
  }

  if (resolved.intent === 'roleplay_init') {
    return {
      reply:
        '¡Perfecto, empecemos! Imagina que llegas a mi puesto en el Mercado Central de Madrid. ¡Buenos días! ¿Qué te puedo ofrecer hoy?',
      translation:
        "Perfect, let's begin! Imagine you're arriving at my stall at Madrid's Central Market. Good morning! What can I get for you today?",
      grammarTip:
        'In market stalls, "¿Qué te puedo ofrecer?" or "¿Qué te pongo?" are natural ways vendors greet customers.',
      pronunciationTip: 'Pronounce the "c" in "ofrecer" softly ("th" in Castilian, "s" in Latin America).',
    };
  }

  if (resolved.intent === 'translation' || resolved.intent === 'grammar_question' || resolved.intent === 'question') {
    if (/\b(hello|hi)\b/i.test(lower)) {
      return {
        reply:
          'Para saludar de forma natural en español puedes decir "¡Hola!" en cualquier momento, o "Buenos días" por la mañana. ¿Quieres practicar un saludo?',
        translation:
          'To greet someone naturally in Spanish you can say "¡Hola!" anytime, or "Buenos días" in the morning. Want to practice a greeting?',
        grammarTip: '"Buenos días" is always plural in Spanish.',
        pronunciationTip: 'Stress the "í" in "días": DEE-as.',
      };
    }
    return {
      reply:
        '¡Buena pregunta! En este demo rápido puedo ayudarte con frases cotidianas, traducciones o práctica de conversación. ¿Qué frase específica te gustaría aprender?',
      translation:
        "Good question! In this quick demo I can help you with everyday phrases, translations, or conversation practice. What specific phrase would you like to learn?",
      grammarTip:
        'Questions in Spanish open with "¿" and put an accent mark on question words like "qué", "cómo", and "dónde".',
      pronunciationTip: 'Keep your intonation rising gently at the end of yes/no questions.',
    };
  }

  if (
    resolved.intent === 'practice_roleplay' &&
    /\b(aguacate|aguacates|tomate|tomates|fruta|frutas|cena|ensalada|cocinar|comprar|kilo|precio|mercado|comida|papas)\b/i.test(
      lower
    )
  ) {
    if (lower.includes('tomate') || lower.includes('ensalada')) {
      return {
        reply:
          '¡Perfecto! Si buscas tomates que tengan mucho sabor para tu ensalada, estos de huerta están excelentes. ¿Te pongo medio kilo?',
        translation:
          'Perfect! If you are looking for tomatoes that have great flavor for your salad, these garden ones are excellent. Shall I pack half a kilo for you?',
        grammarTip:
          'After "busco algo que...", Spanish uses the subjunctive ("que tengan") because the specific item has not been chosen yet.',
        pronunciationTip: 'Soften the "g" in "tengan" smoothly without a hard English stop.',
      };
    }
    return {
      reply:
        '¡Claro que sí! Hoy tenemos aguacates maduros y fruta muy fresca. ¿Cuánto te gustaría llevar?',
      translation:
        "Of course! Today we have ripe avocados and very fresh fruit. How much would you like to take?",
      grammarTip:
        'Use polite "¿Me podría dar...?" or "¿Me pone...?" when ordering at a market stall.',
      pronunciationTip: 'Keep "a-gua-CA-tes" crisp with the stress on the third syllable.',
    };
  }

  if (turnIndex >= 3) {
    return {
      reply:
        '¡Muy bien! Gracias por charlar conmigo hoy. Si quieres seguir practicando conversaciones reales a tu ritmo, puedes abrir el tutor completo.',
      translation:
        'Very good! Thanks for chatting with me today. If you want to keep practicing real conversations at your own pace, you can open the full tutor.',
      grammarTip: 'Use "charlar" for relaxed everyday chatting with friends or tutors.',
      pronunciationTip: 'Pronounce the "ch" in "charlar" crisply, like in "chat".',
    };
  }

  return {
    reply:
      '¡Entendido! Gracias por compartir eso. Cuéntame un poco más, o dime si prefieres practicar una conversación específica en español.',
    translation:
      'Got it! Thanks for sharing that. Tell me a bit more, or let me know if you prefer to practice a specific conversation in Spanish.',
    grammarTip:
      'You can say "Prefiero practicar..." ("I prefer to practice...") followed directly by an infinitive verb.',
    pronunciationTip: 'Keep every vowel short and clear in "en-ten-DI-do".',
  };
}
