# Chrome-Claude

## ♞ Chess Coach (Android app)

A personal chess coach for your phone that plugs into your chess.com account.

- **Connect chess.com**: enter your username. chess.com publishes games and ratings through its public API, so no password or login is involved.
- **Game review**: open any recent game. Stockfish 19 runs on the phone and labels every move (best / inaccuracy / mistake / blunder), shows accuracy, key moments and the best move with arrows.
- **AI coach (Claude)**: 🎓 buttons everywhere ("Explain this move", "Coach game review", "Ask coach about this opening", "Why?") send the position plus the engine analysis to Claude. There's also a free chat tab, and "Coach me on my recent games" looks for patterns across your last 40 games and builds a training plan.
- **Openings**:
  - *My repertoire* groups your chess.com games by opening and colour, with your score in each.
  - *Explore* searches about 3,800 named lines.
  - *Drill* has the app play the other side while you find the book moves, and tracks your progress.
- **Play vs coach**: play Stockfish at about 600–2800 Elo. Coach mode flags inaccuracies, mistakes and blunders as soon as you make them and offers a takeback, a hint or an explanation.
- **Share-sheet button**: in the chess.com app, *Share → PGN* (or share the game link) → **Coach me** opens the game straight into a review.

### Install

Download `ChessCoach.apk` to your phone and open it. Android will ask you to allow installs from that source the first time. Builds are signed with the same key (`android/app/sideload.keystore`), so a newer APK installs over the old one and keeps your data.

### Setting up the coach

Open ⚙ Settings → AI coach and pick one:

1. **Free: Google Gemini (default).** Tap "Get my free key", sign in with your Google account, press *Create API key*, and paste the key in. No card is needed. The free tier has a daily limit, and the app picks among the free Gemini models your key can use, moving to the next one when a model's quota runs out.
2. **Claude (paid, no daily limit)** works either way:
   - **API key on the phone:** paste a key from console.anthropic.com. It's stored only in the app's local storage.
   - **Iron Flag coach server:** the key stays on Iron Flag.
   ```bash
   # on Iron Flag (Node 18+, no npm install needed)
   ANTHROPIC_API_KEY=sk-ant-... COACH_TOKEN=$(openssl rand -hex 24) node ironflag/coach-server.mjs
   ```
   In the app, set the server URL (e.g. `http://ironflag:8787`) and the same `COACH_TOKEN`. The phone must be able to reach Iron Flag (same Wi-Fi, or Tailscale). `ironflag/chess-coach.service` runs the server under systemd.

With Claude, the coach uses `claude-opus-5-5` with streaming. Stockfish always runs on the phone, so the engine features work without the coach.

### Build it yourself

```bash
./build-apk.sh        # needs Node 18+, JDK 17+, Android SDK (platform 36)
# → dist/ChessCoach.apk
```

Layout:
- `web/`: the app UI (plain JS + esbuild). `npm run build` bundles it into `android/app/src/main/assets/www`.
- `android/`: a thin Java WebView shell. It serves the bundled app, proxies chess.com API calls natively (chess.com's Cloudflare blocks browser-looking requests), and receives shared games.
- `ironflag/`: the optional coach server.

Credits: Stockfish 19 via stockfish.js (GPLv3). Opening names from lichess-org/chess-openings (CC0). Piece set by Colin M.L. Burnett (CC BY-SA 3.0).
