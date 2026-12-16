# Iron Flag AI coach: setup

This runs a free, open AI model on Iron Flag with **Ollama**, so the Chess Coach app has a coach you can type questions to. There's no account and no sign-up: the model runs on Iron Flag itself. The model is **Qwen3** (Apache 2.0 license).

Your phone has to be able to reach Iron Flag, so plan on **home Wi-Fi** (see "Away from home" below). Everything else in the app, including the built-in coach, works anywhere without this.

## Quick way (Windows, one click)

Copy `setup-ironflag.ps1` to Iron Flag, right-click it and choose **Run with PowerShell**, then click Yes when Windows asks for admin. The script:
- installs Ollama
- downloads `qwen3:4b`
- serves it on port **19144** to your home network only
- tests it
- prints the address to type into the app, e.g. `192.168.1.50:19144`

The steps below are the manual way to do the same thing.

## Using it outside the house, securely

Never forward port 19144 on your router: Ollama has no password and the traffic isn't encrypted. Use a private VPN instead, so Iron Flag is never exposed to the internet:

- **Tailscale** (easiest): install it on Iron Flag and on your phone, sign in to the same account on both, and use Iron Flag's `100.x.x.x` address in the app. The setup script's firewall rule already allows only your home network and Tailscale, so nothing else can connect. It needs an account that you create yourself. I couldn't confirm Tailscale's minimum age, so read its terms first: https://tailscale.com/legal/terms
- **WireGuard** (no account at all): you run the VPN server on Iron Flag and forward one UDP port on your router. It's more work, and I can walk you through it.

## 1. Install Ollama

- **Windows:** download the installer from https://ollama.com/download and run it.
- **Linux:** `curl -fsSL https://ollama.com/install.sh | sh`

## 2. Download a model

Open a terminal (PowerShell on Windows) and run **one** of these:

```bash
ollama pull qwen3:4b     # about 2.5 GB, fine for most PCs (needs about 4 GB of free RAM)
ollama pull qwen3:8b     # about 5 GB, better answers: needs a graphics card or 16 GB+ RAM
```

Check that it works: `ollama run qwen3:4b "In one sentence, why is the centre important in chess?"`

## 3. Let your phone reach it

By default Ollama only accepts connections from Iron Flag itself, so it needs to listen on the network.

**Windows**
1. Open Ollama's settings from the tray icon and turn on **Expose Ollama to the network**. If your version doesn't have that switch, run this in PowerShell instead, then quit Ollama from the tray and start it again:
   ```powershell
   setx OLLAMA_HOST 0.0.0.0:11434
   ```
2. Allow it through the firewall on home networks only. Run this in PowerShell **as administrator**:
   ```powershell
   New-NetFirewallRule -DisplayName "Ollama (Chess Coach)" -Direction Inbound -Protocol TCP -LocalPort 11434 -Action Allow -Profile Private
   ```
   Your home Wi-Fi must be set as a *Private* network (Settings → Network → your Wi-Fi → Private).
3. Find Iron Flag's address: run `ipconfig` and copy the **IPv4 Address** (e.g. `192.168.1.50`).

**Linux**
1. Run `sudo systemctl edit ollama` and add:
   ```ini
   [Service]
   Environment="OLLAMA_HOST=0.0.0.0:11434"
   ```
   Then run `sudo systemctl restart ollama`.
2. If you use a firewall, allow port 11434 from your home network only, e.g. `sudo ufw allow from 192.168.1.0/24 to any port 11434`.
3. Find the address: `hostname -I`.

Tip: in your router, reserve that IP address for Iron Flag so it doesn't change.

## 4. Connect the app

In Chess Coach: **⚙ Settings → Coach → Iron Flag AI**.
- **Iron Flag address:** the IP from step 3 (e.g. `192.168.1.50`). Port 11434 is added automatically.
- **Model:** `qwen3:4b`, or whichever one you pulled.
- Tap **Check Iron Flag**. It should say "Iron Flag is ready".

The first answer after Iron Flag has been idle can take a while because the model has to load. After that it stays loaded for 30 minutes.

## Good to know

- **No password:** anyone on your home Wi-Fi could use this Ollama. That's fine at home. **Never** forward port 11434 on your router to the internet.
- **Speed:** on a PC without a graphics card, expect a few words per second. If it's too slow, stay with `qwen3:4b` or try `qwen3:1.7b`.
- **Answers:** small models make mistakes. The app sends the model Stockfish's verified analysis and tells it to stick to those facts, but treat its chess lines with some caution.
- **Away from home:** your phone can't reach Iron Flag over mobile data unless you use a private network app such as Tailscale. Those need an account, so check their age rules first. Without one, the AI coach works on home Wi-Fi, and the built-in coach works everywhere.
