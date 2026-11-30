# Xiangqi AI

Play Chinese chess (xiangqi) against a built-in engine or your own AI — full piece set including cannons and horses, palace and river rules, and check detection.

**Live:** https://jctansg.github.io/xiangqi-ai/

## Features
- Complete xiangqi rules: generals cannot face each other, pieces confined to the palace/river, cannon capture rules, horse leg-blocking and elephant eye-blocking
- Check indicator and proper checkmate/stalemate detection
- Choose who moves first — Red or Black can start
- Built-in local engine as a zero-setup fallback — fully playable offline
- Optional AI opponent on any OpenAI-compatible endpoint (BYOK); every AI move is validated against the legal move list and illegal attempts are reversed and re-asked
- Undo, new game, move list and score display
- Works as a PWA — installable and cached for offline play
- Twelve languages, picked from the language selector in the topbar

## Languages

English, 中文, हिन्दी, Español, Français, Bahasa Indonesia, Português, Русский, العربية, 日本語, 한국어, Tiếng Việt — pick a language in the topbar.

## Play

- Works instantly against the built-in local engine — no setup needed
- Optional AI opponent: OpenAI-compatible endpoint in settings; every AI move is validated against the legal move list (illegal moves are reversed and the model re-asked)
- Key stays in this browser's localStorage

## Run locally

Any static server from the repo root or this folder:

```bash
python3 -m http.server 8000
# → http://localhost:8000/xiangqi-ai/index.html
```

## Structure

```
xiangqi-ai/
├── index.html … vn.html   # one page per language
├── style.css              # all styles
├── app.js                 # game engine + AI logic (ES module)
├── i18n.js                # dictionaries + t()/applyStaticI18n()
├── sw.js                  # service worker (PWA offline cache)
├── manifest.webmanifest   # PWA manifest
└── icon.svg / og-image.png
```

## License

MIT
