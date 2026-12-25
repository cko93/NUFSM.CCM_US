declare module 'virtual:pocus-content' {
  export const assets: Record<string, {
    width: number;
    height: number;
    type: string;
    bytes?: number;
    poster?: string;
    posterBytes?: number;
  }>;
  export const credits: Record<string, {
    title: string;
    contributor: string;
    pending: boolean;
  }>;
}
