declare module 'virtual:pocus-content' {
  export const assets: Record<string, { width: number; height: number; type: string }>;
  export const credits: Record<string, {
    title: string;
    contributor: string;
    sourceLabel?: string;
    sourceUrl?: string;
  }>;
}
