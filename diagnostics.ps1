# تقرير أعطال: إصدارات وحالة الخدمات بس. مفيهوش نصوص كورسات ولا سجلات ولا كلمات سر.
$ErrorActionPreference = 'Continue'
$root = $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
$lines = New-Object System.Collections.Generic.List[string]
function Add($name, $value) { $lines.Add(('{0}: {1}' -f $name, $value)) }
function Version-Of($command, $arguments) {
    if (-not (Get-Command $command -ErrorAction SilentlyContinue)) { return 'غير موجود' }
    (& $command $arguments 2>&1 | Select-Object -First 1) -as [string]
}
Add 'التاريخ' (Get-Date -Format s)
Add 'الإضافة' (Get-Content -LiteralPath (Join-Path $root 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
Add 'Windows' ([Environment]::OSVersion.Version)
Add 'Python' (Version-Of 'py' '--version')
Add 'Git' (Version-Of 'git' '--version')
Add 'Ollama' (Version-Of 'ollama' '--version')
Add 'llama.cpp' (Version-Of 'llama-server' '--version')
Add 'GPU' (Version-Of 'nvidia-smi' @('--query-gpu=name,memory.total,memory.free,driver_version', '--format=csv,noheader'))
if (Test-Path -LiteralPath $python) {
    foreach ($package in 'torch', 'torchaudio', 'transformers', 'voicetut-tts') {
        Add $package (& $python -c "from importlib.metadata import version; print(version('$package'))" 2>$null)
    }
} else { Add '.venv' 'غير موجود' }
$checks = @{ 'Ollama 11434' = 'http://127.0.0.1:11434/api/tags'; 'llama 8080' = 'http://127.0.0.1:8080/v1/models'
    'Voice 8890' = 'http://127.0.0.1:8890/health'; 'LAN 8900' = 'http://127.0.0.1:8900/lan/status' }
foreach ($name in $checks.Keys) {
    try {
        $reply = Invoke-RestMethod -Uri $checks[$name] -TimeoutSec 3 -Headers @{ 'X-Arabic-Dub' = '1' }
        $detail = 'متصل'
        if ($reply.vram) { $detail += " | free $($reply.vram.free_mb) / $($reply.vram.total_mb) MB" }
        if ($reply.app) { $detail += " | role=$($reply.role) | peers=$(@($reply.members).Count)" }
        Add $name $detail
    } catch { Add $name 'لا يرد' }
}
Add 'update_key.json' (Test-Path -LiteralPath (Join-Path $root 'lan\update_key.json'))
$report = Join-Path $root 'diagnostics-report.txt'
Set-Content -LiteralPath $report -Value $lines -Encoding UTF8
$lines | ForEach-Object { Write-Host $_ }
Write-Host "`nالتقرير: $report" -ForegroundColor Green
