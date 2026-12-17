/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_MOCK_DATA?: string;
  readonly VITE_LUMI_RELEASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "*?url" {
  const content: string;
  export default content;
}

declare module "*.css" {
  const css: string;
  export default css;
}

declare module "@navikt/ds-css";

declare module "virtual:lumi-integrity" {
  const integrity: Record<string, string> | undefined;
  export default integrity;
}
