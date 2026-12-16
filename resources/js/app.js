/* Grabbit - the window: reading links, choosing, the download queue, settings. */
'use strict';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const DEFAULTS = { folder: '', lang: '', theme: 'dark', compat: true, browser: 'none', clipboard: true, lastCheck: 0, choiceType: 'video', choiceQuality: 'best', mp3Quality: '320' };
const MAX_PARALLEL = 2;

const App = {
  settings: { ...DEFAULTS },
  summary: null,
  choice: { type: 'video', quality: 'best' },
  wholePlaylist: false,
  analyzing: null,
  jobs: [],
  lastClip: '',
  updating: false,
  updatedThisSession: false,
  gdlInstall: null,
};

/* ---------- text ---------- */
function T(key, ...args) {
  const d = I18N[App.settings.lang] || I18N.he;
  const v = d[key] !== undefined ? d[key] : I18N.en[key];
  return typeof v === 'function' ? v(...args) : (v !== undefined ? v : key);
}

function applyLang() {
  const lang = App.settings.lang;
  document.documentElement.lang = lang;
  document.documentElement.dir = I18N[lang].dir;
  $$('[data-t]').forEach((el) => { el.textContent = T(el.dataset.t); });
  $$('[data-t-ph]').forEach((el) => { el.placeholder = T(el.dataset.tPh); });
  $$('[data-t-title]').forEach((el) => { el.title = T(el.dataset.tTitle); el.setAttribute('aria-label', T(el.dataset.tTitle)); });
  $('#langBtn').textContent = lang === 'he' ? 'EN' : 'עב';
  $$('#sLang button').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang));
  if (App.summary) renderCard();
  App.jobs.forEach(renderJob);
}

function applyTheme() {
  let t = App.settings.theme;
  if (t === 'auto') t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  $$('#sTheme button').forEach((b) => b.classList.toggle('on', b.dataset.theme === App.settings.theme));
}

/* ---------- settings ---------- */
async function loadSettings() {
  try {
    const raw = await Neutralino.storage.getData('settings');
    App.settings = { ...DEFAULTS, ...JSON.parse(raw) };
  } catch (e) { App.settings = { ...DEFAULTS }; }
  if (!App.settings.lang) {
    let he = /^he|^iw/i.test(navigator.language || '');
    try { const li = await Neutralino.os.getLocaleInfo(); he = he || /^(he|iw)/i.test(li.language || li.locale || ''); } catch (e) { /* ignore */ }
    App.settings.lang = he ? 'he' : 'en';
  }
  if (!App.settings.folder || !(await Sys.exists(App.settings.folder))) App.settings.folder = await defaultFolder();
}

async function defaultFolder() {
  try {
    const p = await Neutralino.os.getPath('downloads');
    return Sys.isWin() ? p.replace(/\//g, '\\') : p;
  } catch (e) { return ''; }
}

function saveSettings() {
  Neutralino.storage.setData('settings', JSON.stringify(App.settings)).catch(() => {});
}

/* ---------- small UI helpers ---------- */
let toastTimer;
function toast(text, ms = 2600) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function showMsg(text) {
  const m = $('#msg');
  m.textContent = text || '';
  m.hidden = !text;
}

function fmtBytes(n) {
  if (!n || !isFinite(n)) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1000 && i < u.length - 1) { n /= 1024; i++; }
  return (n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)) + u[i];
}
function fmtTime(s) {
  s = Math.max(0, Math.round(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0');
}
function qLabel(h) {
  h = Number(h);
  if (h >= 4320) return '8K';
  if (h >= 2160) return '4K';
  if (h >= 1440) return '2K';
  return h + 'p';
}
function shortPath(p) {
  if (!p) return '';
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.length > 3 ? '…' + Sys.sep() + parts.slice(-2).join(Sys.sep()) : p;
}
function errText(err) {
  if (!err) return T('err_other');
  const k = 'err_' + err.code;
  return I18N.en[k] ? T(k) : T('err_other');
}

/* ---------- reading a link ---------- */
async function analyze(url) {
  url = (url || '').trim();
  showMsg('');
  if (!url) return;
  if (!Grab.isUrl(url)) { showMsg(T('notUrl')); return; }
  if (!Engines.state.ready) { toast(T('setupTitle')); return; }
  if (App.analyzing) App.analyzing.current && App.analyzing.current.kill();
  const holder = { current: null };
  App.analyzing = holder;
  App.lastClip = url;
  $('#card').hidden = true;
  $('#loading').hidden = false;
  const res = await Grab.analyze(url, App.settings, { wholePlaylist: App.wholePlaylist, holder, ensureGdl });
  if (App.analyzing !== holder) return; // replaced by a newer link
  App.analyzing = null;
  $('#loading').hidden = true;
  if (res.cancelled) return;
  if (res.error) {
    showMsg(errText(res.error) + (res.error.raw ? '  (' + res.error.raw.slice(0, 160) + ')' : ''));
    return;
  }
  App.summary = res.summary;
  App.summary.playlistToo = Grab.hasPlaylistToo(url);
  pickDefaultChoice();
  renderCard();
}

async function ensureGdl() {
  if (await Sys.exists(Engines.paths().gdl)) return;
  if (!App.gdlInstall) {
    toast(T('gdlSetup'), 6000);
    App.gdlInstall = Engines.installOne('gdl').then(() => Engines.refreshVersions()).finally(() => { App.gdlInstall = null; });
  }
  await App.gdlInstall;
}

function pickDefaultChoice() {
  const s = App.summary;
  if (s.engine === 'gdl' || s.kind === 'gallery' || s.kind === 'image') { App.choice = { type: 'images', quality: '' }; return; }
  let type = App.settings.choiceType;
  if (type === 'video' && !s.hasVideo) type = 'mp3';
  if (type === 'images') type = 'video';
  App.choice = { type, quality: type === 'mp3' ? App.settings.mp3Quality : (type === 'video' ? App.settings.choiceQuality : '') };
  if (type === 'video' && App.choice.quality !== 'best' && s.heights.length && !s.heights.some((h) => h <= Number(App.choice.quality))) App.choice.quality = 'best';
}

function renderCard() {
  const s = App.summary;
  if (!s) return;
  const card = $('#card');
  card.hidden = false;
  const img = $('#thumb');
  $('#media').classList.toggle('noimg', !s.thumb);
  img.onerror = () => $('#media').classList.add('noimg');
  if (s.thumb && img.getAttribute('src') !== s.thumb) img.src = s.thumb;
  $('#dur').hidden = !s.duration;
  $('#dur').textContent = s.duration ? fmtTime(s.duration) : '';
  $('#site').textContent = s.site || '';
  $('#title').textContent = s.title || s.url;
  const meta = [];
  if (s.uploader) meta.push(s.uploader);
  if (s.kind === 'playlist') meta.push(T('playlist') + ' · ' + T('items', s.count));
  if (s.kind === 'gallery') meta.push(T('gallery') + ' · ' + T('imagesCount', s.count));
  $('#meta').textContent = meta.join(' · ');
  $('#meta').hidden = !meta.length;

  $('#plAsk').hidden = !(s.playlistToo || (s.kind === 'playlist' && App.wholePlaylist));
  $$('#plAsk [data-pl]').forEach((b) => b.classList.toggle('on', (b.dataset.pl === '1') === App.wholePlaylist));

  const images = s.engine === 'gdl' || s.kind === 'image';
  $$('#typeSeg button').forEach((b) => {
    const t = b.dataset.type;
    b.hidden = images ? t !== 'images' : t === 'images';
    b.disabled = t === 'video' && !s.hasVideo;
    b.classList.toggle('on', t === App.choice.type);
  });

  renderPills();
  $('#destPath').textContent = App.settings.folder;
  $('#destPath').title = App.settings.folder;
  $('#goLabel').textContent = (s.kind === 'playlist' || s.kind === 'gallery') && s.count > 1 ? T('downloadAll') : T('download');
}

function renderPills() {
  const s = App.summary, c = App.choice, box = $('#pills');
  box.innerHTML = '';
  const add = (value, label, size) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pill' + (String(c.quality) === String(value) ? ' on' : '');
    b.innerHTML = `<b></b><small></small>`;
    b.querySelector('b').textContent = label;
    b.querySelector('small').textContent = size ? '~' + fmtBytes(size) : ' ';
    b.onclick = () => {
      c.quality = String(value);
      if (c.type === 'video') App.settings.choiceQuality = c.quality;
      if (c.type === 'mp3') App.settings.mp3Quality = c.quality;
      saveSettings();
      renderPills();
    };
    box.appendChild(b);
  };
  if (c.type === 'video') {
    const max = s.maxHeight || 0;
    const bestSize = max ? s.sizes[[4320, 2160, 1440, 1080, 720, 480, 360, 240].find((h) => h <= max)] : 0;
    add('best', T('best') + (max ? ' · ' + qLabel(max) : ''), bestSize);
    const steps = [2160, 1440, 1080, 720, 480, 360];
    const avail = s.kind === 'playlist' ? [1080, 720, 480] : steps.filter((h) => max ? h < max && s.heights.some((x) => x <= h && x > h * 0.6) : false);
    avail.forEach((h) => add(h, qLabel(h), s.sizes[h]));
  } else if (c.type === 'mp3') {
    [['320', '320k'], ['192', '192k'], ['128', '128k']].forEach(([v, l]) => add(v, l, s.sizes['mp3_' + v]));
  }
  box.hidden = !box.children.length;
}

/* ---------- download queue ---------- */
let jobSeq = 0;

async function startDownload() {
  const s = App.summary;
  if (!s) return;
  if (!(await Sys.exists(App.settings.folder))) { toast(T('folderMissing')); openSheet(); return; }
  const job = {
    id: ++jobSeq,
    summary: { ...s, kind: s.kind === 'media' && App.wholePlaylist && s.playlistToo ? 'playlist' : s.kind },
    choice: { ...App.choice },
    status: 'queued', frac: 0, files: [], text: '', error: null, handle: null, retried: false,
  };
  App.jobs.unshift(job);
  renderJob(job);
  pump();
}

function running() { return App.jobs.filter((j) => j.status === 'running').length; }

function pump() {
  if (App.updating) return;
  for (const j of App.jobs.slice().reverse()) {
    if (running() >= MAX_PARALLEL) break;
    if (j.status === 'queued') runJob(j);
  }
}

async function runJob(job) {
  job.status = 'running';
  job.frac = 0;
  job.files = [];
  job.stage = 'start';
  job.error = null;
  renderJob(job);
  const settings = { ...App.settings };
  try {
    if (job.summary.engine === 'gdl') await ensureGdl();
    const h = await Grab.download(job, settings, {
      progress: (p) => { Object.assign(job, { lastP: p }); if (p.frac !== undefined) job.frac = p.frac; job.stage = p.stage; renderJob(job); },
      file: (f) => { job.files.push(f); },
    });
    job.handle = h;
    const r = await h.promise;
    job.handle = null;
    if (r.cancelled) job.status = 'cancelled';
    else if (r.ok) { job.status = 'done'; job.frac = 1; job.files = r.files; }
    else {
      job.status = 'failed';
      job.error = r.error;
      // Sites change and yt-dlp follows quickly: on a blocked download, update once and retry.
      if (!job.retried && job.summary.engine === 'ytdlp' && ['blocked', 'other', 'format'].includes(r.error.code) && !App.updatedThisSession) {
        job.retried = true;
        const v = await autoUpdate(true);
        if (v) { job.status = 'queued'; renderJob(job); pump(); return; }
      }
    }
  } catch (e) {
    job.status = 'failed';
    job.error = { code: 'other', raw: String(e && e.message || e) };
  }
  renderJob(job);
  pump();
}

function jobEl(job) {
  let li = document.getElementById('job-' + job.id);
  if (li) return li;
  li = document.createElement('li');
  li.id = 'job-' + job.id;
  li.className = 'job';
  li.innerHTML = `
    <img class="job__thumb" alt="">
    <div class="job__title"></div>
    <div class="job__status"><span class="t"></span><span class="n"></span></div>
    <div class="job__actions"></div>
    <div class="job__bar"><i></i></div>`;
  const img = li.querySelector('img');
  img.onerror = () => { img.style.visibility = 'hidden'; };
  if (job.summary.thumb) img.src = job.summary.thumb; else img.style.visibility = 'hidden';
  li.querySelector('.job__title').onclick = () => { if (job.status === 'done' && job.files[0]) Sys.openPath(job.files[job.files.length - 1]); };
  $('#jobs').prepend(li);
  return li;
}

function choiceLabel(c) {
  if (c.type === 'video') return 'MP4' + (c.quality && c.quality !== 'best' ? ' ' + qLabel(c.quality) : '');
  if (c.type === 'mp3') return 'MP3 ' + c.quality + 'k';
  if (c.type === 'wav') return 'WAV';
  return T('images');
}

function renderJob(job) {
  const li = jobEl(job);
  li.className = 'job is-' + (job.status === 'running' ? 'busy' : job.status);
  li.querySelector('.job__title').textContent = job.summary.title || job.summary.url;
  li.querySelector('.job__title').title = job.summary.title || '';
  const t = li.querySelector('.t'), n = li.querySelector('.n');
  const bar = li.querySelector('.job__bar i');
  let text = '', num = '';
  const p = job.lastP || {};
  bar.classList.remove('indet');
  if (job.status === 'queued') text = T('queued');
  else if (job.status === 'running') {
    if (!job.stage || job.stage === 'start') { text = T('starting'); bar.classList.add('indet'); }
    else if (job.stage === 'download') {
      if (p.images) { text = T('stage_download'); num = p.items ? `${p.item}/${p.items}` : String(p.item); if (!p.items) bar.classList.add('indet'); }
      else {
        text = T('stage_download') + (p.part ? ' ' + T('part', p.part) : '');
        const bits = [Math.floor(job.frac * 100) + '%'];
        if (p.speed) bits.push(fmtBytes(p.speed) + '/s');
        if (p.eta) bits.push(fmtTime(p.eta) + ' ' + T('left'));
        num = bits.join(' · ');
      }
      if (p.items > 1 && !p.images) text = T('itemOf', p.item, p.items) + ' · ' + text;
    } else { text = T('stage_' + job.stage); bar.classList.add('indet'); }
  } else if (job.status === 'done') { text = T('done') + ' · ' + choiceLabel(job.choice); num = T('doneFiles', job.files.length || 1); }
  else if (job.status === 'cancelled') text = T('cancelled');
  else if (job.status === 'failed') text = errText(job.error);
  t.textContent = text;
  t.title = job.error && job.error.raw ? job.error.raw : '';
  n.textContent = num;
  bar.style.width = (job.status === 'done' ? 100 : Math.round(job.frac * 1000) / 10) + '%';

  const act = li.querySelector('.job__actions');
  act.innerHTML = '';
  const btn = (icon, title, fn) => {
    const b = document.createElement('button');
    b.className = 'icon'; b.type = 'button'; b.title = title; b.setAttribute('aria-label', title);
    b.innerHTML = `<svg><use href="#${icon}"/></svg>`;
    b.onclick = fn;
    act.appendChild(b);
  };
  if (job.status === 'running' || job.status === 'queued') {
    btn('i-x', T('cancel'), () => {
      if (job.handle) job.handle.kill(); else { job.status = 'cancelled'; renderJob(job); }
    });
  } else if (job.status === 'done') {
    if (job.files.length) {
      btn('i-play', T('play'), () => Sys.openPath(job.files[job.files.length - 1]));
      btn('i-folder', T('show'), () => Sys.reveal(job.files[job.files.length - 1]));
    } else btn('i-folder', T('show'), () => Sys.openPath(App.settings.folder));
  } else {
    btn('i-retry', T('retry'), () => { job.status = 'queued'; job.retried = true; renderJob(job); pump(); });
    btn('i-x', T('remove'), () => removeJob(job));
  }
  $('#empty').hidden = App.jobs.length > 0;
  $('#clearDone').hidden = !App.jobs.some((j) => ['done', 'cancelled', 'failed'].includes(j.status));
}

function removeJob(job) {
  App.jobs = App.jobs.filter((j) => j !== job);
  const li = document.getElementById('job-' + job.id);
  if (li) li.remove();
  $('#empty').hidden = App.jobs.length > 0;
  $('#clearDone').hidden = !App.jobs.some((j) => ['done', 'cancelled', 'failed'].includes(j.status));
}

/* ---------- engines: first run and updates ---------- */
async function setupEngines() {
  const need = await Engines.missing();
  if (!need.length) {
    await Engines.refreshVersions();
    if (Engines.state.ready) return true;
  }
  const box = $('#setup');
  box.hidden = false;
  box.classList.remove('failed');
  $('#setupRetry').hidden = true;
  $('#setupTitle').textContent = T('setupTitle');
  $('#setupText').textContent = T('setupText');
  try {
    await Engines.installMissing((r) => {
      $('#setupBar').style.width = Math.round(r.overall * 100) + '%';
      $('#setupStep').textContent = T('setupStep', r.step, r.total, r.label) + ' · ' + Math.round(r.frac * 100) + '%';
    });
    if (!Engines.state.ready) throw new Error('engine check failed');
    box.hidden = true;
    App.settings.lastCheck = Date.now();
    saveSettings();
    return true;
  } catch (e) {
    box.classList.add('failed');
    $('#setupTitle').textContent = T('setupFail');
    $('#setupText').textContent = T('err_network');
    $('#setupStep').textContent = String(e && e.message || e).slice(0, 200);
    $('#setupRetry').hidden = false;
    return false;
  }
}

// Update yt-dlp when a newer release exists. force: ignore the once-a-day limit.
async function autoUpdate(force) {
  if (App.updating) return null;
  if (!force && Date.now() - (App.settings.lastCheck || 0) < 12 * 3600 * 1000) return null;
  App.settings.lastCheck = Date.now();
  saveSettings();
  const latest = await Engines.checkYtdlpUpdate().catch(() => null);
  if (!latest) return null;
  while (running() > 0) await new Promise((r) => setTimeout(r, 1500));
  App.updating = true;
  try {
    const v = await Engines.updateYtdlp();
    App.updatedThisSession = true;
    toast(T('updated', v));
    renderEngines();
    return v;
  } catch (e) { return null; }
  finally { App.updating = false; pump(); }
}

function renderEngines() {
  const st = Engines.state;
  const rows = [
    ['yt-dlp', st.ytdlp],
    ['FFmpeg', '6.1.1'],
    ['QuickJS-ng', '0.18.0'],
    ['gallery-dl', st.gdl || (Engines.hasGdl() ? T('sNotInstalled') : '—')],
  ];
  $('#engines').innerHTML = '';
  rows.forEach(([a, b]) => {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><b></b>';
    li.firstChild.textContent = a;
    li.lastChild.textContent = b || '—';
    $('#engines').appendChild(li);
  });
}

/* ---------- settings sheet ---------- */
function openSheet() {
  $('#sFolderPath').textContent = App.settings.folder;
  $('#sCompat').checked = !!App.settings.compat;
  $('#sClip').checked = !!App.settings.clipboard;
  $('#sBrowser').value = App.settings.browser || 'none';
  $$('#sBrowser option').forEach((o) => { if (o.value === 'safari') o.hidden = !Sys.isMac(); });
  renderEngines();
  $('#scrim').hidden = false;
  $('#sheet').classList.add('open');
  $('#sheet').setAttribute('aria-hidden', 'false');
}
function closeSheet() {
  $('#scrim').hidden = true;
  $('#sheet').classList.remove('open');
  $('#sheet').setAttribute('aria-hidden', 'true');
}

async function chooseFolder() {
  try {
    const f = await Neutralino.os.showFolderDialog(T('sFolder'), { defaultPath: App.settings.folder });
    if (f) {
      App.settings.folder = Sys.isWin() ? f.replace(/\//g, '\\') : f;
      saveSettings();
      $('#sFolderPath').textContent = App.settings.folder;
      if (App.summary) renderCard();
    }
  } catch (e) { /* closed */ }
}

/* ---------- clipboard and drag-drop ---------- */
async function checkClipboard() {
  if (!App.settings.clipboard || !Engines.state.ready) return;
  let text = '';
  try { text = (await Neutralino.clipboard.readText() || '').trim(); } catch (e) { return; }
  if (!Grab.isUrl(text) || text === App.lastClip || text === $('#url').value.trim()) return;
  App.lastClip = text;
  setUrl(text);
  analyze(text);
}

function setUrl(v) {
  $('#url').value = v;
  $('#clearBtn').hidden = !v;
}

/* ---------- wiring ---------- */
function wire() {
  $('#bar').addEventListener('submit', (e) => { e.preventDefault(); App.wholePlaylist = false; analyze($('#url').value); });
  $('#url').addEventListener('input', () => { $('#clearBtn').hidden = !$('#url').value; showMsg(''); });
  $('#url').addEventListener('paste', () => setTimeout(() => {
    const v = $('#url').value.trim();
    if (Grab.isUrl(v)) { App.wholePlaylist = false; analyze(v); }
  }, 0));
  $('#clearBtn').onclick = () => { setUrl(''); showMsg(''); $('#url').focus(); };
  $('#pasteBtn').onclick = async () => {
    let text = '';
    try { text = (await Neutralino.clipboard.readText() || '').trim(); } catch (e) { /* none */ }
    setUrl(text);
    App.wholePlaylist = false;
    if (text) analyze(text);
  };
  $('#typeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-type]');
    if (!b || b.disabled) return;
    const type = b.dataset.type;
    App.choice = { type, quality: type === 'mp3' ? App.settings.mp3Quality : type === 'video' ? App.settings.choiceQuality : '' };
    if (type !== 'images') { App.settings.choiceType = type; saveSettings(); }
    renderCard();
  });
  $('#plAsk').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-pl]');
    if (!b) return;
    const whole = b.dataset.pl === '1';
    if (whole === App.wholePlaylist) return;
    App.wholePlaylist = whole;
    analyze(App.summary.url);
  });
  $('#destChange').onclick = chooseFolder;
  $('#goBtn').onclick = () => { startDownload(); toast(T('starting'), 1400); };
  $('#clearDone').onclick = () => App.jobs.filter((j) => ['done', 'cancelled', 'failed'].includes(j.status)).forEach(removeJob);

  $('#langBtn').onclick = () => { App.settings.lang = App.settings.lang === 'he' ? 'en' : 'he'; saveSettings(); applyLang(); };
  $('#settingsBtn').onclick = openSheet;
  $('#sheetClose').onclick = closeSheet;
  $('#scrim').onclick = closeSheet;
  $('#sFolderChange').onclick = chooseFolder;
  $('#sFolderOpen').onclick = () => Sys.openPath(App.settings.folder);
  $('#sFolderReset').onclick = async () => { App.settings.folder = await defaultFolder(); saveSettings(); $('#sFolderPath').textContent = App.settings.folder; if (App.summary) renderCard(); };
  $('#sCompat').onchange = (e) => { App.settings.compat = e.target.checked; saveSettings(); };
  $('#sClip').onchange = (e) => { App.settings.clipboard = e.target.checked; saveSettings(); };
  $('#sBrowser').onchange = (e) => { App.settings.browser = e.target.value; saveSettings(); };
  $('#sLang').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; App.settings.lang = b.dataset.lang; saveSettings(); applyLang(); };
  $('#sTheme').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; App.settings.theme = b.dataset.theme; saveSettings(); applyTheme(); };
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
  $('#sUpdate').onclick = async () => {
    const m = $('#sUpdateMsg');
    m.textContent = T('sUpdating');
    $('#sUpdate').disabled = true;
    try {
      const v = await autoUpdate(true);
      if (!v) m.textContent = T('sUpToDate');
      else m.textContent = T('updated', v);
      if (Engines.state.gdl) { await Engines.updateGdl().catch(() => {}); }
    } finally { $('#sUpdate').disabled = false; renderEngines(); }
  };
  $('#creditsBtn').onclick = async () => {
    try { $('#creditsText').textContent = await (await fetch('CREDITS.txt')).text(); } catch (e) { $('#creditsText').textContent = 'CREDITS.txt'; }
    $('#credits').hidden = false;
  };
  $('#creditsClose').onclick = () => { $('#credits').hidden = true; };
  $('#credits').onclick = (e) => { if (e.target.id === 'credits') $('#credits').hidden = true; };
  $('#setupRetry').onclick = async () => { if (await setupEngines()) afterReady(); };

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeSheet(); $('#credits').hidden = true; }
    if ((e.ctrlKey || e.metaKey) && e.key === ',') { e.preventDefault(); openSheet(); }
  });
  // Paste anywhere in the window (not in a field) reads the link.
  document.addEventListener('paste', (e) => {
    if (e.target.closest('input, select, textarea')) return;
    const text = (e.clipboardData && e.clipboardData.getData('text') || '').trim();
    if (text) { setUrl(text); App.wholePlaylist = false; analyze(text); }
  });
  // Drag a link from the browser onto the window.
  let dragDepth = 0;
  document.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; document.body.classList.add('dragging'); });
  document.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove('dragging');
    const dt = e.dataTransfer;
    const text = ((dt.getData('text/uri-list') || dt.getData('text/plain') || '').split(/\r?\n/).find((l) => l && !l.startsWith('#')) || '').trim();
    if (text) { setUrl(text); App.wholePlaylist = false; analyze(text); }
  });
}

function afterReady() {
  renderEngines();
  checkClipboard();
  setTimeout(() => autoUpdate(false), 4000);
}

async function main() {
  Neutralino.init();
  Neutralino.events.on('windowClose', async () => {
    for (const j of App.jobs) if (j.handle) await j.handle.kill();
    Neutralino.app.exit();
  });
  Neutralino.events.on('windowFocus', () => checkClipboard());
  await loadSettings();
  applyTheme();
  applyLang();
  wire();
  try { $('#appVer').textContent = (await Neutralino.app.getConfig()).version || ''; } catch (e) { /* ignore */ }
  await Engines.init();
  $('#empty').hidden = false;
  if (await setupEngines()) afterReady();
  $('#url').focus();
}

Neutralino.events.on('ready', () => {});
main();
