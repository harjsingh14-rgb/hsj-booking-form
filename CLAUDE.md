# Handover notes for Claude

Read README.md first for what the form does. This file holds the context that is not in the code.

## Who and what

- Owner: Harj, HSJ Tuition (A-Level Chemistry tutoring, sub-brand ChemMastery). Agency: KST. Appointment setter: Neha.
- Live at https://book.hsjtuition.co.uk. Vercel (Pro) auto-deploys on push to `main` of `harjsingh14-rgb/hsj-booking-form`.
- Push with `git -c push.negotiate=true push origin main`. Run `npm test` first (27 tests, fake GrowthPilot). On a Mac with no Node, `test/jsc-harness.js` runs the report tests in JavaScriptCore (command at the top of that file).
- Harj is not a developer. Explain in plain English, keep replies short, use tables, and never use em dashes.

## Rules

- Secrets (GrowthPilot key, Firebase key, Meta token, Twilio) live only in Vercel environment variables. Harj pastes them there himself. Never ask for them in chat, never commit them.
- Lead and client personal data must not go into URLs or to third parties.
- No dependencies beyond what is in package.json without a good reason. Pages are static files in `public/`, API is Node CommonJS serverless functions in `api/`.

## Next job: tracking dashboard (asked for by KST, 4 Dec 2026)

Goal: one password-protected page showing which ads perform, how people answer each question, and where they drop off, so Harj and KST can judge ads on booked calls and closes rather than cost per lead.

What already exists:

| Piece | Where | State |
|---|---|---|
| UTM and fbclid capture | `public/embed.js` (`keep` list), `public/form/index.html` (`tracking()`), `api/lead.js` | Stored with each lead |
| Per-lead record (step reached, answers, status, dqReason) | `lib/store.js` (Firestore) | Working if `FIREBASE_SERVICE_ACCOUNT` is set in Vercel. Check this first |
| Report | `api/report.js` + `lib/report.js` at `/api/report`, password `REPORT_KEY` | Date range; by ad, ad set, campaign, source; answer breakdowns; day and time; funnel |
| Meta pixel | Dataset "HSJ Tuition", ID 1188195826961883 | Browser PageView and Schedule fire only after cookie consent (most visitors skip the bar). Server Schedule events are ON since 9 Dec 2026: `META_ACCESS_TOKEN` is set in Vercel, after ad account 594545389225874 was claimed into the "hsjtuition" business portfolio (permanent; KST Marketing is a partner there). The report shows on/off under the date bar. Not yet confirmed with a real booking in Events Manager |

What to build, in rough order:

1. DONE 4 Dec 2026: KST set `utm_source=meta&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{ad.name}}&utm_term={{adset.name}}`. Check the Meta ads carry UTMs that name the campaign, ad set and ad (for example `utm_campaign={{campaign.name}}&utm_content={{ad.name}}&utm_term={{adset.name}}`). If they do not, give Harj the exact URL parameters to paste into each ad. Without this nothing can be attributed.
2. DONE 4 Dec 2026 (`lib/report.js`, `api/report.js`, cookie sign-in for 7 days). Extend the report: started, booked, ended-early and booking rate by campaign, ad set and ad; answer breakdowns (year group, current grade, target grade, start date, invest, attend); time of day and day of week; date range picker.
3. Outcomes after booking: showed, no-show, closed, revenue. These live in GrowthPilot (appointment status and opportunities). Either pull them through the GrowthPilot API by contact, or let Harj mark them in the dashboard. The workflow API is not enabled for this location, so do not rely on it.
4. Optional: ad spend per ad, typed in or uploaded as a CSV export from Ads Manager, to show cost per booked call and cost per close.

## Funnel background worth knowing

- Two Meta campaigns run side by side: the older instant-form "Leads Campaign" (leads land in GrowthPilot, Neha calls them) and "Book a Call | Website" (launched 2 Dec 2026 at £20/day, raised to £50/day on 4 Dec, sends traffic here, optimises on Schedule).
- Tags set by the form: `booking-form-started`, `booking-form-booked`, `booking-form-dq`, `bf-year-*`.
- `/booked/` is the thank-you page for people who self-book. `/call` is the same page for families Neha books by phone (no booking time shown).
- Texts were failing about half the time (Twilio error 30024) until the number was swapped on 2 Dec 2026. Show-rate data before that date is unreliable.
- An exam board question was added then reverted (commit 540e502). To bring it back: `git revert 540e502`.
- Buyer profile from discovery calls: Year 13 or resit, a near miss on the grade, a deadline, and the paying parent (often Dad) on the call. Families budgeting £150 to £200 a month do not close. Useful when deciding what the dashboard should highlight.
