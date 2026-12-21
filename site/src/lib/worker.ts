const defaultOrigin = 'https://ultrasoundguru.codykoress.workers.dev';
const configuredOrigin = import.meta.env.PUBLIC_WORKER_ORIGIN ?? defaultOrigin;
const httpsOrigin = /^https:\/\/[^\s/@?#\\]+\/?$/i;
const loopbackOrigin = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/?$/i;

if (configuredOrigin.trim() !== configuredOrigin
    || (!httpsOrigin.test(configuredOrigin) && !loopbackOrigin.test(configuredOrigin))
    || !URL.canParse(configuredOrigin)) {
  throw new Error('PUBLIC_WORKER_ORIGIN must be an HTTPS origin or an HTTP origin on localhost or 127.0.0.1.');
}

export const chatEndpoint = new URL('/', configuredOrigin).href;
export const quizEndpoint = new URL('/quiz', configuredOrigin).href;
// Case Logbook / Competency Registry API base. Must stay byte-identical to the PR 0 page's
// default ("https://ultrasoundguru.codykoress.workers.dev/api"): the offline session cache
// fingerprints it.
export const apiEndpoint = new URL('/api', configuredOrigin).href;
