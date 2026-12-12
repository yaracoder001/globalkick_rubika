const dns = require('dns').promises;
const http = require('http');
const https = require('https');
const cfg = require('./config');

const BASE = `${cfg.rubikaBase}/${cfg.token}`;
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 20, family: 4 });
const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 20, family: 4 });

let cachedIps = [];
let ipIdx = 0;
let lastDnsAt = 0;

async function pickHostIp(hostname) {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) return null;
  if (!cachedIps.length || Date.now() - lastDnsAt > 5 * 60 * 1000) {
    try {
      const ips = await dns.resolve4(hostname);
      if (ips && ips.length) {
        cachedIps = ips;
        lastDnsAt = Date.now();
      }
    } catch {}
  }
  if (!cachedIps.length) return null;
  return cachedIps[ipIdx % cachedIps.length];
}

function requestBuffer(urlStr, { method = 'GET', headers = {}, body = null, timeout = 20000, forceIp = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const isHttps = u.protocol === 'https:';
    const mod = isHttps ? https : http;
    const opts = {
      hostname: forceIp || u.hostname,
      port: u.port || (isHttps ? 443 : 80),
      path: u.pathname + u.search,
      method,
      headers: forceIp ? { ...headers, Host: u.host } : headers,
      servername: isHttps ? u.hostname : undefined,
      agent: isHttps ? httpsAgent : httpAgent,
      timeout,
    };
    const req = mod.request(opts, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode || 0, data: Buffer.concat(chunks) }));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error(`Connect/Request timeout after ${timeout}ms`), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function call(method, data = {}) {
  const urlStr = `${BASE}/${method}`;
  const u = new URL(urlStr);
  const payload = Buffer.from(JSON.stringify(data), 'utf8');
  const headers = { 'Content-Type': 'application/json', 'Content-Length': payload.length };

  for (let attempt = 0; attempt < 2; attempt++) {
    const forceIp = await pickHostIp(u.hostname);
    try {
      const res = await requestBuffer(urlStr, { method: 'POST', headers, body: payload, timeout: 15000, forceIp });
      let j = {};
      try { j = JSON.parse(res.data.toString('utf8')); } catch {}
      if (j.status && j.status !== 'OK') console.error(`[rubika] ${method}:`, JSON.stringify(j));
      return j;
    } catch (e) {
      ipIdx++; // چرخش به آی‌پی بعدی روبیکا در صورت خطای شبکه یا تایم‌اوت
      if (attempt === 1) {
        console.error(`[rubika] ${method} network error (${forceIp || u.hostname}):`, e.code || e.cause?.code || e.message);
        return { status: 'ERROR', error: e.message };
      }
    }
  }
}

const kb = (rows) => ({
  rows: rows.map((r) => ({ buttons: r.map((t) => ({ id: t, type: 'Simple', button_text: t })) })),
  resize_keyboard: true, on_time_keyboard: false,
});

// ---------- متن غنی: مونو (قابل کپی)، نقل‌قول، برجسته ----------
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
  try {
    const r = await call('requestSendFile', { type: 'Image' });
    const url = r?.data?.upload_url;
    if (!url) return;
    const jpg = buffer[0] === 0xff && buffer[1] === 0xd8;
    const boundary = '----GlobalKickBoundary' + Date.now().toString(16);
    const filename = jpg ? 'image.jpg' : 'image.png';
    const mime = jpg ? 'image/jpeg' : 'image/png';
    const head = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`,
      'utf8',
    );
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    const body = Buffer.concat([head, buffer, tail]);
    const res = await requestBuffer(url, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': body.length,
      },
      body,
      timeout: 30000,
    });
    let up = {};
    try { up = JSON.parse(res.data.toString('utf8')); } catch {}
    const file_id = up?.data?.file_id;
    if (!file_id) return console.error('[rubika] upload failed', JSON.stringify(up));
    return call('sendFile', { chat_id, file_id, text: caption });
  } catch (e) {
    console.error('[rubika] sendImage error:', e.code || e.message);
  }
}

async function sendFileId(chat_id, file_id, text = '') {
  const r = await call('sendFile', { chat_id, file_id, text });
  return r?.status === 'OK';
}

async function download(file_id) {
  try {
    const r = await call('getFile', { file_id });
    const url = r?.data?.download_url;
    if (!url) return null;
    const res = await requestBuffer(url, { method: 'GET', timeout: 30000 });
    return res.data;
  } catch (e) {
    console.error('[rubika] download error:', e.code || e.message);
    return null;
  }
}

async function isBotAdminInGroup(chat_id) {
  const chatRes = await call('getChat', { chat_id }).catch(() => null);
  if (chatRes && chatRes.status === 'OK') return true;
  const r = await call('getChatAdministrators', { chat_id }).catch(() => null);
  if (r && r.status === 'OK') return true;
  return false;
}

const userDisplayCache = new Map();
const USER_CACHE_TTL = 10 * 60 * 1000;

async function getUserDisplayName(chat_id, m, fallbackUid = null) {
  const cached = userDisplayCache.get(chat_id);
  if (cached && Date.now() - cached.at < USER_CACHE_TTL) return cached.name;
  const inlineName = m?.sender_name || m?.author_title || m?.metadata?.sender_name;
  const r = await call('getChat', { chat_id }).catch(() => null);
  const c = r?.data?.chat;
  const full = [c?.first_name, c?.last_name].filter(Boolean).join(' ').trim() || inlineName;
  const uname = c?.username || m?.sender_username || m?.username;
  const resName = full || (uname ? '@' + String(uname).replace(/^@/, '') : fallbackUid || chat_id);
  if (full || uname) {
    if (userDisplayCache.size > 2000) userDisplayCache.clear();
    userDisplayCache.set(chat_id, { at: Date.now(), name: resName });
  }
  return resName;
}

module.exports = { mono, quote, bold, pre, render, call, send, sendImage, sendFileId, download, isBotAdminInGroup, getUserDisplayName };
