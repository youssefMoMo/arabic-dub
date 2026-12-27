param(
    [ValidateRange(1024, 8192)][int]$Context = 4096,
    [ValidateRange(0, 99)][int]$GpuLayers = 99,
    [ValidateRange(1024, 65535)][int]$Port = 8080
)

$ErrorActionPreference = 'Stop'
$modelName = 'jais3:latest'
$hostAddress = '127.0.0.1'
$endpoint = "http://${hostAddress}:$Port/v1/models"

Write-Host 'Arabic Dub - Jais3 via llama.cpp' -ForegroundColor Cyan

$llama = Get-Command 'llama-server.exe' -ErrorAction SilentlyContinue
if (-not $llama) { $llama = Get-Command 'llama-server' -ErrorAction SilentlyContinue }
if (-not $llama) {
    throw 'llama-server.exe غير موجود. ثبّت llama.cpp أولًا: winget install ggml.llamacpp'
}
$llamaPath = $llama.Path
if (-not $llamaPath) { $llamaPath = $llama.Source }
if (-not $llamaPath) { $llamaPath = $llama.Definition }
if (-not $llamaPath) { throw 'تعذر تحديد المسار التنفيذي لـ llama-server.' }

try {
    $tags = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 5
} catch {
    throw 'Ollama مطلوب فقط للوصول إلى ملف Jais3 المحلي. شغّل Ollama ثم أعد المحاولة.'
}
$modelMatches = @($tags.models | Where-Object { $_.name -eq $modelName })
if ($modelMatches.Count -eq 0) {
    throw "الموديل $modelName غير موجود في Ollama. لن يتم تنزيل موديل أو استبداله تلقائيًا."
}

# Ollama يحتفظ بملف الأوزان محليًا. نأخذ مسار FROM الفعلي من Modelfile دون تعديل الموديل.
$modelfile = & ollama show --modelfile $modelName 2>&1
if ($LASTEXITCODE -ne 0) { throw 'تعذر قراءة Modelfile الخاص بـ Jais3 من Ollama.' }
$fromLine = $modelfile | Where-Object { [string]$_ -match '^FROM\s+' } | Select-Object -First 1
$fromText = [string]$fromLine
if ($fromText -notmatch '^FROM\s+(.+?)\s*$') {
    throw 'لم أجد مسار FROM في Modelfile الخاص بـ Jais3.'
}
$gguf = $Matches[1].Trim().Trim('"')
if (-not (Test-Path -LiteralPath $gguf -PathType Leaf)) {
    throw "ملف أوزان Jais3 غير موجود في المسار المحلي: $gguf"
}

# لو خادم صالح يعمل بالفعل، لا نشغّل نسخة ثانية على المنفذ نفسه.
try {
    $existing = Invoke-RestMethod -Uri $endpoint -TimeoutSec 3
    $existingModels = @($existing.data)
    if ($existingModels.Count -gt 0) {
        Write-Host "llama.cpp is already ready at http://${hostAddress}:$Port" -ForegroundColor Green
        $existingModels | ForEach-Object { Write-Host "  $($_.id)" }
        Write-Host 'Keep the existing llama-server window open.' -ForegroundColor Yellow
        return
    }
} catch { }

$tcp = [System.Net.Sockets.TcpClient]::new()
$portBusy = $false
try { $tcp.Connect($hostAddress, $Port); $portBusy = $true } catch { } finally { $tcp.Dispose() }
if ($portBusy) {
    throw "المنفذ $Port مستخدم، لكن /v1/models لا يعرض خادم llama.cpp صالحًا. أغلق العملية التي تستخدم المنفذ ثم أعد المحاولة."
}

# أوقف نسخة Ollama المحمّلة فقط لتحرير VRAM؛ الخدمة والأوزان المحلية تظل موجودة.
try { & ollama stop $modelName 2>$null | Out-Null } catch { }

Write-Host "Model weights: $gguf" -ForegroundColor Green
Write-Host "Starting llama.cpp on http://${hostAddress}:$Port (Jinja, low reasoning, context $Context)..." -ForegroundColor Cyan
Write-Host 'Keep this PowerShell window open. Press Ctrl+C to stop the translation server.' -ForegroundColor Yellow

& $llamaPath -m $gguf --jinja -ngl $GpuLayers -c $Context --host $hostAddress --port $Port
if ($LASTEXITCODE -ne 0) {
    throw "llama-server exited with code $LASTEXITCODE"
}
