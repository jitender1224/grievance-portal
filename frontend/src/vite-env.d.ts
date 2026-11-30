/// <reference types="vite/client" />

/** Build date shown as "Last updated" in the GIGW footer. */
declare const __BUILD_DATE__: string;

interface ImportMetaEnv {
  /** Official body name for the GIGW header (placeholder until supplied, plan 04 J5). */
  readonly VITE_ORG_NAME_EN?: string;
  readonly VITE_ORG_NAME_HI?: string;
}
