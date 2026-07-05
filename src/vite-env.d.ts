/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface ComdrDownloadFile {
  kind: "view" | "bridge" | "cli" | "other";
  file: string;
  version: string;
  size: number;
  url: string;
}

declare const __COMDR_DOWNLOADS__: ComdrDownloadFile[];
