import { modules } from './modules.ts';
import { parseFeedback, type FeedbackSegment } from './quiz-feedback.ts';

export const chatBodyLimit = 32 * 1024;
export const chatMaxMessages = 10;
export const chatMessageLimit = 4000;

export type ChatRole = 'user' | 'assistant';

export interface ChatApiMessage {
  role: ChatRole;
  content: string;
}

export interface ChatTranscriptEntry {
  id: string;
  role: ChatRole;
  content: string;
  failed?: boolean;
}

export type ChatStatus =
  | 'empty'
  | 'ready'
  | 'sending'
  | 'response'
  | 'offline'
  | 'rate-limit'
  | 'unavailable';

export interface ChatState {
  status: ChatStatus;
  messages: ChatTranscriptEntry[];
  statusMessage: string | null;
  canRetry: boolean;
}

export type ChatResponsePart =
  | { type: 'text'; text: string; strong: boolean }
  | { type: 'link'; label: string; href: string; moduleNumber: string; strong: boolean; segments?: FeedbackSegment[] };

export type MessageValidation =
  | { ok: true; content: string }
  | { ok: false; message: string };

export interface ChatPayload {
  body: string;
  messages: ChatApiMessage[];
  byteLength: number;
}

const encoder = new TextEncoder();
const moduleByNumber = new Map(modules.map((entry) => [entry.number, entry]));
const moduleTokenPattern = /(\*\*)?\[([^\]]+)\]\(MODULE:(\d{2})\)(\*\*)?/g;

const emptyMessageError = 'Enter a POCUS question to send.';
const tooLongError = `This message is too long to send. Keep it within ${chatMessageLimit.toLocaleString()} characters and 32 KiB.`;
const offlineMessage = 'Could not reach the POCUS assistant. Check your connection and try again.';
const rateLimitMessage = 'Too many requests. Wait a minute and try again.';
const unavailableMessage = 'The POCUS assistant is unavailable right now. Browse the module directory or try again later.';

export function moduleHref(
  moduleNumber: string,
  baseUrl = '/NUFSM.CCM_US/',
  dev = false,
): string | undefined {
  const entry = moduleByNumber.get(moduleNumber);
  if (!entry) return undefined;
  const prefix = baseUrl.replace(/\/$/, '');
  const path = dev ? `modules/${entry.stem}` : `modules/${entry.stem}.html`;
  return `${prefix}/${path}`;
}

export function payloadByteLength(messages: ChatApiMessage[]): number {
  return encoder.encode(JSON.stringify({ messages })).byteLength;
}

export function validateChatMessage(
  draft: string,
  limitChars = chatMessageLimit,
  limitBytes = chatBodyLimit,
): MessageValidation {
  const content = draft.trim();
  if (!content) return { ok: false, message: emptyMessageError };
  if (draft.length > limitChars || payloadByteLength([{ role: 'user', content }]) > limitBytes) {
    return { ok: false, message: tooLongError };
  }
  return { ok: true, content };
}

export function buildChatPayload(
  history: ChatApiMessage[],
  limitBytes = chatBodyLimit,
  maxEntries = chatMaxMessages,
): ChatPayload | null {
  if (!history.length) return null;

  let entries = history.slice(-maxEntries);
  while (entries.length > 1 && entries[0].role !== 'user') {
    entries = entries.slice(1);
  }

  let body = JSON.stringify({ messages: entries });
  let byteLength = encoder.encode(body).byteLength;

  while (byteLength > limitBytes && entries.length > 1) {
    entries = entries.slice(1);
    while (entries.length > 1 && entries[0].role !== 'user') {
      entries = entries.slice(1);
    }
    body = JSON.stringify({ messages: entries });
    byteLength = encoder.encode(body).byteLength;
  }

  if (byteLength > limitBytes) return null;
  return { body, messages: entries, byteLength };
}

function pushProse(parts: ChatResponsePart[], text: string) {
  if (!text) return;
  for (const segment of parseFeedback(text)[0] ?? []) {
    parts.push({ type: 'text', text: segment.text, strong: segment.strong });
  }
}

// Parse returned assistant text strictly as data: recognize complete [Label](MODULE:XX)
// tokens first so internal **bold** formatting resolves cleanly, reuse parseFeedback for
// **bold** and line breaks, and validate module numbers against the manifest.
export function parseChatResponse(
  text: string,
  resolveModuleHref: (moduleNumber: string) => string | undefined = moduleHref,
): ChatResponsePart[][] {
  return text.split(/\r?\n/).map((line) => {
    const parts: ChatResponsePart[] = [];
    let last = 0;

    for (const match of line.matchAll(moduleTokenPattern)) {
      const index = match.index ?? 0;
      const openBold = Boolean(match[1]);
      const closeBold = Boolean(match[4]);
      const wrappedBold = openBold && closeBold;
      const prefixEnd = index + (openBold && !wrappedBold ? 2 : 0);
      const tokenEnd = index + match[0].length - (closeBold && !wrappedBold ? 2 : 0);

      pushProse(parts, line.slice(last, prefixEnd));

      const rawLabel = match[2];
      const moduleNumber = match[3];
      const innerSegments = (parseFeedback(rawLabel)[0] ?? []).map((seg) => ({
        text: seg.text,
        strong: wrappedBold || seg.strong,
      }));
      const plainLabel = innerSegments.map((seg) => seg.text).join('').trim();
      const href = resolveModuleHref(moduleNumber);

      if (href) {
        const fallback = moduleByNumber.get(moduleNumber);
        const label = plainLabel || (fallback ? `Module ${fallback.number} — ${fallback.title}` : `Module ${moduleNumber}`);
        const hasPartialBold = !wrappedBold && innerSegments.some((seg) => seg.strong) && innerSegments.some((seg) => !seg.strong);
        const allBold = wrappedBold || (innerSegments.length > 0 && innerSegments.every((seg) => seg.strong));
        parts.push({
          type: 'link',
          label,
          href,
          moduleNumber,
          strong: allBold,
          ...(hasPartialBold ? { segments: innerSegments } : undefined),
        });
      } else if (plainLabel) {
        for (const seg of innerSegments) {
          parts.push({ type: 'text', text: seg.text, strong: seg.strong });
        }
      }

      last = tokenEnd;
    }

    pushProse(parts, line.slice(last));
    return parts;
  });
}

type RequestOutcome =
  | { ok: true; text: string }
  | { ok: false; status: 'offline' | 'rate-limit' | 'unavailable'; message: string; canRetry: boolean };

async function requestChatReply(
  endpoint: string,
  body: string,
  fetcher: typeof fetch,
): Promise<RequestOutcome> {
  let response: Response;
  try {
    response = await fetcher(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
  } catch {
    return { ok: false, status: 'offline', message: offlineMessage, canRetry: true };
  }

  if (response.status === 429) {
    return { ok: false, status: 'rate-limit', message: rateLimitMessage, canRetry: true };
  }
  if (response.status === 413) {
    return { ok: false, status: 'unavailable', message: tooLongError, canRetry: false };
  }
  if (!response.ok) {
    return { ok: false, status: 'unavailable', message: unavailableMessage, canRetry: true };
  }

  try {
    const data: { text?: unknown } | null = await response.json();
    const reply = typeof data?.text === 'string' ? data.text.trim() : '';
    if (!reply) {
      return { ok: false, status: 'unavailable', message: unavailableMessage, canRetry: true };
    }
    return { ok: true, text: reply };
  } catch {
    return { ok: false, status: 'unavailable', message: unavailableMessage, canRetry: true };
  }
}

export interface ChatSession {
  getState: () => ChatState;
  send: (draft: string) => Promise<{ accepted: boolean; validationError?: string }>;
  retry: () => Promise<boolean>;
}

export function createChatSession(
  endpoint: string,
  onStateChange: (state: ChatState) => void,
  fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
): ChatSession {
  const messages: ChatTranscriptEntry[] = [];
  let pending = false;
  let nextId = 1;
  let state: ChatState = {
    status: 'empty',
    messages: [],
    statusMessage: null,
    canRetry: false,
  };

  function emit(next: Omit<ChatState, 'messages'>) {
    state = {
      ...next,
      messages: messages.map((entry) => ({ ...entry })),
    };
    onStateChange(state);
  }

  function apiHistoryFor(targetId: string): ChatApiMessage[] {
    const history: ChatApiMessage[] = [];
    for (const entry of messages) {
      if (entry.id === targetId) {
        history.push({ role: entry.role, content: entry.content });
        break;
      }
      if (!entry.failed) {
        history.push({ role: entry.role, content: entry.content });
      }
    }
    return history;
  }

  async function dispatch(target: ChatTranscriptEntry): Promise<void> {
    const payload = buildChatPayload(apiHistoryFor(target.id));
    if (!payload) {
      target.failed = true;
      emit({ status: 'unavailable', statusMessage: tooLongError, canRetry: false });
      return;
    }

    pending = true;
    target.failed = false;
    emit({ status: 'sending', statusMessage: null, canRetry: false });

    try {
      const outcome = await requestChatReply(endpoint, payload.body, fetcher);
      if (outcome.ok) {
        messages.push({ id: `chat-${nextId++}`, role: 'assistant', content: outcome.text });
        emit({ status: 'response', statusMessage: null, canRetry: false });
      } else {
        target.failed = true;
        emit({
          status: outcome.status,
          statusMessage: outcome.message,
          canRetry: outcome.canRetry,
        });
      }
    } finally {
      pending = false;
    }
  }

  return {
    getState: () => state,

    async send(draft: string) {
      if (pending) return { accepted: false };
      const check = validateChatMessage(draft);
      if (!check.ok) return { accepted: false, validationError: check.message };

      const entry: ChatTranscriptEntry = {
        id: `chat-${nextId++}`,
        role: 'user',
        content: check.content,
      };
      messages.push(entry);
      await dispatch(entry);
      return { accepted: true };
    },

    async retry() {
      if (pending || !state.canRetry) return false;
      const last = messages.at(-1);
      if (!last || last.role !== 'user' || !last.failed) return false;
      await dispatch(last);
      return true;
    },
  };
}
