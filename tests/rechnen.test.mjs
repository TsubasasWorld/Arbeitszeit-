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
  assert.equal(await t(p, '#zHeute'), '7:08'); assert.match(await t(p, '#stand'), /läuft seit 06:42 · noch 1:22 · Feierabend ca\. 15:4230 min Pause abgezogen/);
  await p.click('#knopf'); assert.equal(await t(p, '#zHeute'), '7:08'); assert.equal((await daten(p)).eintraege[0].pause, 30);
  await p.click('#toast button'); const d = await daten(p); assert.equal(d.eintraege[0].pause, 0); assert.equal(d.eintraege[0].ende, null); await ende(p);
});
test('Feierabend rechnet die kommende Pause mit, das Konto bleibt am Morgen ruhig', async () => {
  const p = await app('2026-12-09T07:00:00+01:00', [e('2026-12-07T07:00:00+01:00', '2026-12-07T16:00:00+01:00', 30), e('2026-12-09T06:42:00+01:00')]);
  assert.match(await t(p, '#stand'), /noch 8:12 · Feierabend ca\. 15:42/); assert.equal(await t(p, '#zKonto'), '+0:00'); assert.match(await t(p, '#zSaldo'), /bis gestern \+0:00/);
  assert.match(await t(p, '#monatInfo'), /8:30Gearbeitet8:30Soll\+0:00SaldoZählt bis gestern/); await ende(p);
});
test('Kurzer Tag ohne Pause: Freitag 4,5 h', async () => {
  const p = await app('2026-12-11T09:00:00+01:00', [e('2026-12-11T08:00:00+01:00')]); assert.match(await t(p, '#stand'), /noch 3:30 · Feierabend ca\. 12:30/); await ende(p);
});
test('Überschneidung: Warnung nennt den anderen Eintrag, zweiter Tipp speichert trotzdem', async () => {
  const p = await app('2026-12-09T18:00:00+01:00', [e('2026-12-09T08:00:00+01:00', '2026-12-09T12:00:00+01:00')]);
  await p.click('#nachtragen'); await p.fill('#eVon', '09:00'); await p.fill('#eBis', '13:00'); await p.fill('#ePause', '0'); await p.click('#eSpeichern');
  assert.match(await t(p, '#fehler'), /08:00–12:00 am 9\. Dezember/); assert.equal((await daten(p)).eintraege.length, 1);
  await p.fill('#eVon', '12:00'); assert.equal(await t(p, '#eSpeichern'), 'Speichern'); await p.fill('#eVon', '09:00'); await p.click('#eSpeichern'); await p.click('#eSpeichern');
  assert.equal((await daten(p)).eintraege.length, 2); assert.equal(await p.locator('.doppelt').count(), 2); assert.match(await t(p, '#hinweise'), /überschneiden sich/); await ende(p);
});
test('Angrenzende Zeiten sind keine Überschneidung, laufende Zeit wird geprüft', async () => {
  const p = await app('2026-12-09T14:00:00+01:00', [e('2026-12-09T12:00:00+01:00')]);
  await p.click('#nachtragen'); await p.fill('#eVon', '08:00'); await p.fill('#eBis', '12:00'); await p.click('#eSpeichern'); assert.equal((await daten(p)).eintraege.length, 2);
  await p.click('#nachtragen'); await p.fill('#eVon', '13:00'); await p.fill('#eBis', '15:00'); await p.click('#eSpeichern'); assert.match(await t(p, '#fehler'), /12:00–läuft/); await ende(p);
});
test('Zu wenig Pause bei mehreren Einträgen: nur Hinweis, kein Abzug', async () => {
  const z = (a) => [e('2026-12-09T06:00:00+01:00', '2026-12-09T10:00:00+01:00'), e(`2026-12-09T10:${a}:00+01:00`, '2026-12-09T15:30:00+01:00')];
  let p = await app('2026-12-09T16:00:00+01:00', z('05')); assert.equal(await t(p, '#zHeute'), '9:25'); assert.match(await t(p, '#hinweise'), /Heute erst 5 min Pause/); await ende(p);
  p = await app('2026-12-09T16:00:00+01:00', z('30')); assert.doesNotMatch(await t(p, '#hinweise'), /min Pause/); await ende(p);
});
test('Über Mitternacht: zählt zum Starttag', async () => {
  const p = await app('2026-12-10T02:00:00+01:00', [e('2026-12-09T22:00:00+01:00')]);
  assert.equal(await t(p, '#zHeute'), '4:00'); assert.match(await t(p, '#stand'), /noch 4:30 · Feierabend ca\. 07:00/); assert.equal(await t(p, '#zBis'), 'bis 8.12.'); await p.click('#knopf'); assert.match(await t(p, '#dieseWoche'), /22:00.*02:00\+1/s); await ende(p);
});
test('Feiertag mit Arbeit zählt ganz als Plus', async () => {
  const p = await app('2026-12-09T07:00:00+01:00', [e('2026-12-08T08:00:00+01:00', '2026-12-08T11:00:00+01:00')]);
  assert.equal(await t(p, '#zKonto'), '+3:00'); assert.match(await t(p, '#dieseWoche'), /Mariä Empfängnis/); await ende(p);
});
test('Urlaub zählt wie gearbeitet, Zeitausgleich baut ab', async () => {
  const s = { '2026-12-07': 'urlaub', '2026-12-09': 'za' }; let p = await app('2026-12-09T07:00:00+01:00', [], { sondertage: s, kontoStart: '2026-12-07' });
  assert.equal(await t(p, '#zKonto'), '+0:00'); assert.equal(await t(p, '#stand'), 'Zeitausgleich'); await ende(p);
  p = await app('2026-12-10T07:00:00+01:00', [], { sondertage: s, kontoStart: '2026-12-07' }); assert.equal(await t(p, '#zKonto'), '−8:30'); assert.match(await t(p, '#monatInfo'), /Urlaub 2026 gesamt: 1 Tag/); await ende(p);
});
test('Zeitumstellung: Nachtdienst hat 7 h im März und 9 h im Oktober', async () => {
  for (const [jetzt, tag, soll] of [['2026-03-30T12:00:00+02:00', '2026-03-28', '7:00'], ['2026-10-26T12:00:00+01:00', '2026-10-24', '9:00']]) {
    const p = await app(jetzt, []); await p.click('#nachtragen'); await p.fill('#eDatum', tag); await p.fill('#eVon', '22:00'); await p.fill('#eBis', '06:00'); await p.fill('#ePause', '0');
    assert.match(await t(p, '#fehler'), new RegExp(`Ergibt ${soll}`)); await p.click('#eSpeichern'); const x = (await daten(p)).eintraege[0]; assert.equal((x.ende - x.start) / 36e5, +soll[0]); await ende(p);
  }
});
test('Erster Tag und Monatserster: nichts im Minus', async () => {
  const p = await app('2026-12-01T10:00:00+01:00', [e('2026-12-01T08:00:00+01:00')]); assert.equal(await t(p, '#zKonto'), '+0:00'); await p.click('#uebersicht'); assert.match(await t(p, '#jTabelle'), /Dezember0:000:00\+0:00/); await ende(p);
});
test('CSV: Summen gehen auf und nennen den Stichtag', async () => {
  const p = await app('2026-12-09T18:00:00+01:00', [e('2026-12-07T07:00:00+01:00', '2026-12-07T16:00:00+01:00', 30), e('2026-12-09T07:00:00+01:00', '2026-12-09T16:30:00+01:00', 30)]);
  const csv = await p.evaluate(() => { let x; herunterladen = (t) => { x = t; }; csvExport(); return x; });
  for (const z of ['"Gearbeitet bis 9.12.2026";"";"";"";"17,50"', '"Soll bis 9.12.2026";"";"";"";"17,00"', '"Saldo Monat bis 9.12.2026";"";"";"";"0,50"', '"Stundenkonto bis 9.12.2026";"";"";"";"0,50"']) assert.ok(csv.includes(z), z + '\n' + csv.slice(-400)); await ende(p);
});
