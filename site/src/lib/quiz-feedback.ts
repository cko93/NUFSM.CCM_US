export const quizBodyLimit = 32 * 1024;
export const quizAnswerLimit = 4000; // The textarea counts UTF-16 code units; the byte check below is the backstop.

type QuizPair = { question: string; correctAnswer: string };
export type QuizState = { status: 'idle' } | {
  status: 'validation' | 'pending' | 'success' | 'network' | 'rate-limit' | 'unavailable';
  message: string;
};

const encoder = new TextEncoder();
const tooLarge = 'This answer is too large to send. Shorten it and try again.';
const unavailable: QuizState = {
  status: 'unavailable', message: 'Feedback is unavailable right now. Please try again later.',
};

export type FeedbackSegment = { text: string; strong: boolean };

// Legacy widget parity: **bold** and line breaks only; everything else stays literal text.
export function parseFeedback(text: string): FeedbackSegment[][] {
  return text.split(/\r?\n/).map((line) => {
    const segments: FeedbackSegment[] = [];
    let last = 0;
    for (const match of line.matchAll(/\*\*(.+?)\*\*/g)) {
      if (match.index > last) segments.push({ text: line.slice(last, match.index), strong: false });
      segments.push({ text: match[1], strong: true });
      last = match.index + match[0].length;
    }
    if (last < line.length) segments.push({ text: line.slice(last), strong: false });
    return segments;
  });
}

export function quizPair(questionText: string, answerText: string): QuizPair {
  return {
    question: questionText.trim(),
    correctAnswer: answerText.trim().replace(/^Answer\s*/i, ''),
  };
}

async function requestFeedback(endpoint: string, body: string, fetcher: typeof fetch): Promise<QuizState> {
  let response: Response;
  try {
    response = await fetcher(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
  } catch {
    return { status: 'network', message: 'Could not get feedback. Check your connection and try again.' };
  }

  if (response.status === 429) return { status: 'rate-limit', message: 'Too many requests. Wait a minute and try again.' };
  if (response.status === 413) return { status: 'validation', message: tooLarge };
  if (!response.ok) return unavailable;

  try {
    const data: { feedback?: unknown } | null = await response.json();
    const feedback = data?.feedback;
    return { status: 'success', message: typeof feedback === 'string' && feedback ? feedback : 'No feedback received.' };
  } catch {
    return unavailable;
  }
}

export function createQuizSubmission(
  endpoint: string,
  pair: QuizPair,
  show: (state: QuizState) => void,
  fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
) {
  let pending = false;

  return async (draft: string) => {
    if (pending) return;

    const userAnswer = draft.trim();
    if (!userAnswer) {
      show({ status: 'validation', message: 'Enter your answer to get feedback.' });
      return;
    }

    const body = JSON.stringify({ question: pair.question, correctAnswer: pair.correctAnswer, userAnswer });
    if (draft.length > quizAnswerLimit || encoder.encode(body).byteLength > quizBodyLimit) {
      show({ status: 'validation', message: tooLarge });
      return;
    }

    pending = true;
    try {
      show({ status: 'pending', message: 'Getting feedback…' });
      show(await requestFeedback(endpoint, body, fetcher));
    } finally {
      pending = false;
    }
  };
}
