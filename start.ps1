$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
$server = Join-Path $root 'voice-server\server.py'
. (Join-Path $root 'voice-ready.ps1')

Write-Host 'Arabic course dubbing - local startup' -ForegroundColor Cyan

if (-not (Test-Path -LiteralPath $python)) {
    throw "Python environment not found: $python. Activate or create the project .venv first."
}
if (-not (Test-Path -LiteralPath $server)) {
    throw "Voice server file not found: $server"
}

try {
    $tags = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 5
} catch {
    throw 'Ollama is not responding at 127.0.0.1:11434. Start Ollama, then run this script again.'
}

$names = @($tags.models | ForEach-Object { $_.name })
if ($names -notcontains 'jais3:latest') {
    Write-Host 'Ollama models found:' -ForegroundColor Yellow
    $names | ForEach-Object { Write-Host "  $_" }
    throw 'Required model jais3:latest was not found in Ollama. The script will not download or substitute another model.'
}

Write-Host 'Ollama: jais3:latest local weights found.' -ForegroundColor Green
try {
    $llm = Invoke-RestMethod -Uri 'http://127.0.0.1:8080/v1/models' -TimeoutSec 3
    if (@($llm.data).Count -gt 0) { Write-Host 'Jais3 translation: llama.cpp is ready.' -ForegroundColor Green }
    else { Write-Warning 'llama.cpp is not serving a model. In another PowerShell window run .\start-llama.ps1.' }
} catch { Write-Warning 'llama.cpp is not running. In another PowerShell window run .\start-llama.ps1 before translating.' }

if (Test-PortBusy 8890) {
    $health = Get-VoiceHealth
    $state = Test-VoiceHealth $health
    if (-not $state.Ready) { throw "$($state.Problem) $VoiceStopHint" }
    if ($state.Warning) { Write-Warning $state.Warning }
    Write-Host "VoiceTut $($health.version) is already ready ($($health.device), $($health.voices) voices)." -ForegroundColor Green
    Write-Host 'Reload the extension in chrome://extensions and open your course.'
    return
}

# Keep the process offline: VoiceTut and its tokenizer must already be in the local HF cache.
$env:HF_HUB_OFFLINE = '1'
$env:TRANSFORMERS_OFFLINE = '1'
$env:USE_HUB_KERNELS = '0'
$env:TOKENIZERS_PARALLELISM = 'false'

# Use the exact snapshot already verified on this machine when it exists.
$knownSnapshot = Join-Path $env:USERPROFILE '.cache\huggingface\hub\models--mohammedaly22--VoiceTut-TTS\snapshots\b36bdf4416864d84f47ca77ce3decf34f6ab16cc'
if (Test-Path -LiteralPath (Join-Path $knownSnapshot 'model.safetensors')) {
    $env:VOICETUT_MODEL_PATH = $knownSnapshot
}

Write-Host 'Starting VoiceTut from local files only...' -ForegroundColor Cyan
Write-Host 'Keep this PowerShell window open. Press Ctrl+C to stop the voice server.' -ForegroundColor Yellow

Push-Location $root
try {
    & $python $server --port 8890 --steps 16
    if ($LASTEXITCODE -ne 0) {
        throw "VoiceTut server exited with code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}
