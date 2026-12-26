// The text of a stylesheet, for tests (vitest.config.ts `css.include`).
declare module '*.css?inline' {
  const css: string;
  export default css;
}
