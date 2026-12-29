// Сервер-будильник ZOKI. Знает только: куда слать сигнал, случайный номер задачи и время.
// Названия задач сюда не приходят — их подставляет сам айпад.
import { DurableObject } from 'cloudflare:workers';

const MAX = 400, DAY = 864e5;
const PUSH_HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin');
    const allowed = origin === env.ORIGIN || (env.TEST_HOST && origin?.startsWith('http://localhost:'));
    const cors = { 'Access-Control-Allow-Origin': allowed ? origin : env.ORIGIN, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
    const reply = (status, body) => Response.json(body, { status, headers: cors });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const path = new URL(req.url).pathname;
    if (req.method !== 'POST' || !['/sync', '/test'].includes(path)) return reply(404, { error: 'not found' });
    if (!allowed) return reply(403, { error: 'origin' });
    const id = /^Bearer ([0-9a-f]{32})$/.exec(req.headers.get('Authorization') || '')?.[1];
    if (!id) return reply(401, { error: 'id' });
    const device = env.DEVICE.get(env.DEVICE.idFromName(id));
    if (path === '/test') return reply(200, { status: await device.test() });

    const text = await req.text();
    if (text.length > 100_000) return reply(413, { error: 'size' });
    let clean;
    try { clean = check(JSON.parse(text), env); } catch { clean = null; }
    if (!clean) return reply(400, { error: 'format' });
    await device.sync(clean);
    return reply(200, { count: clean.list.length });
  },
};

function check({ sub, list }, env) {
  const url = new URL(sub.endpoint);
  const known = (url.protocol === 'https:' && PUSH_HOSTS.test(url.hostname)) || (env.TEST_HOST && url.host === env.TEST_HOST);
  if (!known || url.href.length > 2000 || unb64(sub.p256dh).length !== 65 || unb64(sub.auth).length !== 16) return null;
  if (!Array.isArray(list) || list.length > MAX) return null;
  const far = Date.now() + 1500 * DAY;
  for (const r of list) if (!/^[\w-]{1,40}$/.test(r.id) || !(r.at > 0 && r.at < far) || !(r.until >= r.at && r.until < far)) return null;
  return { sub: { endpoint: url.href, p256dh: sub.p256dh, auth: sub.auth }, list: list.map(({ id, at, until }) => ({ id, at, until })) };
}

const mark = (r) => `${r.id}@${r.at}`;

export class Device extends DurableObject {
  async sync({ sub, list }) {
    const old = await this.ctx.storage.get('state');
    const sent = Object.fromEntries(Object.entries(old?.sent || {}).filter(([, t]) => t > Date.now() - DAY));
    await this.save({ sub, sent, seen: Date.now(), list: list.filter((r) => !sent[mark(r)]) });
  }

  async save(state) {
    await this.ctx.storage.put('state', state);
    // Нечего ждать — просыпаемся один раз через 90 дней, чтобы стереть заброшенное устройство.
    const next = state.list.reduce((m, r) => Math.min(m, r.retry || r.at), state.seen + 90 * DAY);
    await this.ctx.storage.setAlarm(Math.max(next, Date.now() + 50));
  }

  async alarm() {
    const state = await this.ctx.storage.get('state');
    if (!state) return;
    const due = state.list.filter((r) => (r.retry || r.at) <= Date.now() + 300);
    if (!due.length) {
      if (state.seen < Date.now() - 89 * DAY) return this.ctx.storage.deleteAll();
      return this.save(state);
    }
    const results = new Map();
    for (const r of due) results.set(mark(r), await this.push(state.sub, { id: r.id }, r.until));
    // Пока отправляли, список мог обновиться, поэтому читаем его заново.
    const now = await this.ctx.storage.get('state');
    const gone = [...results.values()].some((s) => s === 404 || s === 410);
    if (gone && now.sub.endpoint === state.sub.endpoint) return this.ctx.storage.deleteAll();
    now.list = now.list.filter((r) => {
      const s = results.get(mark(r));
      if (s === undefined) return true;
      const tries = (r.tries || 0) + 1;
      if ((s === 0 || s === 429 || s >= 500) && tries < 5 && Date.now() < r.until) {
        r.tries = tries; r.retry = Date.now() + 15000 * tries;
        return true;
      }
      now.sent[mark(r)] = Date.now();
      return false;
    });
    await this.save(now);
  }

  async test() {
    const state = await this.ctx.storage.get('state');
    if (!state) return 404;
    if (state.tested > Date.now() - 5000) return 429;
    await this.ctx.storage.put('state', { ...state, tested: Date.now() });
    return this.push(state.sub, { test: true }, Date.now() + 60000);
  }

  async push(sub, message, until) {
    try {
      const res = await fetch(sub.endpoint, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000), body: await encrypt(sub, JSON.stringify(message)),
        headers: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Urgency: 'high', TTL: String(Math.max(60, Math.round((until - Date.now()) / 1000))), Authorization: await vapid(sub.endpoint, this.env) },
      });
      if (!res.ok) console.log('push', res.status, (await res.text()).slice(0, 200));
      return res.status;
    } catch (e) { console.log('push failed', e.message); return 0; }
  }
}

/* ── шифрование по стандарту Web Push (RFC 8291 и 8292) ── */
const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...a) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of a) { out.set(x, at); at += x.length; } return out; };
const EC = { name: 'ECDH', namedCurve: 'P-256' };
async function hkdf(salt, ikm, info, size) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, size * 8));
}
async function encrypt(sub, text) {
  const theirs = unb64(sub.p256dh), salt = crypto.getRandomValues(new Uint8Array(16));
  const pair = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const pub = await crypto.subtle.importKey('raw', theirs, EC, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, pair.privateKey, 256));
  const ikm = await hkdf(unb64(sub.auth), secret, join(enc.encode('WebPush: info\0'), theirs, ours), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(enc.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, 65]), ours, data);
}
async function vapid(endpoint, env) {
  const part = (o) => b64(enc.encode(JSON.stringify(o)));
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: `${env.ORIGIN}/zoki/` })}`;
  const key = await crypto.subtle.importKey('jwk', JSON.parse(env.VAPID_PRIVATE), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(body));
  return `vapid t=${body}.${b64(sig)}, k=${env.VAPID_PUBLIC}`;
}
