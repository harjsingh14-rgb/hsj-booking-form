'use strict';
// Password-protected report at /api/report. The password is REPORT_KEY. After signing in, a cookie keeps you
// signed in for 7 days so the date links work; changing REPORT_KEY signs everyone out.
const crypto = require('crypto');
const store = require('../lib/store');
const report = require('../lib/report');
const { readBody } = require('../lib/http');

const COOKIE = 'hsj_report';
const ATTRS = '; Path=/api/report; HttpOnly; Secure; SameSite=Lax';
const same = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const ticket = (key) => crypto.createHmac('sha256', key).update('hsj-report-session').digest('hex');
function cookieOf(req) { const m = String((req.headers && req.headers.cookie) || '').match(/(?:^|;\s*)hsj_report=([a-f0-9]{64})/); return m ? m[1] : ''; }
function queryOf(req) { try { return Object.fromEntries(new URL(req.url || '/', 'http://x').searchParams); } catch (e) { return {}; } }

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex');
  const key = process.env.REPORT_KEY || '';
  const q = queryOf(req);
  if (q.signout) { res.setHeader('Set-Cookie', COOKIE + '=' + ATTRS + '; Max-Age=0'); return res.end(report.loginPage({ range: report.range({}) })); }

  if (req.method === 'POST') {
    let b = await readBody(req);
    if (typeof req.body === 'string' && !b.key) b = Object.fromEntries(new URLSearchParams(req.body));
    const r = report.range(b);
    if (b.action === 'names') {
      if (!key || !same(cookieOf(req), ticket(key))) { res.statusCode = 401; return res.end(report.loginPage({ range: r })); }
      const map = {};
      for (const [k, val] of Object.entries(b).slice(0, 400)) { const m = /^n_(\d{5,25})$/.exec(k); if (m) map[m[1]] = String(val || '').replace(/\s+/g, ' ').trim().slice(0, 120); }
      try { await store.setAdNames(map); } catch (e) { console.error('ad names failed', e.message); }
      res.statusCode = 303; res.setHeader('Location', '/api/report?from=' + r.from + '&to=' + r.to + '#ads');
      return res.end();
    }
    if (!key || !same(b.key || '', key)) { res.statusCode = 401; return res.end(report.loginPage({ range: r, error: true })); }
    res.setHeader('Set-Cookie', COOKIE + '=' + ticket(key) + ATTRS + '; Max-Age=604800');
    res.statusCode = 303; res.setHeader('Location', '/api/report?from=' + r.from + '&to=' + r.to);
    return res.end();
  }

  const r = report.range(q);
  if (!key || !same(cookieOf(req), ticket(key))) return res.end(report.loginPage({ range: r }));
  let rows; let names; let visits;
  try { [rows, names, visits] = await Promise.all([store.between(r.start, r.end), store.adNames(), store.visitsBetween(r.from, r.to)]); } catch (e) {
    console.error('report failed', e.message); res.statusCode = 502;
    return res.end(report.loginPage({ range: r }).replace('</form>', '</form><p>Could not read the data just now. Please try again.</p>'));
  }
  res.end(report.page(rows ? report.summarise(rows, names, visits) : null, r));
};
module.exports.summarise = report.summarise;
