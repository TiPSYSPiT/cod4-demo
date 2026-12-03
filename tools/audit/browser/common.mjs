// Shared by the browser drivers: the scenario text as the page runs it, the profile folders, stopping a browser.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const AUDIT = path.resolve(HERE, '..');
export const OUT = path.join(AUDIT, 'out', 'browser');

/** the scenario as one async function body: the helpers, ARGS, the scenario (the driver's evaluation is not bound by the
 *  page's CSP) */
export function scenarioText(file, args = {}) {
  return 'window.__args = ' + JSON.stringify(args) + ';\n' + fs.readFileSync(path.join(HERE, 'helpers.js'), 'utf8') + '\n' + fs.readFileSync(file, 'utf8');
}

/** the profile folder of a browser (reused: site storage is cleared at the start of every run) */
export function profileDir(name) {
  const p = path.join(AUDIT, 'out', 'profiles', name);
  fs.mkdirSync(p, { recursive: true });
  return p;
}

/** end a browser: its process tree, then whatever detached from it (helper processes) - found by the profile folder
 *  in their command line (Windows); elsewhere the process itself */
export function stopBrowser(proc, prof) {
  if (process.platform !== 'win32') { try { proc.kill('SIGKILL'); } catch { /* gone */ } return; }
  try { spawnSync('taskkill', ['/T', '/F', '/PID', String(proc.pid)], { stdio: 'ignore' }); } catch { proc.kill(); }
  const q = prof.replace(/'/g, "''");
  spawnSync('powershell', ['-NoProfile', '-Command',
    `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${q}') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`], { stdio: 'ignore' });
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** the installed browsers (Windows defaults; CHROME / FIREFOX override) */
export function browserPath(name) {
  const env = { chrome: process.env.CHROME, firefox: process.env.FIREFOX }[name];
  if (env) return env;
  const cands = {
    chrome: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'],
    firefox: ['C:/Program Files/Mozilla Firefox/firefox.exe', 'C:/Program Files (x86)/Mozilla Firefox/firefox.exe', '/usr/bin/firefox']
  }[name] || [];
  return cands.find(p => fs.existsSync(p)) || null;
}
