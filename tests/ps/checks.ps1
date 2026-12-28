# Syntax, VoiceTut readiness rules, and smoke tests for run/stop/setup. Downloads nothing.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$shell = (Get-Process -Id $PID).Path
$onWindows = $env:OS -eq 'Windows_NT'
$python = if ($onWindows) { 'python' } else { 'python3' }
$script:failures = 0
function Check($name, $condition) {
    if ($condition) { Write-Host "ok   $name" } else { Write-Host "FAIL $name"; $script:failures++ }
}

Write-Host '== syntax'
foreach ($file in Get-ChildItem -Path $root -Recurse -Filter *.ps1 | Where-Object { $_.FullName -notmatch 'node_modules|\.venv' }) {
    $tokens = $null; $errors = $null
    [void][System.Management.Automation.Language.Parser]::ParseFile($file.FullName, [ref]$tokens, [ref]$errors)
    Check $file.Name ($errors.Count -eq 0)
}

Write-Host '== VoiceTut readiness'
. (Join-Path $root 'voice-ready.ps1')
function Health($change) {
    $value = @{ ok = $true; model = 'arabic-dub-tts'; version = '4.2.2'; device = 'cpu'; vram = $null }
    foreach ($key in $change.Keys) { $value[$key] = $change[$key] }
    [pscustomobject]$value
}
$vram = [pscustomobject]@{ total_mb = 1; free_mb = 1; torch_reserved_mb = 0; torch_allocated_mb = 0 }
$cases = @(
    @('4.2.2 is ready', @{}, $true), @('newer is ready', @{ version = '4.10.0' }, $true),
    @('4.2.1 is refused', @{ version = '4.2.1' }, $false), @('missing version', @{ version = $null }, $false),
    @('unreadable version', @{ version = 'dev' }, $false), @('other model', @{ model = 'something' }, $false),
    @('ok false', @{ ok = $false }, $false), @('ok as text', @{ ok = 'false' }, $false),
    @('cuda with all VRAM fields', @{ device = 'cuda'; vram = $vram }, $true),
    @('cuda with missing VRAM field', @{ device = 'cuda'; vram = [pscustomobject]@{ total_mb = 1 } }, $false),
    @('cuda without a VRAM reading only warns', @{ device = 'cuda' }, $true))
foreach ($case in $cases) {
    $state = Test-VoiceHealth (Health $case[1])
    Check $case[0] ($state.Ready -eq $case[2] -and ($case[2] -or $state.Problem))
}
Check 'no reply is refused' (-not (Test-VoiceHealth $null).Ready)
$inExtension = [regex]::Match((Get-Content -Raw (Join-Path $root 'background.js')), "SERVER_MIN = '([\d.]+)'").Groups[1].Value
Check 'extension requires the same version' ($inExtension -eq "$VoiceRequiredVersion")

$temp = Join-Path ([IO.Path]::GetTempPath()) ('arabic-dub-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp | Out-Null
Copy-Item -Path (Join-Path $root '*.ps1') -Destination $temp

Write-Host '== run.ps1'
foreach ($case in @(@('4.2.1', 1), @('4.2.3', 0))) {
    $fake = Start-Process -FilePath $python -ArgumentList "`"$(Join-Path $PSScriptRoot 'fake_services.py')`"", $case[0] -PassThru
    try {
        foreach ($port in 11434, 8080, 8890) {
            $until = (Get-Date).AddSeconds(15)
            while (-not (Test-PortBusy $port) -and (Get-Date) -lt $until) { Start-Sleep -Milliseconds 200 }
        }
        $output = (& $shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $temp 'run.ps1') *>&1 | Out-String)
        Check "VoiceTut $($case[0]) on 8890 -> exit $($case[1])" ($LASTEXITCODE -eq $case[1])
        if ($case[1]) { Check 'message names the running version' ($output -match '4\.2\.1' -and $output -match '4\.2\.2') }
        Check 'the running service was left alone' (-not $fake.HasExited)
        Check 'no second voice server was started' (-not (Test-Path (Join-Path $temp 'logs/voice.log')))
    } finally { Stop-Process -Id $fake.Id -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1 }
}

Write-Host '== stop.ps1'
& {
    $global:killed = @()
    function Get-CimInstance {
        foreach ($row in @(
            @(1, 'llama-server.exe', 'llama-server -m x --port 8080'), @(2, 'llama-server.exe', 'llama-server --port 9999'),
            @(3, 'python.exe', 'python D:\arabic-dub\voice-server\server.py'), @(4, 'python.exe', 'python -u lan\server.py'),
            @(5, 'python.exe', 'python D:\other\server.py'), @(6, 'node.exe', 'node voice-server\server.py'))) {
            [pscustomobject]@{ ProcessId = $row[0]; Name = $row[1]; CommandLine = $row[2] }
        }
    }
    function Stop-Process { param($Id, [switch]$Force, $ErrorAction) $global:killed += $Id }
    function ollama { }
    & (Join-Path $root 'stop.ps1') | Out-Null
}
Check 'stops only this project' (($global:killed -join ',') -eq '1,3,4')

Write-Host '== setup.ps1'
$wrapper = Join-Path $temp 'setup-smoke.ps1'
Set-Content -LiteralPath $wrapper -Encoding UTF8 -Value @'
function py { $global:LASTEXITCODE = 0 }
function git { }
function ollama { }
function llama-server { }
function winget { Set-Content -LiteralPath (Join-Path $PSScriptRoot 'winget-called') -Value 1 }
function Read-Host { 'n' }
& (Join-Path $PSScriptRoot 'setup.ps1')
exit $LASTEXITCODE
'@
$output = (& $shell -NoProfile -ExecutionPolicy Bypass -File $wrapper *>&1 | Out-String)
Check 'stops at step 3 when .venv cannot be made' ($LASTEXITCODE -eq 1 -and $output -match '3/6' -and $output -match '\.venv')
Check 'installed and downloaded nothing' (-not (Test-Path (Join-Path $temp 'winget-called')))

Remove-Item -Recurse -Force -LiteralPath $temp -ErrorAction SilentlyContinue
Write-Host "`nfailures: $($script:failures)"
if ($script:failures) { exit 1 }
exit 0
