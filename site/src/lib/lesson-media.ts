import { assets } from 'virtual:pocus-content';
import { siteAssetUrl } from './site-url';

export function lessonMedia(directory: 'gifs' | 'images', file: string) {
  const path = ['modules', directory, file].map((s) => encodeURIComponent(s).replace(/%2B/gi, '+')).join('/');
  const asset = assets[path];
  if (!asset) throw new Error(`Missing lesson media inventory entry for ${directory}/${file}`);
  return {
    ...asset,
    url: siteAssetUrl(path),
    posterUrl: asset.poster ? siteAssetUrl(asset.poster) : undefined,
  };
}
