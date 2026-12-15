const motion = matchMedia('(prefers-reduced-motion: reduce)');
const pauseAll = document.querySelector<HTMLButtonElement>('[data-pause-all]');
const announcer = document.querySelector<HTMLElement>('[data-clip-announcer]');
const announce = (message: string) => { if (announcer) announcer.textContent = message; };

const clips = [...document.querySelectorAll<HTMLElement>('[data-clip]')].map((clip) => {
  const image = clip.querySelector('img')!;
  const canvas = clip.querySelector('canvas')!;
  const button = clip.querySelector<HTMLButtonElement>('[data-clip-toggle]')!;
  const status = clip.querySelector<HTMLElement>('[data-clip-status]')!;
  let paused: boolean | undefined;

  function updateMedia() {
    if (paused && !canvas.hidden) return;
    canvas.hidden = true;
    if (!image.complete) {
      status.textContent = paused ? 'Paused. Waiting for the clip to load.' : '';
      return;
    }
    if (!image.naturalWidth) {
      status.textContent = 'Clip unavailable.';
      return;
    }
    status.textContent = '';
    if (!paused) return;
    try {
      const frame = canvas.getContext('2d');
      if (!frame) throw new Error('Canvas unavailable');
      frame.clearRect(0, 0, canvas.width, canvas.height);
      frame.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.hidden = false;
    } catch {
      status.textContent = 'Paused. A still frame is unavailable.';
    }
  }

  function setPaused(value: boolean) {
    if (paused === value) return;
    paused = value;
    // Hide the moving image before waiting for an offscreen or in-flight load.
    clip.dataset.clipState = paused ? 'paused' : 'playing';
    const label = paused ? 'Play' : 'Pause';
    button.textContent = label;
    button.setAttribute('aria-label', `${label}: ${image.alt}`);
    updateMedia();
  }

  image.addEventListener('load', updateMedia);
  image.addEventListener('error', updateMedia);
  button.addEventListener('click', () => {
    setPaused(!paused);
    announce(`${paused ? 'Paused' : 'Playing'}: ${image.alt}`);
  });
  setPaused(motion.matches);
  button.hidden = false;
  return setPaused;
});

function pauseClips() {
  for (const setPaused of clips) setPaused(true);
}

if (pauseAll && clips.length) {
  pauseAll.hidden = false;
  pauseAll.addEventListener('click', () => {
    pauseClips();
    announce('All clips paused.');
  });
}
motion.addEventListener('change', (event) => {
  if (!event.matches) return;
  pauseClips();
  announce('All clips paused.');
});

// Historical quiz disclosure links should reveal their answer on arrival.
function openLinkedAnswer() {
  const id = location.hash.slice(1);
  const target = document.getElementById(id);
  if (target instanceof HTMLDetailsElement && target.querySelector('[data-quiz-answer]')) target.open = true;
}
openLinkedAnswer();
window.addEventListener('hashchange', openLinkedAnswer);
