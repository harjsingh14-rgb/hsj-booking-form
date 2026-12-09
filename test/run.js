'use strict';
// Runs the server logic against a fake GrowthPilot and Meta. No network, no real data.
const assert = require('assert');
process.env.GHL_API_KEY = 'test-key'; process.env.GHL_LOCATION_ID = 'loc1'; process.env.GHL_CALENDAR_ID = 'cal1';
process.env.FORM_SECRET = 'test-secret'; process.env.META_PIXEL_ID = '123'; process.env.META_ACCESS_TOKEN = 'tok';
process.env.BOOKING_WINDOW_HOURS = '48'; process.env.MIN_NOTICE_HOURS = '2';

const calls = []; let freeSlots = {}; let apptStatus = 200; let splitContact = false; let upsertStatus = 200; let tagStatus = 200;
global.fetch = async (url, opts = {}) => {
  const u = new URL(String(url)); const body = opts.body ? JSON.parse(opts.body) : null;
  calls.push({ method: opts.method || 'GET', host: u.host, path: u.pathname, query: Object.fromEntries(u.searchParams), body, headers: opts.headers || {} });
  const json = (status, data) => ({ ok: status < 300, status, text: async () => JSON.stringify(data) });
  if (u.host === 'graph.facebook.com') return json(200, { events_received: 1 });
  if (u.pathname === '/contacts/upsert') {
    if (upsertStatus !== 200) return json(upsertStatus, { message: 'nope' });
    if (splitContact && body.email && body.phone) return json(400, { message: 'This location does not allow duplicated contacts.' });
    return json(200, { new: !splitContact, contact: { id: splitContact ? 'c-email' : 'c1' } });
  }
  if (u.pathname.endsWith('/tags') && tagStatus !== 200) return json(tagStatus, { message: 'no scope' });
  if (u.pathname.endsWith('/free-slots')) return json(200, freeSlots);
  if (u.pathname === '/calendars/events/appointments') return json(apptStatus, apptStatus === 200 ? { id: 'a1' } : { message: 'The slot you have selected is no longer available.' });
  return json(200, {});
};
function run(handler, { method = 'POST', body, headers = {}, url } = {}) {
  return new Promise((resolve) => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(text) { let data = text; try { data = JSON.parse(text); } catch (e) {} resolve({ status: this.statusCode, data, headers: this.headers }); } };
    handler({ method, body, headers, url }, res);
  });
}
const v = require('../lib/validate'); const slots = require('../lib/slots'); const token = require('../lib/token');
const lead = require('../api/lead'); const progress = require('../api/progress'); const slotsApi = require('../api/slots'); const book = require('../api/book'); const report = require('../api/report');
const good = { teenName: 'Aman', yearGroup: 'Year 12', currentGrade: 'D', targetGrade: 'A', start: v.START[0], invest: v.INVEST[0], attend: v.ATTEND[0] };
const tests = []; const test = (name, fn) => tests.push([name, fn]);

test('phone numbers are checked and tidied', () => {
  assert.equal(v.cleanPhone('07700 900123').value, '+447700900123');
  assert.equal(v.cleanPhone('+44 (0)7700 900123').value, '+447700900123');
  assert.equal(v.cleanPhone('447700900123').value, '+447700900123');
  assert.equal(v.cleanPhone('0121 496 0000').value, '+441214960000');
  assert.equal(v.cleanPhone('12345').ok, false);
  assert.equal(v.cleanPhone('07777777777').ok, false);
  assert.equal(v.cleanPhone('+919876543210').value, '+919876543210');
});
test('emails are checked, common typos caught', () => {
  assert.equal(v.cleanEmail(' Parent@Example.co.uk ').value, 'parent@example.co.uk');
  assert.equal(v.cleanEmail('parent@gmial.com').ok, false);
  assert.equal(v.cleanEmail('parent@gmail.con').ok, false);
  assert.equal(v.cleanEmail('parent@gmail').ok, false);
});
test('target grade cannot be below current grade', () => {
  assert.equal(v.validateTeen({ ...good, currentGrade: 'B', targetGrade: 'C' }).ok, false);
  assert.equal(v.validateTeen({ ...good, currentGrade: 'B', targetGrade: 'B' }).ok, true);
  assert.equal(v.validateTeen({ ...good, currentGrade: 'U', targetGrade: 'A*' }).ok, true);
});
test('Year 12 is not screened out; only invest and attendance end the form', () => {
  assert.equal(v.disqualified(good), null);
  assert.equal(v.disqualified({ ...good, invest: 'Not right now' }), 'invest');
  assert.equal(v.disqualified({ ...good, attend: 'No' }), 'attend');
});
test('slots outside the 2 hour notice and 48 hour window are hidden', () => {
  const now = Date.parse('2026-11-26T09:00:00Z'); const iso = (h) => new Date(now + h * 3600e3).toISOString();
  const list = slots.filter(slots.flatten({ '2026-11-26': { slots: [iso(1), iso(3)] }, '2026-11-28': { slots: [iso(47), iso(49)] }, traceId: 'x' }), now);
  assert.deepEqual(list, [iso(3), iso(47)]);
  assert.equal(slots.group(list).length, 2);
});
test('a nearly full diary widens the picker to 72 hours; a healthy one stays at 48', () => {
  const now = Date.parse('2026-11-26T09:00:00Z'); const iso = (h) => new Date(now + h * 3600e3).toISOString();
  assert.deepEqual(slots.offer([iso(1), iso(13), iso(53), iso(55), iso(80)], now), [iso(13), iso(53), iso(55)]);
  assert.deepEqual(slots.offer([iso(5), iso(13), iso(30), iso(53)], now), [iso(5), iso(13), iso(30)]);
});
test('times show in UK time across the clock change', () => {
  assert.equal(slots.timeLabel('2026-07-01T15:00:00Z'), '4:00 pm');
  assert.equal(slots.timeLabel('2026-12-01T15:00:00Z'), '3:00 pm');
});
test('tampered or expired sessions are rejected', () => {
  const t = token.sign({ sid: 's', cid: 'c1' });
  assert.equal(token.verify(t).cid, 'c1');
  assert.equal(token.verify(t.slice(0, -2) + 'xx'), null);
  assert.equal(token.verify(token.sign({ sid: 's' }, -1)), null);
});
let tok;
test('step 1 saves the contact straight away and tags it started', async () => {
  calls.length = 0;
  const bad = await run(lead, { body: { name: 'A', email: 'nope', phone: '1' } });
  assert.equal(bad.status, 400); assert.ok(bad.data.errors.email && bad.data.errors.phone && bad.data.errors.name); assert.equal(calls.length, 0);
  const r = await run(lead, { body: { name: 'Test Parent', email: 'parent@example.com', phone: '07700 900123' } });
  assert.equal(r.status, 200); tok = r.data.token; assert.ok(token.verify(tok));
  const up = calls.find((c) => c.path === '/contacts/upsert');
  assert.equal(up.body.phone, '+447700900123'); assert.equal(up.body.locationId, 'loc1'); assert.equal(up.headers.Authorization, 'Bearer test-key');
  assert.deepEqual(calls.find((c) => c.path === '/contacts/c1/tags').body.tags, ['booking-form-started']);
});
test('email on one contact and phone on another still gets through, matched on email with the phone noted', async () => {
  calls.length = 0; splitContact = true;
  const r = await run(lead, { body: { name: 'Test Parent', email: 'parent@example.com', phone: '07700 900123' } });
  splitContact = false;
  assert.equal(r.status, 200); assert.equal(token.verify(r.data.token).cid, 'c-email');
  const ups = calls.filter((c) => c.path === '/contacts/upsert'); assert.equal(ups.length, 2); assert.ok(ups[1].body.email && !ups[1].body.phone);
  assert.ok(calls.find((c) => c.path === '/contacts/c-email/notes').body.body.includes('+447700900123'));
});
test('a tagging failure does not block the parent; a save failure shows a code', async () => {
  tagStatus = 403; let r = await run(lead, { body: { name: 'Test Parent', email: 'parent@example.com', phone: '07700 900123' } }); tagStatus = 200;
  assert.equal(r.status, 200);
  upsertStatus = 401; r = await run(lead, { body: { name: 'Test Parent', email: 'parent@example.com', phone: '07700 900123' } }); upsertStatus = 200;
  assert.equal(r.status, 502); assert.equal(r.data.ref, 'C401');
});
test('bots that fill the hidden field never reach the CRM', async () => {
  calls.length = 0;
  await run(lead, { body: { name: 'Bot', email: 'b@example.com', phone: '07700900123', company: 'x' } });
  assert.equal(calls.length, 0);
});
test('year group is tagged; "Not right now" tags disqualified and drops the started tag', async () => {
  calls.length = 0;
  let r = await run(progress, { body: { token: tok, step: 2, answers: { teenName: 'Aman', yearGroup: 'Year 12', currentGrade: 'D', targetGrade: 'A' } } });
  assert.equal(r.data.disqualified, null);
  assert.deepEqual(calls.find((c) => c.method === 'POST' && c.path === '/contacts/c1/tags').body.tags, ['bf-year-12']);
  calls.length = 0;
  r = await run(progress, { body: { token: tok, step: 4, answers: { ...good, attend: undefined, invest: 'Not right now' } } });
  assert.equal(r.data.disqualified, 'invest');
  assert.ok(calls.some((c) => c.method === 'POST' && c.body.tags && c.body.tags[0] === 'booking-form-dq'));
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.body.tags[0] === 'booking-form-started'));
  assert.ok(calls.some((c) => c.path === '/contacts/c1/notes'));
  assert.equal((await run(progress, { body: { token: 'bad', answers: {} } })).status, 401);
});
test('booking creates the appointment, tags booked and sends a hashed Schedule event', async () => {
  const start = new Date(Math.ceil((Date.now() + 5 * 3600e3) / 3600e3) * 3600e3).toISOString();
  freeSlots = { d: { slots: [start] } }; calls.length = 0;
  const s = await run(slotsApi, { method: 'GET' });
  assert.equal(s.data.days[0].slots[0].iso, start);
  const fs = calls.find((c) => c.path === '/calendars/cal1/free-slots'); assert.equal(fs.query.timezone, 'Europe/London');
  const r = await run(book, { body: { token: tok, answers: good, startTime: start, fbc: 'fb.1.1.abc' }, headers: { 'user-agent': 'UA', 'x-forwarded-for': '203.0.113.5, 10.0.0.1' } });
  assert.equal(r.status, 200); assert.ok(r.data.when.includes(' at '));
  const ap = calls.find((c) => c.path === '/calendars/events/appointments');
  assert.equal(ap.body.contactId, 'c1'); assert.equal(ap.body.calendarId, 'cal1'); assert.equal(ap.body.startTime, start); assert.ok(!ap.body.ignoreFreeSlotValidation);
  assert.ok(calls.some((c) => c.body && c.body.tags && c.body.tags[0] === 'booking-form-booked'));
  const m = calls.find((c) => c.host === 'graph.facebook.com');
  const ev = m.body.data[0]; assert.equal(ev.event_name, 'Schedule'); assert.equal(ev.event_id, r.data.eventId);
  assert.match(ev.user_data.em[0], /^[a-f0-9]{64}$/); assert.equal(ev.user_data.client_ip_address, '203.0.113.5');
  assert.ok(!JSON.stringify(m.body).includes('parent@example.com'));
});
test('a slot that is taken, too soon, or too far ahead cannot be booked', async () => {
  const soon = new Date(Date.now() + 3600e3).toISOString(); const far = new Date(Date.now() + 96 * 3600e3).toISOString(); const ok = new Date(Date.now() + 6 * 3600e3).toISOString();
  freeSlots = { d: { slots: [soon, far] } };
  for (const st of [soon, far, ok]) assert.equal((await run(book, { body: { token: tok, answers: good, startTime: st } })).status, 409);
  freeSlots = { d: { slots: [ok] } }; apptStatus = 400;
  assert.equal((await run(book, { body: { token: tok, answers: good, startTime: ok } })).status, 409);
  apptStatus = 200;
});
test('someone who said "Not right now" cannot book by skipping ahead', async () => {
  const ok = new Date(Date.now() + 6 * 3600e3).toISOString(); freeSlots = { d: { slots: [ok] } }; calls.length = 0;
  const r = await run(book, { body: { token: tok, answers: { ...good, invest: 'Not right now' }, startTime: ok } });
  assert.equal(r.status, 400); assert.ok(!calls.some((c) => c.path === '/calendars/events/appointments'));
});
test('report needs the password and counts drop-off', async () => {
  process.env.REPORT_KEY = 'secret';
  assert.equal((await run(report, { body: { key: 'wrong!' } })).status, 401);
  const s = report.summarise([{ step: 1 }, { step: 4, dqReason: 'invest', answers: { yearGroup: 'Year 13' } }, { step: 7, status: 'booked', answers: { yearGroup: 'Year 12' } }]);
  assert.equal(s.stages[0].count, 3); assert.equal(s.stages[6].count, 1); assert.equal(s.stages[1].fromPrev, '67%'); assert.equal(s.stages[0].fromPrev, ''); assert.equal(s.dq.invest, 1); assert.equal(s.years['Year 12'].booked, 1);
});
test('report dates follow UK time across the clock change; presets and bad dates are handled', () => {
  const R = require('../lib/report');
  assert.deepEqual(R.range({ from: '2026-07-01', to: '2026-07-01' }), { from: '2026-07-01', to: '2026-07-01', start: '2026-06-30T23:00:00.000Z', end: '2026-07-01T23:00:00.000Z' });
  assert.equal(R.range({ from: '2026-12-01', to: '2026-12-01' }).start, '2026-12-01T00:00:00.000Z');
  assert.equal(R.range({ from: '2026-10-25', to: '2026-10-25' }).end, '2026-10-26T00:00:00.000Z');
  const now = Date.parse('2026-12-04T12:00:00Z');
  assert.equal(R.range({ preset: '7' }, now).from, '2026-11-28');
  assert.equal(R.range({ preset: 'month' }, now).from, '2026-12-01');
  assert.equal(R.range({ from: 'nonsense' }, now).from, '2026-11-05');
  assert.equal(R.range({ from: '2026-12-10', to: '2026-12-01' }, now).from, '2026-12-01');
});
test('report splits starts and bookings by campaign, ad set and ad, and counts untagged clicks', () => {
  const tag = (ad, adset) => ({ utm_source: 'meta', utm_campaign: 'Book a Call', utm_term: adset, utm_content: ad });
  const s = report.summarise([
    { step: 7, status: 'booked', tracking: tag('Mock grade', 'Parents UK') },
    { step: 4, status: 'disqualified', dqReason: 'invest', tracking: tag('Mock grade', 'Parents UK') },
    { step: 2, tracking: tag('Mock grade', 'Parents UK') },
    { step: 7, status: 'booked', tracking: tag('Mock grade', 'Lookalike') },
    { step: 1, tracking: { fbclid: 'abc' } },
    { step: 1 },
  ]);
  assert.deepEqual(s.totals, { visits: 0, startRate: '', started: 6, booked: 2, ended: 1, left: 3, rate: '33%' });
  assert.equal(s.untagged, 2);
  const ad = s.ads.find((x) => x.label === 'Mock grade' && x.sub === 'Parents UK / Book a Call');
  assert.deepEqual([ad.started, ad.booked, ad.ended, ad.left, ad.rate], [3, 1, 1, 1, '33%']);
  assert.equal(s.ads.filter((x) => x.label === 'Mock grade').length, 2, 'same ad name in two ad sets stays separate');
  assert.equal(s.campaigns.find((x) => x.label === 'Book a Call').started, 4);
  assert.ok(s.campaigns.some((x) => x.label === 'Meta ad, no tags') && s.campaigns.some((x) => x.label === 'Not from an ad'));
  assert.equal(s.sources[0].label, 'Meta');
  assert.deepEqual(s.ads.filter((x) => !x.sub).map((x) => [x.label, x.started]).sort(), [['Meta ad, no tags', 1], ['Not from an ad', 1]]);
});
test('report breaks down answers, grade jump, day and time in UK time', () => {
  const s = report.summarise([
    { step: 7, status: 'booked', createdAt: '2026-12-07T19:30:00.000Z', answers: good },
    { step: 3, createdAt: '2026-07-06T08:30:00.000Z', answers: { yearGroup: 'Year 13', currentGrade: 'B', targetGrade: 'A' } },
  ]);
  const yr = s.questions.find((x) => x.key === 'yearGroup').rows;
  assert.deepEqual(yr.map((x) => x.label), ['Year 12', 'Year 13']);
  const inv = s.questions.find((x) => x.key === 'invest').rows;
  assert.deepEqual(inv.map((x) => [x.label, x.started]), [[v.INVEST[0], 1], ['Left before this question', 1]]);
  assert.deepEqual(s.questions.find((x) => x.key === 'jump').rows.map((x) => x.label), ['1 grade', '3 or more grades']);
  assert.deepEqual(s.days.map((x) => x.label), ['Monday']);
  assert.equal(s.days[0].started, 2);
  assert.deepEqual(s.times.map((x) => x.label), ['9am to 12pm', '6pm to 9pm'], '08:30 UTC in July is 9:30 UK time');
});
test('report sign-in: right password sets a cookie that opens the report; no contact details on the page; ad names need sign-in', async () => {
  process.env.REPORT_KEY = 'secret';
  const login = await run(report, { method: 'GET', url: '/api/report' });
  assert.ok(String(login.data).includes('<p id="caps" class="note" hidden>Caps Lock is on.</p>'), 'sign-in page warns about Caps Lock');
  const r = await run(report, { body: { key: 'secret', from: '2026-11-01', to: '2026-11-30' } });
  assert.equal(r.status, 303); assert.equal(r.headers.Location, '/api/report?from=2026-11-01&to=2026-11-30');
  const c = r.headers['Set-Cookie']; assert.match(c, /^hsj_report=[a-f0-9]{64}; Path=\/api\/report; HttpOnly; Secure/);
  const signedIn = await run(report, { method: 'GET', url: '/api/report?preset=7', headers: { cookie: c.split(';')[0] } });
  assert.ok(signedIn.data.includes('Firebase is not connected'));
  const out = await run(report, { method: 'GET', url: '/api/report', headers: { cookie: 'hsj_report=' + 'a'.repeat(64) } });
  assert.ok(out.data.includes('Report password') && !out.data.includes('Firebase'));
  const R = require('../lib/report');
  const html = R.page(R.summarise([{ name: 'Test Parent', email: 'parent@example.com', step: 2, tracking: { utm_content: '<b>x</b>' } }]), R.range({}));
  assert.ok(html.includes('Test Parent') && !html.includes('parent@example.com') && html.includes('&lt;b&gt;x'));
  const noCookie = await run(report, { body: { action: 'names', n_900000000000000003: 'Mock grade' } });
  assert.equal(noCookie.status, 401);
  const saved = await run(report, { body: { action: 'names', n_900000000000000003: 'Mock grade', from: '2026-12-01', to: '2026-12-06' }, headers: { cookie: c.split(';')[0] } });
  assert.equal(saved.status, 303); assert.equal(saved.headers.Location, '/api/report?from=2026-12-01&to=2026-12-06#ads');
});
test('report shows typed names for Meta ID numbers and lists people newest first, without contact details', () => {
  const ids = { utm_source: 'fb', utm_campaign: '900000000000000001', utm_term: '900000000000000002', utm_content: '900000000000000003' };
  const rows = [
    { name: 'First Parent', email: 'a@example.com', phone: '+447700900001', step: 1, createdAt: '2026-12-05T19:42:00.000Z', tracking: ids },
    { name: 'Second Parent', step: 7, status: 'booked', createdAt: '2026-12-06T09:05:00.000Z', answers: { yearGroup: 'Year 13' }, tracking: ids },
  ];
  let s = report.summarise(rows, {});
  assert.equal(s.ids.length, 3); assert.deepEqual(s.ids.map((x) => x.level), ['Ad', 'Ad set', 'Campaign']);
  assert.equal(s.ads[0].label, '900000000000000003');
  s = report.summarise(rows, { '900000000000000003': 'Mock grade video', '900000000000000001': 'Book a Call' });
  assert.equal(s.ads[0].label, 'Mock grade video'); assert.equal(s.ads[0].sub, '900000000000000002 / Book a Call');
  assert.equal(s.campaigns[0].label, 'Book a Call'); assert.equal(s.ids.find((x) => x.level === 'Ad').name, 'Mock grade video');
  assert.deepEqual(s.people.map((x) => [x.name, x.when, x.reached, x.outcome, x.ad]), [
    ['Second Parent', 'Sun 6 Dec, 9:05am', 'Booked', 'Booked a call', 'Mock grade video'],
    ['First Parent', 'Sat 5 Dec, 7:42pm', 'Gave contact details', 'Left part way', 'Mock grade video'],
  ]);
  const R = require('../lib/report');
  const html = R.page(s, R.range({}));
  assert.ok(html.includes('First Parent') && !html.includes('a@example.com') && !html.includes('7700900001'));
});
test('visits are counted for people, not link previews, and never block the page', async () => {
  const visit = require('../api/visit');
  assert.equal((await run(visit, { method: 'GET' })).status, 405);
  const bot = await run(visit, { body: { utm_content: '123456' }, headers: { 'user-agent': 'facebookexternalhit/1.1' } });
  assert.equal(bot.status, 200); assert.equal(bot.data.counted, false);
  const person = await run(visit, { body: { utm_content: '123456', fromMeta: true }, headers: { 'user-agent': 'Mozilla/5.0 (iPhone)' } });
  assert.equal(person.status, 200); assert.equal(person.data.counted, false, 'no Firebase in tests, so nothing is stored');
});
test('report shows visits and start rate per ad, including ads with visits but no starts', () => {
  const ids = { utm_campaign: '111111', utm_term: '222222', utm_content: '333333' };
  const s = report.summarise([{ step: 1, tracking: ids }, { step: 7, status: 'booked', tracking: ids }], { 333333: 'Video 1' }, [
    { day: '2026-12-06', campaign: '111111', adset: '222222', ad: '333333', source: 'fb', fromMeta: true, count: 40 },
    { day: '2026-12-06', campaign: '111111', adset: '222222', ad: '444444', source: 'fb', fromMeta: true, count: 10 },
    { day: '2026-12-06', campaign: '', adset: '', ad: '', source: '', fromMeta: false, count: 5 },
  ]);
  assert.equal(s.totals.visits, 55); assert.equal(s.totals.startRate, '4%');
  const v1 = s.ads.find((x) => x.label === 'Video 1'); assert.deepEqual([v1.visits, v1.started, v1.startRate], [40, 2, '5%']);
  const v2 = s.ads.find((x) => x.label === '444444'); assert.deepEqual([v2.visits, v2.started, v2.startRate], [10, 0, '0%']);
  assert.ok(s.ids.some((x) => x.id === '444444'), 'an ad seen only in visits can still be named');
  assert.equal(s.campaigns.find((x) => x.label === 'Not from an ad').visits, 5);
  const R = require('../lib/report');
  assert.ok(R.page(s, R.range({})).includes('<th>Visits that gave details</th>'));
  assert.ok(R.page(report.summarise([], {}, [{ ad: '1', count: 3 }]), R.range({})).includes('<th>Visits</th>'), 'visits alone still show the report');
});
test('report summary is in plain English and the copy for KST never includes names', () => {
  const R = require('../lib/report');
  const tag = (ad) => ({ utm_source: 'meta', utm_campaign: 'Book a Call', utm_term: 'Parents', utm_content: ad });
  const rows = [
    { name: 'First Parent', step: 1, tracking: tag('Video 1') }, { name: 'Second Parent', step: 1, tracking: tag('Video 1') },
    { name: 'Third Parent', step: 7, status: 'booked', tracking: tag('Video 1') }, { name: 'Fourth Parent', step: 4, status: 'disqualified', dqReason: 'invest', tracking: tag('Video 2') },
  ];
  const s = report.summarise(rows, {}, [{ campaign: 'Book a Call', adset: 'Parents', ad: 'Video 1', source: 'meta', count: 60 }, { campaign: 'Book a Call', adset: 'Parents', ad: 'Video 3', source: 'meta', count: 25 }]);
  const p = R.plain(s, { from: '2026-12-06', to: '2026-12-07' });
  assert.equal(p.lines[0], '85 visits to the booking page. 4 people gave their details (5% of visits) and 1 booked a call (25% of those who gave details).');
  assert.ok(p.lines.includes('Most bookings came from "Video 1": 1 booked out of 3 people who gave details.'));
  assert.ok(p.lines.includes('"Video 3" had 25 visits but nobody gave their details.'));
  assert.ok(p.lines.includes('The biggest drop is after giving their details, before the questions about their teen: 2 of 4 stopped there.'));
  assert.ok(p.copy.startsWith('Booking form, 6 Dec 2026 to 7 Dec 2026') && p.copy.includes('- Video 1: 60 visits, 3 gave details, 1 booked'));
  assert.ok(!/Parent/.test(p.copy), 'no names in the copy');
  const withIds = R.plain(report.summarise([{ step: 1, tracking: { utm_content: '900000000000000003' } }], {}, []), { from: '2026-12-06', to: '2026-12-06' });
  assert.ok(withIds.lines.some((x) => x.startsWith('Some ads show as ID numbers')) && !withIds.copy.includes('Name them under Ads'));
  assert.ok(!p.copy.includes('\u2014') && !p.lines.join(' ').includes('\u2014'), 'no em dashes');
});
test('known Meta ID numbers show as names without anyone typing them, and a typed name wins', () => {
  const ids = { utm_source: 'fb', utm_campaign: '120255060996660184', utm_term: '120255060996680184', utm_content: '120255061548160184' };
  let s = report.summarise([{ step: 1, tracking: ids }], {});
  assert.equal(s.ads[0].label, 'Sep 26 Video Ad 1'); assert.equal(s.campaigns[0].label, 'Book a Call, Website');
  assert.ok(s.ids.every((x) => x.name), 'nothing left to name');
  s = report.summarise([{ step: 7, status: 'booked', tracking: { utm_content: '120255060996670184' } }, { step: 1, tracking: { utm_content: '120255061590350184' } }], {});
  assert.deepEqual(s.ads.map((x) => x.label).sort(), ['July 26 Video Ad 2', 'Sep 26 Video Ad 3']);
  s = report.summarise([{ step: 1, tracking: ids }], { '120255061548160184': 'Video 1' });
  assert.equal(s.ads[0].label, 'Video 1');
});
test('report says whether bookings reach Meta from the server, without showing the token', () => {
  const R = require('../lib/report');
  const s = report.summarise([{ step: 1, tracking: {} }], {}, []);
  delete process.env.META_ACCESS_TOKEN; process.env.META_PIXEL_ID = '123456';
  assert.ok(R.page(s, R.range({})).includes('from the server: <b>off</b>'));
  process.env.META_ACCESS_TOKEN = 'tok_secret_value';
  const on = R.page(s, R.range({}));
  assert.ok(on.includes('from the server: <b>on</b>') && !on.includes('tok_secret_value'));
  delete process.env.META_ACCESS_TOKEN; delete process.env.META_PIXEL_ID;
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('PASS  ' + name); } catch (e) { failed++; console.log('FAIL  ' + name + '\n      ' + (e.message || e).toString().split('\n')[0]); }
  }
  console.log('\n' + (tests.length - failed) + ' of ' + tests.length + ' passed');
  process.exit(failed ? 1 : 0);
})();
