# Astra

A desktop operating system that runs in your web browser. Made by Anay and Claude.

**Open it:** once GitHub Pages is turned on, Astra lives at
`https://anay-gupta-penguin.github.io/claudeandmemakingourownos/`

## What's inside

- **Accounts** – a lock screen with real sign-in. Each person gets their own desktop, files and settings. Passwords are stored as SHA-256 hashes, never as plain text.
- **Desktop** – menu bar, dock, app launcher, search (Ctrl + Space), notifications, right-click menus, desktop icons.
- **Windows** – move, resize, minimize, zoom, and snap to the left/right half by dragging to the screen edge.
- **Files are saved** in the browser (IndexedDB), so they're still there after you close Astra.

### Apps

| App | What it does |
| --- | --- |
| Files | Folders, upload, download, copy/cut/paste, drag and drop, Trash |
| Browser | Tabs, bookmarks, search, YouTube video player, pop-up blocker, ad/tracker site blocker |
| Terminal | `ls`, `cd`, `mkdir`, `cat`, `echo > file`, `grep`, `tree`, `open`, `calc` and more (`help` lists them) |
| Text Editor | Open, save, find, word count, code font |
| Photos | Library of your pictures and videos, set as wallpaper |
| Paint | Brush, eraser, shapes, fill, undo, saves PNG files |
| Music | Plays MP3/WAV/OGG/M4A files you add |
| Calendar | Month view, events, reminders |
| Clock | World clocks, stopwatch, timer |
| Calculator | Keyboard support |
| Activity Monitor | Open apps, storage, memory |
| Settings | Light/dark, accent colour, wallpapers (or your own picture), dock, browser, account, storage |

## Honest limits

- Some websites (Google's homepage, YouTube's main site, Instagram, etc.) don't allow other pages to show them. Astra shows a button to open those in a real browser tab instead. YouTube *videos* work through YouTube's official embed player.
- The ad blocker blocks pop-ups and refuses to open known ad/tracking websites. It can't remove ads inside another website's page – no web page can change another site's content.
- Files live in this browser on this device. Clearing the browser's site data (or the app's data) erases them.

## How it's built

Plain HTML, CSS and JavaScript (ES modules) – no build step. Start at `index.html` and `js/main.js`.

```
css/astra.css          all the styles
js/core/shell.js       lock screen, desktop, menu bar, dock, launcher, search
js/core/wm.js          window manager
js/core/vfs.js         file system
js/core/auth.js        accounts and settings
js/apps/*.js           one file per app
```

To run it on your own computer, serve the folder with any web server (for example `python3 -m http.server`) and open `http://localhost:8000`.
