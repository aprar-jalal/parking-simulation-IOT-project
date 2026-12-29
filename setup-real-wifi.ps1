# Fills src\secrets.h with this laptop's Wi-Fi name and IP address (the broker address),
# and lets the ESP32 reach Mosquitto through the Windows firewall.
# It does NOT touch the Wi-Fi password line - you type that yourself.
# Run it again any time the laptop gets a new IP (another network, or the router changed it).

# The firewall part needs administrator rights: restart this script as admin if needed.
$me = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Start-Process powershell -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    exit
}
Set-Location $PSScriptRoot

# 1) Wi-Fi name (SSID) and band
$wlan = netsh wlan show interfaces
$ssidLine = $wlan | Select-String '^\s*SSID\s*:' | Select-Object -First 1
if (-not $ssidLine) {
    Write-Host "The laptop is not connected to Wi-Fi. Connect it to your home Wi-Fi and run this again." -ForegroundColor Red
    Read-Host "Press Enter to close"; exit
}
$ssid = $ssidLine.ToString().Split(':', 2)[1].Trim()
$band = $wlan | Select-String '^\s*Band\s*:' | Select-Object -First 1
if ($band -and $band.ToString() -match '5 GHz') {
    Write-Host "WARNING: the laptop is on 5 GHz. The ESP32 only works on 2.4 GHz." -ForegroundColor Yellow
    Write-Host "If your router has a separate 2.4 GHz network (name without 5G), use that one." -ForegroundColor Yellow
}

# 2) The laptop's IPv4 address on the Wi-Fi adapter
$cfg = Get-NetIPConfiguration | Where-Object {
    $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' -and $_.NetAdapter.PhysicalMediaType -match '802\.11|Wireless'
} | Select-Object -First 1
if (-not $cfg) {
    $cfg = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
}
$ip = @($cfg.IPv4Address)[0].IPAddress
$alias = $cfg.InterfaceAlias

# 3) Write them into src\secrets.h (keep everything else, including the password line)
$path = Join-Path $PSScriptRoot 'src\secrets.h'
if (-not (Test-Path $path)) { Copy-Item (Join-Path $PSScriptRoot 'src\secrets.example.h') $path }
$text = [IO.File]::ReadAllText($path)
$ssidC = $ssid.Replace('\', '\\').Replace('"', '\"')
$text = [regex]::Replace($text, '(?m)^#define SECRET_WIFI_SSID .*$', { param($m) "#define SECRET_WIFI_SSID `"$ssidC`"" })
$text = [regex]::Replace($text, '(?m)^#define SECRET_MQTT_HOST .*$', { param($m) "#define SECRET_MQTT_HOST `"$ip`"  // laptop IP, set by setup-real-wifi.bat" })
[IO.File]::WriteAllText($path, $text)

# 4) Windows: treat this network as Private, and allow the broker ports (1883 MQTT, 9001 website)
try { Set-NetConnectionProfile -InterfaceAlias $alias -NetworkCategory Private -ErrorAction Stop } catch { }
if (-not (Get-NetFirewallRule -DisplayName 'Mosquitto MQTT' -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName 'Mosquitto MQTT' -Direction Inbound -Protocol TCP -LocalPort 1883,9001 -Action Allow | Out-Null
}

Write-Host ""
Write-Host "Done:" -ForegroundColor Green
Write-Host "  Wi-Fi name : $ssid"
Write-Host "  Laptop IP  : $ip   (the ESP32 will connect to the broker here)"
Write-Host "  Network    : Private, firewall open for ports 1883 and 9001"
Write-Host ""
Write-Host "Last step: open src\secrets.h and type your Wi-Fi password in SECRET_WIFI_PASS."
Read-Host "Press Enter to close"
