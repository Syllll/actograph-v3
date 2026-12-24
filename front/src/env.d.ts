/* eslint-disable */

declare module '*.html?raw' {
  const content: string;
  export default content;
}

declare namespace NodeJS {
  interface ProcessEnv {
    NODE_ENV: string;
    VUE_ROUTER_MODE: 'hash' | 'history' | 'abstract' | undefined;
    VUE_ROUTER_BASE: string | undefined;
    /** Tableau JSON des fichiers `changelog/X.Y.Z.json`, posé par `quasar.config.js`. */
    CHANGELOG?: string;
    SITE_URL?: string;
    SITE_API_URL?: string;
    WEB_PRIVACY_NOTICE_FR?: string;
    WEB_PRIVACY_NOTICE_EN?: string;
    WEB_PRIVACY_CONTACT?: string;
    WEB_LOCAL_DEMO?: string;
    ACTOGRAPH_DESKTOP_CHANNEL?: "test" | "prod";
    AMCHART5_LICENCE_KEY?: string;
  }
}
