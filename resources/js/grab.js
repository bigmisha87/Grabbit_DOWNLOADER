/* Grabbit - reading a link and downloading it.
   Video and audio go through yt-dlp (1,800+ sites). Image posts and galleries
   (Pinterest pins, Instagram photos, Behance, ArtStation...) go through gallery-dl. */
'use strict';

const Grab = (() => {
  // Sites where the post is usually pictures: ask gallery-dl first.
  const GALLERY_FIRST = /(^|\.)(behance\.net|artstation\.com|deviantart\.com|flickr\.com|imgur\.com|tumblr\.com|pixiv\.net|wikiart\.org|unsplash\.com|500px\.com|danbooru\.donmai\.us|bsky\.app)$/i;
  const IMAGE_EXT = /^(jpe?g|png|webp|gif|avif|heic)$/i;

  let jobSeq = 0;

  function host(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }

  // Link files are plain ASCII: anything else is percent-encoded first.
  function asciiUrl(url) {
    return url.replace(/[^\x21-\x7e]/g, (c) => encodeURIComponent(c));
  }

  function isUrl(text) {
    if (!text) return false;
    const t = text.trim();
    if (/\s/.test(t) || t.length > 3000) return false;
    try { const u = new URL(t); return u.protocol === 'http:' || u.protocol === 'https:'; } catch (e) { return false; }
  }

  function vimeoPlayer(url) {
    const m = url.match(/^https?:\/\/(?:www\.)?vimeo\.com\/(?:channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d+)(?:\/([0-9a-f]+))?\/?(?:[?#].*)?$/i);
    return m ? `https://player.vimeo.com/video/${m[1]}${m[2] ? '?h=' + m[2] : ''}` : null;
  }

  // A link to one video that also carries a playlist (YouTube "watch?v=..&list=..").
  function hasPlaylistToo(url) {
    try { const u = new URL(url); return !!(u.searchParams.get('list') && (u.searchParams.get('v') || /youtu\.be$/.test(u.hostname))); } catch (e) { return false; }
  }

  async function writeJob(lines) {
    const id = `${Date.now().toString(36)}-${++jobSeq}`;
    const file = Sys.join(Engines.jobs, `${id}.conf`);
    await Neutralino.filesystem.writeFile(file, lines.join('\n') + '\n');
    return file;
  }

  async function writeUrls(urls) {
    const id = `${Date.now().toString(36)}-${++jobSeq}`;
    const file = Sys.join(Engines.jobs, `${id}.txt`);
    await Neutralino.filesystem.writeFile(file, urls.map(asciiUrl).join('\n') + '\n');
    return file;
  }

  function baseYtdlpConf(settings) {
    const p = Engines.paths();
    const lines = [
      '# coding: utf-8',
      '--encoding utf-8',
      '--no-color',
      `--js-runtimes ${Sys.cq('quickjs:' + p.qjs)}`,
      `--ffmpeg-location ${Sys.cq(Engines.dir)}`,
      '--socket-timeout 20',
      '--retries 5',
      '--fragment-retries 5',
      '--concurrent-fragments 4',
    ];
    for (const js of Engines.state.js || []) lines.push(`--js-runtimes ${Sys.cq(js.name + ':' + js.path)}`);
    if (settings.browser && settings.browser !== 'none') lines.push(`--cookies-from-browser ${Sys.cq(settings.browser)}`);
    return lines;
  }

  // The link comes from a file (-a), or the whole reading from an earlier -J (--load-info-json).
  function ytdlpCmd(conf, urlFile, infoFile) {
    const what = infoFile ? `--load-info-json ${Sys.q(infoFile)}` : `-a ${Sys.q(urlFile)}`;
    return Sys.envPrefix() + `${Sys.q(Engines.paths().ytdlp)} --ignore-config --config-locations ${Sys.q(conf)} ${what}`;
  }

  // A YouTube reading can start the download straight away for a while, instead of reading
  // the link a second time. Its video addresses expire after a few hours; stay well inside.
  const REUSE_MS = 20 * 60 * 1000;
  const reusable = (s) => s.kind === 'media' && s.infoFile && /^youtube$/i.test(s.site || '') && Date.now() - s.readAt < REUSE_MS;

  // gallery-dl's Windows build ignores PYTHONUTF8 and prints in the system code page, which
  // turns Hebrew folder names into garbage. Its own config can force UTF-8, line by line.
  const UTF8 = { encoding: 'utf-8', errors: 'replace', line_buffering: true };

  // One picture lands straight in the save folder; a gallery keeps gallery-dl's own
  // folders (site/user) so many posts don't pile up loose.
  function gdlConf(settings, folder, single) {
    const extractor = { 'base-directory': folder || '.', skip: true };
    if (single) extractor.directory = [];
    if (settings.browser && settings.browser !== 'none') extractor.cookies = [settings.browser];
    return JSON.stringify({ extractor, output: { mode: 'pipe', shorten: false, skip: true, progress: false, stdout: UTF8, stderr: UTF8 } }, null, 1);
  }

  async function gdlCmd(settings, folder, urlFile, extra = '', single = false) {
    const id = `${Date.now().toString(36)}-${++jobSeq}`;
    const conf = Sys.join(Engines.jobs, `${id}.json`);
    await Neutralino.filesystem.writeFile(conf, gdlConf(settings, folder, single));
    return Sys.envPrefix() + `${Sys.q(Engines.paths().gdl)} --config-ignore -c ${Sys.q(conf)} ${extra} -i ${Sys.q(urlFile)}`;
  }

  function errorFrom(text) {
    const lines = String(text || '').split(/\r?\n|\r/).map((l) => l.trim()).filter(Boolean);
    const errs = lines.filter((l) => /^ERROR:|\[error\]/i.test(l));
    const raw = (errs[errs.length - 1] || lines[lines.length - 1] || '').replace(/^ERROR:\s*/, '').replace(/^\[[^\]]+\]\[error\]\s*/i, '');
    return { raw, code: classify(raw + ' ' + errs.join(' ')) };
  }

  // Order matters: yt-dlp adds login advice to many messages, so the specific causes come first.
  function classify(s) {
    if (/confirm you.?re not a bot|sign in to confirm you/i.test(s)) return 'bot';
    if (/cookie.*(database|decrypt|could not|failed)|failed to decrypt|dpapi|could not copy .*cookie|app.?bound/i.test(s)) return 'cookies';
    if (/getaddrinfo|could not resolve|failed to resolve|timed out|network is unreachable|connection (refused|reset|aborted)|ssl:|certificate verify/i.test(s)) return 'network';
    if (/drm.?protected|\bDRM\b/i.test(s)) return 'drm';
    if (/requested format is not available/i.test(s)) return 'format';
    if (/\b(404|410)\b|video (is )?(unavailable|not available)|(post|content|media) (is )?not available|'unavailable'|has been removed|does not exist/i.test(s)) return 'gone';
    if (/\blog.?in\b|logged.?in|sign in|cookies|\bprivate\b|authentication|\b401\b|unauthorized|rate.?limit|not available.*account|age.?(restrict|verif|limit|gate)|confirm your age/i.test(s)) return 'login';
    if (/unsupported url|no suitable extractor|not supported/i.test(s)) return 'unsupported';
    if (/no video|there is no video|no media found|no formats? found|only images/i.test(s)) return 'novideo';
    if (/http error 403|forbidden|signature|nsig|player|blocked/i.test(s)) return 'blocked';
    if (/no space left|disk full|errno 28/i.test(s)) return 'disk';
    if (/network|connection/i.test(s)) return 'network';
    return 'other';
  }

  /* ---------- analyze ---------- */

  async function analyzeYtdlp(url, settings, wholePlaylist, holder) {
    const conf = await writeJob([...baseYtdlpConf(settings), '-J', '--flat-playlist', wholePlaylist ? '--yes-playlist' : '--no-playlist', '--no-warnings']);
    const urls = await writeUrls([url]);
    const h = Sys.run(ytdlpCmd(conf, urls));
    if (holder) holder.current = h;
    const r = await h.promise;
    if (r.cancelled) return { cancelled: true };
    let info = null;
    const line = r.out.trim().split(/\r?\n/).filter((l) => l.startsWith('{')).pop() || '';
    try { info = JSON.parse(line); } catch (e) { info = null; }
    if (!info || r.code !== 0) return { error: errorFrom(r.err || r.out) };
    let infoFile = '';
    if (info._type !== 'playlist') {
      infoFile = Sys.join(Engines.jobs, `${Date.now().toString(36)}-${++jobSeq}.info.json`);
      try { await Neutralino.filesystem.writeFile(infoFile, line); } catch (e) { infoFile = ''; }
    }
    return { info, infoFile };
  }

  function summaryOf(y, url) {
    const s = summarize(y.info, url);
    if (y.infoFile) Object.assign(s, { infoFile: y.infoFile, readAt: Date.now() });
    return s;
  }

  function summarize(info, url) {
    const formats = Array.isArray(info.formats) ? info.formats : [];
    const VIDEO_EXT = /^(mp4|m4v|webm|mov|mkv|flv|ts|3gp|avi|wmv|ogv)$/i;
    const isVideoF = (f) => (f.vcodec && f.vcodec !== 'none') || (!f.vcodec && ((f.height || f.width) || VIDEO_EXT.test(f.ext || '') || /m3u8|dash/i.test(f.protocol || '')) && !IMAGE_EXT.test(f.ext || ''));
    const isAudioF = (f) => f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none');
    if (info._type === 'playlist') {
      const entries = info.entries || [];
      const first = entries[0] || {};
      const thumbs = info.thumbnails || first.thumbnails || [];
      return {
        kind: 'playlist', engine: 'ytdlp', url,
        title: info.title || info.id || url,
        uploader: info.uploader || info.channel || '',
        count: info.playlist_count || entries.length,
        thumb: pickThumb(thumbs) || first.thumbnail || '',
        site: info.extractor_key || host(url), hasVideo: true, hasAudio: true, heights: [2160, 1440, 1080, 720, 480, 360], sizes: {},
      };
    }
    const vids = formats.filter(isVideoF);
    let hasVideo = vids.length > 0 || (!formats.length && info.vcodec && info.vcodec !== 'none');
    const hasAudio = formats.some((f) => f.acodec && f.acodec !== 'none') || !!(info.acodec && info.acodec !== 'none');
    const imageOnly = !hasVideo && !hasAudio && (IMAGE_EXT.test(info.ext || '') || formats.every((f) => IMAGE_EXT.test(f.ext || '')));
    if (!formats.length && !info.vcodec && !imageOnly) hasVideo = true; // unknown: assume video
    const dim = (f) => (f.width && f.height ? Math.min(f.width, f.height) : f.height);
    const heights = [...new Set(vids.map(dim).filter(Boolean))].sort((a, b) => b - a);
    const dur = info.duration || 0;
    const sizeOf = (f) => f.filesize || f.filesize_approx || (f.tbr && dur ? (f.tbr * 1000 / 8) * dur : 0);
    const audios = formats.filter(isAudioF).sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0));
    const bestAudio = audios[0];
    const sizes = {};
    for (const H of [4320, 2160, 1440, 1080, 720, 480, 360, 240]) {
      const cand = vids.filter((f) => dim(f) && dim(f) <= H).sort((a, b) => (dim(b) - dim(a)) || (sizeOf(b) - sizeOf(a)));
      if (!cand.length) continue;
      let top = cand.filter((f) => dim(f) === dim(cand[0]));
      // yt-dlp picks the direct file over the streamed copy, whose bitrate reads about double.
      if (top.some((f) => f.filesize)) top = top.filter((f) => f.filesize);
      const avc = top.find((f) => /^(avc|h264)/i.test(f.vcodec || '')) || top[0];
      const v = sizeOf(avc);
      const a = avc.acodec && avc.acodec !== 'none' ? 0 : (bestAudio ? sizeOf(bestAudio) : 0);
      if (v) sizes[H] = v + a;
    }
    if (bestAudio && dur) sizes.mp3_320 = 320000 / 8 * dur, sizes.mp3_192 = 192000 / 8 * dur, sizes.mp3_128 = 128000 / 8 * dur;
    return {
      kind: imageOnly ? 'image' : 'media', engine: 'ytdlp', url,
      title: info.title || info.fulltitle || info.id || url,
      uploader: info.uploader || info.channel || info.creator || '',
      duration: dur,
      thumb: info.thumbnail || pickThumb(info.thumbnails || []),
      site: info.extractor_key || host(url),
      hasVideo, hasAudio: hasAudio || hasVideo, heights, sizes,
      maxHeight: heights[0] || 0,
    };
  }

  function pickThumb(thumbs) {
    if (!thumbs || !thumbs.length) return '';
    const ok = thumbs.filter((t) => t.url && !/\.webp($|\?)/.test(t.url));
    const list = (ok.length ? ok : thumbs).slice().sort((a, b) => (b.width || b.preference || 0) - (a.width || a.preference || 0));
    const mid = list.find((t) => t.width && t.width <= 1280) || list[0];
    return mid.url;
  }

  async function analyzeGdl(url, settings, holder) {
    if (!Engines.hasGdl()) return { error: { code: 'nogdl', raw: '' } };
    const urls = await writeUrls([url]);
    const h = Sys.run(await gdlCmd(settings, '', urls, '-g'));
    if (holder) holder.current = h;
    const r = await h.promise;
    if (r.cancelled) return { cancelled: true };
    const links = r.out.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^(https?:|ytdl:)/.test(l));
    if (!links.length) return { error: errorFrom(r.err || r.out) };
    const pics = links.filter((l) => /\.(jpe?g|png|webp|gif|avif)(\?|$)|[?&]format=(jpe?g|png|webp)/i.test(l));
    return {
      summary: {
        kind: 'gallery', engine: 'gdl', url,
        title: host(url), uploader: '', count: links.length,
        thumb: pics[0] || '', site: host(url), hasVideo: false, hasAudio: false, heights: [], sizes: {},
      },
    };
  }

  /* Read a link. ensureGdl(): async, installs gallery-dl on first need. */
  async function analyze(url, settings, { wholePlaylist = false, holder, ensureGdl } = {}) {
    const h = host(url);
    const tryGdl = async () => {
      if (!Engines.hasGdl()) return { error: { code: 'nogdl', raw: '' } };
      if (ensureGdl) await ensureGdl();
      return analyzeGdl(url, settings, holder);
    };
    if (GALLERY_FIRST.test(h)) {
      const g = await tryGdl();
      if (g.summary || g.cancelled) return g;
      const y = await analyzeYtdlp(url, settings, wholePlaylist, holder);
      if (y.info) return { summary: summaryOf(y, url) };
      return g;
    }
    let y = await analyzeYtdlp(url, settings, wholePlaylist, holder);
    if (y.cancelled) return y;
    // Vimeo's normal page now wants a login, but the same video opens in its embed player.
    const player = y.error && y.error.code === 'login' && vimeoPlayer(url);
    if (player) {
      const v = await analyzeYtdlp(player, settings, wholePlaylist, holder);
      if (v.cancelled) return v;
      if (v.info) { y = v; url = player; }
    }
    if (y.info) {
      const s = summaryOf(y, url);
      if (s.kind !== 'image') return { summary: s };
      const g = await tryGdl();
      return g.summary ? g : { summary: s };
    }
    // yt-dlp could not get video: maybe it is a picture post.
    if (['novideo', 'unsupported', 'other', 'format'].includes(y.error.code) || /instagram|pinterest|pin\.it|twitter|x\.com|threads|facebook|reddit|tiktok/i.test(h)) {
      const g = await tryGdl();
      if (g.summary || g.cancelled) return g;
      // A picture post: the image engine's reason (login needed, deleted) is the true one,
      // not yt-dlp's "no video here".
      if (['novideo', 'unsupported', 'other'].includes(y.error.code) && ['login', 'gone', 'cookies', 'network', 'nogdl'].includes(g.error && g.error.code)) return { error: g.error };
    }
    return { error: y.error };
  }

  /* ---------- download ---------- */

  function formatArgs(choice, settings) {
    const a = [];
    if (choice.type === 'video') {
      a.push("-f 'bv*+ba/b'");
      // Resolution comes first. Sorting by audio codec before it made "Best" with compat pick
      // YouTube's 360p file, the only one with AAC sound inside.
      const sort = [choice.quality && choice.quality !== 'best' ? `res:${choice.quality}` : 'res'];
      if (settings.compat) sort.push('vcodec:h264');
      sort.push('fps');
      if (settings.compat) sort.push('acodec:aac');
      a.push(`-S ${Sys.cq(sort.join(','))}`);
      a.push('--merge-output-format mp4', '--remux-video mp4', '--embed-metadata');
    } else {
      a.push("-f 'ba/b'", '-x');
      if (choice.type === 'wav') a.push('--audio-format wav');
      else a.push('--audio-format mp3', `--audio-quality ${choice.quality || '320'}K`, '--embed-thumbnail', '--convert-thumbnails jpg');
      a.push('--embed-metadata');
    }
    return a;
  }

  /* Start a download. cb: {progress({frac, speed, eta, stage, part, item, items}), file(path)}.
     Returns a handle with .promise -> {ok, files, error, cancelled} and .kill(). */
  // Never overwrite: "name.mp4" -> "name (2).mp4".
  async function uniquePath(path) {
    if (!(await Sys.exists(path))) return path;
    const m = path.match(/^(.*?)(\.[^.\\/]{1,8})?$/);
    for (let i = 2; i < 1000; i++) {
      const p = `${m[1]} (${i})${m[2] || ''}`;
      if (!(await Sys.exists(p))) return p;
    }
    return path;
  }

  async function moveFile(src, dst) {
    try { await Neutralino.filesystem.move(src, dst); }
    catch (e) { await Neutralino.filesystem.copy(src, dst); await Neutralino.filesystem.remove(src).catch(() => {}); }
  }

  /* Start a download. cb: {progress({frac, speed, eta, stage, part, item, items}), file(path)}.
     Returns a handle with .promise -> {ok, files, error, cancelled} and .kill().
     yt-dlp works in a private folder; each finished file is then moved into the save
     folder under a free name, so nothing already there is ever replaced or deleted. */
  async function download(job, settings, cb) {
    const s = job.summary;
    if (s.engine === 'gdl') return downloadGdl(job, settings, cb);
    const folder = settings.folder;
    const work = Sys.join(Engines.root, 'work', `${Date.now().toString(36)}-${++jobSeq}`);
    await Sys.mkdirp(work);
    const playlist = s.kind === 'playlist';
    const tmpl = playlist
      ? '%(playlist_title,playlist_id|Playlist).90B/%(playlist_index)03d %(title).120B.%(ext)s'
      : '%(title).150B.%(ext)s';
    const lines = [
      ...baseYtdlpConf(settings),
      ...formatArgs(job.choice, settings),
      `-P ${Sys.cq(work)}`,
      `-o ${Sys.cq(tmpl)}`,
      '--windows-filenames', '--no-mtime', '--newline', '--progress', '--progress-delta 0.25',
      playlist ? '--yes-playlist' : '--no-playlist',
      `--progress-template ${Sys.cq('download:@@P %(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(info.vcodec)s|%(info.acodec)s|%(info.format_id)s')}`,
      `--progress-template ${Sys.cq('postprocess:@@PP %(progress.postprocessor)s|%(progress.status)s')}`,
      `--print ${Sys.cq('before_dl:@@N %(playlist_index|1)s|%(n_entries|1)s|%(title)s')}`,
      `--print ${Sys.cq('after_move:@@F %(filepath)s')}`,
    ];
    const conf = await writeJob(lines);
    const urls = await writeUrls([s.url]);
    let reuse = reusable(s);
    const files = [];
    let moving = Promise.resolve();
    const relocate = async (f) => {
      const rel = f.startsWith(work) ? f.slice(work.length).replace(/^[\\/]+/, '') : f.split(/[\\/]/).pop();
      const target = await uniquePath(Sys.join(folder, rel));
      const parent = target.slice(0, Math.max(target.lastIndexOf('/'), target.lastIndexOf('\\')));
      if (parent) await Sys.mkdirp(parent);
      await moveFile(f, target);
      files.push(target);
      cb.file(target);
    };
    let part = 0, lastFmt = '', item = 1, items = playlist ? (s.count || 1) : 1, hasTwoParts = false;
    const onLine = (line) => {
      if (line.startsWith('@@P ')) {
        const [done, total, est, speed, eta, vc, ac, fmt] = line.slice(4).split('|');
        if (fmt !== lastFmt) { if (lastFmt) part++; lastFmt = fmt; }
        if (vc && vc !== 'none' && vc !== 'NA' && (!ac || ac === 'none')) hasTwoParts = true;
        const tot = Number(total) || Number(est) || 0;
        const f = tot ? Math.min(1, Number(done) / tot) : 0;
        // video+audio come as two downloads: video ~90% of the bar, audio the rest
        let frac = f;
        if (hasTwoParts) frac = part === 0 ? f * 0.9 : 0.9 + f * 0.1;
        const overall = (item - 1 + frac) / items;
        cb.progress({ frac: overall, speed: Number(speed) || 0, eta: Number(eta) || 0, stage: 'download', part: hasTwoParts ? part + 1 : 0, item, items, total: tot });
      } else if (line.startsWith('@@PP ')) {
        const [pp, st] = line.slice(5).split('|');
        if (st === 'started') cb.progress({ stage: ppStage(pp), item, items });
      } else if (line.startsWith('@@N ')) {
        const [idx, n] = line.slice(4).split('|');
        item = Number(idx) || item; if (Number(n)) items = Number(n);
        part = 0; lastFmt = ''; hasTwoParts = false;
        cb.progress({ frac: (item - 1) / items, stage: 'start', item, items });
      } else if (line.startsWith('@@F ')) {
        const f = line.slice(4).trim();
        if (f && f !== 'NA') moving = moving.then(() => relocate(f)).catch(() => {});
      }
    };
    let cur = null;
    const h = { cancelled: false, kill: async () => { h.cancelled = true; if (cur) await cur.kill(); } };
    const once = (fromReading) => {
      part = 0; lastFmt = ''; hasTwoParts = false;
      cur = Sys.run(ytdlpCmd(conf, urls, fromReading ? s.infoFile : ''), { onLine });
      return cur.promise;
    };
    h.promise = (async () => {
      let r = await once(reuse);
      // The earlier reading went stale or was refused: read the link again, once.
      if (reuse && r.code !== 0 && !r.cancelled && !h.cancelled && !files.length) { reuse = false; r = await once(false); }
      if (h.cancelled) r.cancelled = true;
      await moving;
      await Sys.rmrf(work);
      if (r.cancelled) return { cancelled: true, files };
      if (r.code === 0 || files.length) return { ok: true, files, partial: r.code !== 0 ? errorFrom(r.err) : null };
      return { ok: false, files, error: errorFrom(r.err || r.out) };
    })();
    return h;
  }

  function ppStage(pp) {
    if (/Merger/i.test(pp)) return 'merge';
    if (/ExtractAudio/i.test(pp)) return 'convert';
    if (/EmbedThumbnail|Metadata/i.test(pp)) return 'tag';
    if (/Remux|VideoConvertor/i.test(pp)) return 'remux';
    return 'finish';
  }

  async function downloadGdl(job, settings, cb) {
    const s = job.summary;
    const urls = await writeUrls([s.url]);
    const files = [];
    let n = 0;
    const total = s.count || 0;
    const h = Sys.run(await gdlCmd(settings, settings.folder, urls, '', total === 1), {
      onLine: (line) => {
        const t = line.trim();
        if (!t || t.startsWith('[')) return;
        const skipped = t.startsWith('# ');
        const f = skipped ? t.slice(2) : t;
        n++;
        files.push(f);
        cb.file(f);
        cb.progress({ frac: total ? Math.min(1, n / total) : 0, stage: 'download', item: n, items: total, images: true });
      },
    });
    h.promise = h.promise.then((r) => {
      if (r.cancelled) return { cancelled: true, files };
      if (r.code === 0 || files.length) return { ok: true, files };
      return { ok: false, files, error: errorFrom(r.err || r.out) };
    });
    return h;
  }

  return { analyze, download, isUrl, hasPlaylistToo, host, classify };
})();
