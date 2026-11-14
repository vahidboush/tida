#Requires -RunAsAdministrator
<#
.SYNOPSIS
  حذف کامل kb-agent-client از PC (بازگشت پایلوت).
.DESCRIPTION
  تسک زمان‌بندی KB-Agent-Inventory را حذف می‌کند و پوشه نصب
  (exe + کانفیگ + لاگ) را پاک می‌کند.
#>
param(
    [string]$InstallDir = "C:\Program Files\KB-Agent",
    [switch]$Force
)

$ErrorActionPreference = "Stop"
$TaskName = "KB-Agent-Inventory"

if (-not $Force) {
    $ans = Read-Host "تسک $TaskName و پوشه $InstallDir پاک شوند؟ (y/n)"
    if ($ans -ne "y" -and $ans -ne "Y") { Write-Host "لغو شد."; exit 0 }
}

if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "تسک $TaskName حذف شد."
} else {
    Write-Host "تسکی به نام $TaskName نبود."
}

if (Test-Path $InstallDir) {
    Remove-Item $InstallDir -Recurse -Force
    Write-Host "پوشه $InstallDir حذف شد."
}
Write-Host "حذف کامل شد." -ForegroundColor Green
