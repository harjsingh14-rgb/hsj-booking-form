'use strict';
// Counts landing page visits per ad for the report. A daily tally per ad only: no cookies, no IP, nothing about the person.
const store = require('../lib/store');
const { readBody, send, str } = require('../lib/http');

// Link previews and crawlers (Meta checks every ad's link) are not visitors.
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|facebookcatalog|meta-externalagent|preview|headless|lighthouse|pingdom|uptime/i;

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const ua = String((req.headers && req.headers['user-agent']) || '');
  if (!ua || BOT.test(ua)) return send(res, 200, { ok: true, counted: false });
  const b = await readBody(req);
  let counted = false;
  try {
    counted = await store.countVisit({
      campaign: str(b.utm_campaign, 120) || '', adset: str(b.utm_term, 120) || '', ad: str(b.utm_content, 120) || '',
      source: (str(b.utm_source, 40) || '').toLowerCase(), fromMeta: b.fromMeta === true,
    });
  } catch (e) { console.error('visit count failed', e.message); }
  send(res, 200, { ok: true, counted });
};
