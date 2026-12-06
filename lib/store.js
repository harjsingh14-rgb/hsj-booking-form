'use strict';
// Firestore storage for reporting. If FIREBASE_SERVICE_ACCOUNT is not set the form still works; nothing is stored.
let db = null; let tried = false;
function getDb() {
  if (tried) return db; tried = true;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    const admin = require('firebase-admin');
    const json = JSON.parse(raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
    if (json.private_key) json.private_key = json.private_key.replace(/\\n/g, '\n');
    const app = admin.apps.length ? admin.app() : admin.initializeApp({ credential: admin.credential.cert(json) });
    db = app.firestore(); db.settings({ ignoreUndefinedProperties: true });
  } catch (e) { console.error('Firebase not available:', e.message); db = null; }
  return db;
}
async function save(sid, data, { create = false } = {}) {
  const d = getDb(); if (!d) return false;
  try {
    const now = new Date().toISOString();
    const doc = { ...data, updatedAt: now }; if (create) doc.createdAt = now;
    await d.collection('submissions').doc(sid).set(doc, { merge: true });
    return true;
  } catch (e) { console.error('Firestore save failed:', e.message); return false; }
}
async function recent(days = 30) {
  const d = getDb(); if (!d) return null;
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const snap = await d.collection('submissions').where('createdAt', '>=', since).get();
  return snap.docs.map((x) => ({ id: x.id, ...x.data() }));
}
// Everyone whose record was created from start (inclusive) to end (exclusive), both ISO times.
async function between(start, end) {
  const d = getDb(); if (!d) return null;
  const snap = await d.collection('submissions').where('createdAt', '>=', start).where('createdAt', '<', end).get();
  return snap.docs.map((x) => ({ id: x.id, ...x.data() }));
}
// Names typed in the report for Meta ID numbers: { id: name }.
async function adNames() {
  const d = getDb(); if (!d) return {};
  const snap = await d.collection('adNames').get(); const out = {};
  snap.forEach((x) => { const n = x.data().name; if (n) out[x.id] = n; });
  return out;
}
async function setAdNames(map) {
  const d = getDb(); if (!d) return false;
  const batch = d.batch(); const now = new Date().toISOString();
  for (const [id, name] of Object.entries(map)) { const ref = d.collection('adNames').doc(id); if (name) batch.set(ref, { name, updatedAt: now }); else batch.delete(ref); }
  await batch.commit(); return true;
}
// Landing page visits: one document per UK day per ad, holding a count.
async function countVisit(v) {
  const d = getDb(); if (!d) return false;
  const { FieldValue } = require('firebase-admin/firestore');
  const day = require('./report').london(new Date()).ymd;
  const id = day + '_' + require('crypto').createHash('sha1').update(JSON.stringify([v.campaign, v.adset, v.ad, v.source, v.fromMeta])).digest('hex').slice(0, 20);
  await d.collection('visitDays').doc(id).set({ day, ...v, count: FieldValue.increment(1), updatedAt: new Date().toISOString() }, { merge: true });
  return true;
}
async function visitsBetween(fromDay, toDay) {
  const d = getDb(); if (!d) return [];
  const snap = await d.collection('visitDays').where('day', '>=', fromDay).where('day', '<=', toDay).get();
  return snap.docs.map((x) => x.data());
}
module.exports = { save, recent, between, adNames, setAdNames, countVisit, visitsBetween, enabled: () => !!getDb() };
