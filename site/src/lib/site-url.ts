export function siteAssetUrl(path: string): string {
  return `${import.meta.env.BASE_URL.replace(/\/$/, '')}/${path}`;
}

export function siteUrl(path: string): string {
  if (import.meta.env.DEV) {
    // Astro's dev router uses extensionless page paths.
    return siteAssetUrl(path.replace(/^index\.html(?=[?#]|$)|\.html(?=[?#]|$)/, ''));
  }
  return siteAssetUrl(path);
}
