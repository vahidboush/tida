#!/usr/bin/env python3
# mock_ollama.py — deterministic Ollama stub for v2.5 AI tests (laptop only
# has the real Ollama; this VM has none). Stdlib only.
#
# Behaviour (all deterministic, documented so Go tests can assert on it):
#   GET  /            -> {"ok": true, "mock": "ollama"}
#   GET  /api/tags    -> one model: qwen3.5:4b
#   POST /api/show    -> model info (capabilities include "tools")
#   POST /api/chat    -> see below (stream:false only; the Go client always
#                          sends stream:false)
#   POST /api/generate-> same content logic as /api/chat, wrapped in
#                          {"response": ...}
#   Header X-Mock-Delay-ms: sleep that many ms before answering (timeout
#   Header X-Mock-Fail: "1" -> HTTP 500 (down-simulation).
#   POST /api/embeddings -> deterministic word-hash vector (v2.10 RAG).
#   RAG context (system mentions «زمینه بازیابی‌شده») -> plain text answer.
#
# /api/chat routing (last user message wins):
#   * tools present  -> Persian command matching; a match returns one
#     tool_call, no match returns a clarification question as content.
#   * format=="json" -> triage (system mentions دسته‌بندی) or draft
#     (system mentions پیش‌نویس) by keyword rules below; anything else
#     returns {"answer": "..."}.
#   * otherwise      -> short Persian text answer.
#
# Triage keywords (title+desc): پرینتر/چاپ/پرینت -> سخت افزار,
# شبکه/اینترنت/وای‌فای -> شبکه, نرم‌افزار/سامانه/ویندوز/ورود/امنیت -> نرم افزار,
# دسترسی -> سامان شهر, else سخت افزار. (v2.35-MOCK: نام‌ها عین سید v2.35)
# Priority: فوری/قطع/از کار افتاده -> urgent, زیاد/مهم -> high, else medium.
# Draft: a polite Persian reply quoting the ticket title.
# Command keywords: ثبت تیکت/تیکت تازه/تیکت جدید -> ticket.create;
# ارجاع -> ticket.assign; وضعیت + (حل‌شده|بسته|باز|در انتظار) ->
# ticket.set_status; جست‌وجوی تیکت -> ticket.search; دارایی/سریال/تجهیز ->
# asset.search; گزارش هفتگی -> ticket.weekly_report; وظیفه تازه ->
# task.create; وضعیت سرور -> server.status; یادداشت -> ticket.add_note;
# حل کن -> ticket.resolve.
# Ticket refs are matched as T-1405-0001 style codes (T-\d+-\d+) or plain ids.
"""Usage: python3 mock_ollama.py [--port 11434] [--host 127.0.0.1]"""
import argparse
import hashlib
import json
import math
import re
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MODEL = "qwen3.5:4b"  # the stub's advertised default only. The stub echoes
# whatever model the caller requests (chat/generate responses carry the
# requested model name), so tests can prove the server sends the
# *configured* model — no model name is hardcoded anywhere in the app:
# the server default is qwen3.5:4b, changeable in /api/ai/settings, and
# /api/ai/health reports the active model.
LAST_REQ = {"model": None, "path": None}

CATEGORIES = [
    ("سخت افزار", ["پرینتر", "چاپ", "پرینت", "لپ‌تاپ", "مانیتور", "کیبورد", "موس"]),  # v2.35-MOCK
    ("شبکه", ["شبکه", "اینترنت", "وای‌فای", "وای فای", "لن", "سوییچ"]),
    ("نرم افزار", ["نرم‌افزار", "نرم افزار", "سامانه", "ویندوز", "ورود", "لاگین", "برنامه", "امنیت", "هک", "ویروس", "بدافزار"]),  # v2.35-MOCK: امنیت هم اینجا (آنتی ویروس زیر نرم افزار است)
    ("سامان شهر", ["دسترسی", "یوزر", "رمز عبور"]),  # v2.35-MOCK: حساب کاربری زیر سامان شهر است
]

CODE_RE = re.compile(r"T-\d+-\d+")

def norm_query(q):
    """Collapse whitespace and drop a leading 'ی' left by keyword stripping."""
    q = " ".join((q or "").split()).strip(" :،-")
    if q.startswith("ی "):
        q = q[2:].strip()
    return q


def triage_category(text):
    for name, kws in CATEGORIES:
        for kw in kws:
            if kw in text:
                return name
    return "سخت افزار"  # v2.35-MOCK


def triage_priority(text):
    if any(k in text for k in ("فوری", "قطع", "از کار افتاده", "کار نمی‌کند", "کار نمیکنه")):
        return "urgent"
    if any(k in text for k in ("زیاد", "مهم", "عجله")):
        return "high"
    return "medium"


def triage_ticket_text(user):
    # v2.33: فقط عنوان و شرح تیکت سنجیده می‌شود — فهرست موضوع‌ها/واحدها که
    # سرور به پرامپت تریاژ اضافه می‌کند (مثل «قطعی شبکه / اینترنت») نباید
    # دسته یا اولویت را عوض کند؛ مدل واقعی هم فقط تیکت را می‌خواند.
    lines = []
    for ln in (user or "").split("\n"):
        if ln.startswith("عنوان:") or ln.startswith("شرح:"):
            lines.append(ln)
    return "\n".join(lines) if lines else (user or "")


def last_user(messages):
    for m in reversed(messages or []):
        if m.get("role") == "user":
            return m.get("content", "") or ""
    return ""


def system_text(messages):
    for m in messages or []:
        if m.get("role") == "system":
            return m.get("content", "") or ""
    return ""


def tool_call(name, args, model=None):
    return {
        "message": {
            "role": "assistant",
            "content": "",
            "tool_calls": [{"function": {"name": name, "arguments": args}}],
        },
        "done": True,
        "model": model or MODEL,
    }




def embed_vector(text):
    """Deterministic 64-dim word-hash histogram (L2-normalized).

    Keyword-sensitive (chunks sharing words score higher), so retrieval
    ranking is deterministic and meaningful in tests. sha1, not hash():
    Python's hash() is salted per process and would change every restart.
    """
    vec = [0.0] * 64
    for w in re.findall(r"\w+", text or ""):
        d = int.from_bytes(hashlib.sha1(w.encode("utf-8")).digest()[:4], "little") % 64
        vec[d] += 1.0
    n = math.sqrt(sum(v * v for v in vec))
    if n == 0:
        return vec
    return [v / n for v in vec]

def match_command(text):
    """Return (tool_name, args) or None. Deterministic keyword rules."""
    t = (text or "").strip()
    code_m = CODE_RE.search(t)
    code = code_m.group(0) if code_m else ""
    if "ابلاغ" in t:
        # v2.9: «ابلاغ <نام> به <واحد> با نقش <نقش>» -> ablagh.create.
        person = ""
        m = re.search(r"ابلاغ\s+(.+?)\s+به\s+", t)
        if m:
            person = m.group(1).strip(" :،-")
        unit = ""
        m = re.search(r"\sبه\s+(.+?)(?:\s+با\s+نقش\s+|$)", t)
        if m:
            unit = m.group(1).strip(" :،-")
        post = ""
        m = re.search(r"نقش\s+(.+)$", t)
        if m:
            post = m.group(1).strip(" :،-")
        if not person:
            return None
        return ("ablagh.create", {
            "person": person, "number": "۱۴۰۵-۹۹۹", "date": "۱۴۰۵/۰۸/۲۱",
            "newPost": post or "کارشناس فناوری اطلاعات",
            "unit": unit or "منطقه ۱",
            "accesses": "a01,a03,a04,a05,a10"})
    if "چارت" in t:
        q = t.replace("چارت", "").replace("سازمان", "").strip(" :،-")
        return ("org.chart", {"query": q})
    if "پوشش" in t:
        unit = ""
        m = re.search(r"پوشش\s+(.+)$", t)
        if m:
            unit = m.group(1).strip(" :،-")
        return ("org.coverage", {"unit": unit})
    if any(k in t for k in ("ثبت تیکت", "تیکت تازه", "تیکت جدید", "تیکت بساز")):
        title = t
        for k in ("ثبت تیکت", "تیکت تازه", "تیکت جدید", "تیکت بساز"):
            title = title.replace(k, "")
        title = title.strip(" :،-")
        if not title:
            return None
        # v2.35-MOCK: شناسه‌های دسته با ۹ دسته سامانه قدیمی (v2.35-CATS).
        cat = {"سخت افزار": "tc-hardware", "شبکه": "tc-network", "نرم افزار": "tc-software",
               "سامان شهر": "tc-saman"}[
            triage_category(t)]
        return ("ticket.create", {
            "title": title[:200], "desc": "",
            "categoryId": cat, "priority": triage_priority(t)})
    if "ارجاع" in t and code:
        m = re.search(r"به\s+(.+)$", t)
        assignee = m.group(1).strip(" .") if m else ""
        assignee = re.sub(r"\s*ارجاع.*$", "", assignee).strip(" .")
        if not assignee:
            return None
        return ("ticket.assign", {"ticketRef": code, "assignee": assignee})
    if "وضعیت" in t and code:
        st = None
        for word, val in (("حل‌شده", "resolved"), ("حل شده", "resolved"),
                          ("بسته", "closed"), ("باز", "open"),
                          ("در انتظار", "pending")):
            if word in t:
                st = val
                break
        if st:
            return ("ticket.set_status", {"ticketRef": code, "status": st})
        return None
    if any(k in t for k in ("جست‌وجو", "جستجو", "پیدا کن", "نشان بده", "نمایش بده")) and "تیکت" in t:
        q = t
        for k in ("جست‌وجو", "جستجو", "پیدا کن", "نشان بده", "نمایش بده", "تیکت"):
            q = q.replace(k, "")
        return ("ticket.search", {"query": norm_query(q) or t})
    if any(k in t for k in ("دارایی", "سریال", "تجهیز")):
        q = t
        for k in ("دارایی", "سریال", "تجهیز"):
            q = q.replace(k, "")
        return ("asset.search", {"query": norm_query(q) or t})
    if "گزارش هفتگی" in t or "گزارش هفته" in t:
        return ("ticket.weekly_report", {})
    if any(k in t for k in ("وظیفه تازه", "وظیفه بساز", "وظیفه ثبت", "وظیفه جدید")):
        title = t
        for k in ("وظیفه تازه", "وظیفه بساز", "وظیفه ثبت", "وظیفه جدید"):
            title = title.replace(k, "")
        title = title.strip(" :،-")
        if not title:
            return None
        return ("task.create", {"title": title[:200]})
    if "وضعیت سرور" in t or "سرورها" in t:
        return ("server.status", {})
    if "یادداشت" in t and code:
        m = re.search(r"یادداشت\s*(.*)$", t)
        note = m.group(1).strip(" :،-") if m else ""
        if not note:
            return None
        return ("ticket.add_note", {"ticketRef": code, "text": note})
    if ("حل کن" in t or "حلش کن" in t) and code:
        return ("ticket.resolve", {
            "ticketRef": code,
            "solution": "طبق بررسی، مشکل رفع شد."})
    return None


def chat_response(body):
    msgs = body.get("messages") or []
    user = last_user(msgs)
    syst = system_text(msgs)
    # Echo the requested model (proves the server sends the configured one).
    model = body.get("model") or MODEL
    if body.get("tools"):
        m = match_command(user)
        if m:
            return tool_call(m[0], m[1], model)
        if "زمینه بازیابی‌شده" in syst:
            # v2.10 RAG: a knowledge question with retrieved context —
            # answer from the context (the Go server attaches the sources).
            return {"message": {"role": "assistant",
                                "content": "بر اساس کتاب «راهبر سیستم» و تیکت‌های ثبت‌شده، پاسخ در منابع پیوست آمده است."},
                    "done": True, "model": model}
        return {"message": {"role": "assistant",
                            "content": "کدام تیکت را می‌گویی؟ کد تیکت (مثل T-1405-0001) را هم بگو."},
                "done": True, "model": model}
    if body.get("format") == "json":
        if "دسته‌بندی" in syst or "تریاژ" in syst:
            text = triage_ticket_text(user)
            hint = ""
            for nm in ("وحید اصفهانی", "سارا محمدی", "علی رضایی"):
                if nm.split()[0] in user:
                    hint = nm
                    break
            return {"message": {"role": "assistant", "content": json.dumps({
                "category": triage_category(text),
                "priority": triage_priority(text),
                "assigneeHint": hint,
                "summary": text[:80],
                "confidence": 0.9}, ensure_ascii=False)},
                "done": True, "model": model}
        if "پیش‌نویس" in syst:
            title = user.split("\n")[0][:80] if user else ""
            draft = ("سلام و وقت بخیر،\n"
                     "موضوع «" + title + "» بررسی شد. "
                     "همکاران ما در حال پیگیری هستند و نتیجه را به شما اعلام می‌کنیم.\n"
                     "با تشکر — تیم پشتیبانی")
            return {"message": {"role": "assistant", "content": json.dumps(
                {"draft": draft}, ensure_ascii=False)},
                "done": True, "model": model}
        return {"message": {"role": "assistant", "content": json.dumps(
            {"answer": "دریافت شد."}, ensure_ascii=False)},
            "done": True, "model": model}
    return {"message": {"role": "assistant",
                        "content": "پیام شما دریافت شد؛ برای اقدام دقیق‌تر، کد تیکت را بگویید."},
            "done": True, "model": model}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        sys.stderr.write("mock-ollama: %s %s\n" % (self.command, self.path))

    def _send(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _delay(self):
        d = self.headers.get("X-Mock-Delay-ms")
        if d:
            try:
                time.sleep(int(d) / 1000.0)
            except ValueError:
                pass

    def do_GET(self):
        self._delay()
        if self.headers.get("X-Mock-Fail") == "1":
            return self._send(500, {"error": "mock failure"})
        if self.path == "/__mock/last":
            return self._send(200, dict(LAST_REQ))
        if self.path == "/api/tags":
            return self._send(200, {"models": [{
                "name": MODEL, "model": MODEL, "size": 5200000000,
                "digest": "mock", "modified_at": "2026-11-12T00:00:00Z",
                "details": {"format": "gguf", "family": "qwen3",
                            "parameter_size": "8B",
                            "quantization_level": "Q4_K_M"}}]})
        return self._send(200, {"ok": True, "mock": "ollama"})

    def do_POST(self):
        self._delay()
        if self.headers.get("X-Mock-Fail") == "1":
            return self._send(500, {"error": "mock failure"})
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) if n else b"{}"
        try:
            body = json.loads(raw.decode("utf-8") or "{}")
        except ValueError:
            return self._send(400, {"error": "bad json"})
        LAST_REQ["model"] = body.get("model")
        LAST_REQ["path"] = self.path
        if self.path == "/api/show":
            return self._send(200, {
                "model": MODEL, "modelfile": "FROM qwen3.5:4b",
                "details": {"format": "gguf", "family": "qwen3",
                            "parameter_size": "8B",
                            "quantization_level": "Q4_K_M"},
                "capabilities": ["completion", "tools"]})
        if self.path == "/api/embeddings":
            # v2.10 RAG: deterministic word-hash vector.
            return self._send(200, {"embedding": embed_vector(
                body.get("prompt") or ""), "model": body.get("model") or MODEL})
        if self.path == "/api/chat":
            return self._send(200, chat_response(body))
        if self.path == "/api/generate":
            prompt = body.get("prompt", "")
            r = chat_response({"messages": [{"role": "user", "content": prompt}],
                               "format": body.get("format")})
            content = r["message"]["content"]
            return self._send(200, {"model": MODEL, "response": content,
                                    "done": True})
        return self._send(404, {"error": "not found"})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=11434)
    ap.add_argument("--host", default="127.0.0.1")
    a = ap.parse_args()
    srv = ThreadingHTTPServer((a.host, a.port), Handler)
    print(f"mock-ollama listening on {a.host}:{a.port} model={MODEL}",
          flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
