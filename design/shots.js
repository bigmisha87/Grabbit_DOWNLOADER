// Marketing screenshots of the real Grabbit UI, with Neutralino stubbed out.
const { chromium } = require('playwright');
const path = require('path');
const res = path.resolve(__dirname, '../resources/index.html');
const shots = path.resolve(__dirname, 'shots');
const stub = (lang, theme) => `
  window.NL_OS='Darwin'; window.NL_ARCH='arm64';
  const ok = (v) => Promise.resolve(v);
  window.Neutralino = {
    init(){}, events:{ on(){ return ok(); } },
    storage:{ getData:()=>ok(JSON.stringify({lang:'${lang}',theme:'${theme}',folder:'/Users/misha/Downloads',clipboard:false})), setData:()=>ok() },
    os:{ getPath:(n)=>ok(n==='downloads'?'/Users/misha/Downloads':'/Users/misha/Library/Application Support'), execCommand:()=>ok({exitCode:0,stdOut:'2026.12.12',stdErr:''}),
         spawnProcess:()=>ok({id:1,pid:1}), getLocaleInfo:()=>ok({language:'${lang}'}), showFolderDialog:()=>ok('') },
    filesystem:{ getStats:()=>ok({isDirectory:true}), createDirectory:()=>ok(), readDirectory:()=>ok([]), remove:()=>ok(), writeFile:()=>ok() },
    clipboard:{ readText:()=>ok('') }, app:{ getConfig:()=>ok({version:'1.0.0'}), exit:()=>ok() },
  };`;
async function shot(lang, theme, file, w, h, scenario, scale = 2) {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  await p.addInitScript(stub(lang, theme));
  await p.route('**/js/neutralino.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.goto('file://' + res);
  await p.waitForTimeout(600);
  await p.evaluate(scenario, { shots: 'file://' + shots, lang });
  await p.waitForTimeout(900);
  await p.screenshot({ path: path.join(shots, file) });
  await b.close();
}
const scenario = ({ shots, lang }) => {
  const he = lang === 'he';
  document.querySelector('#url').value = 'https://www.youtube.com/watch?v=mg-showreel26';
  document.querySelector('#clearBtn').hidden = false;
  App.summary = { kind: 'media', engine: 'ytdlp', url: 'https://www.youtube.com/watch?v=mg-showreel26',
    title: he ? "שואוריל 2026 · מישה קרץ'" : 'Showreel 2026 · Misha Graphics', uploader: 'Misha Graphics', duration: 94,
    thumb: shots + '/frame-01.jpg', site: 'YouTube', hasVideo: true, hasAudio: true,
    heights: [2160, 1440, 1080, 720, 480, 360], maxHeight: 2160,
    sizes: { 2160: 612e6, 1440: 288e6, 1080: 148e6, 720: 74e6, 480: 38e6, 360: 22e6, mp3_320: 3.8e6, mp3_192: 2.3e6, mp3_128: 1.5e6 } };
  App.choice = { type: 'video', quality: '1080' };
  renderCard();
  const jobs = [
    { title: he ? 'קליפ אנימציה · KMAG YOYO' : 'Animated clip · KMAG YOYO', thumb: 'frame-04.jpg', status: 'running', frac: 0.62, stage: 'download', lastP: { speed: 18.4e6, eta: 7, part: 1, items: 1, item: 1 }, choice: { type: 'video', quality: '2160' } },
    { title: he ? 'מוזיקה לרקע · Lo-fi Session' : 'Background music · Lo-fi Session', thumb: 'frame-07.jpg', status: 'running', frac: 0.2, stage: 'convert', lastP: {}, choice: { type: 'mp3', quality: '320' } },
    { title: he ? 'השראה לתאורה · Reel' : 'Lighting reference · Reel', thumb: 'frame-04.jpg', status: 'done', frac: 1, files: ['a.mp4'], choice: { type: 'video', quality: '1080' } },
  ];
  jobs.reverse().forEach((j, i) => {
    const job = { id: 100 + i, summary: { title: j.title, thumb: shots + '/' + j.thumb, url: '' }, choice: j.choice, status: j.status, frac: j.frac, stage: j.stage, lastP: j.lastP, files: j.files || [] };
    App.jobs.unshift(job); renderJob(job);
  });
};
(async () => {
  await shot('he', 'dark', 'app-he.png', 1000, 680, scenario);
  await shot('en', 'dark', 'app-en.png', 1000, 680, scenario);
  await shot('he', 'light', 'app-he-light.png', 1000, 680, scenario);
  await shot('he', 'dark', 'cover.png', 1200, 750, scenario, 1); // tools page card
})();
