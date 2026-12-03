// Loads the viewer's DOM-free scripts (parser, common, analysis - as index.html does, in its order) into a
// Node vm context and returns its C4 namespace. Used by the audit scripts; read-only.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function loadC4() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
    .filter(s => !s.startsWith('js/c4/ui/') && !s.endsWith('worker.js'));
  const ctx = { console, TextDecoder, Math, Date, performance: { now: () => Date.now() } };
  ctx.self = ctx; ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of scripts) vm.runInContext(fs.readFileSync(path.join(ROOT, s), 'utf8'), ctx, { filename: s });
  return { C4: ctx.C4, scripts };
}
