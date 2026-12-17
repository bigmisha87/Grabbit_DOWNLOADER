/* Grabbit - the download engines.
   Grabbit itself is a few megabytes. The engines that do the real work are open-source
   projects; Grabbit fetches their official builds from GitHub the first time it opens,
   keeps them in its own data folder, and keeps yt-dlp up to date (sites change often). */
'use strict';

const Engines = (() => {
  const GH = 'https://github.com';
  const FFMPEG_TAG = 'b6.1.1';
  const QJS_TAG = 'v0.18.0';

  let root = '', dir = '', jobs = '';
  let platform = 'win'; // win | mac-arm64 | mac-x64 | linux
  const state = { ytdlp: null, gdl: null, ready: false, js: [] };

  function plan() {
    const p = platform;
    const ff = (name) => {
      const map = { win: `${name}-win32-x64.gz`, 'mac-arm64': `${name}-darwin-arm64.gz`, 'mac-x64': `${name}-darwin-x64.gz`, linux: `${name}-linux-x64.gz` };
      return { url: `${GH}/eugeneware/ffmpeg-static/releases/download/${FFMPEG_TAG}/${map[p]}`, kind: 'gz' };
    };
    const qjsMap = { win: 'qjs-windows-x86_64.exe', 'mac-arm64': 'qjs-darwin-arm64', 'mac-x64': 'qjs-darwin-x86_64', linux: 'qjs-linux-x86_64' };
    const ytMap = { win: 'yt-dlp_win.zip', 'mac-arm64': 'yt-dlp_macos.zip', 'mac-x64': 'yt-dlp_macos.zip', linux: 'yt-dlp_linux.zip' };
    const gdlMap = { win: 'gallery-dl_windows.exe', 'mac-arm64': 'gallery-dl_macos', 'mac-x64': null, linux: 'gallery-dl_linux' };
    return {
      ytdlp: { label: 'yt-dlp', url: `${GH}/yt-dlp/yt-dlp/releases/latest/download/${ytMap[p]}`, kind: 'zip', mb: p === 'win' ? 24 : 56 },
      ffmpeg: { label: 'FFmpeg', ...ff('ffmpeg'), mb: p === 'win' ? 30 : 20 },
      ffprobe: { label: 'FFprobe', ...ff('ffprobe'), mb: p === 'win' ? 30 : 20 },
      qjs: { label: 'QuickJS', url: `${GH}/quickjs-ng/quickjs/releases/download/${QJS_TAG}/${qjsMap[p]}`, kind: 'bin', mb: 2 },
      gdl: gdlMap[p] ? { label: 'gallery-dl', url: `${GH}/gdl-org/builds/releases/latest/download/${gdlMap[p]}`, kind: 'bin', mb: 23 } : null,
    };
  }

  const exe = (n) => (Sys.isWin() ? n + '.exe' : n);
  const paths = () => ({
    ytdlp: Sys.join(dir, 'yt-dlp', Sys.isWin() ? 'yt-dlp.exe' : (Sys.isMac() ? 'yt-dlp_macos' : 'yt-dlp_linux')),
    ffmpeg: Sys.join(dir, exe('ffmpeg')),
    ffprobe: Sys.join(dir, exe('ffprobe')),
    qjs: Sys.join(dir, exe('qjs')),
    gdl: Sys.join(dir, exe('gallery-dl')),
  });

  async function init() {
    const data = await Neutralino.os.getPath('data');
    root = Sys.join(data, 'Grabbit');
    dir = Sys.join(root, 'engines');
    jobs = Sys.join(root, 'jobs');
    await Sys.mkdirp(dir);
    await Sys.mkdirp(jobs);
    if (Sys.isWin()) platform = 'win';
    else if (Sys.isMac()) platform = (await appleSilicon()) ? 'mac-arm64' : 'mac-x64';
    else platform = 'linux';
    await Sys.rmrf(Sys.join(root, 'work'));
    // Clear job files left from last time.
    try {
      const old = await Neutralino.filesystem.readDirectory(jobs);
      for (const f of old) if (f.type === 'FILE') await Neutralino.filesystem.remove(Sys.join(jobs, f.entry)).catch(() => {});
    } catch (e) { /* fine */ }
  }

  /* Neutralino calls Apple Silicon 'arm', never 'arm64'. The sysctl answer also holds when
     Grabbit itself runs through Rosetta. */
  async function appleSilicon() {
    if (['arm', 'arm64'].includes(window.NL_ARCH)) return true;
    return ((await Sys.exec('sysctl -n hw.optional.arm64 2>/dev/null')).stdOut || '').trim() === '1';
  }

  /* An Intel-only engine on Apple Silicon. Earlier builds installed those there (they run only
     through Rosetta), so they count as missing and are fetched again. */
  async function wrongArch(path) {
    if (platform !== 'mac-arm64') return false;
    const kind = (await Sys.exec(`file -b ${Sys.q(path)}`)).stdOut || '';
    return /x86_64/.test(kind) && !/arm64/.test(kind);
  }

  async function missing() {
    const p = paths();
    const need = [];
    for (const k of ['ytdlp', 'ffmpeg', 'ffprobe', 'qjs']) {
      if (!(await Sys.exists(p[k])) || (await wrongArch(p[k]))) need.push(k);
    }
    return need;
  }

  // Download one file with curl, reporting 0..1. curl ships with Windows 10+ and macOS.
  function curl(url, out, onProgress) {
    const cmd = `curl -L --fail --retry 3 --retry-delay 2 --connect-timeout 20 -o ${Sys.q(out)} ${Sys.q(url)}`;
    const h = Sys.run(cmd, {
      onErrLine: (line) => {
        const m = line.match(/^\s*(\d{1,3})\s+[\d.]+[kMG]?\s/);
        if (m && onProgress) onProgress(Math.min(1, Number(m[1]) / 100));
      },
    });
    return h;
  }

  async function gunzip(src, dst) {
    if (Sys.isWin()) {
      const ps = (s) => "'" + s.replace(/'/g, "''") + "'";
      const script = `$i=[IO.File]::OpenRead(${ps(src)});$o=[IO.File]::Create(${ps(dst)});` +
        `$g=New-Object IO.Compression.GZipStream($i,[IO.Compression.CompressionMode]::Decompress);` +
        `$g.CopyTo($o);$g.Dispose();$o.Dispose();$i.Dispose()`;
      return Sys.run(`powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "${script}"`).promise;
    }
    return Sys.run(`gunzip -c ${Sys.q(src)} > ${Sys.q(dst)}`).promise;
  }

  async function unzip(src, dstDir) {
    await Sys.rmrf(dstDir);
    await Sys.mkdirp(dstDir);
    if (Sys.isWin()) return Sys.run(`tar -xf ${Sys.q(src)} -C ${Sys.q(dstDir)}`).promise;
    if (Sys.isMac()) return Sys.run(`ditto -x -k ${Sys.q(src)} ${Sys.q(dstDir)}`).promise;
    return Sys.run(`unzip -q -o ${Sys.q(src)} -d ${Sys.q(dstDir)}`).promise;
  }

  // Make downloaded tools runnable (macOS/Linux): executable bit, no quarantine flag,
  // and an ad-hoc signature if one is missing (Apple Silicon refuses unsigned code).
  async function finishUnix(target) {
    if (Sys.isWin()) return;
    await Sys.exec(`chmod -R u+x ${Sys.q(target)}`);
    if (Sys.isMac()) {
      await Sys.exec(`xattr -dr com.apple.quarantine ${Sys.q(target)} 2>/dev/null; true`);
      let isDir = false;
      try { isDir = (await Neutralino.filesystem.getStats(target)).isDirectory; } catch (e) { /* ignore */ }
      if (!isDir) {
        const check = await Sys.exec(`codesign -v ${Sys.q(target)} 2>&1`);
        if (check.exitCode !== 0) await Sys.exec(`codesign --force -s - ${Sys.q(target)} 2>&1`);
      }
    }
  }

  /* Install one engine. key: ytdlp | ffmpeg | ffprobe | qjs | gdl */
  async function installOne(key, onProgress, holder) {
    const item = plan()[key];
    if (!item) throw new Error('not-available');
    const p = paths();
    const tmp = Sys.join(dir, `${key}.download`);
    const h = curl(item.url, tmp, onProgress);
    if (holder) holder.current = h;
    const r = await h.promise;
    if (r.cancelled) throw new Error('cancelled');
    if (r.code !== 0) throw new Error(`download ${item.label}: ${lastLine(r.err) || 'curl ' + r.code}`);
    if (item.kind === 'zip') {
      const target = Sys.join(dir, 'yt-dlp.new');
      const u = await unzip(tmp, target);
      if (u.code !== 0) throw new Error(`unpack ${item.label}: ${lastLine(u.err)}`);
      // Set the old one aside instead of deleting it: while something is downloading with it
      // (the MCP connection, say) Windows refuses the move, and the working engine stays whole.
      const cur = Sys.join(dir, 'yt-dlp'), old = Sys.join(dir, 'yt-dlp.old');
      await Sys.rmrf(old);
      const had = await Sys.exists(cur);
      if (had) await Neutralino.filesystem.move(cur, old);
      try { await Neutralino.filesystem.move(target, cur); }
      catch (e) { if (had) await Neutralino.filesystem.move(old, cur); throw e; }
      await finishUnix(cur);
      await Sys.rmrf(old);
    } else if (item.kind === 'gz') {
      const out = p[key];
      // A new file, not the old one rewritten: macOS keeps the old signature of a rewritten file.
      await Sys.rmrf(out);
      const g = await gunzip(tmp, out);
      if (g.code !== 0) throw new Error(`unpack ${item.label}: ${lastLine(g.err)}`);
      await finishUnix(out);
    } else {
      const out = p[key];
      await Sys.rmrf(out);
      await Neutralino.filesystem.move(tmp, out);
      await finishUnix(out);
    }
    await Sys.rmrf(tmp);
    if (onProgress) onProgress(1);
  }

  /* First run: fetch everything that is missing. report({step, total, label, frac, overall}) */
  async function installMissing(report, holder) {
    const need = await missing();
    const pl = plan();
    const totalMb = need.reduce((a, k) => a + pl[k].mb, 0) || 1;
    let doneMb = 0;
    for (let i = 0; i < need.length; i++) {
      const k = need[i];
      await installOne(k, (f) => report({ step: i + 1, total: need.length, label: pl[k].label, frac: f, overall: (doneMb + f * pl[k].mb) / totalMb }), holder);
      doneMb += pl[k].mb;
    }
    await refreshVersions();
  }

  async function version(path) {
    if (!(await Sys.exists(path))) return null;
    const r = await Sys.exec(`${Sys.q(path)} --version`);
    if (r.exitCode !== 0) return null;
    return (r.stdOut || '').trim().split(/\s+/)[0] || null;
  }

  /* YouTube makes yt-dlp solve a JavaScript puzzle first. Node.js or Deno, when this computer
     already has one, solve it about three times faster than the bundled QuickJS (about 4 s
     instead of 15 for a link). yt-dlp picks the fastest one it is given, and skips one that is
     too old, so QuickJS stays as the fallback. Nothing is installed for this. */
  async function findJs() {
    const cmd = Sys.isWin()
      ? 'where deno node'
      // Apps opened from the Dock get a short PATH: also ask the login shell and the usual places.
      : `{ /bin/zsh -lc 'command -v deno; command -v node' 2>/dev/null; PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.deno/bin:$HOME/.volta/bin"; command -v deno; command -v node; }`;
    const found = [];
    for (const line of ((await Sys.exec(cmd)).stdOut || '').split(/\r?\n/)) {
      const p = line.trim();
      const name = (p.split(/[\\/]/).pop() || '').replace(/\.exe$/i, '').toLowerCase();
      if (!['deno', 'node'].includes(name) || found.some((f) => f.name === name)) continue;
      if (Sys.isWin() && !/\.exe$/i.test(p)) continue;
      if (!(await Sys.exists(p))) continue;
      const v = await Sys.exec(`${Sys.q(p)} --version`);
      const version = ((v.stdOut || '').match(/\d+\.\d+\.\d+/) || [])[0];
      if (v.exitCode === 0 && version) found.push({ name, path: p, version });
    }
    state.js = found;
    return found;
  }

  async function refreshVersions() {
    const p = paths();
    await findJs();
    state.ytdlp = await version(p.ytdlp);
    state.gdl = await version(p.gdl);
    state.ready = !!state.ytdlp && (await missing()).length === 0;
    return state;
  }

  // Latest yt-dlp release tag, read from GitHub's "latest" redirect (no API key needed).
  async function latestTag(repo) {
    const r = await Sys.exec(`curl -sI --connect-timeout 10 ${Sys.q(`${GH}/${repo}/releases/latest`)}`);
    const m = (r.stdOut || '').match(/^location:.*\/tag\/v?([^\s/]+)\s*$/im);
    return m ? m[1] : null;
  }

  // Compare yt-dlp style versions (2026.12.12 or 2026.12.12.123456).
  function newer(a, b) {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (x !== y) return x > y;
    }
    return false;
  }

  async function checkYtdlpUpdate() {
    const latest = await latestTag('yt-dlp/yt-dlp');
    if (!latest || !state.ytdlp) return null;
    return newer(latest, state.ytdlp) ? latest : null;
  }

  async function updateYtdlp(onProgress) {
    await installOne('ytdlp', onProgress);
    await refreshVersions();
    return state.ytdlp;
  }

  async function updateGdl(onProgress) {
    await installOne('gdl', onProgress);
    await refreshVersions();
    return state.gdl;
  }

  function lastLine(s) {
    const lines = String(s || '').split(/\r?\n|\r/).map((l) => l.trim()).filter(Boolean);
    return lines[lines.length - 1] || '';
  }

  return {
    init, missing, installMissing, installOne, refreshVersions, findJs, checkYtdlpUpdate, updateYtdlp, updateGdl,
    plan, paths, state,
    get dir() { return dir; }, get jobs() { return jobs; }, get root() { return root; },
    hasGdl: () => !!plan().gdl,
    lastLine,
  };
})();
