# گزارش تست — کلاینت اینونتری سخت‌افزار v0.1.0-pilot

تاریخ: ۱۲ نوامبر ۲۰۲۶ — ساخته‌شده در `~/workspace/kb-app/agent-client/`
(پوشه جدا؛ به `v2/` دست نخورده است).

## خلاصه

| مورد | نتیجه |
|---|---|
| `go test ./...` | **۱۴ تست، ۱۴ پاس، ۰ فیل** (‎~۱۲ ثانیه — بیشترش sleepهای backoff در تست retry) |
| `go vet` (لینوکس) | پاس |
| `GOOS=windows go vet` | **پاس** (exit 0) |
| بیلد ویندوز `kb-agent-client.exe` | PE32+ برای MS Windows، ساخته شد |
| بیلد ویندوز `mock-server.exe` | PE32+ برای MS Windows، ساخته شد |
| E2E با mock server | **پاس** — ارسال واقعی، JSON ذخیره شد |

## md5 باینری‌های تحویلی

| فایل | md5 | اندازه |
|---|---|---|
| `dist/kb-agent-client.exe` | `4c49461899c5b73d359d90db60e3db2a` | ۷٬۲۸۹٬۳۴۴ بایت (~۷ مگ) |
| `dist/mock-server.exe` | `dce44028437a86c378d697c748e84a1a` | ۶٬۸۱۹٬۸۴۰ بایت |
| `dist/kb-agent-client-linux` | `d3b66319cfcde91e3859fde9ce6193e8` | فقط برای تست همین‌جا |
| `dist/mock-server-linux` | `b659eb597107d94d2ba621b229eb55b4` | فقط برای تست همین‌جا |

## تست‌های واحد (۱۴ مورد — `go test -v`)

| تست | چه چیزی را چک می‌کند |
|---|---|
| TestValidateHostname | قالب `pcNNNN`: درست/غلط، نرمال‌سازی `PC0123`→`pc0123`، trim |
| TestBareUsername | حذف پیشوند `DOMAIN\` از نام کاربری |
| TestLooksLikeNationalID | دقیقاً ۱۰ رقم = کد ملی؛ ۹/۱۱ رقم و حرف = غلط |
| TestLoadConfigValid | خواندن کانفیگ کامل |
| TestLoadConfigErrors | توکن خالی، URL بدون http، JSON خراب، فایل نبودن |
| TestLoadConfigDefaults | پیش‌فرض‌ها: jitter ۳۰۰، retries ۳، timeout ۳۰ |
| TestJitterBounds | هزار نمونه jitter در بازه [۰، ۳۰۰] |
| TestBackoff | دنباله ۲/۴/۸ ثانیه و سقف ۶۰ ثانیه |
| TestSendInventorySuccess | هدر Bearer + User-Agent + فیلدهای `hostname`/`loggedInUser`/`loggedUserIsNationalId` در JSON |
| TestSendInventoryRetryThenSuccess | دو خطای 502 بعد 200 → موفقیت در تلاش سوم |
| TestSendInventoryPermanentErrorNoRetry | 401 فقط یک بار تلاش می‌شود (retry ندارد) |
| TestSendInventoryAlwaysFailing | 500 مداوم → خطا بعد از ۳ تلاش |
| TestFakeCollector | کلکتور تقلبی همه بخش‌ها را پر می‌کند |
| TestPayloadJSONRoundTrip | marshal/unmarshal بدون از دست رفتن فیلد |

## تست سرتاسری (E2E) با mock server

1. `mock-server-linux --addr :18080 --out /tmp/e2e/received` بالا آمد.
2. `kb-agent-client-linux --dry-run` — JSON کامل چاپ شد (همه بخش‌ها).
3. `kb-agent-client-linux --no-jitter` — ارسال واقعی:
   - لاگ کلاینت: هشدار قالب hostname (نام این ماشین `htch-runtime` است و
     `pcNNNN` نیست — مسیر هشدار درست کار کرد) + هشدار قالب کد ملی
     (کاربر تقلبی `FAKEDOMAIN\testuser` ده رقم نیست) + «با موفقیت فرستاده شد».
   - لاگ mock: `دریافت شد: host=htch-runtime user="FAKEDOMAIN\testuser" userLooksLikeNID=false`.
   - فایل `htch-runtime_20261112-125829.json` ذخیره شد و با `json.tool`
     اعتبارسنجی شد (JSON معتبر، همه فیلدها سر جایشان).
4. خطای کانفیگ: فایل نبودن → پیام فارسی واضح + exit 1؛ توکن خالی → خطا + exit 1.

## باگ‌هایی که تست گرفت

1. **سرریز شیفت در `backoff`** — `1<<99` صفر می‌شد و سقف ۶۰ ثانیه کار
   نمی‌کرد؛ تست TestBackoff گرفت و اصلاح شد (clamp روی ۶).
2. **وابستگی WMI با `go mod tidy` زودهنگام حذف شد** — چون tidy قبل از
   ساخته‌شدن فایل‌های Go اجرا شده بود؛ با tidy دوباره درست شد و
   وابستگی‌ها در `vendor/` هم ذخیره شدند (سورس بدون اینترنت هم بیلد می‌شود).

## چه چیزی هنوز تست نشده (روی PC واقعی مانده)

- **WMI واقعی روی ویندوز** — کد ویندوزی کامپایل و vet شده، ولی هیچ
  کوئری WMI روی PC واقعی اجرا نشده است. اولین اجرای `--dry-run` روی
  یک PC پایلوت این را مشخص می‌کند.
- **Scheduled Task و install.ps1 واقعی** — اسکریپت خوانده و بازبینی
  شده ولی روی ویندوز اجرا نشده است.
- **GPO واقعی** — مراحل README-fa از روی مستندات GPO نوشته شده، نه
  از اجرای واقعی در دامین سازمان.
- **اندپوینت واقعی سرور** (`POST /api/agents/inventory`) — هنوز وجود
  ندارد (بعد از v2.5 ساخته می‌شود)؛ فعلاً فقط mock server تست شده است.
- **OU** — در v0.1 خالی است (عمدی، فاز ۲).
- **مقیاس هزار PC** — jitter و retry تست واحدی شده‌اند، ولی هجوم
  هم‌زمان واقعی تست نشده است.

## فایل‌های تحویل

```
agent-client/
├── main.go / inventory.go / config.go / sender.go
├── collector_windows.go   (WMI واقعی، فقط ویندوز)
├── collector_fake.go      (کلکتور تقلبی، فقط غیرویندوز — برای تست)
├── main_test.go           (۱۴ تست)
├── cmd/mock-server/main.go
├── install.ps1 / uninstall.ps1
├── agent-config.example.json
├── build.sh               (vet + test + بیلد ویندوز/لینوکس + md5)
├── README-fa.md           (راهنمای GPO پایلوت)
├── TEST-REPORT-fa.md      (همین فایل)
├── go.mod / go.sum / vendor/
└── dist/
    ├── kb-agent-client.exe   (تحویلی)
    ├── mock-server.exe       (تحویلی، برای تست)
    ├── kb-agent-client-linux (تست)
    └── mock-server-linux     (تست)
```
