// Runs the report tests from test/run.js in macOS JavaScriptCore, for a Mac with no Node:
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc test/jsc-harness.js
// (run from the repo root). It stubs just enough of Node for lib/report.js, lib/meta.js and api/report.js.
// The GrowthPilot tests need real Node: use `npm test` for those.
var ROOT = '';
function URLSearchParams(s) { this.p = []; s = String(s || '').replace(/^\?/, ''); if (s) s.split('&').forEach((kv) => { var i = kv.indexOf('='); var k = i < 0 ? kv : kv.slice(0, i); var val = i < 0 ? '' : kv.slice(i + 1); this.p.push([decodeURIComponent(k.replace(/\+/g, ' ')), decodeURIComponent(val.replace(/\+/g, ' '))]); }); }
URLSearchParams.prototype.get = function (k) { var x = this.p.find((e) => e[0] === k); return x ? x[1] : null; };
URLSearchParams.prototype[Symbol.iterator] = function () { return this.p[Symbol.iterator](); };
function URL(u) { var i = String(u).indexOf('?'); this.searchParams = new URLSearchParams(i < 0 ? '' : String(u).slice(i + 1)); }
globalThis.URL = URL; globalThis.URLSearchParams = URLSearchParams;
globalThis.Buffer = { from: (s) => ({ s: String(s), length: String(s).length }) };
globalThis.process = { env: {} };
var cryptoStub = { timingSafeEqual: (a, b) => a.s === b.s, createHmac: (alg, key) => ({ update: (d) => ({ digest: () => { var h = ''; var t = key + d; for (var i = 0; i < 64; i++) h += ((t.charCodeAt(i % t.length) * (i + 7)) % 16).toString(16); return h; } }) }) };
var cache = {};
function norm(p) { var out = []; p.split('/').forEach((x) => { if (x === '..') out.pop(); else if (x !== '.') out.push(x); }); p = out.join('/'); return /\.js$/.test(p) ? p : p + '.js'; }
function load(abs) {
  abs = norm(abs);
  if (cache[abs]) return cache[abs].exports;
  var module = { exports: {} }; cache[abs] = module;
  var dir = abs.slice(0, abs.lastIndexOf('/') + 1);
  var fn = new Function('module', 'exports', 'require', read(abs));
  fn(module, module.exports, function (name) {
    if (name === 'crypto') return cryptoStub;
    if (/^firebase-admin/.test(name)) throw new Error('no firebase');
    return load(dir + name);
  });
  return module.exports;
}
function eq(a, b, m) { if (a !== b) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); }
var assert = { equal: eq, ok: (x, m) => { if (!x) throw new Error(m || 'not ok'); }, deepEqual: (a, b, m) => eq(JSON.stringify(a), JSON.stringify(b), m), match: (s, re) => { if (!re.test(s)) throw new Error(s + ' does not match ' + re); } };
var require = (n) => load(ROOT + 'test/' + n);
var v = load(ROOT + 'lib/validate.js');
var report = load(ROOT + 'api/report.js');
var good = { teenName: 'Aman', yearGroup: 'Year 12', currentGrade: 'D', targetGrade: 'A', start: v.START[0], invest: v.INVEST[0], attend: v.ATTEND[0] };
function run(handler, o) { o = o || {}; return new Promise((resolve) => { var res = { statusCode: 200, headers: {}, setHeader(k, val) { this.headers[k] = val; }, end(text) { var data = text; try { data = JSON.parse(text); } catch (e) {} resolve({ status: this.statusCode, data: data, headers: this.headers }); } }; handler({ method: o.method || 'POST', body: o.body, headers: o.headers || {}, url: o.url }, res); }); }
var tests = []; var test = (n, f) => tests.push([n, f]);
var src = read(ROOT + 'test/run.js');
eval(src.slice(src.indexOf("test('report needs the password"), src.indexOf('\n(async () => {')));
(async () => {
  var failed = 0;
  for (var [n, f] of tests) { try { await f(); print('PASS  ' + n); } catch (e) { failed++; print('FAIL  ' + n + '\n      ' + e.message); } }
  print((tests.length - failed) + ' of ' + tests.length + ' passed');
  ['api/report.js', 'api/visit.js', 'api/book.js', 'api/lead.js', 'lib/store.js', 'lib/report.js', 'lib/meta.js', 'test/run.js'].forEach(function (f) { try { new Function('return async function(){' + read(ROOT + f) + '\n}'); } catch (e) { print('SYNTAX ' + f + ': ' + e.message); } });
})().catch((e) => print('ERROR ' + e.stack));
