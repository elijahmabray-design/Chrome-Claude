# Chrome-Claude

## ♞ Chess Coach (Android app)

A personal chess coach for your phone that plugs into your chess.com account.

- **Connect chess.com**: enter your username. chess.com publishes games and ratings through its public API, so no password or login is involved.
- **Game review**: open any recent game. Stockfish 19 runs on the phone and labels every move (best / inaccuracy / mistake / blunder), shows accuracy, key moments and the best move with arrows.
- **Coach**: 🎓 buttons everywhere ("Explain this move", "Coach game review", "Ask coach about this opening", "Why?", "Coach me on my recent games"). The **built-in coach** works offline with no account: it turns Stockfish's analysis into plain-English explanations (hanging pieces, missed mates and wins, forks, opening ideas, patterns across your last 40 games). If you want a coach you can chat with, the app can connect to a free AI model on Iron Flag.
- **Openings**:
  - *My repertoire* groups your chess.com games by opening and colour, with your score in each.
  - *Explore* searches about 3,800 named lines.
  - *Drill* has the app play the other side while you find the book moves, and tracks your progress.
- **Play vs coach**: play Stockfish at about 600–2800 Elo. Coach mode flags inaccuracies, mistakes and blunders as soon as you make them and offers a takeback, a hint or an explanation.
- **Share-sheet button**: in the chess.com app, *Share → PGN* (or share the game link) → **Coach me** opens the game straight into a review.

### Install

Download `ChessCoach.apk` to your phone and open it. Android will ask you to allow installs from that source the first time. Builds are signed with the same key (`android/app/sideload.keystore`), so a newer APK installs over the old one and keeps your data.

### Setting up the coach

Open ⚙ Settings → Coach and pick one:

1. **Built-in (default)**: nothing to set up. It works offline and needs no account.
2. **Iron Flag AI (free)**: a free, open model (Qwen3) running on Iron Flag with Ollama. There's no account and no sign-up. Setup steps: [`ironflag/OLLAMA-SETUP.md`](ironflag/OLLAMA-SETUP.md). Your phone needs to be on the same Wi-Fi as Iron Flag. The app still runs its own analysis and passes it to the model, so the answers start from correct engine facts.
3. **Claude (18+ only)**: Anthropic accounts are for adults. Add an API key, or run `ironflag/coach-server.mjs` on Iron Flag so the key stays there (`ANTHROPIC_API_KEY=... COACH_TOKEN=... node ironflag/coach-server.mjs`).

Stockfish always runs on the phone, so the board, review and drill features work in every mode.

### Build it yourself

```bash
./build-apk.sh        # needs Node 18+, JDK 17+, Android SDK (platform 36)
# → dist/ChessCoach.apk
```

Layout:
- `web/`: the app UI (plain JS + esbuild). `npm run build` bundles it into `android/app/src/main/assets/www`.
- `android/`: a thin Java WebView shell. It serves the bundled app, proxies chess.com API calls natively (chess.com's Cloudflare blocks browser-looking requests), and receives shared games.
- `ironflag/`: Ollama setup guide, plus the optional Claude proxy server.

Credits: Stockfish 19 via stockfish.js (GPLv3). Opening names from lichess-org/chess-openings (CC0). Piece set by Colin M.L. Burnett (CC BY-SA 3.0).
