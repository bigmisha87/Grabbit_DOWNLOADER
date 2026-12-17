// Runs the app's own download code (resources/js/sys.js, engines.js, grab.js) under Node.
// The app gets its system calls from Neutralino; here a small stand-in provides the same ones,
// so a fix in the app is a fix here too.
import { spawn, exec } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const APP_JS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'resources', 'js');
const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';
const HOME = os.homedir();

// Same data folder as the app (Neutralino's "data" path).
const DATA = WIN ? process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming')
  : MAC ? path.join(HOME, 'Library', 'Application Support')
    : process.env.XDG_DATA_HOME || path.join(HOME, '.local', 'share');
const ENGINES = path.join(DATA, 'Grabbit', 'engines');
const SETTINGS = path.join(DATA, 'il.co.misha.grabbit', '.storage', 'settings.neustorage');

// Each connection works in its own temporary folder: the app empties its own work folder
// whenever it opens, and several programs may be connected at once.
const TMP_ALL = path.join(os.tmpdir(), 'grabbit-mcp');
const TMP = path.join(TMP_ALL, String(process.pid));

/* ---------- the stand-in for Neutralino ---------- */
const bus = new EventEmitter();
let spawnSeq = 0;

function spawnProcess(command, opts = {}) {
  const id = ++spawnSeq;
  const child = WIN
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${command}"`], { cwd: opts.cwd, windowsVerbatimArguments: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    : spawn('/bin/sh', ['-c', command], { cwd: opts.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  const send = (action, data) => bus.emit('spawnedProcess', { detail: { id, action, data } });
  child.stdout.setEncoding('utf8').on('data', (d) => send('stdOut', d));
  child.stderr.setEncoding('utf8').on('data', (d) => send('stdErr', d));
  child.on('error', (e) => send('stdErr', `ERROR: ${e.message}\n`));
  child.on('close', (code) => send('exit', code ?? -1));
  return Promise.resolve({ id, pid: child.pid });
}

function execCommand(command) {
  return new Promise((resolve) => {
    exec(command, { windowsHide: true, maxBuffer: 1 << 26 }, (err, stdOut, stdErr) => resolve({ exitCode: err ? (err.code ?? -1) : 0, stdOut, stdErr }));
  });
}

const Neutralino = {
  events: { on: async (name, fn) => { bus.on(name, fn); } },
  os: { spawnProcess, execCommand },
  filesystem: {
    writeFile: (p, data) => fs.writeFile(p, data, 'utf8'),
    getStats: (p) => fs.stat(p),
    createDirectory: (p) => fs.mkdir(p, { recursive: true }),
    move: (a, b) => fs.rename(a, b),
    copy: (a, b) => fs.copyFile(a, b, fs.constants.COPYFILE_EXCL),
    remove: (p) => fs.rm(p, { recursive: true }),
  },
};

/* ---------- the app's code ---------- */
function load(files, name, extra = {}) {
  const ctx = vm.createContext({
    window: { NL_OS: WIN ? 'Windows' : MAC ? 'Darwin' : 'Linux', NL_ARCH: process.arch === 'arm64' ? 'arm64' : 'x64' },
    Neutralino, URL, console, setTimeout, clearTimeout, ...extra,
  });
  for (const f of files) vm.runInContext(readFileSync(path.join(APP_JS, f), 'utf8'), ctx, { filename: f });
  return vm.runInContext(name, ctx);
}

const real = load(['sys.js', 'engines.js'], '({ Sys, Engines })');
// Before init() the app's paths are relative; put them in the real engines folder.
const enginePaths = Object.fromEntries(Object.entries(real.Engines.paths()).map(([k, p]) => [k, path.join(ENGINES, p)]));
const Engines = { dir: ENGINES, jobs: path.join(TMP, 'jobs'), root: TMP, paths: () => enginePaths, hasGdl: () => !(MAC && process.arch !== 'arm64'), state: real.Engines.state };

export const { Sys, Grab } = load(['sys.js', 'grab.js'], '({ Sys, Grab })', { Engines });
const I18N = load(['i18n.js'], 'I18N');

export function errorText(err) {
  const known = I18N.en['err_' + err.code] || I18N.en.err_other;
  return { code: err.code, message: known, details: (err.raw || '').slice(0, 300) || undefined };
}

/* ---------- settings and engines ---------- */
async function isFolder(p) {
  try { return (await fs.stat(p)).isDirectory(); } catch { return false; }
}

// What the user chose in the app: save folder, MP4 compatibility, browser sign-in.
export async function settings() {
  let s = {};
  try { s = JSON.parse(await fs.readFile(SETTINGS, 'utf8')); } catch { /* the app was never opened */ }
  const folder = s.folder && (await isFolder(s.folder)) ? s.folder : path.join(HOME, 'Downloads');
  return { folder, compat: s.compat !== false, browser: s.browser || 'none' };
}

export async function checkFolder(folder) {
  if (!path.isAbsolute(folder)) throw new Error(`Give a full folder path, not "${folder}".`);
  const full = path.resolve(folder);
  if (!(await isFolder(full))) throw new Error(`The folder does not exist: ${full}`);
  return full;
}

export function missingEngines() {
  return ['ytdlp', 'ffmpeg', 'ffprobe', 'qjs'].filter((k) => !existsSync(enginePaths[k]));
}

export function needEngines() {
  const m = missingEngines();
  if (m.length) throw new Error(`Grabbit's engines are not installed yet (${m.join(', ')}). Ask the user to open the Grabbit app once; it installs them by itself.`);
}

export async function needGallery() {
  if (!existsSync(enginePaths.gdl)) throw new Error('The image engine is not installed yet. Ask the user to paste this link in the Grabbit app once; it installs the engine by itself.');
}

export async function versions() {
  const v = async (p) => {
    if (!existsSync(p)) return 'not installed';
    const r = await execCommand(`${Sys.q(p)} --version`);
    return r.stdOut.trim().split(/\s+/)[0] || 'does not answer';
  };
  const [ytdlp, gdl] = await Promise.all([v(enginePaths.ytdlp), v(enginePaths.gdl)]);
  const js = Object.fromEntries(Engines.state.js.map((j) => [j.name, j.version]));
  return { 'yt-dlp': ytdlp, 'gallery-dl': gdl, ...js, quickjs: existsSync(enginePaths.qjs) ? '0.18.0 (used when there is no Node.js or Deno)' : 'not installed' };
}

/* ---------- temporary folder ---------- */
export async function openWorkspace() {
  await fs.mkdir(Engines.jobs, { recursive: true });
  await real.Engines.findJs(); // Node.js or Deno on this computer reads YouTube faster
  // Clear what a connection that was closed by force left behind.
  for (const name of readdirSync(TMP_ALL)) {
    const pid = Number(name);
    if (!pid || pid === process.pid) continue;
    try { process.kill(pid, 0); } catch (e) {
      if (e.code === 'ESRCH') await fs.rm(path.join(TMP_ALL, name), { recursive: true, force: true }).catch(() => {});
    }
  }
}

export async function closeWorkspace() {
  await fs.rm(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
