import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { execSync } from "child_process";
import { readFileSync, readdirSync, statSync, existsSync } from "fs";

const VERSION = (() => {
  try {
    return execSync("git describe --tags --abbrev=0", { encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] }).trim().replace(/^v/, "");
  } catch {
    const pkg = JSON.parse(readFileSync("./package.json", "utf8"));
    return pkg.version;
  }
})();

// ── Scan download directory for file metadata ──
const DOWNLOADS = (() => {
  const dir = path.resolve(__dirname, "download");
  if (!existsSync(dir)) {
    console.warn("[vite] download/ directory not found, downloads will be empty");
    return [];
  }
  const entries = readdirSync(dir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const filePath = path.join(dir, entry.name);
      const { size } = statSync(filePath);
      const versionMatch = entry.name.match(/-v([d.]+)./);
      const version = versionMatch ? versionMatch[1] : "0.0.0";
      const isView = entry.name.includes("view-setup");
      const isBridge = entry.name.includes("bridge");
      const isCli = entry.name.includes("cli");
      let kind = "other";
      if (isView) kind = "view";
      else if (isBridge) kind = "bridge";
      else if (isCli) kind = "cli";
      return { kind, file: entry.name, version, size, url: `download/${entry.name}` };
    });
})();

console.log(`[vite] __APP_VERSION__ = ${VERSION}`);
console.log(`[vite] __COMDR_DOWNLOADS__ = ${DOWNLOADS.length} files`);

export default defineConfig({
  base: "./",
  define: {
    __APP_VERSION__: JSON.stringify(VERSION),
    __COMDR_DOWNLOADS__: JSON.stringify(DOWNLOADS),
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    target: "es2022",
    outDir: "docs",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, "/");
          if (normalized.includes("node_modules/react") || normalized.includes("node_modules/react-dom") || normalized.includes("node_modules/zustand")) {
            return "vendor-react";
          }
          if (normalized.includes("node_modules/pixi.js") || normalized.includes("node_modules/d3-force")) {
            return "vendor-graph";
          }
          if (normalized.includes("node_modules/@tauri-apps/api")) {
            return "vendor-tauri";
          }
        },
      },
    },
  },
});
