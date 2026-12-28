# بيشغّل الخدمات في الخلفية ويستنى لحد ما تبقى جاهزة. السجلات في فولدر logs.
param([switch]$Lan)
$ErrorActionPreference = 'Continue'
$root = $PSScriptRoot
$logs = Join-Path $root 'logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null
. (Join-Path $root 'voice-ready.ps1')

function Test-Url($url) {
    try { Invoke-RestMethod -Uri $url -TimeoutSec 3 -Headers @{ 'X-Arabic-Dub' = '1' } } catch { $null }
}
function Start-Service-Hidden($name, $file, $arguments, $url, $seconds, $ready) {
    if (& $ready (Test-Url $url)) { Write-Host "  [OK] $name شغال بالفعل" -ForegroundColor Green; return $true }
    $process = Start-Process -FilePath $file -ArgumentList $arguments -WorkingDirectory $root -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $logs "$name.log") -RedirectStandardError (Join-Path $logs "$name.err.log")
    Write-Host "  ... مستني $name" -NoNewline
    $until = (Get-Date).AddSeconds($seconds)
    while ((Get-Date) -lt $until) {
        Start-Sleep -Seconds 2
        if (& $ready (Test-Url $url)) { Write-Host " جاهز" -ForegroundColor Green; return $true }
        if ($process.HasExited) { break }
        Write-Host '.' -NoNewline
    }
    Write-Host "`n  [X] $name ما بقاش جاهز. آخر سطور من السجل:" -ForegroundColor Red
    Get-Content -LiteralPath (Join-Path $logs "$name.err.log"), (Join-Path $logs "$name.log") -Tail 8 -ErrorAction SilentlyContinue
    return $false
}
function Script-Args($name) { "-NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $root $name)`"" }

if (-not (Test-Url 'http://127.0.0.1:11434/api/tags')) {
    Start-Process -FilePath 'ollama' -ArgumentList 'serve' -WindowStyle Hidden -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 5
}
$ok = Start-Service-Hidden 'llama' 'powershell.exe' (Script-Args 'start-llama.ps1') 'http://127.0.0.1:8080/v1/models' 240 { param($r) $r -and @($r.data).Count -gt 0 }
$voiceReady = { param($r) (Test-VoiceHealth $r).Ready }
if (Test-PortBusy 8890) {
    # خدمة شغالة من قبل: لازم تعدّي نفس الفحص، ومفيش نسخة تانية فوقها
    $state = Test-VoiceHealth (Get-VoiceHealth)
    if ($state.Ready) { Write-Host '  [OK] voice شغال بالفعل' -ForegroundColor Green }
    else { Write-Host "  [X] $($state.Problem) $VoiceStopHint" -ForegroundColor Red; $ok = $false }
    if ($state.Warning) { Write-Warning $state.Warning }
} else {
    $ok = (Start-Service-Hidden 'voice' 'powershell.exe' (Script-Args 'start.ps1') $VoiceHealthUrl 300 $voiceReady) -and $ok
}
if ($Lan) {
    $python = Join-Path $root '.venv\Scripts\python.exe'
    if (-not (Test-Path -LiteralPath $python)) { $python = 'python' }
    $ok = (Start-Service-Hidden 'lan' $python "-u `"$(Join-Path $root 'lan\server.py')`"" 'http://127.0.0.1:8900/lan/status' 30 { param($r) $r -and $r.app -eq 'ArabicDubLan' }) -and $ok
}
if ($ok) { exit 0 } else { exit 1 }
