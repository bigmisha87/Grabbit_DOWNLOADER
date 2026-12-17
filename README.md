# Grabbit

![Grabbit](design/shots/app-he.png)

אפליקציה ל־Mac ול־Windows שמורידה וידאו, אודיו ותמונות מיוטיוב, אינסטגרם, טיקטוק, פייסבוק, פינטרסט ועוד יותר מ־1,800 אתרים. בלי התקנה.

מדביקים קישור, בוחרים פורמט ואיכות, וזה נשמר בתיקיית ההורדות.

*A portable Mac and Windows app that downloads video, audio and images from YouTube, Instagram, TikTok, Facebook, Pinterest and 1,800+ more sites. It is a friendly interface over yt-dlp, gallery-dl and FFmpeg. Hebrew and English UI.*

## הורדה
- **Windows 10 / 11**: [Grabbit-Windows.zip](https://github.com/bigmisha87/Grabbit_DOWNLOADER/raw/main/download/Grabbit-Windows.zip) (1.4MB). פותחים ומפעילים את `Grabbit.exe`.
- **Mac**: [Grabbit-Mac.zip](https://github.com/bigmisha87/Grabbit_DOWNLOADER/raw/main/download/Grabbit-Mac.zip) (2.5MB). פותחים ומפעילים את `Grabbit.app`. עובד על M1 ומעלה ועל Intel, macOS 15 (Sequoia) ומעלה.

גרסה 1.0.0, ראשונה, שעדיין נבדקת על Windows ועל Mac.

ההוראות לפתיחה הראשונה נמצאות בקובץ README.txt שבתוך כל ZIP. בפתיחה הראשונה Grabbit מוריד את המנועים שלו, בערך 100MB, פעם אחת.

**פותחים במק בפעם הראשונה?** המק יציג אזהרה, כי ל-Grabbit אין חתימה בתשלום של Apple. [מדריך עם צילומי מסך](docs/mac/README.md) מראה איך פותחים אותו, בערך דקה, פעם אחת בלבד.

*First time on a Mac? Your Mac shows a warning because Grabbit has no paid Apple signature. [This guide with screenshots](docs/mac/README.md) shows how to open it, once.*

## חיבור למודלים (MCP)
אפשר לתת לכל תוכנת בינה מלאכותית שתומכת ב־MCP להוריד עם Grabbit. ההוראות נמצאות ב־[`mcp/README.md`](mcp/README.md).

## איך זה בנוי
- **הממשק** (`resources/`): קובצי HTML, CSS ו־JavaScript רגילים.
  - `js/app.js`: המסך, ההגדרות ותור ההורדות.
  - `js/grab.js`: מזהה מה יש בקישור ומפעיל את ההורדה.
  - `js/engines.js`: מוריד את המנועים ומעדכן אותם.
  - `js/sys.js`: פקודות מערכת ל־Windows ול־Mac.
  - `js/i18n.js`: הטקסטים בעברית ובאנגלית.
- **המעטפת**: [Neutralinojs](https://github.com/neutralinojs/neutralinojs), שמשתמש בדפדפן שכבר מותקן במערכת. לכן האפליקציה שוקלת בערך 2MB.
- **המנועים**: [yt-dlp](https://github.com/yt-dlp/yt-dlp), [FFmpeg](https://ffmpeg.org), [QuickJS-ng](https://github.com/quickjs-ng/quickjs) ו־[gallery-dl](https://github.com/mikf/gallery-dl).
  - הם יורדים בפתיחה הראשונה מהעמודים הרשמיים שלהם ב־GitHub.
  - yt-dlp מתעדכן לבד.
- **הקרדיטים**: בקובץ [`CREDITS.txt`](CREDITS.txt).
- **פרטים טכניים מלאים**: בקובץ [`HANDOFF.md`](HANDOFF.md).

## בנייה
צריך Node.js, את ה־CLI של Neutralino ואת rcodesign, שחותם את אפליקציית ה־Mac:

```
npm i -g @neutralinojs/neu
./build.sh
```

`build.sh` בונה ממחשב אחד את שלוש הגרסאות לתיקייה `release/`:
- Windows: קובץ exe אחד.
- Mac: `Grabbit.app`, אוניברסלי ל־M1 ומעלה ול־Intel, עם חתימה מקומית.
- Linux.

ב־Windows מריצים את הסקריפט דרך WSL.

## שימוש אחראי
Grabbit נועד לתוכן שמותר לכם להוריד: עבודות שלכם, תוכן ברישיון חופשי או תוכן שקיבלתם אישור להוריד. כבדו זכויות יוצרים ואת תנאי השימוש של כל אתר. Grabbit הוא פרויקט עצמאי ואינו קשור ל־YouTube, ל־Instagram או לאף אחד מהאתרים האחרים.

Made by [Misha Graphics](https://www.misha.co.il).
