import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { CheckboxList, CheckboxListItem } from '@astryxdesign/core/CheckboxList';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Field } from '@astryxdesign/core/Field';
import { Heading } from '@astryxdesign/core/Heading';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
  Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore,
} from 'react';
import {
  draftFromEntry, fellowOptions, filterCases, identityKey, localDate, domainProgress, resolveApiBase, validateDraft,
  type CaseEntry, type DraftErrors, type EntryDraft, type HistoryFilters, type Identity,
} from '../../lib/logbook/core.ts';
import { domainById, domains, parseHints, type LogbookHints } from '../../lib/logbook/domains.ts';
import {
  browserDeps, createLogbookStore, probeStorage, type LogbookStore, type Snapshot,
} from '../../lib/logbook/store.ts';

export interface LogbookProps {
  apiBase: string;
  curriculumHref: string;
  /** Module page URL with `{stem}` in place of the module stem. */
  moduleHrefTemplate: string;
  aboutHref: string;
}

const ConfirmDialog = lazy(() => import('./ConfirmDialogs.tsx'));

const bootSnapshot: Snapshot = {
  phase: 'booting', me: null, cases: [], queuedIds: new Set(), pendingCount: 0, rejected: [], foreignPending: false,
  sync: 'idle', retryAt: null, lastSyncedAt: null, signInError: null, notice: null, storageBlocked: false,
};
const noopSubscribe = () => () => undefined;
const domainOptions = domains.map(({ id, name }) => ({ value: id, label: name }));
const supervisionOptions = [
  { value: '', label: 'Proctored and independent' },
  { value: '1', label: 'Proctored only' },
  { value: '0', label: 'Independent only' },
];
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const time = (value: number) => new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function NativeSelect({ label, options, value, onChange, isRequired, error }: {
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  isRequired?: boolean;
  error?: string;
}) {
  const id = useId();
  return (
    <Field label={label} inputID={id} isRequired={isRequired} status={error ? { type: 'error', message: error } : undefined}>
      <select
        id={id}
        className="logbook-select"
        value={value}
        required={isRequired}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-status` : undefined}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </Field>
  );
}

function emptyDraft(domain: string | null): EntryDraft {
  return {
    date: localDate(), domain: domain ?? domains[0].id, views: [], setting: '', findings: '', supervisor: '', proctored: false,
  };
}

function useLogbook(apiBase: string): [LogbookStore | null, Snapshot] {
  const [store, setStore] = useState<LogbookStore | null>(null);
  useEffect(() => {
    const storage = probeStorage();
    const created = createLogbookStore(browserDeps(resolveApiBase(storage, apiBase), storage));
    setStore(created);
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea === null || event.storageArea === storage) created.handleStorage(event.key);
    };
    const onOnline = () => created.handleOnline();
    window.addEventListener('storage', onStorage);
    window.addEventListener('online', onOnline);
    void created.start();
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('online', onOnline);
      created.destroy();
    };
  }, [apiBase]);
  const snapshot = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    store ? store.getSnapshot : () => bootSnapshot,
    () => bootSnapshot,
  );
  return [store, snapshot];
}

type Confirm =
  | { kind: 'delete'; entry: CaseEntry }
  | { kind: 'sign-out' }
  | null;

export default function Logbook({ apiBase, curriculumHref, moduleHrefTemplate, aboutHref }: LogbookProps) {
  const [store, snapshot] = useLogbook(apiBase);
  const [hints, setHints] = useState<LogbookHints>({ domain: null, from: null });
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [editing, setEditing] = useState<CaseEntry | null>(null);
  const formHeading = useRef<HTMLHeadingElement>(null);
  const { phase, me, notice } = snapshot;
  const identity = identityKey(me);

  useEffect(() => setHints(parseHints(window.location.search)), []);
  // Sign-out or a different account always clears an edit in progress.
  useEffect(() => setEditing(null), [identity]);

  useEffect(() => {
    if (!store || !notice || notice.tone === 'warning' || notice.tone === 'error') return;
    const timer = setTimeout(() => store.clearNotice(notice.id), 8000);
    return () => clearTimeout(timer);
  }, [store, notice]);

  const startEdit = useCallback((entry: CaseEntry) => {
    setEditing(entry);
    requestAnimationFrame(() => {
      formHeading.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      formHeading.current?.focus({ preventScroll: true });
    });
  }, []);

  const returnLinks = (
    <nav className="logbook-return" aria-label="Return to the curriculum">
      <a href={curriculumHref}>Curriculum</a>
      {hints.from && (
        <a href={moduleHrefTemplate.replace('{stem}', hints.from.stem)}>
          Back to Module {hints.from.number}: {hints.from.title}
        </a>
      )}
    </nav>
  );

  let body;
  if (!store || phase === 'booting') {
    body = <p className="logbook-loading" role="status">Loading your logbook…</p>;
  } else if (!me) {
    body = <SignIn store={store} snapshot={snapshot} aboutHref={aboutHref} />;
  } else {
    body = (
      <>
        <AccountBar
          me={me}
          snapshot={snapshot}
          onRetry={() => store.retry()}
          onSignOut={() => setConfirm({ kind: 'sign-out' })}
        />
        {me.role === 'fellow' && (
          <>
            <LogForm
              key={`${identity}:${editing?.id ?? 'new'}`}
              store={store}
              editing={editing}
              defaultDomain={hints.domain}
              headingRef={formHeading}
              onDone={() => setEditing(null)}
            />
            <Progress cases={snapshot.cases} />
          </>
        )}
        <History
          key={identity ?? 'none'}
          snapshot={snapshot}
          initialDomain={hints.domain}
          onEdit={startEdit}
          onDelete={(entry) => setConfirm({ kind: 'delete', entry })}
          editingId={editing?.id ?? null}
        />
        <Rejected snapshot={snapshot} />
        <Tools store={store} snapshot={snapshot} />
      </>
    );
  }

  return (
    <div className="logbook">
      <header className="logbook-header">
        {returnLinks}
        <Heading level={1}>Case Logbook</Heading>
        <p className="logbook-lede">
          Log the bedside scans you perform. Proctored scans count toward your sign-off targets in the Competency Registry.
        </p>
      </header>
      <div className="logbook-notices" aria-live="polite">
        {notice && (
          <Banner
            key={notice.id}
            status={notice.tone === 'success' ? 'success' : notice.tone}
            title={notice.text}
            isDismissable
            dismissLabel="Dismiss message"
            onDismiss={() => store?.clearNotice(notice.id)}
          />
        )}
      </div>
      {body}
      {store && (
        <Suspense fallback={null}>
          <ConfirmDialog
            isOpen={confirm?.kind === 'delete'}
            title="Delete this case?"
            description={confirm?.kind === 'delete'
              ? `The ${domainById(confirm.entry.domain)?.shortName ?? confirm.entry.domain} scan from ${confirm.entry.date} will be removed from your logbook and the registry count.`
              : ''}
            actionLabel="Delete case"
            cancelLabel="Keep case"
            isDestructive
            onCancel={() => setConfirm(null)}
            onAction={() => {
              if (confirm?.kind === 'delete') {
                if (editing?.id === confirm.entry.id) setEditing(null);
                store.deleteCase(confirm.entry.id);
              }
              setConfirm(null);
            }}
          />
          <ConfirmDialog
            isOpen={confirm?.kind === 'sign-out'}
            title={snapshot.pendingCount ? 'Sign out with unsynced changes?' : 'Sign out on this device?'}
            description={signOutWarning(snapshot)}
            actionLabel="Sign out"
            cancelLabel="Stay signed in"
            isDestructive={snapshot.pendingCount > 0}
            onCancel={() => setConfirm(null)}
            onAction={() => {
              setConfirm(null);
              setEditing(null);
              store.signOut();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

function signOutWarning(snapshot: Snapshot): string {
  const { pendingCount, storageBlocked } = snapshot;
  if (!pendingCount) return 'You will need your access code to sign in again.';
  const changes = plural(pendingCount, 'change');
  const one = pendingCount === 1;
  if (storageBlocked) {
    return `${changes} ${one ? 'has' : 'have'} not reached the server, and this browser is not saving data. Signing out now loses ${one ? 'it' : 'them'}. Stay signed in until ${one ? 'it syncs' : 'they sync'}.`;
  }
  return `${changes} ${one ? 'has' : 'have'} not reached the server yet. ${one ? 'It stays on this device, but only syncs' : 'They stay on this device, but only sync'} after you sign in again here with the same access code. Signing out on a shared computer leaves ${one ? 'it' : 'them'} on that computer.`;
}

function SignIn({ store, snapshot, aboutHref }: { store: LogbookStore; snapshot: Snapshot; aboutHref: string }) {
  const [code, setCode] = useState('');
  const checking = snapshot.phase === 'checking';
  const waitingOffline = checking && (snapshot.sync === 'offline' || snapshot.sync === 'rate-limited');

  if (waitingOffline) {
    return (
      <Card padding={4}>
        <Banner
          status="warning"
          title="Can’t reach the server to check your saved access code"
          description={snapshot.retryAt ? `Trying again at ${time(snapshot.retryAt)}.` : 'Trying again shortly.'}
        />
        <div className="logbook-actions">
          <Button label="Try again now" onClick={() => store.retry()} isDisabled={snapshot.sync === 'rate-limited'} />
          <Button label="Use a different code" variant="secondary" onClick={() => store.signOut()} />
        </div>
      </Card>
    );
  }

  const submit = (event: { preventDefault(): void }) => {
    event.preventDefault();
    void store.signIn(code);
  };
  return (
    <Card padding={4}>
      <form className="logbook-signin" onSubmit={submit} noValidate>
        <Heading level={2}>Sign in</Heading>
        <p>
          Enter the access code your program director gave you. It identifies you, so there is no username or password.
          Lost it? Your program director can read it back or issue a new one from the Competency Registry.
        </p>
        {snapshot.signInError && <Banner status="error" title={snapshot.signInError} />}
        <TextInput
          label="Access code"
          value={code}
          onChange={setCode}
          autoComplete="off"
          hasSpellCheck={false}
          isRequired
          isDisabled={checking}
          status={snapshot.signInError ? { type: 'error' } : undefined}
        />
        <div className="logbook-actions">
          <Button type="submit" label={checking ? 'Checking access code…' : 'Sign in'} variant="primary" isLoading={checking} />
        </div>
        <p className="logbook-fine">
          Faculty can sign in with the faculty code for a read-only view of every fellow’s log. <a href={aboutHref}>About these tools</a>
        </p>
      </form>
    </Card>
  );
}

function syncText(snapshot: Snapshot): string {
  const { pendingCount, sync, retryAt, lastSyncedAt } = snapshot;
  const queued = pendingCount ? `${plural(pendingCount, 'change')} queued on this device` : '';
  const retry = retryAt ? ` Retrying at ${time(retryAt)}.` : '';
  if (sync === 'syncing') return pendingCount ? `Syncing ${plural(pendingCount, 'change')}…` : 'Syncing…';
  if (sync === 'rate-limited') return `${queued || 'Server is busy'}. The server asked us to wait.${retry}`;
  if (sync === 'offline') return `${queued || 'Offline. Showing the last copy saved on this device'}.${retry}`;
  if (pendingCount) return `${queued}. Waiting to sync.`;
  return lastSyncedAt ? `All changes saved to the server at ${time(lastSyncedAt)}.` : 'All changes saved to the server.';
}

function AccountBar({ me, snapshot, onRetry, onSignOut }: {
  me: Identity; snapshot: Snapshot; onRetry: () => void; onSignOut: () => void;
}) {
  const problem = snapshot.sync === 'offline' || snapshot.sync === 'rate-limited';
  return (
    <section className="logbook-account" aria-label="Account and sync status">
      <div>
        <p className="logbook-who">
          {me.role === 'fellow' ? <>Signed in as <strong>{me.fellow.name}</strong> · {me.fellow.cohort}</> : <>Faculty view · read-only</>}
        </p>
        <p className={`logbook-sync${problem || snapshot.pendingCount ? ' is-pending' : ''}`} role="status">
          {syncText(snapshot)}
        </p>
      </div>
      <div className="logbook-actions">
        {(problem || snapshot.pendingCount > 0) && (
          <Button
            label="Retry sync"
            variant="secondary"
            onClick={onRetry}
            isLoading={snapshot.sync === 'syncing'}
            isDisabled={snapshot.sync === 'rate-limited'}
          />
        )}
        <Button label="Sign out" variant="ghost" onClick={onSignOut} />
      </div>
      {snapshot.storageBlocked && (
        <Banner
          status="warning"
          title="This browser is not saving logbook data"
          description="Cases you log while offline are lost if you close this page before they sync."
        />
      )}
      {snapshot.foreignPending && (
        <Banner
          status="info"
          title="Unsynced changes from another sign-in are held on this device"
          description="They are not shown or sent. They sync when the person who made them signs in here again."
        />
      )}
    </section>
  );
}

function LogForm({ store, editing, defaultDomain, headingRef, onDone }: {
  store: LogbookStore;
  editing: CaseEntry | null;
  defaultDomain: string | null;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState<EntryDraft>(() => editing ? draftFromEntry(editing) : emptyDraft(defaultDomain));
  const [errors, setErrors] = useState<DraftErrors>({});
  const dateId = useId();
  const domain = domainById(draft.domain);
  const viewChoices = useMemo(() => {
    const listed = domain?.views ?? [];
    return [...listed, ...draft.views.filter((view) => !listed.includes(view))];
  }, [domain, draft.views]);

  // Preselect a curriculum domain hint for a new entry; the field stays editable.
  useEffect(() => {
    if (!editing && defaultDomain) setDraft((current) => current.views.length ? current : { ...current, domain: defaultDomain });
  }, [defaultDomain, editing]);

  const update = <K extends keyof EntryDraft>(key: K, value: EntryDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const submit = (event: { preventDefault(): void }) => {
    event.preventDefault();
    const found = validateDraft(draft);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      requestAnimationFrame(() => {
        document.querySelector<HTMLElement>(`[data-field="${first}"] input, [data-field="${first}"] textarea, [data-field="${first}"] select`)?.focus();
      });
      return;
    }
    if (store.saveCase(draft, editing?.id ?? null)) {
      setDraft(emptyDraft(defaultDomain));
      setErrors({});
      onDone();
    }
  };

  const status = (message?: string) => message ? { type: 'error' as const, message } : undefined;
  return (
    <section className="logbook-section" id="log-a-scan" aria-labelledby="log-a-scan-heading">
      <h2 className="logbook-h2" id="log-a-scan-heading" ref={headingRef} tabIndex={-1}>
        {editing ? `Edit scan from ${editing.date}` : 'Log a scan'}
      </h2>
      <Banner
        status="warning"
        title="Do not enter patient identifiers"
        description="No names, MRNs, dates of birth, room numbers or other identifiers. Describe the case clinically, for example “septic shock, hyperdynamic LV, small IVC”."
      />
      <Card padding={4}>
        <form className="logbook-form" onSubmit={submit} noValidate>
          <fieldset>
            <legend>Scan</legend>
            <div className="logbook-grid">
              <div data-field="date">
                <Field label="Date of scan" inputID={dateId} isRequired status={status(errors.date)}>
                  <input
                    id={dateId}
                    className="logbook-date"
                    type="date"
                    required
                    max={localDate()}
                    value={draft.date}
                    aria-invalid={errors.date ? true : undefined}
                    aria-describedby={errors.date ? `${dateId}-status` : undefined}
                    onChange={(event) => update('date', event.target.value)}
                  />
                </Field>
              </div>
              <div data-field="domain">
                <NativeSelect
                  label="Domain"
                  options={domainOptions}
                  value={draft.domain}
                  isRequired
                  onChange={(value) => setDraft((current) => ({ ...current, domain: value, views: [] }))}
                  error={errors.domain}
                />
              </div>
            </div>
          </fieldset>
          <div className="logbook-group" data-field="views">
            <CheckboxList
              label="Views or components obtained"
              description="Choose every view you acquired."
              value={draft.views}
              onChange={(values) => update('views', values)}
              isOptional
              status={status(errors.views)}
            >
              {viewChoices.map((view) => <CheckboxListItem key={view} label={view} value={view} />)}
            </CheckboxList>
          </div>
          <fieldset>
            <legend>Findings</legend>
            <div data-field="setting">
              <TextInput
                label="Clinical setting or indication"
                description="For example: undifferentiated shock, MICU."
                value={draft.setting}
                onChange={(value) => update('setting', value)}
                isOptional
                status={status(errors.setting)}
              />
            </div>
            <div data-field="findings">
              <TextArea
                label="Key findings and interpretation"
                description="For example: severely reduced LV function, no effusion, plethoric IVC — cardiogenic physiology."
                value={draft.findings}
                onChange={(value) => update('findings', value)}
                rows={4}
                isOptional
                status={status(errors.findings)}
              />
            </div>
          </fieldset>
          <fieldset>
            <legend>Supervision</legend>
            <div data-field="proctored">
              <CheckboxInput
                label="Proctored scan"
                description="An attending reviewed or supervised this scan. Proctored scans count toward the sign-off target."
                value={draft.proctored}
                onChange={(checked) => update('proctored', checked)}
              />
            </div>
            <div data-field="supervisor">
              <TextInput
                label="Reviewed or proctored by"
                description="Attending name. Required for proctored scans."
                value={draft.supervisor}
                onChange={(value) => update('supervisor', value)}
                isRequired={draft.proctored}
                isOptional={!draft.proctored}
                status={status(errors.supervisor)}
              />
            </div>
          </fieldset>
          <div className="logbook-actions">
            <Button type="submit" label={editing ? 'Update case' : 'Save scan'} variant="primary" />
            {editing && <Button label="Cancel edit" variant="secondary" onClick={onDone} />}
          </div>
        </form>
      </Card>
    </section>
  );
}

function Progress({ cases }: { cases: CaseEntry[] }) {
  const progress = domainProgress(cases);
  const met = progress.filter((item) => item.met).length;
  return (
    <section className="logbook-section" aria-labelledby="progress-heading">
      <h2 className="logbook-h2" id="progress-heading">Progress toward targets</h2>
      <p className="logbook-fine">
        {plural(cases.length, 'case')} logged · {cases.filter((item) => item.proctored).length} proctored · {met} of {progress.length} domain targets met
      </p>
      <ul className="logbook-progress">
        {progress.map((item) => (
          <li key={item.id}>
            <ProgressBar
              label={item.name}
              value={Math.min(item.proctored, item.target)}
              max={item.target}
              hasValueLabel
              formatValueLabel={() => `${item.proctored} of ${item.target} proctored`}
            />
            <p className="logbook-fine">
              {item.met ? 'Target met' : `${item.target - item.proctored} more proctored needed`}
              {item.independent ? ` · ${item.independent} independent` : ''}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function History({ snapshot, initialDomain, onEdit, onDelete, editingId }: {
  snapshot: Snapshot;
  initialDomain: string | null;
  onEdit: (entry: CaseEntry) => void;
  onDelete: (entry: CaseEntry) => void;
  editingId: string | null;
}) {
  const isFaculty = snapshot.me?.role === 'faculty';
  const [filters, setFilters] = useState<HistoryFilters>({ domain: isFaculty ? initialDomain ?? '' : '', proctored: '', fellow: '' });
  useEffect(() => {
    if (isFaculty && initialDomain) setFilters((current) => ({ ...current, domain: initialDomain }));
  }, [isFaculty, initialDomain]);
  const fellows = useMemo(() => isFaculty ? fellowOptions(snapshot.cases) : [], [isFaculty, snapshot.cases]);
  const effective = { ...filters, fellow: fellows.some(({ id }) => id === filters.fellow) ? filters.fellow : '' };
  const rows = filterCases(snapshot.cases, effective, isFaculty);
  const filtered = Boolean(effective.domain || effective.proctored || effective.fellow);
  const setFilter = (key: keyof HistoryFilters) => (value: string) => setFilters((current) => ({ ...current, [key]: value }));

  return (
    <section className="logbook-section" aria-labelledby="history-heading">
      <h2 className="logbook-h2" id="history-heading">{isFaculty ? 'Fellow scan history' : 'Scan history'}</h2>
      {isFaculty && (
        <p className="logbook-fine">
          {plural(snapshot.cases.length, 'case')} from {plural(fellows.length, 'fellow')} · {snapshot.cases.filter((item) => item.proctored).length} proctored. Faculty view is read-only.
        </p>
      )}
      <div className="logbook-filters" role="group" aria-label="Filter history">
        {isFaculty && (
          <NativeSelect
            label="Fellow"
            options={[{ value: '', label: 'All fellows' }, ...fellows.map(({ id, name }) => ({ value: id, label: name }))]}
            value={effective.fellow}
            onChange={setFilter('fellow')}
          />
        )}
        <NativeSelect
          label="Domain"
          options={[{ value: '', label: 'All domains' }, ...domainOptions]}
          value={effective.domain}
          onChange={setFilter('domain')}
        />
        <NativeSelect
          label="Supervision"
          options={supervisionOptions}
          value={effective.proctored}
          onChange={setFilter('proctored')}
        />
      </div>
      <p className="logbook-fine" role="status">{plural(rows.length, 'case')} shown</p>
      {rows.length === 0 ? (
        filtered && snapshot.cases.length ? (
          <EmptyState
            title="No cases match these filters"
            headingLevel={3}
            actions={<Button label="Clear filters" variant="secondary" onClick={() => setFilters({ domain: '', proctored: '', fellow: '' })} />}
          />
        ) : (
          <EmptyState
            title={isFaculty ? 'No fellow has logged a scan yet' : 'No scans logged yet'}
            description={isFaculty ? undefined : 'Log your first scan above. It takes about 30 seconds.'}
            headingLevel={3}
          />
        )
      ) : (
        <div className="logbook-history" role="region" aria-label="Scan history list" tabIndex={0}>
          <ol>
            {rows.map((entry) => (
              <HistoryItem
                key={entry.id}
                entry={entry}
                isFaculty={isFaculty}
                queued={snapshot.queuedIds.has(entry.id)}
                isEditing={editingId === entry.id}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

function HistoryItem({ entry, isFaculty, queued, isEditing, onEdit, onDelete }: {
  entry: CaseEntry; isFaculty: boolean; queued: boolean; isEditing: boolean;
  onEdit: (entry: CaseEntry) => void; onDelete: (entry: CaseEntry) => void;
}) {
  const domain = domainById(entry.domain);
  const label = `${domain?.shortName ?? entry.domain} scan, ${entry.date}`;
  return (
    <li className="logbook-case" aria-label={label}>
      <div className="logbook-case-head">
        <strong>{entry.date}</strong>
        <Badge label={domain?.shortName ?? entry.domain} variant="neutral" />
        <Badge label={entry.proctored ? 'Proctored' : 'Independent'} variant={entry.proctored ? 'success' : 'neutral'} />
        {!isFaculty && <Badge label={queued ? 'Queued on this device' : 'Saved to server'} variant={queued ? 'warning' : 'info'} />}
        {isEditing && <Badge label="Editing" variant="info" />}
      </div>
      {isFaculty && <p className="logbook-case-who">{entry.fellow || entry.fellowId}{entry.cohort ? ` · ${entry.cohort}` : ''}</p>}
      <dl>
        <div><dt>Views</dt><dd>{entry.views?.length ? entry.views.join(', ') : '—'}</dd></div>
        <div><dt>Setting</dt><dd>{entry.setting || '—'}</dd></div>
        <div><dt>Findings</dt><dd>{entry.findings || '—'}</dd></div>
        {entry.proctored && <div><dt>Proctored by</dt><dd>{entry.supervisor || '—'}</dd></div>}
      </dl>
      {!isFaculty && (
        <div className="logbook-actions logbook-case-actions">
          <Button label="Edit" size="sm" variant="secondary" onClick={() => onEdit(entry)} />
          <Button label="Delete" size="sm" variant="ghost" onClick={() => onDelete(entry)} />
        </div>
      )}
    </li>
  );
}

function Rejected({ snapshot }: { snapshot: Snapshot }) {
  if (!snapshot.rejected.length) return null;
  return (
    <section className="logbook-section" aria-labelledby="rejected-heading">
      <h2 className="logbook-h2" id="rejected-heading">Changes the server rejected</h2>
      <p className="logbook-fine">These were not saved. Copy anything you need and log it again.</p>
      {snapshot.rejected.map((op) => (
        <details key={op.mutationId} className="logbook-rejected">
          <summary>
            {op.type === 'delete' ? 'Delete' : 'Save'} of {op.entry?.date ?? op.id}: {op.reason} (HTTP {op.status})
          </summary>
          <pre>{JSON.stringify(op.entry ?? { id: op.id }, null, 2)}</pre>
        </details>
      ))}
    </section>
  );
}

function Tools({ store, snapshot }: { store: LogbookStore; snapshot: Snapshot }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const importOwner = useRef<string | null>(null);
  const isFellow = snapshot.me?.role === 'fellow';
  const latest = useRef(snapshot);
  latest.current = snapshot;

  const exportAs = async (kind: 'csv' | 'json') => {
    const { buildCsv, buildJson, download, exportFilename } = await import('../../lib/logbook/transfer.ts');
    const { cases, me } = latest.current;
    if (kind === 'csv') download(exportFilename('csv'), buildCsv(cases, me), 'text/csv');
    else download(exportFilename('json'), buildJson(cases), 'application/json');
    store.notify(kind === 'csv' ? 'CSV downloaded.' : 'JSON backup downloaded.', 'success');
  };

  const onFile = async (file: File | undefined) => {
    const owner = importOwner.current;
    if (!file || !owner || identityKey(latest.current.me) !== owner) return;
    try {
      const [{ parseLegacyImport }, text] = await Promise.all([import('../../lib/logbook/transfer.ts'), file.text()]);
      const { me, cases } = latest.current;
      // Discard the import if the account changed while the file was loading.
      if (!me || identityKey(me) !== owner) return;
      const result = parseLegacyImport(text, me, new Set(cases.map(({ id }) => id)));
      if (result.entries.length && !store.enqueueImport(result.entries)) return;
      const skipped = result.skippedOther ? ` Skipped ${plural(result.skippedOther, 'case')} belonging to other fellows.` : '';
      store.notify(`Imported ${plural(result.entries.length, 'case')}.${skipped}`, 'success');
    } catch {
      store.notify('Import failed. That file is not a valid logbook backup.', 'error');
    }
  };

  return (
    <section className="logbook-section logbook-tools" aria-labelledby="tools-heading">
      <h2 className="logbook-h2" id="tools-heading">Export and backup</h2>
      <div className="logbook-actions">
        <Button label="Export CSV" variant="secondary" onClick={() => void exportAs('csv')} isDisabled={!snapshot.cases.length} />
        <Button label="Backup JSON" variant="secondary" onClick={() => void exportAs('json')} isDisabled={!snapshot.cases.length} />
        {isFellow && (
          <Button
            label="Import old logbook"
            variant="secondary"
            onClick={() => {
              importOwner.current = identityKey(snapshot.me);
              fileInput.current?.click();
            }}
          />
        )}
        <Button label="Print" variant="ghost" onClick={() => window.print()} />
      </div>
      {isFellow && (
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          aria-hidden="true"
          tabIndex={-1}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            void onFile(file);
          }}
        />
      )}
    </section>
  );
}
