// Benachrichtigung aufs Handy: node --test tests/*.mjs
import { createRequire } from 'module'; import { test, after } from 'node:test'; import assert from 'node:assert/strict'; import http from 'http'; import fs from 'fs'; import path from 'path';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/')('playwright'); }
const DIR = path.resolve(import.meta.dirname, '..');
const srv = http.createServer((q, r) => { let f = q.url.split('?')[0]; if (f === '/') f = '/index.html'; try { r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); r.end(fs.readFileSync(path.join(DIR, f))); } catch { r.statusCode = 404; r.end(); } });
await new Promise((ok) => srv.listen(0, ok)); const b = await pw.chromium.launch(); after(async () => { await b.close(); srv.close(); });

// ---- Benachrichtigungen (melder.js): Push-Dienst und Bote nachgebaut, Verschlüsselung echt ----
async function mitPush(ctx, plaene) {
  await ctx.route(/melder\.js/, async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace(/const BOTE = '[^']*'/, "const BOTE = 'https://bote.test'") }); });
  await ctx.route(/^https:\/\/bote\.test/, (r) => { if (r.request().method() === 'POST') plaene.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: 1 }, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }); });
  await ctx.addInitScript(() => {
    let sub = null; const pm = { getSubscription: async () => sub, subscribe: async () => {
      const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']); const p256 = await crypto.subtle.exportKey('raw', k.publicKey); const auth = crypto.getRandomValues(new Uint8Array(16)).buffer;
      sub = { endpoint: 'https://web.push.apple.com/x', getKey: (n) => (n === 'auth' ? auth : p256), unsubscribe: async () => { sub = null; return true; } }; return sub; } };
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve({ pushManager: pm }), register: async () => {}, getRegistration: async () => null } });
    window.PushManager = function () {}; let perm = 'default';
    window.Notification = { get permission() { return perm; }, requestPermission: async () => (perm = 'granted') };
  });
}

const ort = (t) => new Date(t).toLocaleString('sv-SE', { timeZone: 'Europe/Vienna' }).slice(0, 16);
test('Einschalten schlägt die übliche Startzeit vor, plant nur Arbeitstage, Start und Stopp ändern den Plan', async () => {
  const c = await b.newContext({ timezoneId: 'Europe/Vienna', locale: 'de-AT', viewport: { width: 320, height: 760 } }), plaene = [], fehler = []; await mitPush(c, plaene);
  const p = await c.newPage(); p.on('pageerror', (e) => fehler.push(e.message)); await p.clock.install({ time: new Date('2026-12-23T06:00:00+01:00') });
  const e = (von, bis) => ({ id: von, start: +new Date(von), ende: +new Date(bis), pause: 30, notiz: '' });
  await p.addInitScript((x) => { if (!localStorage.getItem('arbeitszeit-v1')) localStorage.setItem('arbeitszeit-v1', JSON.stringify(x)); }, { eintraege: [e('2026-12-21T06:42:00+01:00', '2026-12-21T15:42:00+01:00'), e('2026-12-22T06:44:00+01:00', '2026-12-22T15:42:00+01:00')], sollTage: [8.5, 8.5, 8.5, 8.5, 4.5, 0, 0], sondertage: { '2026-12-28': 'urlaub' }, feiertageAuto: true, uebertrag: 0 });
  await p.goto(`http://localhost:${srv.address().port}/`);
  await p.click('#einst'); assert.equal(await p.isChecked('#sMeld'), false); await p.click('#sMeldZeile'); assert.equal(await p.inputValue('#sErStart'), '06:50'); await p.fill('#sErStopp', '15:45');
  assert.equal(await p.evaluate(() => { const d = document.querySelector('#dlgEinst'); return d.scrollWidth <= d.clientWidth; }), true);
  const warten = async (n) => { for (let i = 0; i < 60 && plaene.length < n; i++) { await p.clock.runFor(500); await new Promise((ok) => setTimeout(ok, 50)); } assert.equal(plaene.length, n); return plaene[n - 1].liste.map((x) => ort(x.t)); };
  await p.click('#sFertig'); let l = await warten(1);
  // 25.12. Feiertag, 26./27. frei, 28. Urlaub, 1. und 6.1. Feiertag
  assert.deepEqual(l.slice(0, 6), ['2026-12-23 06:50', '2026-12-24 06:50', '2026-12-29 06:50', '2026-12-30 06:50', '2026-12-31 06:50', '2027-01-04 06:50']); assert.ok(!l.includes('2027-01-06 06:50'));
  assert.doesNotMatch(JSON.stringify(plaene[0]), /Arbeitszeit|gestartet/); assert.match(plaene[0].o, /^[\w-]{87}$/); assert.match(plaene[0].d, /^[\w-]{43}$/); assert.match(plaene[0].id, /^[a-f0-9]{32}$/);
  await p.click('#knopf'); l = await warten(2); assert.deepEqual(l.slice(0, 2), ['2026-12-23 15:45', '2026-12-24 06:50']);   // gestartet: statt Start jetzt Stopp
  await p.click('#knopf'); l = await warten(3); assert.equal(l[0], '2026-12-24 06:50');                                    // gestoppt: heute Ruhe
  await p.click('#einst'); assert.equal(await p.isChecked('#sMeld'), true); await p.click('#sMeldZeile'); await p.click('#sFertig'); assert.deepEqual(await warten(4), []);
  assert.equal(await p.evaluate(() => localStorage.getItem('arbeitszeit-melder-v1')), null); assert.deepEqual(fehler, []); await c.close();
});
