# Grabbit: handoff for a new session

Read this first, then `README.md` and `CREDITS.txt`.

## Who and what
- **Owner:** Misha (Misha Graphics, misha.co.il).
  - A designer, not a developer: explain things simply.
  - Talk to them in Hebrew, and use plural or neutral forms for them.
  - Commit or push only when they ask.
- **Grabbit:** a portable desktop app for Windows and macOS, with no installer.
  - Downloads video, audio and images from YouTube, Instagram, Facebook, TikTok, Pinterest and about 1,800 more sites.
  - It is a UI over existing open-source tools, credited in `CREDITS.txt`.
- **What Misha asked for:**
  - A modern design that works on both systems.
  - Light, fast, smart and easy to use.
  - Saves to the Downloads folder by default, and the folder can be changed.
  - A TXT file of credits saying where each part came from.

## Where things stand
- **Version 1.0.0** was built in a temporary cloud Linux machine.
- **The code lives in GitHub:** `bigmisha87/Grabbit_DOWNLOADER`, public, branch `main`.
  - Build output is not in git (`bin/`, `dist/`, `release/` are in `.gitignore`).
  - The ready apps are committed in `download/`: `Grabbit-Windows.zip` (1.4MB) and `Grabbit-Mac.zip` (2.5MB), built from this exact code.
    - The README links to them directly: `https://github.com/bigmisha87/Grabbit_DOWNLOADER/raw/main/download/Grabbit-Windows.zip`, and the same for `Grabbit-Mac.zip`.
    - After any rebuild, copy `release/Grabbit-Windows.zip` and `release/Grabbit-Mac.zip` over the files in `download/`.
  - **No GitHub Release yet.** The cloud session was not allowed to create one.
    - The notes are ready in `packaging/release-notes-1.0.0.md`.
    - Create `v1.0.0` once Windows and Mac testing passes. Either:
      - from this computer: `gh release create v1.0.0 download/*.zip -F packaging/release-notes-1.0.0.md`; or
      - by Misha on github.com: Releases → Draft a new release.
    - Release asset URLs then look like `https://github.com/bigmisha87/Grabbit_DOWNLOADER/releases/latest/download/Grabbit-Windows.zip`.
- **No LICENSE file yet.** That is Misha's call. The engines are downloaded at runtime and are not bundled, so their GPL terms do not decide it. Neutralinojs is MIT.
- **Tested** on the Linux build:
  - First run installs the engines automatically.
  - Analyzing a link and showing the card works.
  - MP4 and MP3 downloads run in parallel, with live progress.
  - Downloading the MP3 of a video no longer deletes its MP4.
  - Duplicate files get names like `name (2).mp4`.
  - Images go through gallery-dl.
  - Cancel works.
  - Settings persist.
  - All tests used local test files, not real sites.
- **Tested on real Windows 11 (16.12.2026)** with real links:
  - Downloaded: YouTube (MP4, MP3, WAV), Instagram reels and multi-video posts, TikTok, Facebook, Pinterest (video and image), SoundCloud, Behance, Vimeo (through its embed player), an X image.
  - Read but not downloaded: a YouTube Short.
  - Reading a YouTube link: about 4.5 seconds when Node.js or Deno is installed, about 15 with QuickJS alone. The download then starts within about a second (see Speed).
  - Instagram picture posts, and the Reddit link tried, asked for a login. "Sign in with your browser" is not tested.
- **Mac testing started 17.12.2026** on Misha's Mac (Apple Silicon, macOS 27.0.1), with the `download/` zip marked as a browser download:
  - Steps 1–2 below pass. The exact first-open flow is in `docs/mac/README.md`, with Misha's screenshots (cropped, the click targets marked in red). The README links to it, and `packaging/README-Mac.txt` (also the README.txt inside `download/Grabbit-Mac.zip`) follows it.
  - The old "right-click > Open" route no longer exists on macOS 15+, so the guide does not mention it.
  - First launch fetched the engines and reached the main screen. On disk they take about 280MB (yt-dlp 130MB, ffmpeg and ffprobe 76MB each). The setup screen says about 90MB, the README 100MB.
  - Passed: Settings lists all engines and finds Node.js when opened from Finder; reading a YouTube link takes about 3 s; YouTube 1080p MP4 (H.264/AAC, 60 fps), MP3 320k and WAV of the same video in parallel; Hebrew/English, dark/light, the view options; Show in Finder; cancel midway (no yt-dlp left, no partial file); closing the window during a download (no yt-dlp left). MCP `smoke.js --real`: 11 of 12, the image check fails because of bug 1.
  - Three bugs were found and **fixed on 17.12.2026**:
    1. **Apple Silicon was treated as Intel.** Neutralino's `NL_ARCH` is `arm` on Apple Silicon, never `arm64` (its list: x64, arm, itanium, ia32, unknown). So Intel FFmpeg, FFprobe and QuickJS were installed and ran through Rosetta, and picture posts failed with "isn't available on this computer (Intel Mac)". `engines.js` now accepts `arm` and asks `sysctl hw.optional.arm64` (true under Rosetta too). On Apple Silicon `missing()` treats an Intel-only engine (`file -b`) as missing, so Macs that have the wrong ones get the right ones at the next start. A replaced engine is a new file, not the old one rewritten.
    2. **"Best" video with the compatibility setting saved 360p.** `-S` was `vcodec:h264,acodec:aac,fps`: sorting by audio codec before resolution picked YouTube's 360p H.264+AAC file. Now `res` (or `res:H`) comes first and `acodec:aac` last. Checked with yt-dlp: Best gives 4K (315+258), 1080p gives H.264 60 fps (299+258). This affected Windows too.
    3. **The Mac menu bar was empty**: no Quit, no Edit menu. `app.js` `setMacMenu()` sets Grabbit (Hide, Hide Others, Show All, Quit), Edit (Undo, Redo, Cut, Copy, Paste, Select All) and Window (Minimize, Close), in Hebrew or English, again on every language change. Quit uses `menuCallback:`, which Neutralino turns into a `mainMenuItemClicked` event, so it runs `quitApp()`: the same cleanup as closing the window, which now also empties the work folder. Needs `window.setMainMenu` in the allow-list.
  - Rebuilt both apps on 17.12.2026 the HANDOFF way: `neu build` (neu 11.8.0, no `bin/` needed) for `resources.neu`; `packaging/repack-mac.py` into the previous Mac program, then `codesign --force --deep -s -`; postject (`NEUTRALINOJS_RESOURCES_NEU`, overwrite) into the previous clean `Grabbit.exe`. Only the changed files differ from the old package (plus LF instead of CRLF line endings). The Windows exe keeps its icon, version details and GUI mode, but it was **not run**: test it on Windows, and copy it to `app/` there.
  - Retested with the new Mac app (17.12.2026): it replaced the three Intel engines with Apple Silicon ones by itself; the Pinterest image downloads (gallery-dl installed on first use); Best downloads the 4K file; the menus are there, and Cmd+A and Cmd+Z work in the link box (Cut, Copy and Paste were not tried, to keep the clipboard as it was); Quit from the menu mid-download leaves no yt-dlp and no partial file; quitting from the Dock (a quit Apple event) leaves no yt-dlp, but the partial file stays in the work folder until the next start. MCP `smoke.js --real`: all 12 pass.
  - The `darwin-arm64` FFmpeg of ffmpeg-static `b6.1.1` says "ffmpeg version 6.0"; Settings shows a fixed "6.1.1".
  - Open: a second launch of `/Applications/Grabbit.app` (an earlier copy, installed with `ditto`, quarantine `0081;00000000;;`) was held by a CoreServicesUIAgent dialog again. This may come from the test setup and not from a real Finder drag. Check with a real browser download of the new zip, which needs "Open Anyway" once more because the program changed.
  - Not tested yet: an Instagram reel, changing the save folder, the Paste button, resizing the window, Play.
- **Before 17.12.2026:** `download/Grabbit-Mac.zip` was rebuilt on 16.12.2026 with the same code as Windows, and its structure and signature were checked, but it was never opened on a Mac.
  - The Neutralinojs 6.11.0 Mac program needs macOS 15.0 or later: both halves (Apple Silicon and Intel) say so in the program itself. Since 17.12.2026 `Info.plist` (`LSMinimumSystemVersion` 15.0), the README and README-Mac.txt say so too, so an older Mac gets a clear "needs a newer macOS" message instead of a crash. Supporting older Macs would need an older Neutralinojs build.
  - **The Mac test, when the owner opens it on their Mac:**
    1. Download `Grabbit-Mac.zip` from the README link in a browser, not from a git clone, so the Mac treats it like any user's download.
    2. Unzip, drag to Applications, open. Expect the "Apple cannot check the app" message once, then System Settings > Privacy & Security > Open Anyway. Note the exact wording for README-Mac.txt.
    3. First launch fetches the engines. Check all four arrive and Settings lists their versions.
    4. Opened from the Dock, the app gets a short PATH. Check whether Settings lists Node.js or Deno when one is installed (`Engines.findJs()` asks the login shell), and time a YouTube link: about 4.5 s with one, about 15 s without.
    5. YouTube MP4 1080p, MP3 and WAV of the same video; an Instagram reel; a Pinterest image. Play and Show in Finder from a card.
    6. Change the save folder; paste from the clipboard; switch language and theme; the view options; resize the window small and large.
    7. Cancel a download midway, then quit during a download: Activity Monitor should show no `yt-dlp` or `ffmpeg` left.
    8. The MCP server: `cd mcp && npm ci && node test/smoke.js --real`, then register it with `claude mcp add --scope user grabbit -- node <full path>/mcp/src/index.js`.
- **Windows Defender blocks the Neutralinojs 6.11.0 zip** that `build.sh` downloads (`Trojan:Win32/Suschil!rfn`). It may be a false positive, but that is not confirmed.
  - Grabbit.exe itself scans clean.
  - The current Windows build was made without that zip: `neu build` for `resources.neu`, then postject put it into the previous clean Grabbit.exe.
  - The Mac build was made the same way with `packaging/repack-mac.py` (postject crashes on an already packed Mac program), then `rcodesign sign Grabbit.app`.

**Your first job:** test on this computer with real links, then fix what breaks. Use the app in `download/` for the matching system:
- YouTube MP4 at 1080p, then MP3 of the same video.
- An Instagram reel, and an Instagram post with several images.
- TikTok, Facebook and Pinterest.
- A video link inside a playlist.
- Changing the save folder.

## Layout
```
neutralino.config.json   app id il.co.misha.grabbit, window 1000x720 (min 760x580), native API allow-list
build.sh                 builds release/Grabbit-Windows.zip, Grabbit-Mac.zip (.app), Grabbit-Linux.tar.gz
packaging/               Info.plist for the Mac app, README-Windows.txt / README-Mac.txt (bilingual, end users)
design/                  icon.svg + icon-1024.png, render.js (icon PNG), shots.js (screenshots for the website)
resources/
  index.html             the whole UI (header, link bar, card, downloads list, settings sheet, credits, setup overlay)
  styles.css             design; dark/light/auto, RTL aware, 7 named font sizes in rem, container queries
  fonts.css, fonts/      IBM Plex Sans Hebrew, Karantina (local woff2 subsets)
  js/sys.js              OS helpers: quoting, run() with line streaming, kill, mkdirp, rmrf, reveal, openPath
  js/engines.js          engine download/install/update, versions
  js/grab.js             link analysis, routing, yt-dlp / gallery-dl command building, progress parsing, file moving
  js/i18n.js             Hebrew + English strings
  js/app.js              UI state, settings, queue (MAX_PARALLEL = 2), clipboard pick-up, drag & drop
mcp/                     MCP server (Node) so any AI program can download with Grabbit; see mcp/README.md
app/                     the unpacked Grabbit.exe used on Misha's computer (not in git); the desktop shortcut points here
```

**MCP server**
- `mcp/src/engine.js` loads `sys.js` and `grab.js` from `resources/js` under Node. Anything new those files use from Neutralino must be added to its stand-in.
- It shares the app's engines and settings, but has its own temporary folder.
- After changing `resources/js`, run `node mcp/test/smoke.js --real`.
- After rebuilding the Windows app, also copy `Grabbit.exe` to `app/`.

## How it works
**Shell**
- Neutralinojs 6.11.0 uses the system webview: WebView2 on Windows, WKWebView on Mac.
- `neu build --embed-resources` makes single-file binaries.

**Engines**
- Downloaded on first run from their official GitHub releases into `<data>/Grabbit/engines`.
  - Windows: `<data>` is `%APPDATA%`.
  - Mac: `<data>` is `~/Library/Application Support`.
- **yt-dlp** (latest): `yt-dlp_win.zip` / `yt-dlp_macos.zip`. These are onedir builds, so they start fast.
- **FFmpeg + FFprobe 6.1.1**: from `eugeneware/ffmpeg-static`, tag `b6.1.1`, `.gz` files.
- **QuickJS-ng v0.18.0**: yt-dlp needs a JS runtime for YouTube. It is passed as `--js-runtimes quickjs:<path>`.

**Speed**
- `Engines.findJs()` looks for Node.js and Deno already on the computer (`where` on Windows; the login shell and the usual folders on Mac, whose Dock apps get a short PATH). Each one found is added as another `--js-runtimes`. yt-dlp ranks them deno > node > quickjs and skips one that is too old, so QuickJS stays the fallback. Nothing extra is downloaded.
- Reading a single video saves its `-J` output as `<id>.info.json`. For YouTube, a download within 20 minutes uses `--load-info-json` instead of reading the link again. If that fails before any file is saved, it reads the link once more by itself.
- Measured on Windows 11, one YouTube link: reading 4.5 s with Node, 14.7 s with QuickJS alone; the download starts 0.9 s after the click.
- **gallery-dl**: from `gdl-org/builds` nightly. Installed only when an image link is first used. There is no build for Intel Macs.
- **Mac platform**: Neutralino reports Apple Silicon as `NL_ARCH` `arm`. `Engines.init()` also asks `sysctl hw.optional.arm64`, and on Apple Silicon an Intel-only engine counts as missing.

**Installing per OS**
- Downloads use `curl`.
- Unzipping:
  - Windows: `tar` (built in since Windows 10 1803).
  - Mac: `ditto -x -k`.
- Ungzipping:
  - Windows: PowerShell GZipStream.
  - Mac: `gunzip`.
- Mac only, after install:
  1. `chmod +x`
  2. `xattr -dr com.apple.quarantine`
  3. `codesign -v`; if that fails, re-sign ad-hoc with `codesign --force -s -`.

**Updates**
- yt-dlp checks for a new version at most every 12 hours.
  - It reads the `location:` header of `github.com/yt-dlp/yt-dlp/releases/latest`.
- When a download fails as blocked, format or other, Grabbit updates once and retries.
- The old yt-dlp folder is renamed to `yt-dlp.old` before the new one moves in. While the MCP server is downloading with it, Windows refuses the rename and the update is skipped until next time.

**Security rule: no user text on the command line**
- Options go into a yt-dlp config file: `<data>/Grabbit/jobs/<id>.conf`.
  - Loaded with `--ignore-config --config-locations`.
  - Values use POSIX single-quote quoting.
  - The first line is `# coding: utf-8`.
- URLs go into a batch file: `<id>.txt`, loaded with `-a`. Non-ASCII characters are percent-encoded.
- gallery-dl gets a JSON config with `--config-ignore -c`.
- Output encoding is forced to UTF-8:
  - Windows: `set PYTHONIOENCODING=utf-8&& set PYTHONUTF8=1&& `
  - Unix: the same variables as a command prefix.
  - Plus `--encoding utf-8`.
- Do not pass `envs` to spawnProcess: it replaces the whole environment.

**Output**
- Each job downloads into a private work folder: `<data>/Grabbit/work/<id>`.
- When done, files move to the save folder under a unique name. This exists because yt-dlp `-x` deletes a same-named MP4.
- `work/` and old job files are cleared at startup.

**Progress**
- Read from marker lines on stdout:
  - `--progress-template 'download:@@P ...'`
  - `postprocess:@@PP ...`
  - `--print 'before_dl:@@N ...'`
  - `--print 'after_move:@@F %(filepath)s'`

**Formats**
- Video: `-f 'bv*+ba/b' -S 'res:H,vcodec:h264,acodec:aac,fps'`.
  - The h264/aac terms apply only in "compatibility mode", which is on by default.
  - Plus `--merge-output-format mp4 --remux-video mp4`.
- Audio: `-x --audio-format mp3 --audio-quality 320K`, with an embedded thumbnail, or `wav`.

**Routing**
- Gallery sites go to gallery-dl first: behance, artstation, deviantart, flickr, imgur, tumblr, pixiv, unsplash, and others.
- Everything else goes to yt-dlp first. gallery-dl is the fallback:
  - on some errors;
  - for instagram, pinterest, x/twitter, threads, facebook, reddit and tiktok;
  - when yt-dlp finds only images.

**Cancel**
- Windows: `taskkill /T /F`.
- Unix: `pkill -P`, then `kill`.

**Settings**
- Stored in Neutralino storage under the key `settings`. The defaults are `DEFAULTS` in `app.js`.

## Most likely to break on a real machine (check these first)
**Windows**
- cmd.exe quoting in `Sys.q()`.
- The `set ...&&` prefix.
- PowerShell gunzip.
- `tar` for zip files.
- `explorer /select,`.
- WebView2 must be installed. It is on Windows 11 and on an updated Windows 10.
- SmartScreen warning on first run.

**Mac**
- Gatekeeper: the app is only ad-hoc signed, so users need "Open Anyway" in Privacy & Security.
- Choosing the arm64 or x64 engine from `NL_ARCH`.
- `ditto` for yt-dlp_macos.zip.
- Clearing quarantine on the engines.

**Sites**
- Instagram and Facebook often need the user to be logged in. Settings → browser uses that browser's cookies.
- On Windows, Chrome's app-bound encryption can block reading cookies while Chrome is open. Firefox is the most reliable.

**YouTube**
- If YouTube fails with signature or "n challenge" errors:
  1. Check that qjs runs.
  2. Update yt-dlp: delete `engines/yt-dlp` and restart.

## Debugging
**Devtools**
1. Set `"enableInspector": true` under `modes.window` in `neutralino.config.json`.
2. Run `neu run`. It needs the binaries in `bin/`: run `neu update` or `./build.sh` once.

**Run a job by hand**
- After a failed job, its files stay in `<data>/Grabbit/jobs/` until the next start. Run:
  `<engines>/yt-dlp/yt-dlp(.exe|_macos) --ignore-config --config-locations <id>.conf -a <id>.txt`

**Fresh engine install**
- Delete `<data>/Grabbit/engines`.

## Building
- Needs Node.js, `npm i -g @neutralinojs/neu`, bash, curl, unzip and zip. Then run `./build.sh`.
- Mac signing in `build.sh` uses `rcodesign`. On a Mac you can replace that line with:
  `codesign --force --deep -s - "$APP"`
- On Windows, run `build.sh` from WSL. Git Bash has no `zip`.
- `design/shots.js` and `design/render.js` need Playwright.

## The website (separate repo, on hold)
**What exists**
- Repo `bigmisha87/portfolio`, branch `claude/funny-meitner-qy4e8u`, commit `03ea853`.
- Not merged, and there is no PR. The live site is unchanged.
- The commit adds:
  - `tools/grabbit/index.html`: landing page with download buttons that detect the OS, screenshots, first-run steps, credits and a legal note.
  - A card in `tools.html`.
  - A line in `sitemap.xml`.
  - `media/tools/grabbit.jpg`.
  - `media/files/Grabbit-Windows.zip` and `media/files/Grabbit-Mac.zip`.

**On hold**
- Misha wants to keep Grabbit separate from the website repo, and asked to wait before changing anything there.
- Grabbit now has its own repo. One natural next step: the site keeps only the landing page, and its download buttons point to this repo (the `download/` files, or Release assets once a release exists) instead of `media/files/*.zip`. Do it only when Misha says so.
- Options discussed:
  - A separate repo for Grabbit, with downloads via GitHub Releases. Public downloads need a public repo.
  - Code in a private repo, with only the page and zips on the site.
  - No Grabbit on the site at all.
- If the app changes, the zips on the website must be replaced.

## Design language (matches misha.co.il)
- Ground `#0b0b0c`.
- Ink `#f2efe9`.
- Accent red `#ff3b2f`, only for small signals.
- Turquoise `#1d9cc3`.
- Fonts: Karantina for display, IBM Plex Sans Hebrew for everything else. No serif or slab fonts, numbers included.
- The page is one scroll. Nothing is clipped at any window size: titles and paths wrap.
- "View" panel above the downloads: cards in a row (`cols`), card size (`cardSize`), text size (`textSize`), saved in settings.
- Accessibility: every control has a name, choices use `aria-pressed`, open panels keep the keyboard inside, text contrast is at least 4.5:1.
- Hebrew is right-to-left. Keep everything working in both RTL and LTR.
