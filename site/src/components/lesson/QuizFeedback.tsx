import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Fragment, useId, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createQuizSubmission, parseFeedback, quizAnswerLimit, quizPair, type QuizState } from '../../lib/quiz-feedback.ts';

interface Props {
  endpoint: string;
  questionText: string;
  answerText: string;
}

function FeedbackText({ text }: { text: string }) {
  return (
    <span className="quiz-feedback-message">
      {parseFeedback(text).map((line, row) => (
        <Fragment key={row}>
          {row > 0 && <br />}
          {line.map((part, index) => part.strong ? <strong key={index}>{part.text}</strong> : part.text)}
        </Fragment>
      ))}
    </span>
  );
}

function QuizFeedback({ endpoint, questionText, answerText }: Props) {
  const [draft, setDraft] = useState('');
  const [state, setState] = useState<QuizState>({ status: 'idle' });
  const [submit] = useState(() => createQuizSubmission(endpoint, quizPair(questionText, answerText), setState));
  const counterId = useId();
  const pending = state.status === 'pending';
  const invalid = state.status === 'validation';
  const retry = state.status === 'network' || state.status === 'rate-limit' || state.status === 'unavailable';

  return (
    <form className="quiz-feedback-form" noValidate onSubmit={(event) => {
      event.preventDefault();
      void submit(draft);
    }}>
      <TextArea
        label="Your answer"
        value={draft}
        onChange={(value) => {
          setDraft(value);
          setState({ status: 'idle' });
        }}
        rows={3}
        width="100%"
        htmlMaxLength={quizAnswerLimit}
        aria-describedby={counterId}
        isRequired
        isReadOnly={pending}
        status={invalid ? { type: 'error' } : undefined}
      />
      <small id={counterId}>{draft.length.toLocaleString()} / {quizAnswerLimit.toLocaleString()} characters</small>
      <Button type="submit" label={retry ? 'Retry' : 'Get feedback'} isLoading={pending} variant="primary" />
      <div aria-live="polite" aria-atomic="true">
        {state.status !== 'idle' && !pending && (
          <Banner
            status={state.status === 'success' ? 'success' : 'warning'}
            title={state.status === 'success' ? 'Feedback' : state.message}
            description={state.status === 'success' ? <FeedbackText text={state.message} /> : undefined}
          />
        )}
      </div>
    </form>
  );
}

export function mountQuizFeedback(host: HTMLElement, endpoint: string, questionText: string, answerText: string) {
  const root = createRoot(host);
  flushSync(() => root.render(<QuizFeedback endpoint={endpoint} questionText={questionText} answerText={answerText} />));
}
