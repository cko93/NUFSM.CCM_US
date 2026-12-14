export function siteUrl(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  if (import.meta.env.DEV) {
    // Astro's dev router uses extensionless page paths.
    return `${base}/${path.replace(/^index\.html(?=[?#]|$)|\.html(?=[?#]|$)/, '')}`;
  }
  return `${base}/${path}`;
}
