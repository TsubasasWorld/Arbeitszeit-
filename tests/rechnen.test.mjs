// Rechentests: node --test tests/*.mjs   (braucht Playwright mit Chromium)
import { createRequire } from 'module'; import { test, after } from 'node:test'; import assert from 'node:assert/strict'; import http from 'http'; import fs from 'fs'; import path from 'path';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/')('playwright'); }
const DIR = path.resolve(import.meta.dirname, '..');
const srv = http.createServer((q, r) => { let f = q.url.split('?')[0]; if (f === '/') f = '/index.html'; try { r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : 'application/octet-stream'); r.end(fs.readFileSync(path.join(DIR, f))); } catch { r.statusCode = 404; r.end(); } }).listen(0);
const b = await pw.chromium.launch(); after(async () => { await b.close(); srv.close(); });
const ms = (t) => +new Date(t);                      // Rechner der Tests: Zeiten immer mit Zeitzone angeben
let nr = 0; const e = (von, bis, pause = 0) => ({ id: 'e' + ++nr, start: ms(von), ende: bis ? ms(bis) : null, pause, notiz: '' });
async function app(jetzt, eintraege, mehr = {}) {
  const c = await b.newContext({ timezoneId: 'Europe/Vienna', locale: 'de-AT', viewport: { width: 390, height: 760 }, serviceWorkers: 'block' }); const p = await c.newPage(); p.fehler = []; p.on('pageerror', (x) => p.fehler.push(x.message));
  await p.clock.setFixedTime(new Date(jetzt)); const d = { eintraege, sollTage: [8.5, 8.5, 8.5, 8.5, 4.5, 0, 0], sondertage: {}, feiertageAuto: true, uebertrag: 0, ...mehr };
  await p.addInitScript((x) => { if (!localStorage.getItem('arbeitszeit-v1')) localStorage.setItem('arbeitszeit-v1', JSON.stringify(x)); }, d); await p.goto(`http://localhost:${srv.address().port}/`); return p;
}
const t = (p, s) => p.textContent(s); const daten = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('arbeitszeit-v1')));
const ende = async (p) => { assert.deepEqual(p.fehler, []); await p.context().close(); };
// Mi 9.12.2026, Vortag war Feiertag (8.12.)
test('Pause wird schon beim Laufen abgezogen, beim Stopp springt nichts', async () => {
  const p = await app('2026-12-09T14:20:00+01:00', [e('2026-12-09T06:42:00+01:00')]);
  assert.equal(await t(p, '#zHeute'), '7:08'); assert.match(await t(p, '#stand'), /^Noch 1:22 · Feierabend um 15:42$/);
  await p.click('#dieseWoche .eintrag >> nth=-1'); assert.match(await t(p, '#fehler'), /Läuft seit 06:42, 30 min Pause abgezogen/); await p.click('#eAbbrechen');
  await p.click('#knopf'); assert.equal(await t(p, '#zHeute'), '7:08'); assert.equal((await daten(p)).eintraege[0].pause, 30);
  await p.click('#toast button'); const d = await daten(p); assert.equal(d.eintraege[0].pause, 0); assert.equal(d.eintraege[0].ende, null); await ende(p);
});
test('Feierabend rechnet die kommende Pause mit, das Konto bleibt am Morgen ruhig', async () => {
  const p = await app('2026-12-09T07:00:00+01:00', [e('2026-12-07T07:00:00+01:00', '2026-12-07T16:00:00+01:00', 30), e('2026-12-09T06:42:00+01:00')]);
  assert.match(await t(p, '#stand'), /Noch 8:12 · Feierabend um 15:42/); assert.equal(await t(p, '#zKonto'), '+0:00'); assert.equal(await t(p, '#zBis'), 'bis gestern');
  assert.equal(await t(p, '#mSaldo'), '+0:00'); assert.equal(await t(p, '#mText'), '8:30 gearbeitet, 8:30 Soll, bis gestern'); await ende(p);
});
test('Kurzer Tag ohne Pause: Freitag 4,5 h', async () => {
  const p = await app('2026-12-11T09:00:00+01:00', [e('2026-12-11T08:00:00+01:00')]); assert.match(await t(p, '#stand'), /Noch 3:30 · Feierabend um 12:30/); await ende(p);
});
test('Überschneidung: Warnung nennt den anderen Eintrag, zweiter Tipp speichert trotzdem', async () => {
  const p = await app('2026-12-09T18:00:00+01:00', [e('2026-12-09T08:00:00+01:00', '2026-12-09T12:00:00+01:00')]);
  await p.click('#nachtragen'); await p.fill('#eVon', '09:00'); await p.fill('#eBis', '13:00'); await p.fill('#ePause', '0'); await p.click('#eSpeichern');
  assert.match(await t(p, '#fehler'), /08:00–12:00 am 9\. Dezember/); assert.equal((await daten(p)).eintraege.length, 1);
  await p.fill('#eVon', '12:00'); assert.equal(await t(p, '#eSpeichern'), 'Speichern'); await p.fill('#eVon', '09:00'); await p.click('#eSpeichern'); await p.click('#eSpeichern');
  assert.equal((await daten(p)).eintraege.length, 2); assert.match(await t(p, '#dieseWoche'), /2 Zeiten.*Zeiten überschneiden sich/); await p.click('[data-viele]'); assert.equal(await p.locator('[data-id] small').count(), 2); assert.match(await t(p, '#hinweise'), /überschneiden sich/); await ende(p);
});
test('Angrenzende Zeiten sind keine Überschneidung, laufende Zeit wird geprüft', async () => {
  const p = await app('2026-12-09T14:00:00+01:00', [e('2026-12-09T12:00:00+01:00')]);
  await p.click('#nachtragen'); await p.fill('#eVon', '08:00'); await p.fill('#eBis', '12:00'); await p.click('#eSpeichern'); assert.equal((await daten(p)).eintraege.length, 2);
  await p.click('#nachtragen'); await p.fill('#eVon', '13:00'); await p.fill('#eBis', '15:00'); await p.click('#eSpeichern'); assert.match(await t(p, '#fehler'), /12:00–läuft/); await ende(p);
});
test('Zu wenig Pause bei mehreren Einträgen: nur Hinweis, kein Abzug', async () => {
  const z = (a) => [e('2026-12-09T06:00:00+01:00', '2026-12-09T10:00:00+01:00'), e(`2026-12-09T10:${a}:00+01:00`, '2026-12-09T15:30:00+01:00')];
  let p = await app('2026-12-09T16:00:00+01:00', z('05')); assert.equal(await t(p, '#zHeute'), '9:25'); assert.match(await t(p, '#hinweise'), /Heute erst 5 min Pause/); assert.match(await t(p, '#dieseWoche'), /Pause fehlt/); await ende(p);
  p = await app('2026-12-09T16:00:00+01:00', z('30')); assert.doesNotMatch(await t(p, '#hinweise'), /min Pause/); await ende(p);
});
test('Über Mitternacht: zählt zum Starttag', async () => {
  const p = await app('2026-12-10T02:00:00+01:00', [e('2026-12-09T22:00:00+01:00')]);
  assert.equal(await t(p, '#zHeute'), '4:00'); assert.match(await t(p, '#stand'), /Noch 4:30 · Feierabend um 07:00/); assert.equal(await t(p, '#zBis'), 'bis 8.12.'); await p.click('#knopf'); assert.match(await t(p, '#dieseWoche'), /22:00 – 02:00\+1/); await ende(p);
});
test('Feiertag mit Arbeit zählt ganz als Plus', async () => {
  const p = await app('2026-12-09T07:00:00+01:00', [e('2026-12-08T08:00:00+01:00', '2026-12-08T11:00:00+01:00')]);
  assert.equal(await t(p, '#zKonto'), '+3:00'); assert.match(await t(p, '#dieseWoche'), /Mariä Empfängnis/); await ende(p);
});
test('Urlaub zählt wie gearbeitet, Zeitausgleich baut ab', async () => {
  const s = { '2026-12-07': 'urlaub', '2026-12-09': 'za' }; let p = await app('2026-12-09T07:00:00+01:00', [], { sondertage: s, kontoStart: '2026-12-07' });
  assert.equal(await t(p, '#zKonto'), '+0:00'); assert.equal(await t(p, '#stand'), 'Zeitausgleich'); await ende(p);
  p = await app('2026-12-10T07:00:00+01:00', [], { sondertage: s, kontoStart: '2026-12-07' }); assert.equal(await t(p, '#zKonto'), '−8:30'); assert.equal(await t(p, '#mUrlaub'), 'Urlaub 20261 Tag'); await ende(p);
});
test('Zeitumstellung: Nachtdienst hat 7 h im März und 9 h im Oktober', async () => {
  for (const [jetzt, tag, soll] of [['2026-03-30T12:00:00+02:00', '2026-03-28', '7:00'], ['2026-10-26T12:00:00+01:00', '2026-10-24', '9:00']]) {
    const p = await app(jetzt, []); await p.click('#nachtragen'); await p.fill('#eDatum', tag); await p.fill('#eVon', '22:00'); await p.fill('#eBis', '06:00'); await p.fill('#ePause', '0');
    assert.match(await t(p, '#fehler'), new RegExp(`Ergibt ${soll}`)); await p.click('#eSpeichern'); const x = (await daten(p)).eintraege[0]; assert.equal((x.ende - x.start) / 36e5, +soll[0]); await ende(p);
  }
});
test('Erster Tag und Monatserster: nichts im Minus', async () => {
  const p = await app('2026-12-01T10:00:00+01:00', [e('2026-12-01T08:00:00+01:00')]); assert.equal(await t(p, '#zKonto'), '+0:00'); await p.click('[data-seite=Monat]'); await p.click('#uebersicht'); assert.match(await t(p, '#jTabelle'), /Dezember0:000:00\+0:00/); await ende(p);
});
test('CSV: Summen gehen auf und nennen den Stichtag', async () => {
  const p = await app('2026-12-09T18:00:00+01:00', [e('2026-12-07T07:00:00+01:00', '2026-12-07T16:00:00+01:00', 30), e('2026-12-09T07:00:00+01:00', '2026-12-09T16:30:00+01:00', 30)]);
  const csv = await p.evaluate(() => { let x; herunterladen = (t) => { x = t; }; csvExport(); return x; });
  for (const z of ['"Gearbeitet bis 9.12.2026";"";"";"";"17,50"', '"Soll bis 9.12.2026";"";"";"";"17,00"', '"Saldo Monat bis 9.12.2026";"";"";"";"0,50"', '"Stundenkonto bis 9.12.2026";"";"";"";"0,50"']) assert.ok(csv.includes(z), z + '\n' + csv.slice(-400)); await ende(p);
});
test('Summe der Wochensalden ist der Monatssaldo, auch über den Monatswechsel', async () => {
  const l = []; for (let d = ms('2026-09-28T08:00:00+02:00'), i = 0; d < ms('2026-12-03T00:00:00+01:00'); d += 864e5, i++) { const w = new Date(d).getUTCDay(); if (w && w < 6 && i % 11) l.push({ id: 'w' + i, start: d, ende: d + (8 + (i % 4)) * 36e5 + i * 6e4, pause: 30, notiz: '' }); }
  const p = await app('2026-12-03T10:00:00+01:00', l, { sondertage: { '2026-11-30': 'za', '2026-10-15': 'urlaub' }, kontoStart: '2026-10-07' });
  const min = (x) => { const [, v, h, m] = x.match(/([+−]?)(\d+):(\d+)/); return (v === '−' ? -1 : 1) * (h * 60 + +m); };
  await p.click('[data-seite=Monat]');
  for (let i = 0; i < 4; i++) {
    const w = await p.locator('.wochenzeile').evaluateAll((e) => e.map((x) => [...x.querySelectorAll('.z')].map((y) => y.textContent))); const kopf = await t(p, '#mText');
    if (i < 3) { assert.ok(w.length >= 1); assert.ok(Math.abs(w.reduce((s, x) => s + (x[1] ? min(x[1]) : 0), 0) - min(await t(p, '#mSaldo'))) <= 0, `Monat -${i}`); assert.equal(w.reduce((s, x) => s + min(x[0]), 0), min(kopf)); }
    await p.click('#zurueck');
  }
  await ende(p);
});
test('Ein Dialog: Urlaub eintragen, ändern und entfernen', async () => {
  const p = await app('2026-12-09T10:00:00+01:00', []); await p.click('#nachtragen'); assert.equal(await p.isVisible('#eDatum'), true); await p.click('[data-art=urlaub]'); assert.equal(await p.isVisible('#eDatum'), false);
  await p.fill('#tVon', '2026-12-10'); await p.fill('#tBis', '2026-12-14'); await p.click('#eSpeichern'); assert.deepEqual((await daten(p)).sondertage, { '2026-12-10': 'urlaub', '2026-12-11': 'urlaub', '2026-12-14': 'urlaub' });
  await p.click('[data-tag="2026-12-10"]'); assert.equal(await p.isVisible('[data-art=arbeit]'), false); await p.click('[data-art=krank]'); await p.click('#eSpeichern'); assert.equal((await daten(p)).sondertage['2026-12-10'], 'krank');
  await p.click('[data-tag="2026-12-10"]'); await p.click('#eLoeschen'); assert.equal((await daten(p)).sondertage['2026-12-10'], undefined); await ende(p);
});
test('Nur ein Hinweis sichtbar, der wichtigste zuerst', async () => {
  const p = await app('2026-12-09T18:00:00+01:00', [e('2026-10-05T08:00:00+02:00', '2026-10-05T12:00:00+02:00'), e('2026-12-09T06:00:00+01:00', '2026-12-09T12:00:00+01:00'), e('2026-12-09T11:00:00+01:00', '2026-12-09T14:00:00+01:00')]);
  assert.equal(await p.locator('.hinweis').count(), 1); assert.match(await t(p, '.hinweis'), /überschneiden sich/); await p.click('text=noch 2 Hinweise'); assert.match(await t(p, '#hinweise'), /keine Pause.*Sicherung/s); await ende(p);
});
