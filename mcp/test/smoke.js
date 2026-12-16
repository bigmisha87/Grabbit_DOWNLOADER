// Talks to the connection the way an AI program does.
//   node test/smoke.js                 lists the tools and checks that Grabbit is ready
//   node test/smoke.js --real          also downloads short real clips to a temporary folder, then deletes them
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'index.js');
const client = new Client({ name: 'grabbit-smoke', version: '1.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER] }));

let bad = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${info}`); };
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content[0].text;
  return r.isError ? { refused: text } : JSON.parse(text);
};
const follow = async (j) => {
  while (j.id && !['done', 'failed', 'cancelled'].includes(j.status)) j = await call('grabbit_downloads', { id: j.id, wait_seconds: 45 });
  return j;
};

const { tools } = await client.listTools();
check('tools', tools.length === 5, tools.map((t) => t.name).join(', '));
const st = await call('grabbit_status');
check('ready', st.ready, JSON.stringify(st));
check('refuses text that is not a link', !!(await call('grabbit_download', { url: 'hello & calc' })).refused);
check('refuses a missing folder', !!(await call('grabbit_download', { url: 'https://example.com', folder: path.join(os.tmpdir(), 'no-such-folder-x') })).refused);
check('refuses a video quality for MP3', !!(await call('grabbit_download', { url: 'https://example.com', format: 'mp3', quality: '1080' })).refused);

if (process.argv.includes('--real')) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grabbit בדיקה '));
  const YT = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
  const good = (j) => j.status === 'done' && j.files?.length && j.files.every((f) => f.path.startsWith(dir) && fs.statSync(f.path).size > 1000);
  const line = (j) => JSON.stringify({ status: j.status, files: j.files?.map((f) => `${path.basename(f.path)} ${f.mb}MB`), problem: j.problem });
  let t = Date.now();
  const r = await call('grabbit_read_link', { url: YT });
  check('read a YouTube link', r.kind === 'video' && r.duration_seconds === 19, `${JSON.stringify(r)} ${Date.now() - t}ms`);
  const [a, b, c] = await Promise.all([{ format: 'video' }, { format: 'mp3', quality: '192' }, { format: 'wav' }].map((o) => call('grabbit_download', { url: YT, folder: dir, ...o }).then(follow)));
  check('video', good(a), line(a)); check('mp3', good(b), line(b)); check('wav', good(c), line(c));
  const d = await follow(await call('grabbit_download', { url: YT, folder: dir, format: 'mp3' }));
  check('a second copy keeps the first', good(d) && / \(2\)\.mp3$/.test(d.files[0].path), line(d));
  const g = await follow(await call('grabbit_download', { url: 'https://www.pinterest.com/pin/858146903966145189/', folder: dir }));
  check('an image', good(g), line(g));
  const dead = await follow(await call('grabbit_download', { url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', folder: dir }));
  check('a dead link says why', dead.status === 'failed' && dead.problem.code === 'gone', line(dead));
  const big = await call('grabbit_download', { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', folder: dir, wait_seconds: 0 });
  let p = big;
  for (let i = 0; i < 60 && !(p.status === 'downloading' && p.percent > 0); i++) p = await call('grabbit_downloads', { id: big.id, wait_seconds: 1 });
  const k = await call('grabbit_cancel', { id: big.id });
  check('cancel mid-download', p.status === 'downloading' && k.status === 'cancelled' && !k.files, `at ${p.percent}%`);
  fs.rmSync(dir, { recursive: true, force: true });
}

await client.close();
console.log(bad ? `${bad} failed` : 'all good');
process.exit(bad ? 1 : 0);
