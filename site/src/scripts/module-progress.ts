import { mark, progressKey, readProgress, unmark, updateProgress, type Progress } from '../lib/progress';

const article = document.querySelector<HTMLElement>('article[data-progress-module]');
const toggle = document.querySelector<HTMLButtonElement>('[data-module-complete]');
const moduleId = article?.dataset.progressModule;
const getStorage = () => window.localStorage;

if (moduleId && article && toggle) {
  const headings = [...article.querySelectorAll<HTMLElement>(':is(h2, h3, h4, h5, h6)[id]')];
  let lastSection: string | null | undefined;
  let timer: number | undefined;
  let available = true;

  const render = (progress: Progress | null) => {
    available = progress !== null;
    toggle.hidden = !available;
    const completed = progress?.completed.includes(moduleId) ?? false;
    toggle.textContent = completed ? 'Completed · Undo' : 'Mark complete';
    toggle.setAttribute('aria-pressed', String(completed));
  };

  const readingSection = () => {
    const offset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    let sectionId = null;
    for (const heading of headings) {
      if (!heading.getClientRects().length) continue;
      if (heading.getBoundingClientRect().top > offset + 24) break;
      sectionId = heading.id;
    }
    return sectionId;
  };

  const saveVisit = (sectionId: string | null) => {
    if (!available || sectionId === lastSection) return;
    const saved = updateProgress(getStorage, (progress) => ({ ...progress, lastVisited: { moduleId, sectionId } }));
    if (saved) lastSection = sectionId;
    render(saved);
  };

  const visitHashOrPosition = () => {
    let hash = location.hash.slice(1);
    try {
      hash = decodeURIComponent(hash);
    } catch {
      // A malformed fragment still permits reading-position tracking.
    }
    const heading = headings.find(({ id }) => id === hash);
    saveVisit(heading?.id ?? readingSection());
  };

  visitHashOrPosition();
  if (available) {
    window.addEventListener('scroll', () => {
      if (!available) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => saveVisit(readingSection()), 120);
    }, { passive: true });
    window.addEventListener('hashchange', visitHashOrPosition);
    window.addEventListener('pagehide', () => {
      window.clearTimeout(timer);
      saveVisit(readingSection());
    });
    window.addEventListener('pageshow', (event) => {
      if (!event.persisted) return;
      lastSection = undefined;
      saveVisit(readingSection());
    });
    window.addEventListener('storage', (event) => {
      if (event.key === progressKey || event.key === null) render(readProgress(getStorage));
    });
    toggle.addEventListener('click', () => {
      render(updateProgress(getStorage, (progress) => progress.completed.includes(moduleId)
        ? unmark(progress, moduleId) : mark(progress, moduleId)));
    });
  }
}
