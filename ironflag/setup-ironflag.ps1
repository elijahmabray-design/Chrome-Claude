# Chess Coach: one-click Iron Flag AI setup (Windows)
# Installs Ollama, downloads the free Qwen3 model, serves it on port 19144 for your home
# network only, and prints what to type into the app.
# How to run: right-click this file > "Run with PowerShell". Click Yes when Windows asks for admin.

$ErrorActionPreference = 'Stop'
$Port  = 19144
$Model = 'qwen3:4b'

# --- run as admin (needed for the firewall rule) ---
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
  Start-Process powershell.exe -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
  exit
}

function Step($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Done($t) { Write-Host "   OK: $t" -ForegroundColor Green }

try {
  # --- 1. Install Ollama ---
  Step "1/5 Installing Ollama"
  $exe = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
  if (Test-Path $exe) { Done "already installed" }
  else {
    $setup = Join-Path $env:TEMP 'OllamaSetup.exe'
    Write-Host "   Downloading from ollama.com (about 1 GB, this can take a few minutes)..."
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest 'https://ollama.com/download/OllamaSetup.exe' -OutFile $setup -UseBasicParsing
    Write-Host "   Running installer..."
    Start-Process $setup -ArgumentList '/VERYSILENT', '/NORESTART', '/SUPPRESSMSGBOXES' -Wait
    if (-not (Test-Path $exe)) { throw "Ollama didn't install. Install it from https://ollama.com/download, then run this script again." }
    Done "installed"
  }

  # --- 2. Serve on port 19144 for the network ---
  Step "2/5 Setting Ollama to listen on port $Port"
  $hostVal = "0.0.0.0:$Port"
  [Environment]::SetEnvironmentVariable('OLLAMA_HOST', $hostVal, 'User')
  [Environment]::SetEnvironmentVariable('OLLAMA_HOST', $hostVal, 'Machine')
  $env:OLLAMA_HOST = $hostVal
  Get-Process 'ollama app', 'ollama' -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep 2
  $app = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama app.exe'
  if (Test-Path $app) { Start-Process $app } else { Start-Process $exe -ArgumentList 'serve' -WindowStyle Hidden }
  $up = $false
  for ($i = 0; $i -lt 30 -and -not $up; $i++) {
    Start-Sleep 2
    try { Invoke-RestMethod "http://127.0.0.1:$Port/api/tags" -TimeoutSec 3 | Out-Null; $up = $true } catch {}
  }
  if (-not $up) { throw "Ollama didn't start on port $Port. Restart the PC and run this script again." }
  Done "Ollama is running on port $Port"

  # --- 3. Download the model ---
  Step "3/5 Downloading the coach model ($Model, about 2.5 GB)"
  & $exe pull $Model
  if ($LASTEXITCODE -ne 0) { throw "Model download failed. Check the internet connection and run this script again." }
  Done "model ready"

  # --- 4. Firewall: home network only ---
  Step "4/5 Opening port $Port on the firewall (private/home networks only)"
  Get-NetFirewallRule -DisplayName 'Chess Coach AI (Ollama)' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  $net = Read-Host "   Allow connections from the INTERNET too (you forwarded port $Port on your router)? (y/n, n = home network + Tailscale only)"
  if ($net -match '^y') {
    New-NetFirewallRule -DisplayName 'Chess Coach AI (Ollama)' -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Any | Out-Null
    Done "firewall rule added: reachable from anywhere (the router must forward TCP $Port to this PC)"
  } else {
    New-NetFirewallRule -DisplayName 'Chess Coach AI (Ollama)' -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Any -RemoteAddress 'LocalSubnet', '100.64.0.0/10' | Out-Null
    Done "firewall rule added: only your home network and Tailscale (100.64.x.x) can connect"
  }
  $public = Get-NetConnectionProfile | Where-Object NetworkCategory -eq 'Public'
  foreach ($p in $public) {
    Write-Host "   Your network '$($p.Name)' is set to Public, so the phone will be blocked." -ForegroundColor Yellow
    $a = Read-Host "   Is '$($p.Name)' your home network? Set it to Private? (y/n)"
    if ($a -match '^y') { Set-NetConnectionProfile -InterfaceIndex $p.InterfaceIndex -NetworkCategory Private; Done "set to Private" }
  }

  # --- Optional: Tailscale (private encrypted link so the phone works away from home) ---
  Step "Tailscale (private link for use outside the house)"
  $ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
  if (-not (Test-Path $ts)) {
    $a = Read-Host "   Install Tailscale so the phone can reach Iron Flag away from home? It needs a free account you create yourself. (y/n)"
    if ($a -match '^y') {
      if (Get-Command winget -ErrorAction SilentlyContinue) { winget install --id Tailscale.Tailscale -e --accept-package-agreements --accept-source-agreements }
      else { Start-Process 'https://tailscale.com/download/windows' }
    }
  }
  if (Test-Path $ts) { Done "Tailscale installed. Open it from the tray, sign in, then run: tailscale ip -4" }

  # --- 5. Test + show address ---
  Step "5/5 Testing the coach"
  $body = @{ model = $Model; stream = $false; think = $false; messages = @(@{ role = 'user'; content = 'In one short sentence: why is controlling the centre good in chess?' }) } | ConvertTo-Json -Depth 4
  $r = Invoke-RestMethod "http://127.0.0.1:$Port/api/chat" -Method Post -Body $body -ContentType 'application/json' -TimeoutSec 300
  Write-Host "   Coach says: $($r.message.content.Trim())"
  Done "working"

  $ips = Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and $_.PrefixOrigin -ne 'WellKnown' } | Select-Object -ExpandProperty IPAddress
  Write-Host "`n=================================================================" -ForegroundColor Green
  Write-Host " ALL DONE. In the Chess Coach app: Settings > Coach > Iron Flag AI" -ForegroundColor Green
  Write-Host " Iron Flag address, type:" -ForegroundColor Green
  foreach ($ip in $ips) { Write-Host "     ${ip}:$Port" -ForegroundColor White }
  Write-Host " Model: $Model     then tap 'Check Iron Flag'" -ForegroundColor Green
  Write-Host " (If several addresses are listed, use the one starting 192.168. or 10.)" -ForegroundColor Green
  Write-Host " Away from home: use the Tailscale address (100.x.x.x):$Port instead." -ForegroundColor Green
  Write-Host "=================================================================" -ForegroundColor Green
}
catch {
  Write-Host "`nSETUP STOPPED: $($_.Exception.Message)" -ForegroundColor Red
}
Read-Host "`nPress Enter to close"
