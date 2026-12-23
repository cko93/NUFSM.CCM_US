import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Field } from '@astryxdesign/core/Field';
import { Heading } from '@astryxdesign/core/Heading';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
  Suspense, lazy, useEffect, useId, useRef, useState, useSyncExternalStore,
  type ChangeEvent, type KeyboardEvent,
} from 'react';
import { flushSync } from 'react-dom';
import {
  FRAMEWORK, LEVEL_LABELS, MILESTONES, clampLevel, computeStats, domainSignedOff, effScans, itemKey,
  type Domain, type Fellow,
} from '../../lib/registry/framework.ts';
import {
  createRegistryStore, probeStorage, resolveApiBase, type RegistryStore, type SaveState, type Snapshot,
} from '../../lib/registry/store.ts';
import type { DialogRequest } from './RegistryDialogs.tsx';

export interface RegistryProps {
  apiBase: string;
  curriculumHref: string;
  logbookHref: string;
}

const RegistryDialogs = lazy(() => import('./RegistryDialogs.tsx'));
const loadTransfer = () => import('../../lib/registry/transfer.ts');

const bootSnapshot: Snapshot = {
  phase: 'booting', sessionId: null, checking: false, loading: false, refreshing: false, loadError: null, fellows: [], saves: {},
  summary: { status: 'idle', savedAt: null, failed: [] }, signInError: null, hasSavedCode: false, notice: null,
  storageBlocked: false, lastSyncedAt: null,
};
const noopSubscribe = () => () => undefined;
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const time = (value: number) => new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function useRegistry(apiBase: string): [RegistryStore | null, Snapshot] {
  const [store, setStore] = useState<RegistryStore | null>(null);
  useEffect(() => {
    const storage = probeStorage();
    const created = createRegistryStore({
      storage,
      apiBase: resolveApiBase(storage, apiBase),
      fetch: (input, init) => globalThis.fetch(input, init),
    });
    setStore(created);
    void created.start();
    return () => created.destroy();
  }, [apiBase]);
  const snapshot = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    store ? store.getSnapshot : () => bootSnapshot,
    () => bootSnapshot,
  );
  return [store, snapshot];
}

const wideQuery = '(min-width: 768px)';

/** The matrix layout on tablets and up, and always when printing. */
function useIsWide(): boolean {
  const matches = useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(wideQuery);
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    () => window.matchMedia(wideQuery).matches,
    () => true,
  );
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);
  return matches || printing;
}

export default function Registry({ apiBase, curriculumHref, logbookHref }: RegistryProps) {
  const [store, snapshot] = useRegistry(apiBase);
  const { phase, notice, summary } = snapshot;
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const [dialogsLoaded, setDialogsLoaded] = useState(false);
  const openDialog = (next: DialogRequest | null) => {
    if (next) setDialogsLoaded(true);
    setDialog(next);
  };
  const unsaved = summary.status === 'pending' || summary.status === 'saving' || summary.status === 'error';

  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  useEffect(() => {
    if (!store || !notice || notice.tone === 'warning' || notice.tone === 'error') return;
    const timer = setTimeout(() => store.clearNotice(notice.id), 8000);
    return () => clearTimeout(timer);
  }, [store, notice]);

  // Sign-out or an expired code closes any dialog that was open.
  useEffect(() => { if (phase !== 'ready') setDialog(null); }, [phase]);

  return (
    <div className="registry">
      <header className="registry-header">
        <nav className="registry-return" aria-label="Related pages">
          <a href={curriculumHref}>← Curriculum</a>
          <a href={logbookHref}>Case Logbook</a>
        </nav>
        <Heading level={1}>Competency Registry</Heading>
        <p className="registry-lede">
          Longitudinal tracking of fellow image-acquisition and interpretation competence across the five core critical
          care ultrasound domains. Proctored scan counts come from the fellows’ Case Logbook.
        </p>
      </header>
      <div className="registry-notices" aria-live="polite">
        {notice && (
          <Banner
            key={notice.id}
            status={notice.tone}
            title={notice.text}
            isDismissable
            dismissLabel="Dismiss message"
            onDismiss={() => store?.clearNotice(notice.id)}
          />
        )}
      </div>
      {!store || phase === 'booting' ? <p className="registry-fine" role="status">Loading the registry…</p>
        : phase === 'signed-out' ? <SignIn store={store} snapshot={snapshot} />
          : <Workspace store={store} snapshot={snapshot} logbookHref={logbookHref} onDialog={openDialog} />}
      <Provenance />
      {store && (dialogsLoaded || dialog !== null) && (
        <Suspense fallback={null}>
          <RegistryDialogs store={store} request={dialog} onRequest={openDialog} />
        </Suspense>
      )}
    </div>
  );
}

function SignIn({ store, snapshot }: { store: RegistryStore; snapshot: Snapshot }) {
  const [code, setCode] = useState('');
  const submit = (event: { preventDefault(): void }) => {
    event.preventDefault();
    void store.signIn(code);
  };
  return (
    <Card padding={4}>
      <form className="registry-form" onSubmit={submit} noValidate>
        <Heading level={2}>Faculty sign-in</Heading>
        <p>
          Enter the faculty access code configured for the program. Fellow codes don’t open the registry; they work in
          the Case Logbook.
        </p>
        {snapshot.signInError && <Banner status="error" title={snapshot.signInError} />}
        {snapshot.storageBlocked && (
          <Banner status="warning" title="This browser is not saving data, so you will need to sign in on every visit." />
        )}
        <TextInput
          type="password"
          label="Faculty code"
          value={code}
          onChange={setCode}
          autoComplete="off"
          hasSpellCheck={false}
          isRequired
          isDisabled={snapshot.checking}
        />
        <div className="registry-actions">
          <Button type="submit" label="Sign in" variant="primary" isLoading={snapshot.checking} />
          {snapshot.hasSavedCode && <Button label="Try saved code again" variant="secondary" onClick={() => void store.start()} />}
        </div>
      </form>
    </Card>
  );
}

interface SectionProps {
  store: RegistryStore;
  snapshot: Snapshot;
  onDialog: (request: DialogRequest) => void;
}

function Workspace({ store, snapshot, logbookHref, onDialog }: SectionProps & { logbookHref: string }) {
  const { fellows, loading, loadError, summary } = snapshot;
  const wide = useIsWide();
  const [selectedId, setSelectedId] = useState('');
  const selected = fellows.find((fellow) => fellow.id === selectedId) ?? fellows[0];
  const stats = computeStats(fellows);

  const signOut = () => {
    const unsaved = summary.status === 'pending' || summary.status === 'saving' || summary.status === 'error';
    onDialog({
      kind: 'confirm',
      title: unsaved ? 'Sign out with unsaved changes?' : 'Sign out on this device?',
      description: unsaved
        ? 'Some changes have not reached the server. Signing out now discards them.'
        : 'You will need the faculty code to open the registry again.',
      actionLabel: 'Sign out',
      cancelLabel: 'Stay signed in',
      onAction: () => store.signOut(),
    });
  };

  return (
    <>
      <div className="registry-toolbar registry-actions">
        <Button label="Add fellow" variant="primary" onClick={() => onDialog({ kind: 'add' })} />
        <Button label="Refresh" variant="secondary" onClick={() => void store.refresh()} isLoading={snapshot.refreshing} />
        <Button label="Sign out" variant="ghost" onClick={signOut} />
      </div>
      <SaveBar store={store} snapshot={snapshot} />
      <dl className="registry-stats">
        <div><dt>Fellows tracked</dt><dd>{stats.fellowCount}</dd></div>
        <div><dt>Items at competent (≥3)</dt><dd>{stats.competentPct}%</dd></div>
        <div><dt>Proctored scans logged</dt><dd>{stats.scansLogged}</dd></div>
        <div><dt>Domain sign-offs complete</dt><dd>{stats.signedOff}<small>/{stats.signOffTotal}</small></dd></div>
      </dl>

      {loading && !fellows.length ? <p className="registry-fine" role="status">Loading the roster…</p>
        : !fellows.length && loadError ? (
          <Banner status="error" title={`Couldn’t load the roster: ${loadError}.`} description="Use Refresh to try again." />
        ) : !selected ? (
          <EmptyState
            title="No fellows yet."
            description="Add your first fellow. Each gets a place in the matrix, a milestone card, and an access code for the Case Logbook."
          />
        ) : (
          <>
            <section className="registry-section" aria-labelledby="matrix-heading">
              <h2 className="registry-h2" id="matrix-heading">Competency matrix</h2>
              {wide
                ? <Matrix store={store} snapshot={snapshot} logbookHref={logbookHref} />
                : <Focused store={store} snapshot={snapshot} logbookHref={logbookHref} selected={selected} onSelect={setSelectedId} />}
            </section>
            <section className="registry-section" aria-labelledby="milestones-heading">
              <h2 className="registry-h2" id="milestones-heading">Program milestones and notes</h2>
              <div className="registry-cards">
                {(wide ? fellows : [selected]).map((fellow) => (
                  <Milestones key={fellow.id} store={store} fellow={fellow} save={snapshot.saves[fellow.id]} />
                ))}
              </div>
            </section>
            <Roster store={store} snapshot={snapshot} onDialog={onDialog} wide={wide} />
          </>
        )}
      <Tools store={store} fellows={fellows} rosterLoaded={snapshot.lastSyncedAt !== null} />
    </>
  );
}

function SaveBar({ store, snapshot }: { store: RegistryStore; snapshot: Snapshot }) {
  const { summary, fellows, lastSyncedAt } = snapshot;
  const names = summary.failed.map((id) => fellows.find((fellow) => fellow.id === id)?.name).filter(Boolean).join(', ');
  const text = summary.status === 'error'
    ? `Save failed for ${names}: ${summary.error}. Your changes are still on this page.`
    : summary.status === 'saving' ? 'Saving…'
      : summary.status === 'pending' ? 'Changes waiting to save…'
        : summary.status === 'saved' && summary.savedAt ? `All changes saved to the server at ${time(summary.savedAt)}.`
          : lastSyncedAt ? `No unsaved changes. Up to date as of ${time(lastSyncedAt)}.` : 'No unsaved changes.';
  return (
    <div className={`registry-savebar is-${summary.status}`}>
      <p role="status" aria-live="polite">{text}</p>
      {summary.status === 'error' && <Button label="Retry" variant="secondary" onClick={() => store.retrySave()} />}
    </div>
  );
}

function SaveBadge({ save }: { save?: SaveState }) {
  if (save?.status === 'error') return <Badge variant="error" label="Not saved" />;
  if (save?.status === 'pending' || save?.status === 'saving') return <Badge variant="neutral" label="Saving" />;
  return null;
}

function ScanCount({ store, fellow, domain, logbookHref }: {
  store: RegistryStore; fellow: Fellow; domain: Domain; logbookHref: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const noteId = useId();
  const count = effScans(fellow, domain.id);
  const fromLog = fellow.logCounts[domain.id] || 0;
  const met = count >= domain.scanTarget;
  const commit = () => {
    if (draft === null) return;
    if (draft.trim()) store.setScans(fellow.id, domain.id, Number(draft));
    setDraft(null);
  };
  return (
    <div className={`registry-scan${met ? ' is-met' : ''}`}>
      <input
        type="number"
        min={0}
        step={1}
        inputMode="numeric"
        aria-label={`${fellow.name}: ${domain.label} proctored scan count`}
        aria-describedby={noteId}
        value={draft ?? String(count)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => { if (event.key === 'Enter') commit(); }}
      />
      <span id={noteId} className="registry-scan-note">
        <span>{met ? `✓ Target of ${domain.scanTarget} met` : `of ${domain.scanTarget}`}</span>
        {fromLog > 0 && <span>{fromLog} from logbook (minimum)</span>}
      </span>
      <a href={`${logbookHref}?domain=${domain.id}`} aria-label={`View cases: ${domain.label} in the Case Logbook`}>
        View cases
      </a>
    </div>
  );
}

function levelFromKey(key: string, level: number): number | null {
  if (key === 'ArrowUp' || key === 'ArrowRight') return clampLevel(level + 1);
  if (key === 'ArrowDown' || key === 'ArrowLeft') return clampLevel(level - 1);
  if (key === 'Home') return 0;
  if (key === 'End') return 4;
  return /^[0-4]$/.test(key) ? Number(key) : null;
}

function Matrix({ store, snapshot, logbookHref }: { store: RegistryStore; snapshot: Snapshot; logbookHref: string }) {
  const { fellows, saves } = snapshot;
  const [announcement, setAnnouncement] = useState('');
  const hintId = useId();

  const set = (fellow: Fellow, key: string, label: string, level: number) => {
    const next = clampLevel(level);
    store.setLevel(fellow.id, key, next);
    setAnnouncement(`${fellow.name}, ${label}: level ${next}, ${LEVEL_LABELS[next]}.`);
  };

  return (
    <>
      <ul className="registry-legend" aria-label="Level legend">
        {LEVEL_LABELS.map((label, level) => (
          <li key={label}><span className={`registry-swatch l${level}`} aria-hidden="true" />{level}: {label}</li>
        ))}
      </ul>
      <p className="registry-fine registry-hint" id={hintId}>
        Click a level to advance it; Shift+click steps back. From the keyboard, use the arrow keys, 0–4, Home or End.
      </p>
      <div className="registry-matrix" role="region" aria-labelledby="matrix-heading" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Competency</th>
              {fellows.map((fellow) => (
                <th key={fellow.id} scope="col">
                  <span>{fellow.name}</span>
                  <small>{fellow.cohort}</small>
                  <SaveBadge save={saves[fellow.id]} />
                </th>
              ))}
            </tr>
          </thead>
          {FRAMEWORK.map((domain) => (
            <tbody key={domain.id}>
              <tr className="registry-domain">
                <th scope="rowgroup" colSpan={fellows.length + 1}>
                  <span>{domain.label}<small>{domain.ref}</small></span>
                </th>
              </tr>
              {domain.items.map((item) => (
                <tr key={item.id}>
                  <th scope="row"><small>{item.cat}</small>{item.label}</th>
                  {fellows.map((fellow) => {
                    const key = itemKey(domain.id, item.id);
                    const level = fellow.levels[key] || 0;
                    const onKeyDown = (event: KeyboardEvent) => {
                      if (event.ctrlKey || event.metaKey || event.altKey) return;
                      const next = levelFromKey(event.key, level);
                      if (next === null) return;
                      event.preventDefault();
                      set(fellow, key, item.label, next);
                    };
                    return (
                      <td key={fellow.id}>
                        <button
                          type="button"
                          className={`registry-level l${level}`}
                          aria-label={`${fellow.name}, ${item.label}: level ${level}, ${LEVEL_LABELS[level]}`}
                          aria-describedby={hintId}
                          title={`${fellow.name}: ${level} ${LEVEL_LABELS[level]}`}
                          onClick={(event) => set(fellow, key, item.label, level + (event.shiftKey ? -1 : 1))}
                          onKeyDown={onKeyDown}
                        >
                          {level || '·'}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="registry-scans">
                <th scope="row">Proctored scans, target {domain.scanTarget}</th>
                {fellows.map((fellow) => (
                  <td key={fellow.id}>
                    <ScanCount store={store} fellow={fellow} domain={domain} logbookHref={logbookHref} />
                    {domainSignedOff(fellow, domain) && <Badge variant="success" label="Signed off" />}
                  </td>
                ))}
              </tr>
            </tbody>
          ))}
        </table>
      </div>
      <p className="visually-hidden" role="status">{announcement}</p>
    </>
  );
}

function Focused({ store, snapshot, logbookHref, selected, onSelect }: {
  store: RegistryStore; snapshot: Snapshot; logbookHref: string; selected: Fellow; onSelect: (id: string) => void;
}) {
  const [domainId, setDomainId] = useState(FRAMEWORK[0].id);
  const fellowSelect = useId();
  const domainSelect = useId();
  const domain = FRAMEWORK.find((item) => item.id === domainId) ?? FRAMEWORK[0];
  return (
    <div className="registry-focused">
      <Field label="Fellow" inputID={fellowSelect}>
        <select id={fellowSelect} className="registry-select" value={selected.id} onChange={(event) => onSelect(event.target.value)}>
          {snapshot.fellows.map((fellow) => <option key={fellow.id} value={fellow.id}>{fellow.name} ({fellow.cohort})</option>)}
        </select>
      </Field>
      <Field label="Domain" inputID={domainSelect}>
        <select id={domainSelect} className="registry-select" value={domain.id} onChange={(event) => setDomainId(event.target.value)}>
          {FRAMEWORK.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </Field>
      <p className="registry-fine">
        {domain.ref}. Levels: {LEVEL_LABELS.map((label, level) => `${level} ${label}`).join('; ')}.
      </p>
      <SaveBadge save={snapshot.saves[selected.id]} />
      {domain.items.map((item) => {
        const key = itemKey(domain.id, item.id);
        const level = selected.levels[key] || 0;
        const labelId = `level-${domain.id}-${item.id}`;
        return (
          <Card key={`${selected.id}:${key}`} padding={3}>
            <div className="registry-item" role="group" aria-labelledby={labelId}>
              <p id={labelId}><small>{item.cat}</small>{item.label}</p>
              <div className="registry-segments">
                {LEVEL_LABELS.map((label, value) => (
                  <button
                    key={label}
                    type="button"
                    className={`registry-level l${value}`}
                    aria-label={`Level ${value}, ${label}`}
                    aria-pressed={level === value}
                    onClick={() => store.setLevel(selected.id, key, value)}
                  >
                    {value}
                  </button>
                ))}
              </div>
              <p className="registry-fine">{LEVEL_LABELS[level]}</p>
            </div>
          </Card>
        );
      })}
      <Card padding={3}>
        <Heading level={3}>Proctored scans</Heading>
        <ScanCount key={`${selected.id}:${domain.id}`} store={store} fellow={selected} domain={domain} logbookHref={logbookHref} />
        {domainSignedOff(selected, domain) && <Badge variant="success" label="Signed off" />}
      </Card>
    </div>
  );
}

function Milestones({ store, fellow, save }: { store: RegistryStore; fellow: Fellow; save?: SaveState }) {
  return (
    <Card padding={4}>
      <div className="registry-milestones">
        <div className="registry-card-head">
          <Heading level={3}>{fellow.name}</Heading>
          <span className="registry-fine">{fellow.cohort}</span>
          <SaveBadge save={save} />
        </div>
        <div role="group" aria-label={`Milestones for ${fellow.name}`}>
          {MILESTONES.map((milestone) => (
            <CheckboxInput
              key={milestone.id}
              label={milestone.label}
              value={Boolean(fellow.milestones[milestone.id])}
              onChange={(checked) => store.setMilestone(fellow.id, milestone.id, checked)}
            />
          ))}
        </div>
        <TextArea
          label={`Notes for ${fellow.name}`}
          placeholder="Remediation plans, assessment dates…"
          rows={3}
          value={fellow.notes}
          onChange={(value) => store.setNotes(fellow.id, value)}
        />
      </div>
    </Card>
  );
}

function Roster({ store, snapshot, onDialog, wide }: SectionProps & { wide: boolean }) {
  const actions = (fellow: Fellow) => {
    const action = (text: string, onClick: () => void) => (
      <Button label={`${text}: ${fellow.name}`} variant="secondary" size="sm" onClick={onClick}>{text}</Button>
    );
    const regenerate = async () => {
      const result = await store.regenerateCode(fellow.id);
      if (result.ok) onDialog({ kind: 'code', name: fellow.name, code: result.code });
      else store.notify(`Couldn’t regenerate the code for ${fellow.name}: ${result.error}.`, 'error');
    };
    return (
      <div className="registry-actions registry-row-actions">
        {action('Show code', () => onDialog({ kind: 'code', name: fellow.name, code: fellow.code }))}
        {action('Edit code', () => onDialog({ kind: 'edit-code', id: fellow.id, name: fellow.name }))}
        {action('Regenerate code', () => onDialog({
          kind: 'confirm',
          title: `Regenerate the access code for ${fellow.name}?`,
          description: 'Their old code stops working immediately and they will be signed out of the logbook.',
          actionLabel: 'Regenerate code',
          cancelLabel: 'Keep code',
          onAction: () => void regenerate(),
        }))}
        {action('Remove fellow', () => onDialog({
          kind: 'confirm',
          title: `Remove ${fellow.name}?`,
          description: 'This permanently deletes their assessment and all their logged cases.',
          actionLabel: 'Remove fellow',
          cancelLabel: 'Keep fellow',
          onAction: () => void store.removeFellow(fellow.id),
        }))}
      </div>
    );
  };
  const logged = (fellow: Fellow) => `${Object.values(fellow.logCounts).reduce((sum, count) => sum + count, 0)} proctored`;

  return (
    <section className="registry-section" aria-labelledby="roster-heading">
      <h2 className="registry-h2" id="roster-heading">Fellow roster and access codes</h2>
      <p className="registry-fine">
        Each fellow signs in to the Case Logbook with their access code. If a code leaks or is lost, regenerate it: the
        old one stops working immediately.
      </p>
      {wide ? (
        <div className="registry-roster" role="region" aria-labelledby="roster-heading" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Fellow</th>
                <th scope="col">Cohort</th>
                <th scope="col">Access code</th>
                <th scope="col">Cases in logbook</th>
                <th scope="col"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {snapshot.fellows.map((fellow) => (
                <tr key={fellow.id}>
                  <th scope="row">{fellow.name}</th>
                  <td>{fellow.cohort}</td>
                  <td className="registry-code">{fellow.code}</td>
                  <td>{logged(fellow)}</td>
                  <td>{actions(fellow)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="registry-roster-cards">
          {snapshot.fellows.map((fellow) => (
            <li key={fellow.id}>
              <Card padding={3}>
                <p><strong>{fellow.name}</strong> · {fellow.cohort} · {logged(fellow)}</p>
                <p className="registry-code">{fellow.code}</p>
                {actions(fellow)}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Tools({ store, fellows, rosterLoaded }: { store: RegistryStore; fellows: Fellow[]; rosterLoaded: boolean }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  const exportAs = async (extension: 'csv' | 'json') => {
    try {
      const transfer = await loadTransfer();
      const build = extension === 'csv' ? transfer.buildCsv : transfer.buildJson;
      transfer.download(transfer.exportFilename(extension), build(fellows), extension === 'csv' ? 'text/csv' : 'application/json');
      store.notify(extension === 'csv' ? 'CSV downloaded.' : 'JSON backup downloaded.', 'success');
    } catch {
      store.notify('Export failed. Check your connection and try again.', 'error');
    }
  };

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    const startSession = store.getSnapshot().sessionId;
    if (startSession === null) {
      input.value = '';
      return;
    }
    setImporting(true);
    try {
      const transfer = await loadTransfer();
      const text = await file.text();
      if (store.getSnapshot().sessionId !== startSession) return;
      const parsed = transfer.parseLegacyImport(text, store.getSnapshot().fellows);
      const result = await store.importFellows(parsed.fellows, startSession);
      if (store.getSnapshot().sessionId !== startSession) return;
      const skipped = parsed.skipped + result.skipped;
      const counts = `Imported ${plural(result.added, 'fellow')}${skipped ? `; ${skipped} already existed and were skipped` : ''}.`;
      if (result.error) store.notify(`${counts} The import stopped: ${result.error}.`, 'error');
      else store.notify(`${counts} Access codes are in the roster.`, 'success');
    } catch (error) {
      if (store.getSnapshot().sessionId !== startSession) return;
      store.notify(`Import failed: ${(error as Error).message}.`, 'error');
    } finally {
      input.value = '';
      setImporting(false);
    }
  };

  return (
    <section className="registry-section registry-tools" aria-labelledby="tools-heading">
      <h2 className="registry-h2" id="tools-heading">Tools</h2>
      <div className="registry-actions">
        <Button label="Export CSV" variant="secondary" onClick={() => void exportAs('csv')} isDisabled={!fellows.length} />
        <Button label="Backup JSON" variant="secondary" onClick={() => void exportAs('json')} isDisabled={!fellows.length} />
        <Button label="Import legacy registry" variant="secondary" onClick={() => fileInput.current?.click()} isLoading={importing} isDisabled={!rosterLoaded} />
        <Button label="Print" variant="secondary" onClick={() => window.print()} />
      </div>
      <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={importFile} />
    </section>
  );
}

function Provenance() {
  return (
    <section className="registry-section registry-provenance" aria-labelledby="provenance-heading">
      <h2 className="registry-h2" id="provenance-heading">Framework provenance</h2>
      <p>
        <strong>Domains</strong> follow the five-module structure of the 2009 ACCP/SRLF consensus statement on
        competence in critical care ultrasonography (basic echocardiography, lung, pleural, abdominal, vascular), which
        ACGME program requirements effective July 2024 now mandate for CCM and PCCM fellows, plus procedural guidance.
      </p>
      <p>
        <strong>Echo items and gates</strong> follow the LUCC Delphi consensus (CHEST 2022): five standard 2-D windows,
        qualitative interpretation targets, a minimum of ~30 mentored scans, and a longitudinal arc of introductory
        training → mentored formative portfolio → summative acquisition assessment → final cognitive assessment.
        Scan-count targets for the other domains (25 proctored exams each) follow common practice in published
        fellowship curricula (ATS Scholar 2024 best-practices statement).
      </p>
      <p>
        <strong>Scale</strong> is an entrustment scale: a fellow is signed off on a domain when all its items reach ≥3
        and the scan target is met.
      </p>
    </section>
  );
}
