/* Grabbit - system helpers: running tools, quoting, paths.
   Every external tool runs through run(). User text (links, folder names) never goes
   on a command line: it is written to a job file the tool reads, so nothing a user
   pastes can be run as a command. */
'use strict';

const Sys = (() => {
  const isWin = () => window.NL_OS === 'Windows';
  const isMac = () => window.NL_OS === 'Darwin';
  const sep = () => (isWin() ? '\\' : '/');

  // Join path parts with the platform separator.
  function join(...parts) {
    const s = sep();
    return parts
      .filter((p) => p !== undefined && p !== null && p !== '')
      .map((p, i) => {
        p = String(p);
        if (isWin()) p = p.replace(/\//g, '\\');
        if (i > 0) p = p.replace(/^[\\/]+/, '');
        if (i < parts.length - 1) p = p.replace(/[\\/]+$/, '');
        return p;
      })
      .join(s);
  }

  // Quote one argument for the shell that Neutralino starts (cmd.exe /c or /bin/sh -c).
  // Only used for paths Grabbit controls (its data folder), never for pasted text.
  function q(arg) {
    arg = String(arg);
    if (isWin()) return '"' + arg.replace(/"/g, '') + '"';
    return "'" + arg.replace(/'/g, "'\"'\"'") + "'";
  }

  // Quote for yt-dlp config files (Python shlex, POSIX rules): single quotes are literal.
  function cq(arg) {
    return "'" + String(arg).replace(/'/g, "'\"'\"'") + "'";
  }

  // Prefix that makes Python tools print UTF-8 (Hebrew titles, paths).
  function envPrefix() {
    return isWin() ? 'set PYTHONIOENCODING=utf-8&& set PYTHONUTF8=1&& ' : 'PYTHONIOENCODING=utf-8 PYTHONUTF8=1 ';
  }

  const procs = new Map(); // virtual id -> handlers
  let listening = false;

  function listen() {
    if (listening) return;
    listening = true;
    Neutralino.events.on('spawnedProcess', (evt) => {
      const d = evt.detail;
      const h = procs.get(d.id);
      if (!h) return;
      if (d.action === 'stdOut') h.onOut(d.data);
      else if (d.action === 'stdErr') h.onErr(d.data);
      else if (d.action === 'exit') {
        procs.delete(d.id);
        h.onExit(d.data);
      }
    });
  }

  /* Run a command. Streams output line by line (both \n and \r end a line, so progress
     meters that redraw with \r are seen too). Resolves {code, out, err}. */
  function run(command, opts = {}) {
    listen();
    let out = '', err = '', bufO = '', bufE = '';
    const feed = (buf, chunk, cb) => {
      buf += chunk;
      const parts = buf.split(/\r\n|\r|\n/);
      buf = parts.pop();
      if (cb) for (const line of parts) if (line) cb(line);
      return buf;
    };
    const handle = { pid: null, id: null, cancelled: false };
    const promise = new Promise((resolve, reject) => {
      const h = {
        onOut: (c) => { out += c; bufO = feed(bufO, c, opts.onLine); },
        onErr: (c) => { err += c; bufE = feed(bufE, c, opts.onErrLine || opts.onLine); },
        onExit: (code) => {
          if (bufO && opts.onLine) opts.onLine(bufO);
          if (bufE && (opts.onErrLine || opts.onLine)) (opts.onErrLine || opts.onLine)(bufE);
          resolve({ code: Number(code), out, err, cancelled: handle.cancelled });
        },
      };
      Neutralino.os.spawnProcess(command, opts.cwd ? { cwd: opts.cwd } : {})
        .then((p) => { handle.id = p.id; handle.pid = p.pid; procs.set(p.id, h); })
        .catch(reject);
    });
    handle.promise = promise;
    handle.kill = () => kill(handle);
    return handle;
  }

  // Stop a running tool and everything it started (yt-dlp starts ffmpeg).
  async function kill(handle) {
    handle.cancelled = true;
    if (!handle.pid) return;
    try {
      if (isWin()) {
        await Neutralino.os.execCommand(`taskkill /PID ${handle.pid} /T /F`, { background: true });
      } else {
        await Neutralino.os.execCommand(`pkill -TERM -P ${handle.pid}; kill -TERM ${handle.pid}`, { background: true });
      }
    } catch (e) { /* already gone */ }
  }

  async function exec(command) {
    try { return await Neutralino.os.execCommand(command); }
    catch (e) { return { exitCode: -1, stdOut: '', stdErr: String(e && e.message || e) }; }
  }

  async function exists(path) {
    try { await Neutralino.filesystem.getStats(path); return true; } catch (e) { return false; }
  }

  async function mkdirp(path) {
    if (await exists(path)) return;
    const parts = path.split(/[\\/]/);
    let cur = '';
    for (let i = 0; i < parts.length; i++) {
      cur = i === 0 ? parts[0] : cur + sep() + parts[i];
      if (!cur || /^[A-Za-z]:$/.test(cur)) continue;
      if (!(await exists(cur))) {
        try { await Neutralino.filesystem.createDirectory(cur); } catch (e) { /* race */ }
      }
    }
  }

  async function rmrf(path) {
    if (!(await exists(path))) return;
    try { await Neutralino.filesystem.remove(path); } catch (e) {
      await exec(isWin() ? `rmdir /s /q ${q(path)}` : `rm -rf ${q(path)}`);
    }
  }

  // Show a file in Finder / Explorer, selected.
  async function reveal(path) {
    if (isWin()) await Neutralino.os.execCommand(`explorer /select,${q(path)}`, { background: true });
    else if (isMac()) await Neutralino.os.execCommand(`open -R ${q(path)}`, { background: true });
    else await Neutralino.os.execCommand(`xdg-open ${q(path.replace(/\/[^/]*$/, ''))}`, { background: true });
  }

  async function openPath(path) {
    if (isWin()) await Neutralino.os.execCommand(`start "" ${q(path)}`, { background: true });
    else if (isMac()) await Neutralino.os.execCommand(`open ${q(path)}`, { background: true });
    else await Neutralino.os.execCommand(`xdg-open ${q(path)}`, { background: true });
  }

  return { isWin, isMac, sep, join, q, cq, envPrefix, run, kill, exec, exists, mkdirp, rmrf, reveal, openPath };
})();
