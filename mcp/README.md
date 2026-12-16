# Grabbit MCP

חיבור שנותן לתוכנות בינה מלאכותית להוריד עם גראביט.
כותבים למודל "תוריד את הסרטון הזה כקובץ שמע", והוא מוריד.

## מה צריך
- גראביט שנפתח פעם אחת במחשב, כדי שמנועי ההורדה יותקנו.
- Node.js 20 ומעלה.
- פעם אחת, בתוך התיקייה הזאת:

```
npm install
```

## חיבור לתוכנות
מחליפים את הכתובת בכתובת של התיקייה אצלכם.

**Claude Code**

```
claude mcp add --scope user grabbit -- node "C:/path/to/Grabbit_DOWNLOADER/mcp/src/index.js"
```

**Codex**

```
codex mcp add grabbit -- node "C:/path/to/Grabbit_DOWNLOADER/mcp/src/index.js"
```

**Claude Desktop, LM Studio, Cursor, Gemini CLI**

מוסיפים לקובץ ההגדרות של התוכנה:

```json
{
  "mcpServers": {
    "grabbit": {
      "command": "node",
      "args": ["C:/path/to/Grabbit_DOWNLOADER/mcp/src/index.js"]
    }
  }
}
```

## הכלים

| Tool | מה הוא עושה |
|---|---|
| `grabbit_download` | מוריד וידאו, שמע או תמונות |
| `grabbit_downloads` | מראה התקדמות ואיפה הקבצים |
| `grabbit_cancel` | עוצר הורדה |
| `grabbit_read_link` | מראה מה יש בקישור בלי להוריד |
| `grabbit_status` | בודק שהכול מותקן |

## טוב לדעת
- הקבצים נשמרים בתיקייה שבחרתם באפליקציה, וקובץ קיים לא נמחק ולא מוחלף.
- אם הפעלתם באפליקציה כניסה עם הדפדפן, גם החיבור ישתמש בה.
- קישור עם יותר מ־25 פריטים דורש אישור מפורש.
- אם סוגרים את התוכנה באמצע הורדה, ההורדה נעצרת.

## For developers
- `src/engine.js` runs the app's own `resources/js/sys.js` and `grab.js` under Node, with a small stand-in for Neutralino. Fix download problems there, not here.
- It uses the app's engines and settings, and works in its own temporary folder (`<temp>/grabbit-mcp/<pid>`), because the app clears its work folder when it opens.
- It never installs or updates engines; the app does.
- Tests: `node test/smoke.js`, or with `--real` for real downloads.
