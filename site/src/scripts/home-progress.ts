import { clearProgress, progressKey, readProgress, resumeTarget } from '../lib/progress';

const getStorage = () => window.localStorage;
const start = document.querySelector<HTMLElement>('[data-progress-start]');
const resume = document.querySelector<HTMLElement>('[data-progress-resume]');
const resumeLink = resume?.querySelector('a');
const clear = document.querySelector<HTMLButtonElement>('[data-progress-clear]');
const links = [...document.querySelectorAll<HTMLAnchorElement>('a[data-progress-module]')];

if (start && resume && resumeLink && clear) {
  const render = (progress: ReturnType<typeof readProgress>) => {
    const module = links.find((link) => link.dataset.progressModule === progress?.lastVisited?.moduleId);
    const target = progress && module
      ? resumeTarget(progress, new Set<string>(JSON.parse(module.dataset.progressSections ?? '[]')))
      : null;
    resume.hidden = !target;
    start.hidden = Boolean(target);
    if (target && module) {
      resumeLink.href = module.href + (target.sectionId ? `#${encodeURIComponent(target.sectionId)}` : '');
    }
    for (const link of links) {
      const completed = link.querySelector<HTMLElement>('[data-progress-completed]');
      if (completed) completed.hidden = !progress?.completed.includes(link.dataset.progressModule ?? '');
    }
    clear.hidden = !target && !progress?.completed.length;
  };
  const refresh = () => render(readProgress(getStorage));
  refresh();
  window.addEventListener('pageshow', refresh);
  window.addEventListener('storage', (event) => {
    if (event.key === progressKey || event.key === null) refresh();
  });
  clear.addEventListener('click', () => {
    if (!window.confirm('Clear completion and resume progress on this device?')) return;
    render(clearProgress(getStorage) ? readProgress(getStorage) : null);
    start.querySelector('a')?.focus();
  });
}
