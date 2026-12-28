# معالج التجهيز: بيفحص الأول، وأي حاجة موجودة بيسيبها زي ما هي. مفيش تنزيل من غير موافقتك.
$ErrorActionPreference = 'Continue'
$root = $PSScriptRoot
Set-Location -LiteralPath $root
$python = Join-Path $root '.venv\Scripts\python.exe'
$hf = Join-Path $root '.venv\Scripts\hf.exe'
$voiceRepo = 'mohammedaly22/VoiceTut-TTS'
$voiceRevision = 'b36bdf4416864d84f47ca77ce3decf34f6ab16cc'
$jaisRepo = 'IFM/Jais-3-3.7B-GGUF'

function Ok($text) { Write-Host "  [OK] $text" -ForegroundColor Green }
function Note($text) { Write-Host "  [!]  $text" -ForegroundColor Yellow }
function Stop-Setup($text) { Write-Host "  [X]  $text" -ForegroundColor Red; exit 1 }
function Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }
function Ask($question) { (Read-Host "$question (y/n)") -match '^(y|yes|نعم)$' }
function Has($command) { [bool](Get-Command $command -ErrorAction SilentlyContinue) }
function Update-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Need($command, $id, $label) {
    if (Has $command) { return Ok "$label موجود" }
    if (-not (Has 'winget')) { Stop-Setup "$label مش موجود، وwinget مش متاح. ثبّته يدويًا وشغّل المعالج تاني." }
    if (-not (Ask "$label مش موجود. أثبّته دلوقتي بـ winget؟")) { Stop-Setup "$label مطلوب." }
    winget install -e --id $id
    Update-Path
    if (-not (Has $command)) { Stop-Setup "$label اتثبت بس لسه مش ظاهر. اقفل النافذة وشغّل setup.bat تاني." }
    Ok "$label اتثبت"
}
function Get-RemoteSize($repo, $revision, $pattern) {
    try {
        $files = Invoke-RestMethod -Uri "https://huggingface.co/api/models/$repo/tree/${revision}?recursive=true" -TimeoutSec 20
        $bytes = ($files | Where-Object { $_.type -eq 'file' -and $_.path -like $pattern } | Measure-Object -Property size -Sum).Sum
        if ($bytes) { return ('{0:N1} GB' -f ($bytes / 1GB)) }
    } catch { }
    return 'حجم غير معروف (تعذر الاتصال)'
}

Step '1/6 البرامج'
Need 'py' 'Python.Python.3.12' 'Python 3.12'
& py -3.12 --version 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
    if (-not (Ask 'Python 3.12 بالتحديد مش موجود. أثبّته؟')) { Stop-Setup 'Python 3.12 مطلوب.' }
    winget install -e --id Python.Python.3.12; Update-Path
}
Need 'git' 'Git.Git' 'Git'
Need 'ollama' 'Ollama.Ollama' 'Ollama'
Need 'llama-server' 'ggml.llamacpp' 'llama.cpp'

Step '2/6 كارت الشاشة والمساحة'
if (Has 'nvidia-smi') {
    $gpu = & nvidia-smi --query-gpu=name,memory.total,memory.free,driver_version --format=csv,noheader
    if ($LASTEXITCODE -eq 0) {
        Ok "GPU: $gpu"
        $total = [int](((@($gpu)[0] -split ',')[1]) -replace '[^\d]', '')
        if ($total -lt 6000) { Note 'ذاكرة كارت الشاشة أقل من 6GB: اختار مستوى أداء «توفير» من الإضافة.' }
    } else { Note 'nvidia-smi موجود بس مش بيرد. حدّث تعريف كارت الشاشة.' }
} else { Note 'مفيش كارت NVIDIA ظاهر: الترجمة والصوت هيشتغلوا على المعالج وبشكل أبطأ بكتير.' }
$drive = (Get-Item -LiteralPath $root).PSDrive
Ok ('المساحة الفاضية على {0}: {1:N0} GB' -f $drive.Name, ($drive.Free / 1GB))

Step '3/6 بيئة Python والمكتبات'
if (-not (Test-Path -LiteralPath $python)) {
    & py -3.12 -m venv .venv
    if (-not (Test-Path -LiteralPath $python)) { Stop-Setup 'تعذر عمل .venv' }
    Ok 'اتعمل .venv'
} else { Ok '.venv موجود' }
& $python -c "import torch, torchaudio" 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
    if (-not (Ask 'PyTorch مش متثبت. تنزيله كبير (عدة GB) وهيظهر التقدم. أكمل؟')) { Stop-Setup 'PyTorch مطلوب للصوت.' }
    & $python -m pip install torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cu128
    if ($LASTEXITCODE -ne 0) { Stop-Setup 'فشل تثبيت PyTorch. اتأكد من الإنترنت والمساحة.' }
}
& $python -c "import voicetut_tts, transformers" 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
    if (-not (Ask 'مكتبات الصوت ناقصة. أثبّتها؟')) { Stop-Setup 'مكتبات الصوت مطلوبة.' }
    & $python -m pip install -r (Join-Path $root 'voice-server\requirements.txt')
    if ($LASTEXITCODE -ne 0) { Stop-Setup 'فشل تثبيت المكتبات. راجع الرسالة اللي فوق.' }
}
$wanted = @{ torch = '2.8.0'; torchaudio = '2.8.0'; transformers = '5.27.1'; 'voicetut-tts' = '0.1.1' }
foreach ($package in $wanted.Keys) {
    $version = (& $python -c "from importlib.metadata import version; print(version('$package'))" 2>$null)
    if ("$version".StartsWith($wanted[$package])) { Ok "$package $version" }
    else { Note "$package = $version، والمجرَّب $($wanted[$package]). مش هغيّره من نفسي." }
}
$cuda = & $python -c "import torch; print(torch.cuda.is_available())" 2>$null
if ("$cuda" -eq 'True') { Ok 'PyTorch شايف كارت الشاشة' } else { Note 'PyTorch مش شايف CUDA: الصوت هيبقى على المعالج.' }

Step '4/6 الموديلات'
$snapshot = Join-Path $env:USERPROFILE ".cache\huggingface\hub\models--mohammedaly22--VoiceTut-TTS\snapshots\$voiceRevision\model.safetensors"
if ((Test-Path -LiteralPath $snapshot) -or $env:VOICETUT_MODEL_PATH) { Ok 'موديل الصوت VoiceTut موجود' }
else {
    $size = Get-RemoteSize $voiceRepo $voiceRevision '*'
    if (-not (Ask "تنزيل موديل الصوت ($size)؟")) { Stop-Setup 'موديل الصوت مطلوب.' }
    & $hf download $voiceRepo --revision $voiceRevision
    if ($LASTEXITCODE -ne 0) { Stop-Setup 'التنزيل وقف. شغّل المعالج تاني وهيكمل من مكانه.' }
}
if (-not (Get-Process -Name 'ollama*' -ErrorAction SilentlyContinue)) {
    Start-Process -FilePath 'ollama' -ArgumentList 'serve' -WindowStyle Hidden
    Start-Sleep -Seconds 5
}
$names = @()
try { $names = @((Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 10).models | ForEach-Object { $_.name }) }
catch { Stop-Setup 'Ollama مش بيرد على 127.0.0.1:11434. افتحه وشغّل المعالج تاني.' }
if ($names -contains 'jais3:latest') { Ok 'موديل Jais3 موجود في Ollama' }
else {
    $gguf = Get-ChildItem -Path (Join-Path $root 'models') -Filter '*Q4_K_M*.gguf' -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $gguf) {
        $size = Get-RemoteSize $jaisRepo 'main' '*Q4_K_M*'
        if (-not (Ask "تنزيل موديل الترجمة Jais3 ($size)؟")) { Stop-Setup 'موديل الترجمة مطلوب.' }
        & $hf download $jaisRepo --include '*Q4_K_M*' --local-dir models
        if ($LASTEXITCODE -ne 0) { Stop-Setup 'التنزيل وقف. شغّل المعالج تاني وهيكمل من مكانه.' }
        $gguf = Get-ChildItem -Path (Join-Path $root 'models') -Filter '*Q4_K_M*.gguf' | Select-Object -First 1
    }
    Set-Content -LiteralPath (Join-Path $root 'Modelfile.jais3') -Value "FROM $($gguf.FullName)", 'TEMPLATE {{ .Prompt }}' -Encoding ascii
    & ollama create jais3 -f (Join-Path $root 'Modelfile.jais3')
    if ($LASTEXITCODE -ne 0) { Stop-Setup 'تعذر تسجيل Jais3 في Ollama.' }
}

Step '5/6 تشغيل الخدمات'
& (Join-Path $root 'run.ps1')
if ($LASTEXITCODE -ne 0) { Stop-Setup 'الخدمات ما اشتغلتش. التفاصيل في فولدر logs.' }

Step '6/6 اختبار ترجمة وصوت'
try {
    $body = @{ messages = @(@{ role = 'user'; content = 'ترجم للعامية المصرية: In this lesson we learn the basics.' })
        max_tokens = 512; temperature = 0.2; chat_template_kwargs = @{ reasoning_effort = 'low' } } | ConvertTo-Json -Depth 5
    $reply = Invoke-RestMethod -Uri 'http://127.0.0.1:8080/v1/chat/completions' -Method Post -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 180
    $text = "$($reply.choices[0].message.content)".Trim()
    if (-not $text) { throw 'رد فاضي من الموديل' }
    Ok "الترجمة: $text"
    $wav = Join-Path $env:TEMP 'arabic-dub-test.wav'
    $speech = @{ model = 'arabic-dub-tts'; input = $text } | ConvertTo-Json
    Invoke-WebRequest -Uri 'http://127.0.0.1:8890/v1/audio/speech' -Method Post -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($speech)) -OutFile $wav -UseBasicParsing -TimeoutSec 600
    (New-Object Media.SoundPlayer $wav).PlaySync()
    Remove-Item -LiteralPath $wav -ErrorAction SilentlyContinue
    Ok 'الصوت اشتغل'
} catch { Stop-Setup "الاختبار فشل: $($_.Exception.Message). شغّل diagnostics.bat." }

Write-Host "`nالجهاز جاهز. افتح chrome://extensions وفعّل Developer mode ثم Load unpacked واختار الفولدر ده." -ForegroundColor Green
Write-Host 'بعد كده: run.bat للتشغيل، وstop.bat للإيقاف.'
exit 0
