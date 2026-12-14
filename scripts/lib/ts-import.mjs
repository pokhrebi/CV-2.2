/**
 * Import a TypeScript file from src/ in plain Node (build scripts and tests).
 * The file is compiled on its own, so it may only import types (type-only imports are dropped).
 */
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import ts from 'typescript';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** relPath is relative to the repository root, e.g. 'src/app/pages/blog/article-format.ts'. */
export async function importTs(relPath) {
  const src = readFileSync(join(ROOT, relPath), 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const file = join(tmpdir(), `${relPath.replace(/[^a-z0-9]+/gi, '-')}-${process.pid}-${Date.now()}.mjs`);
  writeFileSync(file, js);
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    rmSync(file, { force: true });
  }
}
