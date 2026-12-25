const motion = matchMedia('(prefers-reduced-motion: reduce)');
const pauseAll = document.querySelector<HTMLButtonElement>('[data-pause-all]');
const announcer = document.querySelector<HTMLElement>('[data-clip-announcer]');
const announce = (message: string) => { if (announcer) announcer.textContent = message; };

type ClipHandle = {
  isPilot: boolean;
  stop: () => void;
};

function initPilotClip(clip: HTMLElement): ClipHandle {
  const frame = clip.querySelector<HTMLElement>('.clip-frame')!;
  const poster = clip.querySelector<HTMLImageElement>('img.clip-poster')!;
  const button = clip.querySelector<HTMLButtonElement>('[data-clip-toggle]')!;
  const status = clip.querySelector<HTMLElement>('[data-clip-status]')!;
  const gifSrc = clip.dataset.clipSrc ?? '';
  let state: 'stopped' | 'loading' | 'playing' | 'error' = 'stopped';
  let animated: HTMLImageElement | null = null;
  let requestId = 0;

  function cleanupAnimated() {
    if (!animated) return;
    animated.onload = null;
    animated.onerror = null;
    animated.src = '';
    animated.remove();
    animated = null;
  }

  function setStopped(announceStop = false) {
    requestId += 1;
    cleanupAnimated();
    state = 'stopped';
    clip.dataset.clipState = 'stopped';
    poster.removeAttribute('aria-hidden');
    button.textContent = 'Play loop';
    button.setAttribute('aria-label', `Play loop: ${poster.alt}`);
    button.removeAttribute('aria-busy');
    status.textContent = '';
    if (announceStop) announce(`Stopped loop: ${poster.alt}`);
  }

  function setError() {
    cleanupAnimated();
    state = 'error';
    clip.dataset.clipState = 'error';
    poster.removeAttribute('aria-hidden');
    button.textContent = 'Retry loop';
    button.setAttribute('aria-label', `Retry loop: ${poster.alt}`);
    button.removeAttribute('aria-busy');
    const fallback = `Unable to load animated loop. Static still shown: ${poster.alt}.`;
    status.textContent = fallback;
    announce(fallback);
  }

  function startPlay() {
    if (!gifSrc) {
      setError();
      return;
    }
    const token = ++requestId;
    cleanupAnimated();
    state = 'loading';
    clip.dataset.clipState = 'loading';
    button.textContent = 'Stop loop';
    button.setAttribute('aria-label', `Stop loop: ${poster.alt}`);
    button.setAttribute('aria-busy', 'true');
    status.textContent = 'Loading animated loop…';
    announce(`Loading animated loop: ${poster.alt}`);

    const img = document.createElement('img');
    img.className = 'clip-animated';
    img.alt = poster.alt;
    img.width = poster.width;
    img.height = poster.height;
    img.decoding = 'async';

    img.onload = () => {
      if (token !== requestId) return;
      if (!img.naturalWidth) {
        setError();
        return;
      }
      state = 'playing';
      clip.dataset.clipState = 'playing';
      poster.setAttribute('aria-hidden', 'true');
      button.removeAttribute('aria-busy');
      status.textContent = 'Playing animated loop.';
      announce(`Playing loop: ${poster.alt}`);
    };

    img.onerror = () => {
      if (token !== requestId) return;
      setError();
    };

    animated = img;
    frame.append(img);
    img.src = gifSrc;
  }

  button.addEventListener('click', () => {
    if (state === 'stopped' || state === 'error') {
      startPlay();
    } else {
      setStopped(true);
    }
  });

  setStopped(false);
  button.hidden = false;

  return {
    isPilot: true,
    stop: () => {
      if (state === 'loading' || state === 'playing') setStopped(false);
    },
  };
}

function initAutoplayClip(clip: HTMLElement): ClipHandle {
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

  return {
    isPilot: false,
    stop: () => setPaused(true),
  };
}

const clips = [...document.querySelectorAll<HTMLElement>('[data-clip]')].map((clip) => (
  clip.dataset.clipMode === 'click-to-play' ? initPilotClip(clip) : initAutoplayClip(clip)
));
const allPilot = clips.length > 0 && clips.every((clip) => clip.isPilot);

function stopAllClips() {
  for (const clip of clips) clip.stop();
}

if (pauseAll && clips.length) {
  if (allPilot) pauseAll.textContent = 'Stop all clips';
  pauseAll.hidden = false;
  pauseAll.addEventListener('click', () => {
    stopAllClips();
    announce(allPilot ? 'All clips stopped.' : 'All clips paused.');
  });
}
motion.addEventListener('change', (event) => {
  if (!event.matches) return;
  stopAllClips();
  announce(allPilot ? 'All clips stopped.' : 'All clips paused.');
});

// Historical quiz disclosure links should reveal their answer on arrival.
function openLinkedAnswer() {
  const id = location.hash.slice(1);
  const target = document.getElementById(id);
  if (target instanceof HTMLDetailsElement && target.querySelector('[data-quiz-answer]')) target.open = true;
}
openLinkedAnswer();
window.addEventListener('hashchange', openLinkedAnswer);
