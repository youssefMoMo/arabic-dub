# المصدر الوحيد لشروط جاهزية VoiceTut. بيستخدمه run.ps1 و start.ps1.
$VoiceModelId = 'arabic-dub-tts'
$VoiceRequiredVersion = [version]'4.2.2'
$VoiceHealthUrl = 'http://127.0.0.1:8890/health'

# بيرجع Ready و Problem (سبب الرفض) و Warning (مش سبب رفض)
function Test-VoiceHealth($health) {
    function Result($problem, $warning) { [pscustomobject]@{ Ready = -not $problem; Problem = $problem; Warning = $warning } }
    if ($null -eq $health) { return Result 'Port 8890 does not answer /health like the VoiceTut server.' '' }
    if ([string]$health.model -cne $VoiceModelId) { return Result "Port 8890 is used by another service (model: '$($health.model)', expected '$VoiceModelId')." '' }
    $found = $null
    if (-not [version]::TryParse([string]$health.version, [ref]$found) -or $found -lt $VoiceRequiredVersion) {
        $shown = if ($health.version) { $health.version } else { 'unknown' }
        return Result "An incompatible VoiceTut server is running (version: $shown). Version $VoiceRequiredVersion or newer is required." ''
    }
    if ($health.ok -isnot [bool] -or -not $health.ok) { return Result 'The VoiceTut server is not ready (ok is not true).' '' }
    if ($health.device -eq 'cuda') {
        if ($null -eq $health.vram) { return Result '' 'The server could not read GPU memory. The extension will stay at the balanced level (50%) or lower.' }
        $missing = @('total_mb', 'free_mb', 'torch_reserved_mb', 'torch_allocated_mb' | Where-Object { $null -eq $health.vram.$_ })
        if ($missing.Count) { return Result "The server does not report these VRAM fields: $($missing -join ', ')." '' }
    }
    return Result '' ''
}

function Get-VoiceHealth {
    try { Invoke-RestMethod -Uri $VoiceHealthUrl -TimeoutSec 3 } catch { $null }
}

function Test-PortBusy($port) {
    $client = New-Object Net.Sockets.TcpClient
    try { $client.Connect('127.0.0.1', $port); $true } catch { $false } finally { $client.Close() }
}

# المنفذ مشغول بخدمة مش متوافقة: رسالة واضحة، من غير ما نقفل أي برنامج
$VoiceStopHint = 'Nothing was stopped or replaced. Close that window (Ctrl+C), or run stop.bat if it is this project, then try again.'
