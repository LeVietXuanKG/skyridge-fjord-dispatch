// Skyridge: Fjord Dispatch — make.fun entry hand-in script (Node 22+ stdlib only)
// Copies game/ and screenshots/ to MAKEFUN_OUTPUT_DIR (or /output) and emits deterministic dossier.json.

import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function ensureReadableTree(dirPath: string): void {
  try {
    chmodSync(dirPath, 0o755);
  } catch {
    // Ignore on platforms where POSIX mode bits are not enforced
  }
  for (const entry of readdirSync(dirPath)) {
    const full = join(dirPath, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      ensureReadableTree(full);
    } else {
      try {
        chmodSync(full, 0o644);
      } catch {
        // Ignore on Windows
      }
    }
  }
}

mkdirSync(outputDir, { recursive: true });
cpSync(join(repoRoot, 'game'), join(outputDir, 'game'), { recursive: true });

const shotsTarget = join(outputDir, 'screenshots');
mkdirSync(shotsTarget, { recursive: true });
const shotsSource = join(repoRoot, 'screenshots');
if (existsSync(shotsSource)) {
  cpSync(shotsSource, shotsTarget, { recursive: true });
}

const dossierPayload = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});

writeFileSync(join(outputDir, 'dossier.json'), dossierPayload, { mode: 0o644 });
ensureReadableTree(outputDir);
