# بيقفل خدمات دبلجة عربي بس: أي برنامج تاني على نفس المنافذ بيتساب.
$stopped = 0
$mine = Get-CimInstance Win32_Process | Where-Object {
    ($_.Name -eq 'llama-server.exe' -and $_.CommandLine -match '--port\s+8080') -or
    ($_.Name -match '^python' -and $_.CommandLine -match '(voice-server[\\/]server\.py|lan[\\/]server\.py)')
}
foreach ($process in $mine) {
    Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
    if ($?) { $stopped++; Write-Host "  اتقفل: $($process.Name) ($($process.ProcessId))" }
}
try { & ollama stop jais3:latest 2>$null | Out-Null } catch { }
Write-Host "تم. اتقفل $stopped." -ForegroundColor Green
