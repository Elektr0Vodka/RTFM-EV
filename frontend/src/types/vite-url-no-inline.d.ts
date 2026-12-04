// Vite `?url&no-inline`: always an emitted asset URL, never a data: URL. Used for
// the vendored MCOimg worker, which must load from our own origin.
declare module '*?url&no-inline' {
  const src: string;
  export default src;
}
