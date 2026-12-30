'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const ROOMS = ['Ogólny czat', 'Prompty', 'Relax'];
const RESERVED = ['nutek','bot nutek','owner','mod','admin','moderator'];
const BAD = [/\bkurw\w*/i,/\bchuj\w*/i,/\bpierdol\w*/i,/\bjeba\w*/i,/\bkurde\b/i];
const EROTIC = [/\bseks\b/i,/\berotyk\w*/i,/\bnago\b/i,/\bporno\b/i];
const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(pl|com|net|org|io|gg)\b)/i;

let db = { users: [], messages: [], pms: [] };
try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch {}
db.users ||= []; db.messages ||= []; db.pms ||= [];
const sessions = new Map(); // token -> {nick, guest, room, last}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(DATA_FILE, JSON.stringify(db)); } catch (e) { console.error('save', e.message); }
  }, 200);
}
function hashPass(pass, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(pass, salt, 64).toString('hex');
  return { salt, hash };
}
function checkPass(pass, u) {
  const { hash } = hashPass(pass, u.salt);
  return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(u.hash));
}
function cleanNick(n) { return String(n || '').trim().replace(/\s+/g, ' ').slice(0, 24); }
function validNick(n) { return /^[\p{L}\p{N} _.\-]{3,24}$/u.test(n); }
function filterText(text, guest) {
  let t = String(text || '').trim().slice(0, 500);
  if (!t) return { error: 'Pusta wiadomość' };
  if (EROTIC.some(r => r.test(t))) return { error: 'Zero erotyki — wiadomość zablokowana' };
  if (guest && LINK.test(t)) return { error: 'Goście nie mogą wysyłać linków' };
  let hit = false;
  for (const r of BAD) { if (r.test(t)) { hit = true; t = t.replace(new RegExp(r.source, 'gi'), '***'); } }
  return { text: t, filtered: hit };
}
function botReply(text) {
  const t = text.toLowerCase();
  if (/radio|hoid/.test(t)) return 'Radio HOID gra w pasku u góry 📻 Kliknij play, bez autoplay.';
  if (/prompt|suno/.test(t)) return 'Prompt? Daj gatunek, BPM i klimat. Marcin trzyma 140 BPM, rolling mid-bass i mocny drop. Pokój Prompty jest obok.';
  if (/vip|sklep|monet/.test(t)) return 'VIP: 7 dni 5 zł, 30 dni 10 zł, 90 dni 25 zł przez zrzutkę w menu Sklep/VIP. Pierwszych 10 = 14 dni gratis.';
  if (/cześć|hej|siema|witaj/.test(t)) return 'Siema! Jestem Bot Nutek. Pisz śmiało, tylko zero erotyki i bez spamu.';
  if (/regulamin|zasad/.test(t)) return 'Zasady: zero erotyki, bez spamu i obrażania. Goście bez linków. Banują tylko Owner i moderacja.';
  return 'Jestem tu. Zapytaj o prompty, Suno, Radio HOID albo zasady czatu.';
}
const COLORS=['#ff5555','#ffaa00','#ffee55','#55ff88','#55ccff','#bb88ff','#ff77cc','#ffffff'];
function rankOf(nick,guest,bot){
  const n=String(nick||'').toLowerCase();
  if(bot||n==='bot nutek')return{rank:'BOT',color:'#ff3333'};
  if(n==='mistborn')return{rank:'OWNER',color:'#ff2222'};
  if(n==='belcia')return{rank:'MOD',color:'#ff3333'};
  if(guest)return{rank:'GOŚĆ',color:'#aaaaaa'};
  const u=db.users.find(x=>x.nick.toLowerCase()===n);
  let h=0;for(const c of n)h=(h*31+c.charCodeAt(0))>>>0;
  return{rank:'USER',color:(u&&COLORS.includes(u.color))?u.color:COLORS[h%COLORS.length]};
}
function decorate(o){const r=rankOf(o.nick,o.guest,o.bot);return{...o,rank:r.rank,color:r.color}}
function onlineList() {
  const now = Date.now();
  const seen = new Map();
  for (const s of sessions.values()) {
    if (now - s.last < 30000) seen.set(s.nick.toLowerCase(), decorate({ nick: s.nick, guest: s.guest, room: s.room }));
  }
  return [...seen.values()];
}
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function bodyJson(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 20000) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}
function auth(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const s = sessions.get(token);
  if (s) s.last = Date.now();
  return s ? { token, ...s } : null;
}
function newSession(nick, guest) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { nick, guest, room: ROOMS[0], last: Date.now() });
  return token;
}
function prune() {
  const cutoff = Date.now() - 24 * 3600 * 1000;
  db.messages = db.messages.filter(m => m.ts > cutoff).slice(-1000);
  db.pms = db.pms.slice(-1000);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/' || p === '/index.html') {
      const f1=path.join(__dirname,'public','index.html'); const f2=path.join(__dirname,'index.html'); const html = fs.readFileSync(fs.existsSync(f1)?f1:f2);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    if (p === '/health') return send(res, 200, { ok: true, rooms: ROOMS, online: onlineList().length });
    if (p === '/api/register' && req.method === 'POST') {
      const b = await bodyJson(req);
      const nick = cleanNick(b.nick);
      if (!b.accept) return send(res, 400, { error: 'Zaakceptuj regulamin' });
      if (!validNick(nick)) return send(res, 400, { error: 'Nick 3-24 znaki: litery, cyfry, spacja, _ . -' });
      if (RESERVED.includes(nick.toLowerCase())) return send(res, 400, { error: 'Nick zarezerwowany' });
      if (!b.password || String(b.password).length < 8) return send(res, 400, { error: 'Hasło min. 8 znaków' });
      if (db.users.some(u => u.nick.toLowerCase() === nick.toLowerCase()))
        return send(res, 409, { error: 'Nick zajęty', suggestions: [nick + '1', nick + '_mw', nick + 'PL'] });
      const { salt, hash } = hashPass(String(b.password));
      db.users.push({ nick, salt, hash, created: Date.now() });
      save();
      return send(res, 201, { token: newSession(nick, false), nick, guest: false });
    }
    if (p === '/api/login' && req.method === 'POST') {
      const b = await bodyJson(req);
      if (!b.accept) return send(res, 400, { error: 'Zaakceptuj regulamin' });
      const u = db.users.find(x => x.nick.toLowerCase() === cleanNick(b.nick).toLowerCase());
      if (!u || !checkPass(String(b.password || ''), u)) return send(res, 401, { error: 'Błędny nick lub hasło' });
      return send(res, 200, { token: newSession(u.nick, false), nick: u.nick, guest: false });
    }
    if (p === '/api/guest' && req.method === 'POST') {
      const b = await bodyJson(req);
      if (!b.accept) return send(res, 400, { error: 'Zaakceptuj regulamin' });
      let nick = cleanNick(b.nick) || 'Gość' + Math.floor(1000 + Math.random() * 9000);
      if (!validNick(nick)) return send(res, 400, { error: 'Nick 3-24 znaki' });
      if (RESERVED.includes(nick.toLowerCase()) || db.users.some(u => u.nick.toLowerCase() === nick.toLowerCase()))
        return send(res, 409, { error: 'Ten nick jest zarejestrowany/zarezerwowany' });
      return send(res, 200, { token: newSession(nick, true), nick, guest: true });
    }
    const me = auth(req);
    if (!me) return send(res, 401, { error: 'Zaloguj się' });
    if (p === '/api/state' && req.method === 'GET') {
      const room = ROOMS.includes(url.searchParams.get('room')) ? url.searchParams.get('room') : ROOMS[0];
      const s = sessions.get(me.token); if (s) s.room = room;
      prune();
      const online=onlineList();
      const u=db.users.find(x=>x.nick.toLowerCase()===me.nick.toLowerCase());
      return send(res, 200, {
        me: decorate({ nick: me.nick, guest: me.guest, created:u?u.created:null }), rooms: ROOMS, room,
        messages: db.messages.filter(m => m.room === room).slice(-100).map(decorate),
        online,
        stats:{online:online.length,users:db.users.length,messages:db.messages.length,
          rooms:Object.fromEntries(ROOMS.map(r=>[r,online.filter(o=>o.room===r).length]))},
        pms: db.pms.filter(m => m.from === me.nick || m.to === me.nick).slice(-100)
      });
    }
    if (p === '/api/message' && req.method === 'POST') {
      const b = await bodyJson(req);
      const room = ROOMS.includes(b.room) ? b.room : ROOMS[0];
      const f = filterText(b.text, me.guest);
      if (f.error) return send(res, 400, { error: f.error });
      const msg = { id: crypto.randomUUID(), room, nick: me.nick, guest: me.guest, text: f.text, ts: Date.now() };
      db.messages.push(msg);
      if (/@nutek/i.test(f.text)) {
        db.messages.push({ id: crypto.randomUUID(), room, nick: 'Bot Nutek', guest: false, bot: true, text: botReply(f.text), ts: Date.now() + 1 });
      }
      prune(); save();
      return send(res, 201, { ok: true, filtered: !!f.filtered });
    }
    if (p === '/api/pm' && req.method === 'POST') {
      if (me.guest) return send(res, 403, { error: 'PW tylko dla zarejestrowanych' });
      const b = await bodyJson(req);
      const to = cleanNick(b.to);
      if (!to || to.toLowerCase() === me.nick.toLowerCase()) return send(res, 400, { error: 'Podaj odbiorcę' });
      const f = filterText(b.text, false);
      if (f.error) return send(res, 400, { error: f.error });
      db.pms.push({ id: crypto.randomUUID(), from: me.nick, to, text: f.text, ts: Date.now() });
      prune(); save();
      return send(res, 201, { ok: true });
    }
    if (p === '/api/profile' && req.method === 'POST') {
      if (me.guest) return send(res, 403, { error: 'Kolor nicku tylko dla zarejestrowanych' });
      const b = await bodyJson(req);
      if (!COLORS.includes(b.color)) return send(res, 400, { error: 'Nieprawidłowy kolor' });
      const u=db.users.find(x=>x.nick.toLowerCase()===me.nick.toLowerCase());
      if(u){u.color=b.color;save()}
      return send(res, 200, { ok: true, color:b.color });
    }
    if (p === '/api/logout' && req.method === 'POST') { sessions.delete(me.token); return send(res, 200, { ok: true }); }
    return send(res, 404, { error: 'Nie ma takiej ścieżki' });
  } catch (e) {
    return send(res, 500, { error: 'Błąd serwera' });
  }
});
server.listen(PORT, () => console.log('Musical World test na porcie ' + PORT));
