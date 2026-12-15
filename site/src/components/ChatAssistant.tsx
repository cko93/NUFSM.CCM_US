import { Button } from '@astryxdesign/core/Button';
import {
  ChatComposer,
  ChatComposerInput,
  ChatMessage,
  ChatMessageList,
  type ChatComposerInputHandle,
} from '@astryxdesign/core/Chat';
import { Dialog } from '@astryxdesign/core/Dialog';
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import {
  chatMessageLimit,
  createChatSession,
  moduleHref,
  parseChatResponse,
  validateChatMessage,
  type ChatState,
  type ChatStatus,
} from '../lib/chat-assistant.ts';

export interface ChatMountOptions {
  endpoint: string;
  modulesHref: string;
  baseUrl: string;
  dev: boolean;
  trigger: HTMLButtonElement;
}

export interface ChatController {
  open: () => void;
  close: () => void;
}

const phoneMediaQuery = '(max-width: 47.99rem)';
const desktopPanelPosition = { top: 16, end: 16, bottom: 16 } as const;
const desktopPanelStyle = { height: 'calc(100dvh - 2rem)' } as const;

function useIsPhone(): boolean {
  const [isPhone, setIsPhone] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(phoneMediaQuery).matches : false,
  );

  useEffect(() => {
    const media = window.matchMedia(phoneMediaQuery);
    const update = () => setIsPhone(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  return isPhone;
}

function useVisualViewportHeight(active: boolean): number | null {
  const [height, setHeight] = useState<number | null>(null);

  useEffect(() => {
    if (!active || typeof window === 'undefined' || !window.visualViewport) {
      setHeight(null);
      return;
    }
    const vv = window.visualViewport;
    const update = () => setHeight(Math.round(vv.height));
    update();
    vv.addEventListener('resize', update);
    return () => vv.removeEventListener('resize', update);
  }, [active]);

  return height;
}

function errorTitle(status: ChatStatus): string {
  switch (status) {
    case 'offline':
      return 'Connection problem';
    case 'rate-limit':
      return 'Rate limit reached';
    default:
      return 'Assistant unavailable';
  }
}

function AssistantMessageText({
  text,
  resolveModuleHref,
  onLinkClick,
}: {
  text: string;
  resolveModuleHref: (moduleNumber: string) => string | undefined;
  onLinkClick: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const lines = useMemo(
    () => parseChatResponse(text, resolveModuleHref),
    [text, resolveModuleHref],
  );

  return (
    <span className="chat-message-text">
      {lines.map((line, row) => (
        <Fragment key={row}>
          {row > 0 && <br />}
          {line.map((part, index) => {
            if (part.type === 'link') {
              return (
                <a key={index} className="chat-link" href={part.href} onClick={onLinkClick}>
                  {part.segments
                    ? part.segments.map((seg, i) => (seg.strong ? <strong key={i}>{seg.text}</strong> : seg.text))
                    : part.strong
                      ? <strong>{part.label}</strong>
                      : part.label}
                </a>
              );
            }
            return part.strong ? <strong key={index}>{part.text}</strong> : part.text;
          })}
        </Fragment>
      ))}
    </span>
  );
}

interface ChatAssistantProps extends ChatMountOptions {
  registerController: (controller: ChatController) => void;
}

function ChatAssistant({
  endpoint,
  modulesHref,
  baseUrl,
  dev,
  trigger,
  registerController,
}: ChatAssistantProps) {
  const [isOpen, setIsOpen] = useState(true);
  const [draft, setDraft] = useState('');
  const [submitValidationError, setSubmitValidationError] = useState<string | null>(null);
  const [state, setState] = useState<ChatState>({
    status: 'empty',
    messages: [],
    statusMessage: null,
    canRetry: false,
  });

  const [session] = useState(() => createChatSession(endpoint, setState));
  const isPhone = useIsPhone();
  const viewportHeight = useVisualViewportHeight(isPhone && isOpen);
  const counterId = useId();
  const titleId = useId();
  const composerLabelId = useId();
  const inputHandleRef = useRef<ChatComposerInputHandle>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(true);
  const skipNextTriggerFocusRef = useRef(false);

  const resolveModuleHref = useCallback(
    (moduleNumber: string) => moduleHref(moduleNumber, baseUrl, dev),
    [baseUrl, dev],
  );

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      setIsOpen(nextOpen);
      trigger.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    },
    [trigger],
  );

  useEffect(() => {
    registerController({
      open: () => handleOpenChange(true),
      close: () => handleOpenChange(false),
    });
  }, [handleOpenChange, registerController]);

  useEffect(() => {
    trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    if (wasOpenRef.current && !isOpen) {
      if (skipNextTriggerFocusRef.current) {
        skipNextTriggerFocusRef.current = false;
      } else if (trigger.isConnected && document.activeElement !== trigger) {
        trigger.focus();
      }
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, trigger]);

  useEffect(() => {
    if (!isOpen) return;
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [isOpen, state.messages.length, state.status]);

  const handleInternalLinkClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      const target = new URL(event.currentTarget.href, window.location.href);
      if (target.origin !== window.location.origin || target.pathname !== window.location.pathname) {
        return;
      }
      // Close the modal before same-document navigation so the target page is not trapped inert.
      skipNextTriggerFocusRef.current = true;
      handleOpenChange(false);
      if (target.hash) {
        const targetId = decodeURIComponent(target.hash.slice(1));
        requestAnimationFrame(() => {
          const el = document.getElementById(targetId);
          if (!el) return;
          if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
          el.focus();
          el.scrollIntoView();
        });
      }
    },
    [handleOpenChange],
  );

  const sending = state.status === 'sending';
  const draftCheck = draft.length > 0 ? validateChatMessage(draft) : null;
  const overLimitMessage = draftCheck && !draftCheck.ok ? draftCheck.message : null;
  const composerStatusMessage = overLimitMessage ?? submitValidationError;
  const overLimit = Boolean(overLimitMessage);
  const hasError = !sending && (
    state.status === 'offline' || state.status === 'rate-limit' || state.status === 'unavailable'
  );

  // Single announcement owner per state:
  // - sending / retry in-flight: Astryx Button (isLoading) announces "Loading" once.
  // - response: ChatMessageList (role="log") announces the assistant message once.
  // - validation: ChatComposer status announces once via useAnnounceRenderedText.
  // - offline / rate-limit / unavailable: persistent visually hidden status region announces once.
  const errorAnnouncement = hasError && state.statusMessage
    ? `${errorTitle(state.status)}. ${state.statusMessage}`
    : '';

  const effectiveState: ChatStatus = sending
    ? 'sending'
    : hasError
      ? state.status
      : state.messages.length === 0
        ? (draft.trim().length > 0 && !overLimit ? 'ready' : 'empty')
        : state.status === 'response' && draft.trim().length === 0
          ? 'response'
          : 'ready';

  const handleSubmit = useCallback(
    async (rawDraft: string) => {
      if (sending) return;
      const check = validateChatMessage(rawDraft);
      if (!check.ok) {
        setSubmitValidationError(check.message);
        return;
      }
      setSubmitValidationError(null);
      setDraft('');
      await session.send(check.content);
    },
    [sending, session],
  );

  const handleComposerKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== 'Enter' || event.shiftKey) return;
      const nativeEvent = event.nativeEvent as globalThis.KeyboardEvent & { keyCode?: number };
      if (nativeEvent.isComposing || nativeEvent.keyCode === 229) return;
      event.preventDefault();
      const current = inputHandleRef.current?.getValue() ?? draft;
      void handleSubmit(current);
    },
    [draft, handleSubmit],
  );

  const handleRetry = useCallback(() => {
    inputHandleRef.current?.focus();
    void session.retry();
  }, [session]);

  const lastMessageId = state.messages.at(-1)?.id;
  const dialogStyle = isPhone
    ? (viewportHeight ? { height: `${viewportHeight}px`, maxHeight: `${viewportHeight}px` } : undefined)
    : desktopPanelStyle;

  const emptyState = (
    <div className="chat-empty-state">
      <p className="chat-greeting">
        Ask a critical care POCUS question to find the most relevant curriculum module.
      </p>
      <p className="chat-example">
        For example: &ldquo;How do I assess for cardiac tamponade?&rdquo; or &ldquo;What is the BLUE protocol?&rdquo;
      </p>
      <p className="chat-directory-link">
        <a className="chat-link" href={modulesHref} onClick={handleInternalLinkClick}>
          Browse all 9 modules
        </a>
      </p>
    </div>
  );

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={handleOpenChange}
      aria-labelledby={titleId}
      variant={isPhone ? 'fullscreen' : 'standard'}
      width={isPhone ? undefined : 420}
      maxHeight={isPhone ? undefined : 'calc(100dvh - 2rem)'}
      position={isPhone ? undefined : desktopPanelPosition}
      style={dialogStyle}
      purpose="info"
      padding={isPhone ? undefined : 4}
    >
      <div className="chat-dialog-shell" data-chat-state={effectiveState}>
        <header className="chat-header">
          <div className="chat-header-copy">
            <h2 id={titleId} className="chat-title" tabIndex={-1} data-autofocus="dialog-title">
              POCUS assistant
            </h2>
            <p className="chat-subtitle">Educational guide to the 9 curriculum modules</p>
          </div>
          <Button
            type="button"
            label="Close"
            variant="ghost"
            size="sm"
            onClick={() => handleOpenChange(false)}
          />
        </header>
        <p className="chat-privacy-note">
          Educational use only. Do not enter patient names, MRNs, or other patient identifiers.
        </p>

        <div className="chat-messages-scroll" ref={scrollContainerRef}>
          <ChatMessageList
            density="compact"
            align="top"
            emptyState={emptyState}
            aria-label="Conversation with POCUS assistant"
          >
            {state.messages.length > 0
              ? state.messages.map((entry) => (
                  <ChatMessage
                    key={entry.id}
                    sender={entry.role}
                    name={entry.role === 'assistant' ? 'POCUS assistant' : 'You'}
                    metadata={
                      entry.failed && (!state.canRetry || entry.id !== lastMessageId)
                        ? 'Not sent'
                        : undefined
                    }
                  >
                    <div className="chat-bubble" data-sender={entry.role}>
                      {entry.role === 'assistant' ? (
                        <AssistantMessageText
                          text={entry.content}
                          resolveModuleHref={resolveModuleHref}
                          onLinkClick={handleInternalLinkClick}
                        />
                      ) : (
                        <span className="chat-message-text">{entry.content}</span>
                      )}
                    </div>
                  </ChatMessage>
                ))
              : null}
          </ChatMessageList>
        </div>

        <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
          {errorAnnouncement}
        </div>

        {hasError && state.statusMessage && (
          <div className="chat-error-banner">
            <div className="chat-error-copy">
              <strong className="chat-error-title">{errorTitle(state.status)}</strong>
              <span className="chat-banner-description">
                {state.statusMessage}{' '}
                <a className="chat-link" href={modulesHref} onClick={handleInternalLinkClick}>
                  Browse module directory
                </a>
              </span>
            </div>
            {state.canRetry && (
              <Button
                type="button"
                label="Retry"
                variant="secondary"
                size="sm"
                onClick={handleRetry}
              />
            )}
          </div>
        )}

        <div className="chat-composer-region">
          <span id={composerLabelId} className="chat-composer-label">
            Ask a POCUS question
          </span>
          <ChatComposer
            value={draft}
            onChange={(value) => {
              setDraft(value);
              setSubmitValidationError(null);
            }}
            onSubmit={(value) => {
              void handleSubmit(value);
            }}
            density="compact"
            elevation="none"
            status={composerStatusMessage ? { type: 'error', message: composerStatusMessage } : undefined}
            input={
              <ChatComposerInput
                handleRef={inputHandleRef}
                label="Ask a POCUS question"
                placeholder="e.g. How do I assess for tamponade?"
                maxRows={isPhone ? 3 : 4}
                isDisabled={sending}
                pasteAsToken={false}
                hasHistory={false}
                aria-describedby={counterId}
                onKeyDown={handleComposerKeyDown}
              />
            }
            footerActions={
              <small
                id={counterId}
                className="chat-char-count"
                data-over-limit={overLimit ? '' : undefined}
              >
                {draft.length.toLocaleString()} / {chatMessageLimit.toLocaleString()} characters
              </small>
            }
            sendButton={
              <Button
                type="button"
                label="Send"
                variant="primary"
                size="md"
                isLoading={sending}
                onClick={() => void handleSubmit(inputHandleRef.current?.getValue() ?? draft)}
              />
            }
          />
        </div>
      </div>
    </Dialog>
  );
}

export function mountChatAssistant(host: HTMLElement, options: ChatMountOptions): ChatController {
  let controller: ChatController = {
    open: () => {},
    close: () => {},
  };

  const root = createRoot(host);
  flushSync(() => {
    root.render(
      <ChatAssistant
        {...options}
        registerController={(next) => {
          controller = next;
        }}
      />,
    );
  });

  return {
    open: () => controller.open(),
    close: () => controller.close(),
  };
}
