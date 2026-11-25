#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""fix12 — v2.37-CHAT-TITLE: رفع کرش رندر گفت‌وگوی تیکت‌ها روی تیکت بی‌عنوان.
علت ریشه‌ای (پروب crash3، ۲۳ نوامبر): سرور در پاسخ POST ابلاغ، تیکت‌ها را فقط
به‌صورت خلاصه برمی‌گرداند (ablagh.go:646: id/code/accessKey/action/assigneeId/
ccIds/status — بدون title و requesterId) و درج خوش‌بینانه fix9 همان شیء ناقص را
وارد آرایه tickets می‌کرد؛ اگر پول دلتای بعدی دیر برسد، renderTicketChat روی
آخرین تیکت گفت‌وگوی «__none__» با last.title === undefined می‌خورد و
lastText.length پرت می‌کرد — saveAblagh ریجکت می‌شد و درایور v228/v229 بعد از
67a می‌مرد (چک‌های ۶۸–۱۳۵ اجرا نمی‌شدند).
رفع دو لایه: (۱) گارد در renderTicketChat (last.title || '')؛ (۲) نرمال‌سازی
تیکت خلاصه موقع درج خوش‌بینانه (title/requesterId/messages/history/تاریخ).
idempotent: اجرای دوم SKIP می‌خورد.
"""
import pathlib, sys

TPL = pathlib.Path("work/template-v2.html")

def rep(path, old, new, tag):
    t = path.read_text(encoding="utf-8")
    n = t.count(old)
    if n == 0:
        print("SKIP " + tag + " (anchor missing)")
        return False
    if n > 1:
        print("FAIL " + tag + " (anchor x" + str(n) + ")")
        sys.exit(1)
    if new in t:
        print("SKIP " + tag + " (already applied)")
        return False
    path.write_text(t.replace(old, new, 1), encoding="utf-8")
    print("OK " + tag)
    return True

# --- ۱) گارد عنوان در renderTicketChat (قالب ~خط ۷۹۶۱) ---
rep(TPL,
    "    const lastText = lastMsg && lastMsg.text ? lastMsg.text : (last ? last.title : '');",
    "    const lastText = lastMsg && lastMsg.text ? lastMsg.text : (last ? (last.title || '') : ''); /*v2.37-CHAT-TITLE: تیکت بی‌عنوان (خلاصه پاسخ ابلاغ) نباید رندر گفت‌وگو را بکشد */",
    "chat-title-guard")

# --- ۲) نرمال‌سازی تیکت خلاصه در درج خوش‌بینانه fix9 ---
rep(TPL,
    "  if (r.data && Array.isArray(r.data.tickets) && typeof tickets !== 'undefined') { r.data.tickets.forEach(function (t) { if (!t || !t.id) return; var _ti = -1; tickets.forEach(function (o, i) { if (o && o.id === t.id) _ti = i; }); if (_ti >= 0) tickets[_ti] = t; else tickets.unshift(t); }); }",
    "  if (r.data && Array.isArray(r.data.tickets) && typeof tickets !== 'undefined') { r.data.tickets.forEach(function (t) { if (!t || !t.id) return; /*v2.37-CHAT-TITLE: خلاصه تیکت پاسخ ابلاغ title و requesterId ندارد — پیش از درج نرمال کن تا رندر گفت‌وگو نگیرد */ if (t.title === undefined) t.title = ''; if (t.requesterId === undefined) t.requesterId = (typeof ablaghCurrentPersonId !== 'undefined' && ablaghCurrentPersonId) ? ablaghCurrentPersonId : ''; if (!Array.isArray(t.messages)) t.messages = []; if (!Array.isArray(t.history)) t.history = []; if (!t.createdAt) t.createdAt = new Date().toISOString(); if (!t.updatedAt) t.updatedAt = t.createdAt; var _ti = -1; tickets.forEach(function (o, i) { if (o && o.id === t.id) _ti = i; }); if (_ti >= 0) tickets[_ti] = t; else tickets.unshift(t); }); }",
    "chat-title-normalize")

# --- ۳) مارکر HTML (مینیفایر کامنت JS را می‌برد) ---
rep(TPL,
    '<div id="ticketChatList" style="margin-top:8px"></div>',
    '<div id="ticketChatList" style="margin-top:8px"></div><!--v2.37-CHAT-TITLE-->',
    "chat-title-marker")

print("fix12 done")
