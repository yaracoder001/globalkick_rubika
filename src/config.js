process.env.TZ = process.env.TZ || 'Asia/Tehran';
require('dotenv').config();

const c = {
  token: process.env.BOT_TOKEN,
  mongo: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/globalkick',
  ownerPass: process.env.OWNER_PASS,
  adminPass: process.env.ADMIN_PASS,
  tz: process.env.TZ,
  port: Number(process.env.PORT || 3000),
  richMode: process.env.RICH_MODE || 'metadata', // metadata | html | markdown | plain
  metaIndex: process.env.META_INDEX || 'cp',     // cp (کاراکتر) | utf16
  slots: Number(process.env.SLOTS_PER_DAY || process.env.SLOT_PER_DAY || 6),
  gapH: Number(process.env.MATCH_GAP_HOURS || 2),
  defaultStart: process.env.START_TIME || '14:00', // ۱۴:۰۰ تا ۰۰:۰۰ (۲، ۴، ۶، ۸، ۱۰، ۱۲)
  tableMode: process.env.TABLE_MODE || 'week',     // week | slot | match
  payInfo: process.env.PAY_INFO || '',
  support: process.env.SUPPORT_ID || '',
  startCoins: 2000,
};

for (const k of ['token', 'ownerPass', 'adminPass']) {
  if (!c[k]) {
    console.error(`❌ مقدار ${k} در فایل .env تنظیم نشده است`);
    process.exit(1);
  }
}

module.exports = c;
