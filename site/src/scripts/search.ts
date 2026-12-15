interface PagefindResult {
  url: string;
  excerpt: string;
  meta: { title: string };
  sub_results: { url: string; title: string }[];
}

interface Pagefind {
  options(options: { baseUrl: string }): Promise<void>;
  init(): Promise<void>;
  search(query: string): Promise<{ results: { data(): Promise<PagefindResult> }[] }>;
}

function makeLink(url: string, title: string) {
  const link = document.createElement('a');
  link.href = url;
  link.textContent = title;
  return link;
}

function renderResult(result: PagefindResult) {
  const item = document.createElement('li');
  item.className = 'search-result';

  const sections = result.sub_results.filter(({ url }) => url.includes('#'));
  const pageHeading = sections.find(({ title }) => title === result.meta.title);
  const heading = document.createElement('h2');
  heading.append(makeLink(pageHeading?.url ?? result.url, result.meta.title));
  const excerpt = document.createElement('p');
  // The Pagefind excerpt API escapes indexed text and wraps matches in <mark>.
  excerpt.innerHTML = result.excerpt;
  item.append(heading, excerpt);

  const relatedSections = sections.filter((section) => section !== pageHeading).slice(0, 3);
  if (relatedSections.length) {
    const list = document.createElement('ul');
    for (const { url, title } of relatedSections) {
      const section = document.createElement('li');
      section.append(makeLink(url, title));
      list.append(section);
    }
    item.append(list);
  }
  return item;
}

const form = document.querySelector<HTMLFormElement>('form[data-index-url]');
const input = document.querySelector<HTMLInputElement>('#search-query');
const status = document.querySelector('#search-status');
const results = document.querySelector('#search-results');
const indexUrl = form?.dataset.indexUrl;
const baseUrl = form?.dataset.baseUrl;

if (form && input && status && results && indexUrl && baseUrl) {
  let loading: Promise<Pagefind> | undefined;
  let searchId = 0;

  const loadPagefind = () => {
    // The index module is emitted by Pagefind after Astro finishes building.
    loading ??= import(/* @vite-ignore */ indexUrl).then(async (pagefind: Pagefind) => {
      await pagefind.options({ baseUrl });
      await pagefind.init();
      return pagefind;
    }).catch((error) => {
      loading = undefined;
      throw error;
    });
    return loading;
  };

  input.addEventListener('focus', () => {
    void loadPagefind().catch(() => {
      // A submitted search reports any load error in the status region.
    });
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const id = ++searchId;
    const query = input.value.trim();
    results.replaceChildren();
    if (!query) {
      status.textContent = 'Enter a search term.';
      return;
    }

    status.textContent = 'Searching…';
    try {
      const pagefind = await loadPagefind();
      const { results: matches } = await pagefind.search(query);
      if (id !== searchId) return;
      const pages = await Promise.all(matches.slice(0, 10).map((match) => match.data()));
      if (id !== searchId) return;

      results.replaceChildren(...pages.map(renderResult));
      const count = matches.length;
      if (count === 0) status.textContent = 'No matching pages.';
      else if (count > pages.length) status.textContent = `Showing ${pages.length} of ${count} matching pages.`;
      else status.textContent = count === 1 ? '1 matching page.' : `${count} matching pages.`;
    } catch {
      if (id !== searchId) return;
      status.textContent = import.meta.env.DEV
        ? 'Search is available in the built site preview.'
        : 'Search is temporarily unavailable. Try again or browse the modules.';
    }
  });

  form.hidden = false;
}
