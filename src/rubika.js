const cfg = require('./config');
const BASE = `${cfg.rubikaBase}/${cfg.token}`;

async function call(method, data = {}) {
  try {
    const r = await fetch(`${BASE}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(25000),
    });
    const j = await r.json().catch(() => ({}));
    if (j.status && j.status !== 'OK') console.error(`[rubika] ${method}:`, JSON.stringify(j));
    return j;
  } catch (e) {
    console.error(`[rubika] ${method} network error:`, e.cause?.code || e.message);
    return { status: 'ERROR', error: e.message };
  }
}
const kb = (rows) => ({
  rows: rows.map((r) => ({ buttons: r.map((t) => ({ id: t, type: 'Simple', button_text: t })) })),
  resize_keyboard: true, on_time_keyboard: false,
});
// ---------- متن غنی: مونو (قابل کپی)، نقل‌قول، برجسته ----------
// استفاده: api.send(chat, ['رمز: ', api.mono(code), '\n', api.quote('متن جدا')])
const seg = (t) => (s) => ({ t, s: String(s) });
const mono = seg('Mono'), quote = seg('Quote'), bold = seg('Bold'), pre = seg('Pre');
const esc = (x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function render(content) {
  const flat = (Array.isArray(content) ? content.flat(Infinity) : [content]).map((x) =>
    typeof x === 'object' && x && 's' in x ? { t: x.t || null, s: String(x.s ?? '') } : { t: null, s: String(x ?? '') },
  );
  const mode = cfg.richMode;
  const len = (x) => (cfg.metaIndex === 'utf16' ? x.length : [...x].length);
  if (mode === 'plain' || !flat.some((x) => x.t)) return { text: flat.map((x) => x.s).join('').slice(0, 4000) };
  if (mode === 'html') {
    const tag = { Mono: 'code', Quote: 'blockquote', Bold: 'b', Pre: 'pre' };
    return { text: flat.map((x) => (x.t ? `<${tag[x.t]}>${esc(x.s)}</${tag[x.t]}>` : esc(x.s))).join(''), parse_mode: 'HTML' };
  }
  if (mode === 'markdown') {
    const md = { Mono: (v) => '`' + v + '`', Bold: (v) => '**' + v + '**', Pre: (v) => '```' + v + '```', Quote: (v) => v.split('\n').map((l) => '> ' + l).join('\n') };
    return { text: flat.map((x) => (x.t ? md[x.t](x.s) : x.s)).join(''), parse_mode: 'Markdown' };
  }
  let text = '';
  let lastEnd = 0;
  const parts = [];
  for (const x of flat) {
    if (!x.s) continue;
    const start = len(text);
    const segLen = len(x.s);
    if (x.t && segLen > 0 && start >= lastEnd) {
      parts.push({ type: x.t, from_index: start, length: segLen });
      lastEnd = start + segLen;
    }
    text += x.s;
  }
  return parts.length ? { text, metadata: { meta_data_parts: parts } } : { text };
}

async function send(chat_id, content, rows) {
  const body = { chat_id, ...render(content) };
  if (rows) { body.chat_keypad = kb(rows); body.chat_keypad_type = 'New'; }
  return call('sendMessage', body).catch((e) => console.error('send error', e.message));
}
async function sendImage(chat_id, buffer, caption = '') {
  const r = await call('requestSendFile', { type: 'Image' });
  const url = r?.data?.upload_url; if (!url) return;
  const jpg = buffer[0] === 0xff && buffer[1] === 0xd8; // فرمت اصلی عکس حفظ می‌شود
  const fd = new FormData();
  fd.append('file', new Blob([buffer], { type: jpg ? 'image/jpeg' : 'image/png' }), jpg ? 'image.jpg' : 'image.png');
  const up = await (await fetch(url, { method: 'POST', body: fd })).json().catch(() => ({}));
  const file_id = up?.data?.file_id;
  if (!file_id) return console.error('[rubika] upload failed', JSON.stringify(up));
  return call('sendFile', { chat_id, file_id, text: caption });
}
// ارسال فایل با file_id موجود (همان عکس اصلی، بدون ادیت و بدون آپلود مجدد)
async function sendFileId(chat_id, file_id, text = '') {
  const r = await call('sendFile', { chat_id, file_id, text });
  return r?.status === 'OK';
}
async function download(file_id) {
  const r = await call('getFile', { file_id });
  const url = r?.data?.download_url; if (!url) return null;
  return Buffer.from(await (await fetch(url)).arrayBuffer());
}
let cachedBotId = null;
async function getBotId() {
  if (cachedBotId) return cachedBotId;
  const me = await call('getMe');
  cachedBotId = me?.data?.bot?.bot_id || me?.data?.bot?.chat_id || null;
  return cachedBotId;
}

async function isBotAdminInGroup(chat_id) {
  // در روبیکا متد getChat دسترسی ربات به گروه/کانال را بررسی می‌کند
  const chatRes = await call('getChat', { chat_id }).catch(() => null);
  if (chatRes && chatRes.status === 'OK') return true;
  // بررسی تکمیلی در صورت پشتیبانی نسخه API
  const r = await call('getChatAdministrators', { chat_id }).catch(() => null);
  if (r && r.status === 'OK') return true;
  return false;
}

async function getUserDisplayName(chat_id, m, fallbackUid = null) {
  const inlineName = m?.sender_name || m?.author_title || m?.metadata?.sender_name;
  const r = await call('getChat', { chat_id }).catch(() => null);
  const c = r?.data?.chat;
  const full = [c?.first_name, c?.last_name].filter(Boolean).join(' ').trim() || inlineName;
  if (full) return full;
  const uname = c?.username || m?.sender_username || m?.username;
  if (uname) return '@' + String(uname).replace(/^@/, '');
  return fallbackUid || chat_id;
}

module.exports = { mono, quote, bold, pre, render, call, send, sendImage, sendFileId, download, isBotAdminInGroup, getUserDisplayName };
