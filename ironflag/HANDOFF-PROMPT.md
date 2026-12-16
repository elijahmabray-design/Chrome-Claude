Paste everything below the line into a new Claude Code session running on Iron Flag (the Windows PC).

---

You're running on my Windows PC, "Iron Flag". Please finish setting up the AI coach for my Chess Coach Android app. A previous cloud session built everything but couldn't reach this PC. Everything is in my GitHub repo `elijahmabray-design/chrome-claude`, branch `claude/epic-cannon-h8jzxw`.

## Background
- Chess Coach is an Android app (WebView shell + JS). It connects to my chess.com account, reviews games with Stockfish on the phone, and has a coach. The built-in coach works offline with no setup.
- I also want an optional **Iron Flag AI** coach: a free open model (Qwen3, `qwen3:4b`) running in **Ollama** on this PC. The phone connects straight to Ollama's HTTP API (`/api/tags`, `/api/chat`) with no account.
- I want it on **TCP port 19144**, set with the `OLLAMA_HOST=0.0.0.0:19144` environment variable. I already keep some ports open and forwarded for projects. I've decided it's fine to also allow it from the internet, and I have a good firewall.
- Don't sign me up for anything. Don't create accounts. Don't use any service that needs an 18+ account (I'm likely under 18). If a step needs me to sign in somewhere, stop and tell me.

## What to do
1. Clone the repo and check out `claude/epic-cannon-h8jzxw`. Read `ironflag/OLLAMA-SETUP.md` and `ironflag/setup-ironflag.ps1`.
2. Run `ironflag/setup-ironflag.ps1` (as admin). It installs Ollama, sets `OLLAMA_HOST`, pulls `qwen3:4b`, creates the Windows Firewall rule, and tests the model. Answer **y** to the internet question, and **n** to Tailscale. If the script fails, fix the cause (read the script first) and rerun it.
3. Check that it works:
   - `Invoke-RestMethod http://127.0.0.1:19144/api/tags` lists `qwen3:4b`
   - the firewall rule "Chess Coach AI (Ollama)" exists and allows TCP 19144 in
   - Ollama is listening on `0.0.0.0:19144` (`Get-NetTCPConnection -LocalPort 19144`)
4. Find this PC's local IPv4 address (`192.168.x.x` or `10.x.x.x`) and tell me.
5. Check whether my router already forwards TCP 19144 to this PC. If you can't tell, don't change router settings without asking me. Tell me the exact forwarding rule to add (external TCP 19144 → this PC's local IP, port 19144). Also tell me my public IP address.
6. Set Ollama to start automatically when Windows starts.

## Report back
Give me a short summary with:
- what worked and what didn't
- the exact address to type into the app (`<local IP>:19144` at home, `<public IP>:19144` away)
- anything I still need to do myself

In the app that's: Settings → Coach → Iron Flag AI → type the address → tap **Check Iron Flag**.

## Rules
- Don't expose any other port or service.
- Don't change firewall rules other than the "Chess Coach AI (Ollama)" one, unless I say so.
- Tell me before you change anything on the router.
- Don't commit anything or push to the repo unless I ask.
