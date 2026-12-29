# للمطوّر فقط: بيجهّز حزمة التحديث وبيوقّعها. المفتاح الخاص ما بيتحطش في المشروع أبدًا.
param([switch]$NewKey)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$keyDir = Join-Path $HOME '.arabic-dub'
$private = Join-Path $keyDir 'update-private.xml'
$public = Join-Path (Join-Path $root 'lan') 'update_key.json'

$rsa = New-Object System.Security.Cryptography.RSACryptoServiceProvider 3072
$rsa.PersistKeyInCsp = $false
if (Test-Path -LiteralPath $private) {
    $rsa.FromXmlString([IO.File]::ReadAllText($private))
} else {
    if ((Test-Path -LiteralPath $public) -and -not $NewKey) {
        throw "المفتاح الخاص مش موجود في $private. رجّعه من النسخة الاحتياطية. (-NewKey هيوقف التحديث التلقائي عند المستخدمين الحاليين)"
    }
    New-Item -ItemType Directory -Force -Path $keyDir | Out-Null
    [IO.File]::WriteAllText($private, $rsa.ToXmlString($true))
    Write-Host "اتعمل مفتاح خاص جديد: $private - خد منه نسخة على فلاشة وما تبعتوش لحد." -ForegroundColor Yellow
}
$p = $rsa.ExportParameters($false)
$n = -join ($p.Modulus | ForEach-Object { $_.ToString('x2') })
$e = -join ($p.Exponent | ForEach-Object { $_.ToString('x2') })
# المفتاح العام الموجود ما يتغيرش من غير قصد: مفتاح خاص غلط = المستخدمين مش هيقدروا يحدّثوا
if ((Test-Path -LiteralPath $public) -and -not $NewKey) {
    $old = Get-Content -LiteralPath $public -Raw | ConvertFrom-Json
    if ($old.n -ne $n -or $old.e -ne $e) { throw "المفتاح الخاص في $private مش مطابق لـ lan/update_key.json. مفيش حاجة اتغيرت." }
}
$version = (Get-Content -LiteralPath (Join-Path $root 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($version -notmatch '^\d{1,4}\.\d{1,4}\.\d{1,4}$') { throw "رقم الإصدار في manifest.json لازم يكون X.Y.Z: $version" }
[IO.File]::WriteAllText($public, "{`"n`":`"$n`",`"e`":`"$e`"}`n")

Push-Location $root
try {
    # مفيش إصدار بيتوقّع من غير ما الاختبارات تعدّي
    python -m unittest discover -s tests -p 'test_*.py'
    if ($LASTEXITCODE -ne 0) { throw 'اختبارات Python فشلت' }
    npm --prefix tests ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'npm ci فشل' }
    npm --prefix tests test
    if ($LASTEXITCODE -ne 0) { throw 'اختبارات JavaScript فشلت' }
    powershell -NoProfile -ExecutionPolicy Bypass -File tests\ps\checks.ps1
    if ($LASTEXITCODE -ne 0) { throw 'فحوص PowerShell فشلت' }
    git add -A
    if ($LASTEXITCODE -ne 0) { throw 'git add فشل' }
    # الاختبارات وأدوات المطوّر مش جزء من الحزمة: المحدّث عند المستخدمين بيرفض أي مسار غير معروف
    $files = @(git ls-files | Where-Object { $_ -notmatch '^(tests|\.github|tools)/' })
} finally { Pop-Location }

$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$zip = Join-Path $dist 'arabic-dub-update.zip'
foreach ($stale in $zip, "$zip.sig") { if (Test-Path -LiteralPath $stale) { Remove-Item -LiteralPath $stale } }
# نفس حدود lan/update.py
$unpacked = ($files | ForEach-Object { (Get-Item -LiteralPath (Join-Path $root $_) -Force).Length } | Measure-Object -Sum).Sum
if ($unpacked -gt 10MB) { throw "حجم الملفات بعد فك الضغط أكبر من 10 MiB ($unpacked بايت)" }
Add-Type -AssemblyName System.IO.Compression
$stream = [IO.File]::Open($zip, [IO.FileMode]::CreateNew)
$archive = New-Object System.IO.Compression.ZipArchive($stream, [System.IO.Compression.ZipArchiveMode]::Create)
foreach ($file in $files) {
    $entry = $archive.CreateEntry($file).Open()
    $bytes = [IO.File]::ReadAllBytes((Join-Path $root $file))
    $entry.Write($bytes, 0, $bytes.Length)
    $entry.Dispose()
}
$archive.Dispose()
$stream.Dispose()
if ((Get-Item -LiteralPath $zip).Length -gt 5MB) { Remove-Item -LiteralPath $zip; throw 'حزمة التحديث أكبر من 5 MiB' }
[IO.File]::WriteAllBytes("$zip.sig", $rsa.SignData([IO.File]::ReadAllBytes($zip), 'SHA256'))

Write-Host "جاهز: الإصدار $version ($($files.Count) ملف) في فولدر dist" -ForegroundColor Green
Write-Host "1) git commit -m `"$version`"   2) git push"
Write-Host "3) اعمل Release بـ Tag اسمه v$version وارفع الملفين من dist"
