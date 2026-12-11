import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDemoSystemInstruction,
  buildIntentAwareDemoFallback,
  buildMultiTurnContents,
  buildTutorSystemInstruction,
  classifyGeminiApiError,
  clearModelCooldownsForTest,
  extractGroundingSources,
  FALLBACK_GEMINI_MODEL,
  generateContentWithModelFallback,
  generateContentWithRetry,
  MAX_CONTEXT_MESSAGES,
  parseStructuredJson,
  parseTutorJsonResponse,
  preprocessTutorMessage,
  PRIMARY_GEMINI_MODEL,
  windowHistoryToMaxMessages,
  type TutorChatTurn,
} from './tutorIntelligence.ts';

test('windowHistoryToMaxMessages strictly caps history to the last 10 messages in chronological order', () => {
  const longHistory: TutorChatTurn[] = [];
  for (let i = 1; i <= 15; i += 1) {
    longHistory.push({ sender: 'user', text: `User turn ${i}` });
    longHistory.push({ sender: 'tutor', text: `Tutor turn ${i}` });
  }

  const windowed = windowHistoryToMaxMessages(longHistory, MAX_CONTEXT_MESSAGES);
  assert.equal(MAX_CONTEXT_MESSAGES, 10);
  assert.equal(windowed.length, 10);
  assert.equal(windowed[0].text, 'User turn 11');
  assert.equal(windowed[windowed.length - 1].text, 'Tutor turn 15');
});

test('buildMultiTurnContents limits array to 10 messages and preserves latest user input as final user entry', () => {
  const longHistory: TutorChatTurn[] = [];
  for (let i = 1; i <= 12; i += 1) {
    longHistory.push({ sender: 'user', text: `User ${i}` });
    longHistory.push({ sender: 'tutor', text: `Tutor ${i}` });
  }

  const latestMsg = 'What are the Prado Museum hours today?';
  const contents = buildMultiTurnContents(longHistory, latestMsg, MAX_CONTEXT_MESSAGES);

  assert.ok(contents.length <= 10, `Expected <= 10 messages, got ${contents.length}`);
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[contents.length - 1].role, 'user');
  assert.equal(contents[contents.length - 1].parts[0].text, latestMsg);
});

test('buildMultiTurnContents preserves order on short model-first history and appends latest user message', () => {
  const latestMsg = 'How do I say thank you?';
  const contents = buildMultiTurnContents(
    [
      { sender: 'tutor', text: '¡Hola! Soy Mateo.' },
      { sender: 'user', text: 'hi' },
      { sender: 'tutor', text: '¡Hola! ¿Cómo estás hoy?' },
    ],
    latestMsg
  );

  assert.equal(contents.length, 5);
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[0].parts[0].text, '[Learner opened the tutor chat]');
  assert.equal(contents[1].role, 'model');
  assert.equal(contents[2].role, 'user');
  assert.equal(contents[3].role, 'model');
  assert.equal(contents[contents.length - 1].role, 'user');
  assert.equal(contents[contents.length - 1].parts[0].text, latestMsg);
});

test('buildMultiTurnContents merges consecutive same-role messages and avoids duplicating latest user text', () => {
  const contents = buildMultiTurnContents(
    [
      { sender: 'user', text: 'Hola' },
      { sender: 'user', text: 'Tengo una pregunta' },
    ],
    'Tengo una pregunta'
  );

  assert.equal(contents.length, 1);
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[0].parts[0].text, 'Hola\nTengo una pregunta');
});

test('preprocessTutorMessage classifies greeting, grammar_question, roleplay_init, translation, question, practice_roleplay, and general_chat intents', () => {
  const greeting = preprocessTutorMessage({
    message: 'hi',
    history: [{ sender: 'tutor', text: '¡Buenos días! Bienvenido al café.' }],
    activeTopic: 'Ordering Coffee & Snacks Politely',
    targetLanguage: 'Spanish',
  });
  assert.equal(greeting.intent, 'greeting');
  assert.equal(greeting.needsSearchGrounding, false);
  assert.match(greeting.dynamicSystemDirective, /INTENT = greeting/i);

  const translation = preprocessTutorMessage({
    message: 'How do you say "excuse me" in Spanish?',
    history: [{ sender: 'user', text: 'hi' }],
    activeTopic: 'Ordering Coffee & Snacks Politely',
    targetLanguage: 'Spanish',
  });
  assert.equal(translation.intent, 'translation');
  assert.match(translation.dynamicSystemDirective, /INTENT = translation/i);

  const grammar = preprocessTutorMessage({
    message: 'Why do we use ser vs estar here?',
    history: [],
    activeTopic: 'Ordering Coffee & Snacks Politely',
    targetLanguage: 'Spanish',
  });
  assert.equal(grammar.intent, 'grammar_question');
  assert.match(grammar.dynamicSystemDirective, /INTENT = grammar_question/i);

  const roleplayInit = preprocessTutorMessage({
    message: "Let's start the roleplay!",
    history: [],
    activeTopic: 'Ordering Coffee & Snacks Politely',
    targetLanguage: 'Spanish',
  });
  assert.equal(roleplayInit.intent, 'roleplay_init');
  assert.match(roleplayInit.dynamicSystemDirective, /INTENT = roleplay_init/i);

  const groundedQuestion = preprocessTutorMessage({
    message: 'What are the current opening hours for the Prado Museum in Madrid?',
    history: [{ sender: 'user', text: 'hi' }],
    activeTopic: 'Ordering Coffee & Snacks Politely',
    targetLanguage: 'Spanish',
  });
  assert.equal(groundedQuestion.intent, 'question');
  assert.equal(groundedQuestion.needsSearchGrounding, true);
  assert.match(groundedQuestion.dynamicSystemDirective, /INTENT = question/i);

  const practice = preprocessTutorMessage({
    message: 'Quisiera un café con leche, por favor.',
    history: [{ sender: 'user', text: 'hola' }],
    activeTopic: 'Ordering Coffee & Snacks Politely',
    targetLanguage: 'Spanish',
  });
  assert.equal(practice.intent, 'practice_roleplay');
  assert.match(practice.dynamicSystemDirective, /INTENT = practice_roleplay/i);

  const general = preprocessTutorMessage({
    message: 'I had a very busy morning at work today.',
    history: [{ sender: 'user', text: 'hi' }],
    activeTopic: 'Ordering Coffee & Snacks Politely',
    targetLanguage: 'Spanish',
  });
  assert.equal(general.intent, 'general_chat');
  assert.match(general.dynamicSystemDirective, /INTENT = general_chat/i);

  const namedMateoGreeting = preprocessTutorMessage({
    message: '¡Hola, Mateo! ¿Cómo estás hoy?',
    history: [],
    activeTopic: 'Madrid Central Market',
    targetLanguage: 'Spanish',
  });
  assert.equal(namedMateoGreeting.intent, 'greeting');

  const namedClaraGreeting = preprocessTutorMessage({
    message: 'Hi Clara! How is your day going?',
    history: [],
    activeTopic: 'Coffee Shop Small Talk',
    targetLanguage: 'English',
  });
  assert.equal(namedClaraGreeting.intent, 'greeting');

  const customRestaurant = preprocessTutorMessage({
    message: "Let's practice ordering food at a restaurant. You are the waiter and I am the customer.",
    history: [],
    activeTopic: 'Madrid Central Market',
    targetLanguage: 'Spanish',
  });
  assert.equal(customRestaurant.intent, 'roleplay_init');
  assert.match(customRestaurant.dynamicSystemDirective, /custom roleplay scenario/i);

  const followUpExercise = preprocessTutorMessage({
    message: 'Give me one short exercise about that mistake.',
    history: [{ sender: 'user', text: 'What grammar mistake did I make earlier?' }],
    activeTopic: 'Madrid Central Market',
    targetLanguage: 'Spanish',
  });
  assert.equal(followUpExercise.intent, 'grammar_question');
});

test('buildTutorSystemInstruction prepends pre-processor directive at top and suppresses unrelated vocab on greetings', () => {
  const analysis = preprocessTutorMessage({
    message: 'hi',
    history: [],
    activeTopic: 'Ordering Coffee & Snacks Politely',
    targetLanguage: 'Spanish',
  });

  const instruction = buildTutorSystemInstruction({
    tutorName: 'Mateo',
    learnerName: 'Alex',
    targetLanguage: 'Spanish',
    levelLabel: 'Spanish Level 3',
    cefrLevel: 'B1',
    accent: 'Latin American Spanish',
    activeTopic: 'Ordering Coffee & Snacks Politely',
    dueFocusPhrases: [
      {
        phrase: 'los aguacates',
        translation: 'the avocados',
        isLapsed: false,
      },
    ],
    analysis,
  });

  assert.ok(instruction.startsWith('INTENT = greeting'));
  assert.doesNotMatch(instruction, /los aguacates/);
});

test('buildDemoSystemInstruction prepends directive and includes search guidance when flagged', () => {
  const analysis = preprocessTutorMessage({
    message: 'What is the weather in Madrid today?',
    history: [],
    activeTopic: 'Madrid Central Market',
    targetLanguage: 'Spanish',
  });
  const demoInstr = buildDemoSystemInstruction(analysis);
  assert.ok(demoInstr.startsWith('INTENT = question'));
  assert.match(demoInstr, /SEARCH GROUNDING ACTIVE/i);
});

test('parseTutorJsonResponse parses fenced JSON or plain prose gracefully', () => {
  const fenced = parseTutorJsonResponse<{ reply?: string; translation?: string }>(
    '```json\n{"reply":"¡Hola!","translation":"Hi!"}\n```'
  );
  assert.equal(fenced.reply, '¡Hola!');
  assert.equal(fenced.translation, 'Hi!');

  const prose = parseTutorJsonResponse<{ reply?: string }>(
    'El Museo del Prado abre de lunes a sábado de 10:00 a 20:00.'
  );
  assert.equal(prose.reply, 'El Museo del Prado abre de lunes a sábado de 10:00 a 20:00.');
});

test('extractGroundingSources extracts deduplicated http/https web chunks and skips unsafe URIs', () => {
  const sources = extractGroundingSources({
    candidates: [
      {
        groundingMetadata: {
          groundingChunks: [
            { web: { uri: 'https://www.museodelprado.es/en', title: 'Museo del Prado' } },
            { web: { uri: 'https://www.museodelprado.es/en', title: 'Duplicate' } },
            { web: { uri: 'javascript:alert(1)', title: 'Bad URI' } },
            { web: { uri: 'https://www.esmadrid.com/en', title: 'Visit Madrid' } },
          ],
        },
      },
    ],
  });

  assert.equal(sources.length, 2);
  assert.deepEqual(sources[0], {
    title: 'Museo del Prado',
    url: 'https://www.museodelprado.es/en',
  });
  assert.deepEqual(sources[1], {
    title: 'Visit Madrid',
    url: 'https://www.esmadrid.com/en',
  });
});

test('buildIntentAwareDemoFallback responds accurately to greeting, roleplay_init, questions, and market practice', () => {
  const hiReply = buildIntentAwareDemoFallback('hi', 1);
  assert.match(hiReply.reply, /Hola/i);
  assert.doesNotMatch(hiReply.reply, /aguacate|ingrediente|cocinar/i);
  assert.doesNotMatch(hiReply.translation, /avocado|ingredient|cook/i);

  const initReply = buildIntentAwareDemoFallback("Let's start the roleplay!", 1);
  assert.match(initReply.reply, /Mercado Central/i);

  const questionReply = buildIntentAwareDemoFallback('How do you say hello in Spanish?', 2);
  assert.match(questionReply.reply, /Hola|Buenos días/i);

  const marketReply = buildIntentAwareDemoFallback('Busco tomates para una ensalada', 3);
  assert.match(marketReply.reply, /tomates/i);
});

test('parseStructuredJson handles clean JSON, markdown fences, and returns null on non-JSON prose', () => {
  const clean = parseStructuredJson<{ hintPhrase?: string }>('{"hintPhrase":"¡Buenos días!"}');
  assert.equal(clean?.hintPhrase, '¡Buenos días!');

  const fenced = parseStructuredJson<{ transcript?: string }>(
    '```json\n{"transcript":"Quiero un café"}\n```'
  );
  assert.equal(fenced?.transcript, 'Quiero un café');

  const prose = parseStructuredJson<{ transcript?: string }>('Plain text without JSON');
  assert.equal(prose, null);
});

test('classifyGeminiApiError distinguishes API key/auth errors, quota 429, and transient 503', () => {
  const invalidKey = classifyGeminiApiError(
    Object.assign(new Error('API_KEY_INVALID: API key not valid'), { status: 400 }),
    'Mateo'
  );
  assert.equal(invalidKey.status, 503);
  assert.equal(invalidKey.isAuthOrKeyError, true);
  assert.equal(invalidKey.retryable, false);
  assert.match(invalidKey.message, /Settings > Secrets/i);

  const permDenied = classifyGeminiApiError(
    Object.assign(new Error('PERMISSION_DENIED'), { status: 403 }),
    'Clara'
  );
  assert.equal(permDenied.status, 503);
  assert.equal(permDenied.isAuthOrKeyError, true);
  assert.equal(permDenied.retryable, false);

  const quota = classifyGeminiApiError(
    Object.assign(new Error('RESOURCE_EXHAUSTED'), { status: 429 }),
    'Mateo'
  );
  assert.equal(quota.status, 429);
  assert.equal(quota.retryable, true);

  const toolInvalidArg = classifyGeminiApiError(
    Object.assign(new Error('INVALID_ARGUMENT: googleSearch tool unavailable'), { status: 400 }),
    'Mateo'
  );
  assert.equal(toolInvalidArg.isAuthOrKeyError, false);
});

test('generateContentWithRetry retries transient 503 errors and fast-fails on 403 auth errors', async () => {
  let transientAttempts = 0;
  const ok = await generateContentWithRetry(
    async () => {
      transientAttempts += 1;
      if (transientAttempts === 1) {
        throw Object.assign(new Error('Service Unavailable'), { status: 503 });
      }
      return 'recovered';
    },
    { maxRetries: 2, baseDelayMs: 10 }
  );
  assert.equal(ok, 'recovered');
  assert.equal(transientAttempts, 2);

  let authAttempts = 0;
  await assert.rejects(
    () =>
      generateContentWithRetry(
        async () => {
          authAttempts += 1;
          throw Object.assign(new Error('PERMISSION_DENIED'), { status: 403 });
        },
        { maxRetries: 2, baseDelayMs: 10 }
      ),
    /PERMISSION_DENIED/
  );
  assert.equal(authAttempts, 1);
});

test('Mateo and Clara full scenario matrix preserves intent accuracy, custom roleplays, intent switching, and daily 429 classification', () => {
  // Mateo T1.2 follow-up after greeting stays natural general_chat (no activeTopic hijack)
  const mateoGreetingFollowUp = preprocessTutorMessage({
    message: 'Estoy bien, pero un poco cansado.',
    history: [
      { sender: 'user', text: '¡Hola, Mateo! ¿Cómo estás hoy?' },
      { sender: 'tutor', text: '¡Hola! Estoy muy bien, gracias. ¿Y tú?' },
    ],
    activeTopic: 'Madrid Central Market',
    targetLanguage: 'Spanish',
  });
  assert.equal(mateoGreetingFollowUp.intent, 'general_chat');

  // Mateo T5.2 continues custom restaurant roleplay without reverting to Madrid Central Market
  const mateoRestaurantTurn = preprocessTutorMessage({
    message: 'Quiero una mesa para dos personas.',
    history: [
      { sender: 'user', text: "Let's practice ordering food at a restaurant. You are the waiter and I am the customer." },
      { sender: 'tutor', text: '¡Buenas noches! Bienvenido al restaurante. ¿Cuántas personas son?' },
    ],
    activeTopic: 'Madrid Central Market',
    targetLanguage: 'Spanish',
  });
  assert.equal(mateoRestaurantTurn.intent, 'practice_roleplay');
  assert.match(mateoRestaurantTurn.dynamicSystemDirective, /Continue the active roleplay/i);

  // Mateo T8 switches cleanly from restaurant roleplay to grammar question
  const mateoIntentSwitch = preprocessTutorMessage({
    message: 'Actually, can you explain when to use por and para?',
    history: [
      { sender: 'user', text: 'Quiero una mesa para dos personas.' },
      { sender: 'tutor', text: 'Por aquí, por favor. ¿Qué desean beber?' },
    ],
    activeTopic: 'Madrid Central Market',
    targetLanguage: 'Spanish',
  });
  assert.equal(mateoIntentSwitch.intent, 'grammar_question');
  assert.match(mateoIntentSwitch.dynamicSystemDirective, /step out of character immediately/i);

  // Clara T4 job interview init + T5 recall + T6 ordinary chat
  const claraInterview = preprocessTutorMessage({
    message: "Let's practice a job interview. You are the interviewer, and I am applying for a junior web developer position.",
    history: [],
    activeTopic: 'Coffee Shop Small Talk',
    targetLanguage: 'English',
  });
  assert.equal(claraInterview.intent, 'roleplay_init');
  assert.match(claraInterview.dynamicSystemDirective, /custom roleplay scenario/i);

  const claraRecall = preprocessTutorMessage({
    message: 'What was the first question you asked me?',
    history: [
      { sender: 'tutor', text: 'Welcome! Tell me about a web project you built recently.' },
      { sender: 'user', text: 'I built a React app.' },
    ],
    activeTopic: 'Coffee Shop Small Talk',
    targetLanguage: 'English',
  });
  assert.equal(claraRecall.intent, 'question');
  assert.match(claraRecall.dynamicSystemDirective, /step out of character/i);

  const claraOrdinary = preprocessTutorMessage({
    message: 'I am learning web development and sometimes I find debugging frustrating.',
    history: [],
    activeTopic: 'Coffee Shop Small Talk',
    targetLanguage: 'English',
  });
  assert.equal(claraOrdinary.intent, 'general_chat');

  // Daily 429 vs transient 429 classification
  const daily429 = classifyGeminiApiError(
    Object.assign(new Error('RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel-FreeTier'), { status: 429 }),
    'Mateo'
  );
  assert.equal(daily429.status, 429);
  assert.equal(daily429.retryable, false);
  assert.match(daily429.message, /daily Gemini API free-tier request quota/i);
});

test('generateContentWithModelFallback fails over from 429 quota-exhausted primary to gemini-3.5-flash-lite and scopes cooldowns by project', async () => {
  clearModelCooldownsForTest();
  const invokedModels: string[] = [];

  const first = await generateContentWithModelFallback({
    projectScope: 'project-a',
    retryOptions: { maxRetries: 1, baseDelayMs: 5 },
    invoke: async (model) => {
      invokedModels.push(model);
      if (model === PRIMARY_GEMINI_MODEL) {
        throw Object.assign(
          new Error('RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel-FreeTier "retryDelay":"64000s"'),
          { status: 429 }
        );
      }
      return `ok-from-${model}`;
    },
  });

  assert.equal(first.modelUsed, FALLBACK_GEMINI_MODEL);
  assert.equal(first.result, `ok-from-${FALLBACK_GEMINI_MODEL}`);
  assert.deepEqual(invokedModels, [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL]);

  // Next call with same projectScope skips cooled-down primary model directly
  invokedModels.length = 0;
  const second = await generateContentWithModelFallback({
    projectScope: 'project-a',
    retryOptions: { maxRetries: 1, baseDelayMs: 5 },
    invoke: async (model) => {
      invokedModels.push(model);
      return `direct-${model}`;
    },
  });
  assert.equal(second.modelUsed, FALLBACK_GEMINI_MODEL);
  assert.deepEqual(invokedModels, [FALLBACK_GEMINI_MODEL]);

  // Different projectScope resets cleanly to try primary first
  invokedModels.length = 0;
  const third = await generateContentWithModelFallback({
    projectScope: 'project-b',
    retryOptions: { maxRetries: 1, baseDelayMs: 5 },
    invoke: async (model) => {
      invokedModels.push(model);
      return `fresh-${model}`;
    },
  });
  assert.equal(third.modelUsed, PRIMARY_GEMINI_MODEL);
  assert.deepEqual(invokedModels, [PRIMARY_GEMINI_MODEL]);

  // 403 auth error must fast-fail without hitting fallback model
  invokedModels.length = 0;
  await assert.rejects(
    () =>
      generateContentWithModelFallback({
        projectScope: 'project-b',
        retryOptions: { maxRetries: 1, baseDelayMs: 5 },
        invoke: async (model) => {
          invokedModels.push(model);
          throw Object.assign(new Error('PERMISSION_DENIED'), { status: 403 });
        },
      }),
    /PERMISSION_DENIED/
  );
  assert.deepEqual(invokedModels, [PRIMARY_GEMINI_MODEL]);
  clearModelCooldownsForTest();
});
