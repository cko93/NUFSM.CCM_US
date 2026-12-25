// Secondary dialogs, split from the initial registry bundle and loaded on demand when a dialog opens.
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Field } from '@astryxdesign/core/Field';
import { Heading } from '@astryxdesign/core/Heading';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useId, useState, type ReactNode } from 'react';
import { COHORTS } from '../../lib/registry/framework.ts';
import type { RegistryStore } from '../../lib/registry/store.ts';

export type DialogRequest =
  | { kind: 'add' }
  | { kind: 'code'; name: string; code: string }
  | { kind: 'edit-code'; id: string; name: string }
  | {
    kind: 'confirm';
    title: string;
    description: string;
    actionLabel: string;
    cancelLabel: string;
    onAction: () => void;
  };

interface Props {
  store: RegistryStore;
  request: DialogRequest | null;
  onRequest: (request: DialogRequest | null) => void;
}

export default function RegistryDialogs({ store, request, onRequest }: Props) {
  const close = () => onRequest(null);
  const confirm = request?.kind === 'confirm' ? request : null;
  return (
    <>
      <Modal isOpen={request?.kind === 'add'} title="Add fellow" onClose={close}>
        {request?.kind === 'add' && <AddFellow store={store} onRequest={onRequest} />}
      </Modal>
      <Modal isOpen={request?.kind === 'code'} title="Access code" onClose={close}>
        {request?.kind === 'code' && <ShowCode name={request.name} code={request.code} onClose={close} />}
      </Modal>
      <Modal isOpen={request?.kind === 'edit-code'} title="Edit access code" onClose={close}>
        {request?.kind === 'edit-code' && <EditCode store={store} id={request.id} name={request.name} onRequest={onRequest} />}
      </Modal>
      <AlertDialog
        isOpen={Boolean(confirm)}
        onOpenChange={(open) => { if (!open) close(); }}
        title={confirm?.title ?? ''}
        description={confirm?.description ?? ''}
        actionLabel={confirm?.actionLabel ?? ''}
        actionVariant="destructive"
        cancelLabel={confirm?.cancelLabel}
        onAction={() => {
          close();
          confirm?.onAction();
        }}
      />
    </>
  );
}

function Modal({ isOpen, title, onClose, children }: {
  isOpen: boolean; title: string; onClose: () => void; children: ReactNode;
}) {
  const titleId = useId();
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={(open) => { if (!open) onClose(); }}
      purpose="form"
      width={440}
      padding={5}
      aria-labelledby={titleId}
    >
      <div className="registry-dialog">
        <Heading level={2}><span id={titleId}>{title}</span></Heading>
        {children}
      </div>
    </Dialog>
  );
}

function AddFellow({ store, onRequest }: { store: RegistryStore; onRequest: Props['onRequest'] }) {
  const [name, setName] = useState('');
  const [cohort, setCohort] = useState<string>(COHORTS[0]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const cohortId = useId();

  const submit = async (event: { preventDefault(): void }) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = await store.addFellow(name, cohort);
    setBusy(false);
    if (result.ok) onRequest({ kind: 'code', name: result.fellow.name, code: result.fellow.code });
    else setError(result.error);
  };

  return (
    <form className="registry-form" onSubmit={submit} noValidate>
      {error && <Banner status="error" title={error} />}
      <TextInput label="Name" value={name} onChange={setName} placeholder="e.g., J. Rivera" isRequired hasAutoFocus />
      <Field label="Cohort" inputID={cohortId}>
        <select id={cohortId} className="registry-select" value={cohort} onChange={(event) => setCohort(event.target.value)}>
          {COHORTS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </Field>
      <div className="registry-actions registry-actions-end">
        <Button label="Cancel" variant="secondary" onClick={() => onRequest(null)} />
        <Button type="submit" label="Save" variant="primary" isLoading={busy} />
      </div>
    </form>
  );
}

function ShowCode({ name, code, onClose }: { name: string; code: string; onClose: () => void }) {
  const [status, setStatus] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setStatus('Copied.');
    } catch {
      setStatus('Copy failed. Select the code and copy it manually.');
    }
  };
  return (
    <div className="registry-form">
      <p>
        Give this code to <strong>{name}</strong>. They enter it once on the <strong>Case Logbook</strong> page
        and stay signed in on that device.
      </p>
      <p className="registry-codebox">{code}</p>
      <p className="registry-fine" role="status">{status}</p>
      <div className="registry-actions registry-actions-end">
        <Button label="Copy" variant="secondary" onClick={copy} />
        <Button label="Done" variant="primary" onClick={onClose} />
      </div>
    </div>
  );
}

function EditCode({ store, id, name, onRequest }: {
  store: RegistryStore; id: string; name: string; onRequest: Props['onRequest'];
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: { preventDefault(): void }) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = await store.setCustomCode(id, code);
    setBusy(false);
    if (result.ok) onRequest({ kind: 'code', name, code: result.code });
    else setError(result.error);
  };

  return (
    <form className="registry-form" onSubmit={submit} noValidate>
      <p>
        Set a custom code for <strong>{name}</strong>. Their current code stops working the moment you save, so give
        them the new one. Longer is safer: this code is their entire login.
      </p>
      {error && <Banner status="error" title={error} />}
      <TextInput
        label="New code (12+ characters)"
        value={code}
        onChange={setCode}
        placeholder="e.g., RIVERA-POCUS-2026"
        autoComplete="off"
        hasSpellCheck={false}
        hasAutoFocus
      />
      <div className="registry-actions registry-actions-end">
        <Button label="Cancel" variant="secondary" onClick={() => onRequest(null)} />
        <Button type="submit" label="Save code" variant="primary" isLoading={busy} />
      </div>
    </form>
  );
}
