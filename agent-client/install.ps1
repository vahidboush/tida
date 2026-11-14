#Requires -RunAsAdministrator
<#
.SYNOPSIS
  نصب پایلوت kb-agent-client روی یک PC ویندوزی.
.DESCRIPTION
  - exe را در پوشه نصب می‌گذارد (پیش‌فرض C:\Program Files\KB-Agent)
  - agent-config.json را می‌سازد (اگر از قبل نباشد)
  - یک Scheduled Task می‌سازد: روزانه ساعت 09:00 + موقع بوت، با SYSTEM
  - یک بار تست می‌زند و ته agent.log را نشان می‌دهد
  برای پایلوت ۵ تا ۱۰ سیستم: این اسکریپت + exe را در NETLOGON بگذارید و
  از GPO به‌عنوان Startup Script صدا بزنید (راهنما: README-fa.md).
.PARAMETER ServerUrl
  آدرس کامل اندپوینت، مثلاً http://192.168.1.10:3000/api/agents/inventory
  (برای تست با mock server: http://127.0.0.1:18080/api/agents/inventory)
.PARAMETER Token
  توکن Bearer ایجنت (از سرپرست بگیرید؛ همان توکن همه PCهای پایلوت).
.PARAMETER InstallDir
  پوشه نصب. پیش‌فرض: C:\Program Files\KB-Agent
.PARAMETER DailyTime
  ساعت اجرای روزانه. پیش‌فرض: 09:00
.EXAMPLE
  .\install.ps1 -ServerUrl "http://192.168.1.10:3000/api/agents/inventory" -Token "PILOT-TOKEN-XXX"
#>
param(
    [Parameter(Mandatory = $true)][string]$ServerUrl,
    [Parameter(Mandatory = $true)][string]$Token,
    [string]$InstallDir = "C:\Program Files\KB-Agent",
    [string]$DailyTime = "09:00"
)

$ErrorActionPreference = "Stop"
$TaskName = "KB-Agent-Inventory"
$ExeName  = "kb-agent-client.exe"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$SourceExe = Join-Path $ScriptDir $ExeName
if (-not (Test-Path $SourceExe)) {
    Write-Error "فایل $ExeName کنار همین اسکریپت پیدا نشد: $ScriptDir"
    exit 1
}

Write-Host "== نصب KB Agent Client v0.1.0-pilot ==" -ForegroundColor Cyan
Write-Host "پوشه نصب: $InstallDir"

# 1) پوشه + کپی exe
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Copy-Item $SourceExe (Join-Path $InstallDir $ExeName) -Force

# 2) کانفیگ (اگر نباشد؛ اگر هست دست نمی‌زنیم تا توکن عوض نشود)
$ConfigPath = Join-Path $InstallDir "agent-config.json"
if (-not (Test-Path $ConfigPath)) {
    $cfg = @{
        server_url         = $ServerUrl
        token              = $Token
        jitter_seconds_max = 300
        retries            = 3
        timeout_seconds    = 30
    } | ConvertTo-Json
    Set-Content -Path $ConfigPath -Value $cfg -Encoding UTF8
    Write-Host "کانفیگ ساخته شد: $ConfigPath"
} else {
    Write-Host "کانفیگ از قبل هست؛ دست نخورد: $ConfigPath" -ForegroundColor Yellow
}

# 3) Scheduled Task: روزانه + موقع بوت، با SYSTEM
$ExePath = Join-Path $InstallDir $ExeName
$Action  = New-ScheduledTaskAction -Execute $ExePath -Argument "--config `"$ConfigPath`""
$TriggerDaily = New-ScheduledTaskTrigger -Daily -At $DailyTime -RandomDelay (New-TimeSpan -Minutes 10)
$TriggerBoot  = New-ScheduledTaskTrigger -AtStartup
$Principal = New-ScheduledTaskPrincipal -UserId "NT AUTHORITY\SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$Settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 10)

if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
}
Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $TriggerDaily, $TriggerBoot -Principal $Principal -Settings $Settings -Description "KB Agent: daily hardware inventory report to payegeh-danesh server" | Out-Null
Write-Host "تسک زمان‌بندی ساخته شد: $TaskName (روزانه $DailyTime + موقع بوت، با SYSTEM)"

# 4) تست یک بار
Write-Host "اجرای آزمایشی…" -ForegroundColor Cyan
Start-ScheduledTask -TaskName $TaskName
Start-Sleep -Seconds 8
$LogPath = Join-Path $InstallDir "agent.log"
if (Test-Path $LogPath) {
    Write-Host "--- ته agent.log ---"
    Get-Content $LogPath -Tail 15
    Write-Host "--------------------"
} else {
    Write-Host "هشدار: هنوز agent.log ساخته نشده؛ چند ثانیه دیگر دوباره چک کنید: $LogPath" -ForegroundColor Yellow
}

Write-Host "نصب تمام شد." -ForegroundColor Green
Write-Host "بررسی: نام کامپیوتر باید قالب pcNNNN باشد (مثلاً pc0123) — با دستور hostname چک کنید."
Write-Host "حذف: .\uninstall.ps1"
