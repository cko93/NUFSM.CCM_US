import { TextArea } from '@astryxdesign/core/TextArea';
import { useState } from 'react';

export default function TextAreaDemo() {
  const [notes, setNotes] = useState('');
  return <TextArea label="Practice notes" value={notes} onChange={setNotes} rows={3} />;
}
