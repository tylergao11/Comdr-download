import { cpSync, existsSync, mkdirSync, readdirSync, statSync, rmSync, writeFileSync } from "node:fs";
import { resolve, basename, join } from "node:path";

const root = resolve(import.meta.dirname, "..");
const source = resolve(root, "download");
const target = resolve(root, "public", "download");

if (!existsSync(source)) {
  throw new Error(`Missing download directory: ${source}`);
}

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(source, target, { recursive: true });

// ── Generate download manifest ──
const files = readdirSync(source, { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => {
    const filePath = join(source, entry.name);
    const { size } = statSync(filePath);
    const versionMatch = entry.name.match(/-v([\d.]+)\./);
    const version = versionMatch ? versionMatch[1] : "0.0.0";
    const isExe = entry.name.endsWith(".exe");
    const isView = entry.name.includes("view-setup");
    const isBridge = entry.name.includes("bridge");
    const isCli = entry.name.includes("cli");
    let kind = "other";
    if (isView) kind = "view";
    else if (isBridge) kind = "bridge";
    else if (isCli) kind = "cli";

    return { kind, file: entry.name, version, size, url: `download/${entry.name}` };
  });

const manifest = { files, generatedAt: Date.now() };
const manifestPath = resolve(target, "download-manifest.json");
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");

console.log(`[sync-download] Copied ${files.length} downloads → ${target}`);
console.log(`[sync-download] Manifest written → ${manifestPath}`);
