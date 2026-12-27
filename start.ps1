$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
$server = Join-Path $root 'voice-server\server.py'
$requiredVersion = [version]'4.2.2'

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

$port = Test-NetConnection -ComputerName '127.0.0.1' -Port 8890 -InformationLevel Quiet -WarningAction SilentlyContinue
if ($port) {
    $health = $null
    try { $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8890/health' -TimeoutSec 3 } catch { }
    if ($null -eq $health -or $health.model -ne 'arabic-dub-tts') {
        throw 'Port 8890 is occupied by something that is not answering as the VoiceTut server. Stop that process, then run this script again.'
    }
    $found = $null
    if (-not [version]::TryParse([string]$health.version, [ref]$found) -or $found -lt $requiredVersion) {
        $shown = if ($health.version) { $health.version } else { 'unknown, 4.2.1 or older' }
        throw "An OLD VoiceTut server (version: $shown) is still running on port 8890. Version $requiredVersion or newer is required. Close its PowerShell window (or press Ctrl+C in it), then run start.ps1 again."
    }
    if (-not $health.ok) {
        throw 'The VoiceTut server on port 8890 is not ready yet. Wait for it, or close it and run this script again.'
    }
    if ($health.device -eq 'cuda') {
        if ($null -eq $health.vram) {
            Write-Warning 'The server could not read GPU memory. The extension will stay at the balanced level (50%) or lower.'
        } else {
            $missing = @('total_mb', 'free_mb', 'torch_reserved_mb', 'torch_allocated_mb' | Where-Object { $null -eq $health.vram.$_ })
            if ($missing.Count -gt 0) {
                throw "The server on port 8890 does not report these VRAM fields: $($missing -join ', '). Close it, then run start.ps1 again."
            }
        }
    }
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
