import type { ReviewRating } from '../types';

export interface PronunciationWordResult {
  word: string;
  status: 'matched' | 'close' | 'missed';
}

export interface PronunciationEvaluationResult {
  targetPhrase: string;
  transcript: string;
  accuracyPct: number;
  wordMatchPct: number;
  suggestedRating: ReviewRating;
  verdict: 'Excellent match' | 'Good match' | 'Close — keep practicing' | 'Needs another try';
  feedback: string;
  wordResults: PronunciationWordResult[];
}

function normalizePhrase(input: string, stripAccents: boolean): string {
  const base = stripAccents
    ? input.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    : input.normalize('NFC');
  return base
    .toLowerCase()
    .replace(/[¿¡.,!?;:"'()[\]{}«»—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        curr[j - 1] + 1,
        prev[j] + 1,
        prev[j - 1] + cost
      );
    }
    for (let j = 0; j <= b.length; j += 1) {
      prev[j] = curr[j];
    }
  }
  return prev[b.length];
}

function tokenSimilarity(a: string, b: string): number {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  const dist = levenshteinDistance(a, b);
  return Math.max(0, 1 - dist / maxLen);
}

export function evaluatePronunciationMatch(
  targetPhrase: string,
  spokenTranscript: string
): PronunciationEvaluationResult {
  const cleanTarget = targetPhrase.trim();
  const cleanTranscript = spokenTranscript.trim();

  const targetFolded = normalizePhrase(cleanTarget, true);
  const spokenFolded = normalizePhrase(cleanTranscript, true);

  const rawTargetWords = cleanTarget
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
  const targetTokens = targetFolded ? targetFolded.split(' ') : [];
  const spokenTokens = spokenFolded ? spokenFolded.split(' ') : [];

  if (!spokenFolded || spokenTokens.length === 0) {
    return {
      targetPhrase: cleanTarget,
      transcript: cleanTranscript,
      accuracyPct: 0,
      wordMatchPct: 0,
      suggestedRating: 'Again',
      verdict: 'Needs another try',
      feedback: 'No speech was matched. Listen again at 0.7x speed and speak clearly near the microphone.',
      wordResults: rawTargetWords.map((word) => ({ word, status: 'missed' })),
    };
  }

  // Word-by-word best-order-preserving match across a small window around expected word position
  const usedSpoken = new Set<number>();
  let wordScoreSum = 0;
  let exactOrCloseWords = 0;

  const wordResults: PronunciationWordResult[] = targetTokens.map((tToken, idx) => {
    const displayWord = rawTargetWords[idx] || tToken;
    let bestIdx = -1;
    let bestSim = 0;

    for (let j = 0; j < spokenTokens.length; j += 1) {
      if (usedSpoken.has(j)) continue;
      const sim = tokenSimilarity(tToken, spokenTokens[j]);
      // Prefer nearby alignment on ties
      const distancePenalty = Math.abs(j - idx) * 0.01;
      const effectiveSim = sim - distancePenalty;
      if (sim > bestSim || (sim === bestSim && effectiveSim > bestSim - 0.5)) {
        bestSim = sim;
        bestIdx = j;
      }
    }

    if (bestIdx >= 0 && bestSim >= 0.85) {
      usedSpoken.add(bestIdx);
      wordScoreSum += 1;
      exactOrCloseWords += 1;
      return { word: displayWord, status: 'matched' };
    }
    if (bestIdx >= 0 && bestSim >= 0.55) {
      usedSpoken.add(bestIdx);
      wordScoreSum += bestSim;
      exactOrCloseWords += 0.65;
      return { word: displayWord, status: 'close' };
    }
    return { word: displayWord, status: 'missed' };
  });

  // Penalize extra unrelated spoken words lightly so rambling doesn't inflate word score
  const extraTokens = Math.max(0, spokenTokens.length - targetTokens.length);
  const wordDenominator = Math.max(1, targetTokens.length + extraTokens * 0.35);
  const wordMatchPct = Math.round(Math.min(100, (wordScoreSum / wordDenominator) * 100));

  const charSimPct = Math.round(tokenSimilarity(targetFolded, spokenFolded) * 100);
  const exactDiacriticMatch =
    normalizePhrase(cleanTarget, false) === normalizePhrase(cleanTranscript, false);

  let accuracyPct = Math.round(wordMatchPct * 0.6 + charSimPct * 0.4);
  if (exactDiacriticMatch) {
    accuracyPct = 100;
  }
  accuracyPct = Math.max(0, Math.min(100, accuracyPct));

  const matchedCount = wordResults.filter((w) => w.status === 'matched').length;
  const missedWords = wordResults.filter((w) => w.status === 'missed').map((w) => w.word);

  let suggestedRating: ReviewRating = 'Again';
  let verdict: PronunciationEvaluationResult['verdict'] = 'Needs another try';
  let feedback = '';

  if (accuracyPct >= 90) {
    suggestedRating = 'Easy';
    verdict = 'Excellent match';
    feedback =
      matchedCount === wordResults.length
        ? 'Clear pronunciation across every word in the phrase.'
        : `Strong delivery (${matchedCount}/${wordResults.length} words matched cleanly).`;
  } else if (accuracyPct >= 72) {
    suggestedRating = 'Good';
    verdict = 'Good match';
    feedback =
      missedWords.length > 0
        ? `Good phrasing overall. Watch pronunciation on: ${missedWords.join(', ')}.`
        : 'Recognizable delivery with minor timing or syllable differences.';
  } else if (accuracyPct >= 45) {
    suggestedRating = 'Hard';
    verdict = 'Close — keep practicing';
    feedback =
      missedWords.length > 0
        ? `Partially matched (${Math.round(exactOrCloseWords)}/${wordResults.length} words). Listen at 0.7x and retry: ${missedWords.join(', ')}.`
        : 'Partially matched. Try speaking a bit more slowly and enunciating each syllable.';
  } else {
    suggestedRating = 'Again';
    verdict = 'Needs another try';
    feedback =
      'Low phrase match detected. Play the reference audio at 0.7x speed and record again.';
  }

  return {
    targetPhrase: cleanTarget,
    transcript: cleanTranscript,
    accuracyPct,
    wordMatchPct,
    suggestedRating,
    verdict,
    feedback,
    wordResults,
  };
}
