#!/usr/bin/env bash
# ensure-test-env.sh — بازیابی یک‌جای محیط تست پایگاه دانش بعد از ری‌استارت VM
# Restore the kb-app test environment in one command after a VM restart.
#
# استفاده:
#   bash ensure-test-env.sh           # بررسی + تعمیر هر چیزی که پایین است
#   bash ensure-test-env.sh --check   # فقط گزارش وضعیت، بدون هیچ تغییری
#
# چه چیزی را برمی‌گرداند (فقط محیط تست — به کد اپ، تست‌ها، باتری و لاگ‌ها
# دست نمی‌زند):
#   1. بیت اجرایی run-v2.sh
#   2. Xvfb :99 (صفحه مجازی تست‌های الکترون، 1914x1020)
#   3. باینری‌های krb5/slapd — اول از .debهای ماندگار staging/debs/
#      (داخل workspace که از ری‌استارت جان سالم به در می‌برد)، بعد با apt
#   4. krb5.conf با default_realm = KB.TEST + بلاک realm (از راه ensure-kdc.sh)
#   5. دیمن slapd روی 1389/1636 با کانفیگ staging/ldap-1389/slapd.conf
#   6. دیمن krb5kdc روی پورت 88 + پرینسیپال‌ها و keytab (از راه ensure-kdc.sh)
#   7. لینک‌های kinit.mit/klist.mit/kdestroy.mit در /usr/bin
#
# قانون‌ها (از AGENTS.md):
#   - /tmp tmpfs است و با ری‌استارت پاک می‌شود؛ فایل موقت زیر ~/workspace.
#   - کش apt در /var است و با تعویض VM می‌رود؛ .debهای ماندگار در
#     staging/debs/ نگه داشته می‌شوند و اسکریپت اول از همان‌جا می‌خواند.
#   - بررسی با سوکت/پورت انجام می‌شود، نه با pgrep روی رشته (تله pgrep).
#   - نصب slapd با apt بدون pre-seed روی ددلاک debconf می‌افتد؛ اول pre-seed.
#   - خروجی fail-loud است: جمع‌بندی پایانی هر مورد OK/FAILED و کد خروج
#     غیرصفر اگر چیزی درست نشد.
#   - idempotent است: چیزی که بالاست دست نمی‌خورد؛ اجرای دوباره بی‌خطر است.
#     (با این حال، وسط اجرای باتری فقط وقتی اجراش کن که چیزی واقعاً پایین
#     باشد — اگر همه‌چیز بالاست، اسکریپت هیچ کاری نمی‌کند.)
set -u
U="$(cd "$(dirname "$0")" && pwd)" # v2.76-CI-FIX: derive from script location (was hardcoded $HOME/workspace/kb-app/v2, gone on a fresh clone)
DEBS="$U/staging/debs"
LDAPDIR="$U/staging/ldap-1389"
CHECK_ONLY=0
[ "${1:-}" = "--check" ] && CHECK_ONLY=1
FAIL=0

say()  { printf '%s\n' "$*"; }
ok()   { say "  OK: $*"; }
bad()  { say "  FAILED: $*" >&2; FAIL=1; }
fix()  { [ "$CHECK_ONLY" = 1 ] && { say "  (check-only: تعمیر نمی‌شود) $*"; FAIL=1; return 1; }; return 0; }

# ---------- 1. run-v2.sh executable ----------
say "== 1. run-v2.sh =="
if [ -x "$U/run-v2.sh" ]; then ok "run-v2.sh اجرایی است"; else
  bad "run-v2.sh بیت اجرایی ندارد"
  if fix "chmod +x run-v2.sh"; then chmod +x "$U/run-v2.sh" && ok "بیت اجرایی برگردانده شد" || bad "chmod ناموفق"; fi
fi

# ---------- 2. Xvfb :99 ----------
say "== 2. Xvfb :99 =="
if [ -S /tmp/.X11-unix/X99 ]; then ok "سوکت X99 هست"; else
  bad "سوکت X99 نیست"
  if fix "شروع Xvfb :99"; then
    (Xvfb :99 -screen 0 1914x1020x24 > "$U/driver/xvfb.log" 2>&1 9>&- &)
    for _ in $(seq 1 10); do [ -S /tmp/.X11-unix/X99 ] && break; sleep 1; done
    [ -S /tmp/.X11-unix/X99 ] && ok "Xvfb بالا آمد" || bad "Xvfb بالا نیامد"
  fi
fi

# ---------- 3. باینری‌ها: اول .deb ماندگار، بعد apt ----------
say "== 3. باینری‌های krb5/slapd =="
need_restore=0
for b in slapd slapindex krb5kdc kdb5_util kadmin.local kinit klist ldapsearch ldapadd ldapdelete ldapmodify; do
  command -v "$b" >/dev/null 2>&1 || { say "  نیست: $b"; need_restore=1; }
done
[ "$need_restore" = 0 ] && ok "همه باینری‌ها هستند"
if [ "$need_restore" = 1 ]; then
  if [ "$CHECK_ONLY" = 1 ]; then bad "باینری‌هایی نیستند (check-only: بازیابی نمی‌شود)"; else
    say "  بازیابی از .debهای ماندگار $DEBS ..."
    EXTRACT="$U/staging/debs-extract"
    rm -rf "$EXTRACT"; mkdir -p "$EXTRACT"
    for d in "$DEBS"/*.deb; do [ -f "$d" ] && dpkg-deb -x "$d" "$EXTRACT/$(basename "$d" .deb)" 2>/dev/null; done
    # krb5-user: kinit/klist/kdestroy (deb ships them as *.mit, not plain names)
    for b in kinit klist kdestroy; do
      f=$(find "$EXTRACT" \( -path "*/usr/bin/$b" -o -path "*/usr/bin/$b.mit" \) 2>/dev/null | head -1)
      if [ -n "$f" ]; then cp "$f" "/usr/bin/$b.mit" 2>/dev/null; cp "$f" "/usr/bin/$b" 2>/dev/null || true; fi
    done
    # ldap-utils: ldapsearch (was never copied from the extract)
    f=$(find "$EXTRACT" -path "*/usr/bin/ldapsearch" 2>/dev/null | head -1)
    [ -n "$f" ] && cp "$f" /usr/bin/ldapsearch 2>/dev/null
    # ldap-utils: ldapadd/ldapdelete/ldapmodify (v2.28-AD-LOOKUP: AD test seeding)
    for b in ldapadd ldapdelete ldapmodify; do
      f=$(find "$EXTRACT" -path "*/usr/bin/$b" 2>/dev/null | head -1)
      [ -n "$f" ] && cp "$f" /usr/bin/$b 2>/dev/null
    done
    # shared libs: krb5kdc/kdb5_util/slapd die without these (libkadm5srv_mit,
    # libkdb5, libgssrpc, libverto + libevent backend, libodbc, libkadm5clnt)
    find "$EXTRACT" -path "*/usr/lib/x86_64-linux-gnu/*.so*" | while read -r lib; do
      base=$(basename "$lib"); [ -e "/usr/lib/x86_64-linux-gnu/$base" ] || cp -a "$lib" "/usr/lib/x86_64-linux-gnu/$base" 2>/dev/null
    done
    # krb5 plugins: db2.so (kdb5_util create fails without it)
    find "$EXTRACT" -path "*/krb5/plugins/*" \( -type f -o -type l \) | while read -r plg; do
      rel="${plg#*/usr/lib/x86_64-linux-gnu/}"; dest="/usr/lib/x86_64-linux-gnu/$rel"
      mkdir -p "$(dirname "$dest")"; [ -e "$dest" ] || cp -a "$plg" "$dest" 2>/dev/null
    done
    ldconfig 2>/dev/null || true
    # slapd: باینری + ماژول‌ها + اسکیماها + libslapi
    f=$(find "$EXTRACT" -path "*/usr/sbin/slapd" 2>/dev/null | head -1)
    [ -n "$f" ] && cp "$f" /usr/sbin/slapd 2>/dev/null
    # v2.28-AD-BULK-IMPORT: slapindex rebuilds the sAMAccountName index
    # (the lookup + seed check need it) after a fresh DB or schema change.
    f=$(find "$EXTRACT" -path "*/usr/sbin/slapindex" 2>/dev/null | head -1)
    [ -n "$f" ] && cp "$f" /usr/sbin/slapindex 2>/dev/null
    mkdir -p /usr/lib/ldap /etc/ldap/schema
    # v2.27-infra-2: modules are mostly SYMLINKS (back_mdb.so -> ...so.2.0.200);
    # -type f skipped them and slapd failed to start after the next restart.
    find "$EXTRACT" -path "*/usr/lib/ldap/*" \( -type f -o -type l \) | while read -r mod; do
      cp -a "$mod" /usr/lib/ldap/ 2>/dev/null
    done
    find "$EXTRACT" -path "*/etc/ldap/schema/*" -type f | while read -r sch; do
      cp "$sch" /etc/ldap/schema/ 2>/dev/null
    done
    find "$EXTRACT" -name "libslapi.so*" 2>/dev/null | while read -r lib; do cp "$lib" /usr/lib/ 2>/dev/null; done
    ldconfig 2>/dev/null || true
    # krb5-kdc / krb5-admin-server: باینری‌ها
    for b in krb5kdc kdb5_util kadmin.local; do
      f=$(find "$EXTRACT" -name "$b" -type f 2>/dev/null | head -1)
      [ -n "$f" ] && cp "$f" "/usr/sbin/$b" 2>/dev/null
    done
    rm -rf "$EXTRACT"
    still_missing=0
    for b in slapd krb5kdc kdb5_util kadmin.local kinit klist ldapsearch ldapadd ldapdelete ldapmodify; do
      command -v "$b" >/dev/null 2>&1 || { say "  هنوز نیست: $b"; still_missing=1; }
    done
    if [ "$still_missing" = 1 ]; then
      say "  .deb ماندگار کافی نبود — نصب با apt (حدود ۱۰ دقیقه، اول pre-seed) ..."
      echo "slapd slapd/password1 password testadmin" | debconf-set-selections 2>/dev/null || true
      echo "slapd slapd/password2 password testadmin" | debconf-set-selections 2>/dev/null || true
      echo "slapd slapd/domain string shahrdari.local" | debconf-set-selections 2>/dev/null || true
      echo "slapd slapd/organization string shahrdari" | debconf-set-selections 2>/dev/null || true
      echo "krb5-config krb5-config/default_realm string KB.TEST" | debconf-set-selections 2>/dev/null || true
      echo "krb5-config krb5-config/kerberos_servers string 127.0.0.1" | debconf-set-selections 2>/dev/null || true
      echo "krb5-config krb5-config/admin_server string 127.0.0.1" | debconf-set-selections 2>/dev/null || true
      apt-get update -qq 2>&1 | tail -1
      DEBIAN_FRONTEND=noninteractive apt-get install -y -q krb5-kdc krb5-admin-server krb5-user slapd ldap-utils 2>&1 | tail -2
      # کش تازه را برای ری‌استارت بعد ماندگار کن
      mkdir -p "$DEBS"
      cp /var/cache/apt/archives/krb5-*.deb /var/cache/apt/archives/slapd_*.deb /var/cache/apt/archives/ldap-utils_*.deb /var/cache/apt/archives/libkadm5*.deb /var/cache/apt/archives/libkdb5-*.deb /var/cache/apt/archives/libgssrpc*.deb /var/cache/apt/archives/libverto*.deb /var/cache/apt/archives/libevent-*.deb /var/cache/apt/archives/libodbc*.deb "$DEBS/" 2>/dev/null || true
    fi
    for b in slapd krb5kdc kdb5_util kadmin.local kinit klist ldapsearch ldapadd ldapdelete ldapmodify; do
      command -v "$b" >/dev/null 2>&1 && ok "باینری هست: $b" || bad "باینری هنوز نیست: $b"
    done
  fi
fi

# ---------- 4+6. KDC: krb5.conf + DB + پرینسیپال‌ها + keytab + دیمن ----------
say "== 4. KDC (krb5.conf + دیمن) =="
if [ "$CHECK_ONLY" = 1 ]; then
  grep -q "default_realm = KB.TEST" /etc/krb5.conf 2>/dev/null && ok "default_realm = KB.TEST" || bad "default_realm KB.TEST نیست"
  grep -q "KB.TEST = {" /etc/krb5.conf 2>/dev/null && ok "بلاک realm هست" || bad "بلاک realm نیست"
  ss -tln 2>/dev/null | grep -q ":88 " && ok "KDC روی پورت 88 گوش می‌دهد" || bad "KDC روی پورت 88 نیست"
  # v2.28-KRB-STASH-CHECK: port 88 alone does not prove the KDC is usable —
  # a missing master-key stash or a stale/empty service keytab breaks v215
  # even while the daemon listens (restart 11, 16 Nov). NOTE: on this
  # Debian build the daemon reads /etc/krb5kdc/.k5.KB.TEST directly (there
  # is no kdc.conf and no `stash` file on a healthy system — proven by
  # kinit succeeding with only .k5.KB.TEST present); assert the real path,
  # accepting `stash` as an alternative.
  { [ -s /etc/krb5kdc/.k5.KB.TEST ] || [ -s /etc/krb5kdc/stash ]; } && ok "stash کلید master هست" || bad "stash کلید master (/etc/krb5kdc/.k5.KB.TEST) نیست"
  klist -k "$U/staging/krb5-test/kb.keytab" 2>/dev/null | grep -q "HTTP/127.0.0.1@KB.TEST" && ok "keytab سرویس معتبر است" || bad "keytab سرویس خراب/خالی است"
else
  # v2.27-infra: after a restart /etc/krb5.conf is gone and ensure-kdc.sh dies
  # on FileNotFoundError; kdb5_util create cannot stash the master key
  # without /etc/krb5kdc. Create both first (minimal, ensure-kdc.sh refines).
  mkdir -p /etc/krb5kdc
  if [ ! -f /etc/krb5.conf ]; then
    printf '[libdefaults]\n\tdefault_realm = KB.TEST\n\n[realms]\n\tKB.TEST = {\n\t\tkdc = 127.0.0.1\n\t\tadmin_server = 127.0.0.1\n\t}\n' > /etc/krb5.conf
  fi
  bash "$U/staging/krb5-test/ensure-kdc.sh" || bad "ensure-kdc.sh ناموفق"
  ss -tln 2>/dev/null | grep -q ":88 " && ok "KDC روی پورت 88 گوش می‌دهد" || bad "KDC روی پورت 88 نیست"
fi

# ---------- 5. slapd ----------
say "== 5. slapd (1389/1636) =="
slapd_up() {
  ss -tln 2>/dev/null | grep -q ":1389 " && ss -tln 2>/dev/null | grep -q ":1636 " \
    && ldapsearch -x -H ldap://127.0.0.1:1389 -D "cn=svc-kb,ou=ServiceAccounts,dc=shahrdari,dc=local" -w SvcPass123! -b "dc=shahrdari,dc=local" "(uid=m.mhmdian)" dn >/dev/null 2>&1
}
if slapd_up; then ok "slapd بالا و bind کار می‌کند"; else
  bad "slapd پایین است یا bind نمی‌شود"
  if fix "شروع slapd"; then
    # v2.76-CI-FIX: fresh clone has no ./data — mdb refuses a missing directory (slapd.conf line 21).
    mkdir -p "$LDAPDIR/data"
    (cd "$LDAPDIR" && /usr/sbin/slapd -f slapd.conf -h "ldap://127.0.0.1:1389 ldaps://127.0.0.1:1636" > slapd-start.log 2>&1 9>&- &)
    for _ in $(seq 1 15); do slapd_up && break; sleep 1; done
    slapd_up && ok "slapd بالا آمد و bind کار می‌کند" || bad "slapd بالا نیامد"
  fi
fi

# ---------- 7. لینک‌های .mit ----------
say "== 7. kinit.mit/klist.mit/kdestroy.mit =="
for b in kinit klist kdestroy; do
  if [ -x "/usr/bin/$b.mit" ]; then ok "$b.mit هست"; else
    bad "$b.mit نیست"
    if fix "کپی $b به $b.mit"; then
      command -v "$b" >/dev/null 2>&1 && cp "$(command -v "$b")" "/usr/bin/$b.mit" 2>/dev/null && ok "$b.mit ساخته شد" || bad "$b.mit ساخته نشد"
    fi
  fi
done

# ---------- جمع‌بندی ----------
say "== جمع‌بندی =="
if [ "$FAIL" = 0 ]; then say "همه‌چیز OK — محیط تست آماده است"; exit 0
else say "موارد FAILED هست — بالا را ببین" >&2; exit 1; fi
