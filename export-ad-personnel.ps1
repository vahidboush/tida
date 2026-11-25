# خروجی همه پرسنل از AD به فرمت JSON ایمپورت «سامانه جامع راهبری و پشتیبانی»
# اجرا: روی یک سیستم جوین به دامین، با ماژول ActiveDirectory (RSAT) — پاورشل را Run as Administrator باز کن
#   powershell -ExecutionPolicy Bypass -File .\export-ad-personnel.ps1
# خروجی: personnel-from-ad.json کنار همین فایل — بعد از «تنظیمات ← پشتیبان ← ورود JSON» واردش کن
# نکته‌ها:
#   - فقط حساب‌های فعال با نام کاربری دقیقاً ۱۰ رقمی (کد ملی) صادر می‌شوند؛ بقیه در پایان لیست می‌شوند.
#   - شناسه رکورد "U-AD-<کد ملی>" است؛ ایمپورت دوباره همان فایل، رکوردها را به‌روز می‌کند نه تکراری.
#   - نوع استخدام از AD معلوم نیست و «رسمی» گذاشته می‌شود (employmentTypeSet=false یعنی پیش‌فرض، نه انتخاب قطعی) — بعداً دستی درستش کن.
#   - واحد از Department می‌آید؛ اگر نام دپارتمان با فهرست واحدهای اپ یکی نباشد، رشته همان‌طور روی رکورد می‌ماند و بعداً از تنظیمات اصلاح می‌شود.

Import-Module ActiveDirectory -ErrorAction Stop

$users = Get-ADUser -Filter * -Properties GivenName, Surname, DisplayName, Department, Title, Office, OfficePhone, DistinguishedName, Enabled, SamAccountName

$out = @()
$skipped = @()

foreach ($u in $users) {
    $sam = $u.SamAccountName
    if ($sam -notmatch '^\d{10}$') { $skipped += "$sam — نام کاربری کد ملی ۱۰ رقمی نیست"; continue }
    if (-not $u.Enabled) { $skipped += "$sam — حساب غیرفعال است"; continue }

    $first = $u.GivenName
    $last = $u.Surname
    if (-not $first -or -not $last) {
        $parts = @($u.DisplayName -split '\s+', 2)
        if (-not $first) { $first = $parts[0] }
        if (-not $last -and $parts.Count -gt 1) { $last = $parts[1] }
    }
    if (-not $first -and -not $last) { $skipped += "$sam — نام ندارد"; continue }

    $ou = ""
    if ($u.DistinguishedName -match 'OU=([^,]+)') { $ou = $Matches[1] }

    $out += [ordered]@{
        id                = "U-AD-$sam"
        firstName         = $first
        lastName          = $last
        nationalId        = $sam
        unit              = $u.Department
        post              = ""
        ou                = $ou
        office            = $u.Office
        internalPhone     = $u.OfficePhone
        status            = "در حال کار"
        employmentType    = "رسمی"
        employmentTypeSet = $false
        orgTitle          = $u.Title
        note              = "واردشده از AD"
    }
}

$obj = [ordered]@{ users = $out }
$json = $obj | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText("$PSScriptRoot\personnel-from-ad.json", $json, (New-Object System.Text.UTF8Encoding($false)))

Write-Host "رکورد صادرشده: $($out.Count)"
Write-Host "ردشده: $($skipped.Count)"
$skipped | ForEach-Object { Write-Host "  - $_" }
Write-Host "واحدهای (Department) دیده‌شده:"
$out.unit | Where-Object { $_ } | Sort-Object -Unique | ForEach-Object { Write-Host "  - $_" }
Write-Host "فایل ساخته شد: $PSScriptRoot\personnel-from-ad.json"
