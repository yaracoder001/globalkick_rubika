# Global Kick - ربات روبیکا

## راه‌اندازی محلی
1. Node.js 20+ و MongoDB نصب باشد.
2. `cp .env.example .env` و مقادیر را پر کنید (`BOT_TOKEN`, `MONGO_URI`, `OWNER_PASS`, `ADMIN_PASS`).
3. `npm install` سپس `npm start`
4. روی لینوکس برای نمایش فارسی جدول فونت نصب کنید: `apt install fonts-vazirmatn fonts-dejavu`
5. ربات را در گروه اضافه و **ادمین** کنید، سپس با حساب مالک/ادمین (بعد از `/panel` در پیوی) داخل گروه دستور `/connect` را بزنید تا گروه متصل شود.

## استقرار روی Render.com
- نوع سرویس: **Web Service** (فایل `render.yaml` آماده است)
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check Path: `/health`
- متغیرهای محیطی: `BOT_TOKEN`, `MONGO_URI`, `OWNER_PASS`, `ADMIN_PASS`, `SLOTS_PER_DAY=6`, `MATCH_GAP_HOURS=2`, `TZ=Asia/Tehran`
