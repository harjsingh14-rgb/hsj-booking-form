'use strict';
// The booking form report: date range, counts, breakdowns and the page itself.
// People are listed by name only. Emails and phone numbers never reach the page.
const v = require('./validate');

const TZ = 'Europe/London';
const FEW = 10; // rates based on fewer people than this are greyed out
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TIMES = [[0, 'Before 9am'], [9, '9am to 12pm'], [12, '12pm to 3pm'], [15, '3pm to 6pm'], [18, '6pm to 9pm'], [21, 'After 9pm']];
const SOURCES = { meta: 'Meta', fb: 'Facebook', facebook: 'Facebook', ig: 'Instagram', instagram: 'Instagram', an: 'Audience Network', msg: 'Messenger' };
const QUESTIONS = [
  ['yearGroup', 'Year group', v.YEARS], ['currentGrade', 'Current grade', v.GRADES], ['targetGrade', 'Target grade', v.GRADES],
  ['start', 'When to start', v.START], ['invest', 'In a position to invest', v.INVEST], ['attend', 'Parent and teen both on the call', v.ATTEND],
];
const NOT_REACHED = 'Left before this question';

// ---- Dates (UK time) ----
const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'long', hourCycle: 'h23' });
function london(date) {
  const p = {}; for (const x of fmt.formatToParts(date)) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, hour: +p.hour % 24, minute: +p.minute, weekday: p.weekday, ymd: p.year + '-' + p.month + '-' + p.day };
}
const ymdOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const parseYmd = (s) => s.split('-').map(Number);
function addDays(ymd, n) { const [y, m, d] = parseYmd(ymd); return ymdOf(Date.UTC(y, m - 1, d + n)); }
function isYmd(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(s + 'T00:00:00Z'); return !isNaN(t) && ymdOf(t) === s;
}
// The instant a UK calendar day begins, correct across the clock changes.
function startOfDay(ymd) {
  const [y, m, d] = parseYmd(ymd); const utc = Date.UTC(y, m - 1, d); const p = london(new Date(utc));
  return new Date(utc - (Date.UTC(p.y, p.m - 1, p.d, p.hour, p.minute) - utc)).toISOString();
}
function longDate(ymd) { const [y, m, d] = parseYmd(ymd); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); }

// From the page's query: preset=7|30|90|month, or from=YYYY-MM-DD&to=YYYY-MM-DD. Defaults to the last 30 days.
function range(q, now) {
  q = q || {}; const today = london(new Date(now || Date.now())).ymd;
  let from; let to = today;
  if (q.preset === 'month') from = today.slice(0, 8) + '01';
  else if (/^\d{1,3}$/.test(String(q.preset || ''))) from = addDays(today, -(Math.min(366, Math.max(1, Number(q.preset))) - 1));
  else if (isYmd(q.from)) { from = q.from; if (isYmd(q.to)) to = q.to; }
  else from = addDays(today, -29);
  if (to > today) to = today;
  if (from > to) from = to;
  if (from < addDays(to, -366)) from = addDays(to, -366);
  return { from, to, start: startOfDay(from), end: startOfDay(addDays(to, 1)) };
}

// ---- Counting ----
const outcome = (r) => (r.status === 'booked' ? 'booked' : r.status === 'disqualified' || r.dqReason ? 'ended' : 'left');
const clean = (s) => (typeof s === 'string' && s.trim() ? s.trim().slice(0, 120) : '');
function group() {
  const m = new Map();
  const get = (key, label, sub) => { if (!m.has(key)) m.set(key, { label, sub: sub || '', visits: 0, started: 0, booked: 0, ended: 0, left: 0 }); return m.get(key); };
  return {
    add(key, label, r, sub) { const t = get(key, label, sub); t.started++; t[outcome(r)]++; },
    visit(key, label, sub, n) { get(key, label, sub).visits += n; },
    // order: labels to list first in that order (answers keep the form's order); the rest by most starts.
    list(order) {
      const rows = [...m.values()].map((t) => ({ ...t, rate: pct(t.booked, t.started), few: t.started < FEW, startRate: t.visits ? pct(t.started, t.visits) : '', fewVisits: t.visits < 30 }));
      const pos = (x) => { const i = order ? order.indexOf(x.label) : -1; return i < 0 ? 1e6 : i; };
      return rows.sort((a, b) => pos(a) - pos(b) || b.started - a.started || b.visits - a.visits || a.label.localeCompare(b.label));
    },
  };
}
const pct = (x, n) => (n ? Math.round((x / n) * 100) + '%' : '');

// Ads are grouped by what Meta sent (a name or an ID number) and shown with the name typed in the report, if any.
const isId = (x) => /^\d{5,25}$/.test(x);
function adOf(r, names) {
  const t = r.tracking || {};
  const c = clean(t.utm_campaign); const s = clean(t.utm_term); const a = clean(t.utm_content); const src = clean(t.utm_source).toLowerCase();
  const none = t.fbclid ? 'Meta ad, no tags' : 'Not from an ad';
  const nm = (x) => (x && names[x]) || x;
  const C = nm(c); const S = nm(s); const A = nm(a);
  return {
    tagged: !!(c || s || a),
    campaign: [c || none, C || none],
    adset: [[c || none, s || none].join('|'), S || none, s && c ? C : ''],
    ad: [[c || none, s || none, a || none].join('|'), A || none, a ? [S, C].filter(Boolean).join(' / ') : ''],
    label: a ? A : c ? C : none,
    source: src ? SOURCES[src] || src : none,
    ids: [['Ad', a], ['Ad set', s], ['Campaign', c]].filter((x) => isId(x[1])),
  };
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function whenLabel(iso) {
  const t = Date.parse(iso || ''); if (isNaN(t)) return '';
  const p = london(new Date(t)); const h = p.hour % 12 || 12;
  return p.weekday.slice(0, 3) + ' ' + p.d + ' ' + MONTHS[p.m - 1] + ', ' + h + ':' + String(p.minute).padStart(2, '0') + (p.hour < 12 ? 'am' : 'pm');
}
const STAGE_NAMES = ['Gave contact details', 'Answered about their teen', 'Answered start date', 'Answered invest question', 'Confirmed attendance', 'Picked a time', 'Booked'];
function outcomeLabel(r) {
  const o = outcome(r);
  if (o === 'booked') return 'Booked a call';
  if (o === 'ended') return 'Ended early: ' + (r.dqReason === 'attend' ? 'both cannot attend' : 'not in a position to invest');
  return 'Left part way';
}
function gradeJump(a) {
  const c = v.GRADES.indexOf(a.currentGrade); const t = v.GRADES.indexOf(a.targetGrade);
  if (c < 0 || t < 0) return NOT_REACHED;
  const n = c - t; return n <= 0 ? 'Same grade' : n === 1 ? '1 grade' : n === 2 ? '2 grades' : '3 or more grades';
}
function timeOf(hour) { let label = TIMES[0][1]; for (const [h, l] of TIMES) if (hour >= h) label = l; return label; }

function summarise(rows, names, visits) {
  names = names || {}; visits = visits || [];
  const ids = new Map();
  const n = rows.length;
  const booked = rows.filter((r) => outcome(r) === 'booked').length;
  const ended = rows.filter((r) => outcome(r) === 'ended').length;
  const at = (k) => rows.filter((r) => (r.step || 1) >= k || r.status === 'booked').length;
  const stages = [['Gave contact details', n], ['Answered about their teen', at(2)], ['Answered start date', at(3)], ['Answered invest question', at(4)], ['Confirmed attendance', at(5)], ['Picked a time', at(6)], ['Booked', booked]];
  const dq = { invest: rows.filter((r) => outcome(r) === 'ended' && r.dqReason === 'invest').length, attend: rows.filter((r) => outcome(r) === 'ended' && r.dqReason === 'attend').length };
  const years = {};
  const g = { campaign: group(), adset: group(), ad: group(), source: group(), day: group(), time: group(), jump: group() };
  const q = Object.fromEntries(QUESTIONS.map(([k]) => [k, group()]));
  let untagged = 0;
  for (const r of rows) {
    const a = r.answers || {};
    const y = a.yearGroup || 'Not answered'; years[y] = years[y] || { n: 0, booked: 0 }; years[y].n++; if (r.status === 'booked') years[y].booked++;
    const ad = adOf(r, names); if (!ad.tagged) untagged++;
    for (const [level, id] of ad.ids) if (!ids.has(id)) ids.set(id, { level, id, name: names[id] || '' });
    g.campaign.add(ad.campaign[0], ad.campaign[1], r);
    g.adset.add(ad.adset[0], ad.adset[1], r, ad.adset[2]);
    g.ad.add(ad.ad[0], ad.ad[1], r, ad.ad[2]);
    g.source.add(ad.source, ad.source, r);
    for (const [k] of QUESTIONS) { const ans = a[k] || NOT_REACHED; q[k].add(ans, ans, r); }
    const jump = gradeJump(a); g.jump.add(jump, jump, r);
    const when = Date.parse(r.createdAt || '');
    if (!isNaN(when)) { const p = london(new Date(when)); g.day.add(p.weekday, p.weekday, r); const t = timeOf(p.hour); g.time.add(t, t, r); }
  }
  // Visits are a daily tally per ad (see api/visit.js), grouped exactly like the people who started.
  let visitTotal = 0;
  for (const x of visits) {
    const n = Number(x.count) || 0; if (n <= 0) continue; visitTotal += n;
    const ad = adOf({ tracking: { utm_campaign: x.campaign, utm_term: x.adset, utm_content: x.ad, utm_source: x.source, fbclid: x.fromMeta ? 'y' : '' } }, names);
    for (const [level, id] of ad.ids) if (!ids.has(id)) ids.set(id, { level, id, name: names[id] || '' });
    g.campaign.visit(ad.campaign[0], ad.campaign[1], '', n); g.adset.visit(ad.adset[0], ad.adset[1], ad.adset[2], n);
    g.ad.visit(ad.ad[0], ad.ad[1], ad.ad[2], n); g.source.visit(ad.source, ad.source, '', n);
  }
  return {
    n, years, dq, untagged,
    ids: [...ids.values()].sort((x, y) => ['Ad', 'Ad set', 'Campaign'].indexOf(x.level) - ['Ad', 'Ad set', 'Campaign'].indexOf(y.level)),
    people: rows.slice().sort((x, y) => String(y.createdAt || '').localeCompare(String(x.createdAt || ''))).slice(0, 300).map((r) => ({
      when: whenLabel(r.createdAt), name: clean(r.name) || 'No name', year: (r.answers && r.answers.yearGroup) || '',
      reached: outcome(r) === 'booked' ? 'Booked' : STAGE_NAMES[Math.max(1, Math.min(6, r.step || 1)) - 1], outcome: outcomeLabel(r), ad: adOf(r, names).label,
    })),
    totals: { visits: visitTotal, startRate: visitTotal ? pct(n, visitTotal) : '', started: n, booked, ended, left: n - booked - ended, rate: pct(booked, n) },
    stages: stages.map(([label, count], i) => ({ label, count, pct: pct(count, n), fromPrev: i ? pct(count, stages[i - 1][1]) : '' })),
    campaigns: g.campaign.list(), adsets: g.adset.list(), ads: g.ad.list(), sources: g.source.list(),
    questions: QUESTIONS.map(([k, title, order]) => ({ key: k, title, rows: q[k].list(order.concat(NOT_REACHED)) }))
      .concat([{ key: 'jump', title: 'Grades they want to gain', rows: g.jump.list(['Same grade', '1 grade', '2 grades', '3 or more grades', NOT_REACHED]) }]),
    days: g.day.list(DAYS), times: g.time.list(TIMES.map((x) => x[1])),
  };
}

// ---- Page ----
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CSS = 'body{font:15px/1.45 system-ui,-apple-system,sans-serif;margin:24px auto 64px;max-width:900px;padding:0 16px;color:#16202b}'
  + 'h1{font-size:24px;margin:0}h2{font-size:18px;margin:36px 0 4px}h3{font-size:15px;margin:20px 0 0}header{display:flex;justify-content:space-between;align-items:baseline;gap:12px}'
  + 'a{color:#1d5fa8}.muted,small{color:#5b6875}small{display:block;font-size:12px}'
  + '.range{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:end;margin:16px 0 8px}.range label{display:flex;flex-direction:column;font-size:13px;color:#5b6875}'
  + 'input,button{font:inherit;padding:7px 10px;border:1px solid #c8d0d9;border-radius:6px}button{background:#16202b;color:#fff;border-color:#16202b;cursor:pointer}'
  + 'nav a{margin-right:14px;font-size:14px}.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:20px 0}'
  + '.tile{border:1px solid #dde3ea;border-radius:8px;padding:12px}.tile b{display:block;font-size:26px}.tile span{font-size:13px;color:#5b6875}'
  + '.wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;margin:8px 0}td,th{border-bottom:1px solid #dde3ea;padding:7px 8px;text-align:left;vertical-align:top}'
  + 'th{font-size:13px;color:#5b6875;font-weight:600}td:nth-child(n+2),th:nth-child(n+2){text-align:right;white-space:nowrap}td.few{color:#9aa5b1}'
  + '.note{background:#fff7e6;border:1px solid #f0d9a8;border-radius:8px;padding:10px 12px}td:first-child{min-width:160px}.names td,.names th{text-align:left!important;white-space:normal}.names td:first-child{min-width:0;white-space:nowrap}.names input{width:100%;box-sizing:border-box}details{margin:16px 0}summary{cursor:pointer;font-weight:600;color:#1d5fa8}.jump a{margin-right:14px;font-size:14px}';
const shell = (body) => '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Booking form report</title><style>' + CSS + '</style><body>' + body + '</body></html>';
const wrap = (t) => '<div class="wrap">' + t + '</div>';

function groupTable(first, rows, withVisits) {
  return wrap('<table><tr><th>' + esc(first) + '</th>' + (withVisits ? '<th>Visits</th>' : '') + '<th>Started</th>' + (withVisits ? '<th>Start rate</th>' : '') + '<th>Booked</th><th>Ended early</th><th>Left part way</th><th>Booking rate</th></tr>'
    + rows.map((x) => '<tr><td>' + esc(x.label) + (x.sub ? '<small>' + esc(x.sub) + '</small>' : '') + '</td>'
      + (withVisits ? '<td>' + x.visits + '</td>' : '') + '<td>' + x.started + '</td>' + (withVisits ? '<td' + (x.fewVisits ? ' class="few"' : '') + '>' + x.startRate + '</td>' : '') + '<td>' + x.booked + '</td><td>' + x.ended + '</td><td>' + x.left + '</td><td' + (x.few ? ' class="few"' : '') + '>' + x.rate + '</td></tr>').join('')
    + '</table>');
}
function rangeBar(r) {
  return '<form class="range" method="get"><label>From<input type="date" name="from" value="' + r.from + '"></label><label>To<input type="date" name="to" value="' + r.to + '"></label><button>View</button></form>'
    + '<nav><a href="?preset=7">Last 7 days</a><a href="?preset=30">Last 30 days</a><a href="?preset=90">Last 90 days</a><a href="?preset=month">This month</a></nav>'
    + '<p class="muted">Showing ' + longDate(r.from) + ' to ' + longDate(r.to) + ', by the day people gave their contact details (UK time).</p>';
}
function loginPage({ range: r, error } = {}) {
  return shell('<h1>Booking form report</h1><form method="post" class="range"><label>Report password<input type="password" name="key" autofocus autocomplete="current-password"></label>'
    + (r ? '<input type="hidden" name="from" value="' + r.from + '"><input type="hidden" name="to" value="' + r.to + '">' : '')
    + '<button>View</button></form>' + (error ? '<p>Wrong password.</p>' : ''));
}
function page(s, r) {
  let h = '<header><h1>Booking form report</h1><a href="?signout=1">Sign out</a></header>' + rangeBar(r);
  if (!s) return shell(h + '<p>Firebase is not connected yet, so there is nothing to report.</p>');
  if (!s.n && !s.totals.visits) return shell(h + '<p>No visits or form starts in these dates.</p>');
  const t = s.totals;
  h += '<div class="tiles">' + [['Visits', t.visits], ['Visit to start', t.startRate || '-'], ['Started', t.started], ['Booked a call', t.booked], ['Booking rate', t.rate], ['Ended early', t.ended], ['Left part way', t.left]]
    .map(([l, x]) => '<div class="tile"><b>' + x + '</b><span>' + l + '</span></div>').join('') + '</div>';
  h += '<p class="muted">Visits are landing page loads, counted from 6 Dec 2026 (Meta link previews are left out). Start rate is people who gave contact details out of visits. Booking rate is booked calls out of everyone who started. Grey rates come from fewer than ' + FEW + ' people, so treat them with care.</p>';

  h += '<p class="jump">Jump to: <a href="#ads">Ads</a><a href="#dropoff">Drop-off</a><a href="#answers">Answers</a><a href="#when">When</a><a href="#people">People</a></p>';
  h += '<h2 id="ads">Ads</h2>';
  if (s.untagged) h += '<p class="note">' + s.untagged + ' of ' + s.n + ' people came in without ad tags, so they cannot be matched to an ad. Ads need the URL parameters in Ads Manager (see the README).</p>';
  h += '<h3>By ad</h3>' + groupTable('Ad', s.ads, true) + '<h3>By ad set</h3>' + groupTable('Ad set', s.adsets, true) + '<h3>By campaign</h3>' + groupTable('Campaign', s.campaigns, true) + '<h3>By source</h3>' + groupTable('Source', s.sources, true);
  if (s.ids.length) {
    const unnamed = s.ids.filter((x) => !x.name).length;
    h += '<details' + (unnamed ? ' open' : '') + '><summary>' + (unnamed ? 'Name ' + unnamed + ' ad ID number' + (unnamed > 1 ? 's' : '') : 'Change ad names') + '</summary>'
      + '<p class="muted">Meta sent ID numbers instead of names. Paste each number into the search box in Ads Manager to see what it is, then type a name here. Names are saved for everyone who uses this report.</p>'
      + '<form method="post"><input type="hidden" name="action" value="names"><input type="hidden" name="from" value="' + r.from + '"><input type="hidden" name="to" value="' + r.to + '">'
      + wrap('<table class="names"><tr><th>Type</th><th>ID number</th><th>Name</th></tr>' + s.ids.map((x) => '<tr><td>' + x.level + '</td><td>' + x.id + '</td><td><input name="n_' + x.id + '" value="' + esc(x.name) + '" maxlength="120" placeholder="Type the name"></td></tr>').join('') + '</table>')
      + '<button>Save names</button></form></details>';
  }

  h += '<h2 id="dropoff">Where people drop off</h2>' + wrap('<table><tr><th>Stage</th><th>People</th><th>Of starters</th><th>Of the step before</th></tr>' + s.stages.map((x) => '<tr><td>' + esc(x.label) + '</td><td>' + x.count + '</td><td>' + x.pct + '</td><td>' + x.fromPrev + '</td></tr>').join('') + '</table>');
  h += wrap('<table><tr><th>Ended early because</th><th>People</th></tr><tr><td>Not in a position to invest</td><td>' + s.dq.invest + '</td></tr><tr><td>Parent and teen cannot both attend</td><td>' + s.dq.attend + '</td></tr></table>');

  h += '<h2 id="answers">How people answered</h2><div class="cols">' + s.questions.map((x) => '<div><h3>' + esc(x.title) + '</h3>' + groupTable('Answer', x.rows) + '</div>').join('') + '</div>';
  h += '<h2 id="when">When people start</h2><div class="cols"><div><h3>Day of the week</h3>' + groupTable('Day', s.days) + '</div><div><h3>Time of day</h3>' + groupTable('Time', s.times) + '</div></div>';
  h += '<h2 id="people">People</h2><p class="muted">Newest first. Find them in GrowthPilot by name.</p>'
    + wrap('<table class="names"><tr><th>Started</th><th>Name</th><th>Year</th><th>Got as far as</th><th>Outcome</th><th>Ad</th></tr>'
    + s.people.map((x) => '<tr><td>' + esc(x.when) + '</td><td>' + esc(x.name) + '</td><td>' + esc(x.year) + '</td><td>' + esc(x.reached) + '</td><td>' + esc(x.outcome) + '</td><td>' + esc(x.ad) + '</td></tr>').join('') + '</table>');
  return shell(h);
}

module.exports = { range, summarise, page, loginPage, startOfDay, london };
