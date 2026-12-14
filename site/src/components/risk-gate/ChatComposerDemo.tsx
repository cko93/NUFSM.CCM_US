import { ChatComposer, ChatComposerInput } from '@astryxdesign/core/Chat';
import { useState } from 'react';

export default function ChatComposerDemo() {
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);

  return (
    <div>
      <ChatComposer
        value={message}
        onChange={setMessage}
        onSubmit={() => {
          setMessage('');
          setSent(true);
        }}
        input={<ChatComposerInput label="Practice message" placeholder="Type a practice message" />}
      />
      <p role="status">{sent ? 'Practice message submitted locally.' : ''}</p>
    </div>
  );
}
