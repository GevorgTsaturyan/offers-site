// ─── siteStats — offer-page visits and claim clicks, per brand per day ───────
//
// Plain-text emails link straight to the brand site (no click-tracking token), so
// engagement is measured HERE instead:
//   visit — a real browser loaded the site (beacon POST /api/visit from the SPA;
//           link scanners and most bots never run the script)
//   claim — a visitor pressed "Claim offer" (GET /go/:slug), per offer
// Stored per brand domain ('primary' for the main site) and UTC day. No personal
// data: `visitor` is a one-way hash of IP + user agent + day (cannot be reversed
// and changes every day) used only to count unique visitors.

import crypto from 'node:crypto';
import db from '../db.js';

db.exec(`
  CREATE TABLE IF NOT EXISTS site_events (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    at       TEXT NOT NULL,
    day      TEXT NOT NULL,
    brand    TEXT NOT NULL,
    type     TEXT NOT NULL,          -- 'visit' | 'claim'
    path     TEXT,
    offer_id INTEGER,
    visitor  TEXT NOT NULL,
    from_email INTEGER NOT NULL DEFAULT 0   -- 1 when the visit had no web referrer (typical for a link opened from an email)
  );
  CREATE INDEX IF NOT EXISTS idx_site_events_day_brand ON site_events(day, brand, type);
`);

const BOT_UA = /bot|crawl|spider|slurp|preview|scan|headless|monitor|curl|wget|python|httpclient|facebookexternalhit|googleimageproxy/i;
export function isBot(ua) { return !ua || BOT_UA.test(ua); }

function visitorHash(req, day) {
  const secret = process.env.JWT_SECRET || 'site-stats';
  return crypto.createHash('sha256').update(`${secret}|${day}|${req.ip}|${req.get('user-agent') || ''}`).digest('hex').slice(0, 16);
}

const insert = db.prepare('INSERT INTO site_events (at, day, brand, type, path, offer_id, visitor, from_email) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');

// Returns true when recorded (bots are ignored).
export function record(req, { brand, type, path = null, offerId = null, fromEmail = false }) {
  if (isBot(req.get('user-agent'))) return false;
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  insert.run(now.toISOString(), day, brand || 'primary', type, path ? String(path).slice(0, 120) : null, offerId, visitorHash(req, day), fromEmail ? 1 : 0);
  return true;
}

// Per brand per day for the last `days` days, plus per-offer claim totals.
export function stats(days = 14) {
  const since = new Date(Date.now() - Math.max(1, Math.min(90, days)) * 86_400_000).toISOString().slice(0, 10);
  const daily = db.prepare(`
    SELECT day, brand,
           SUM(type = 'visit') visits,
           COUNT(DISTINCT CASE WHEN type = 'visit' THEN visitor END) visitors,
           SUM(type = 'visit' AND from_email = 1) visits_from_email,
           SUM(type = 'claim') claims,
           COUNT(DISTINCT CASE WHEN type = 'claim' THEN visitor END) claimers
    FROM site_events WHERE day >= ? GROUP BY day, brand ORDER BY day DESC, brand`).all(since);
  const offers = db.prepare(`
    SELECT e.brand, o.name offer, COUNT(*) claims, COUNT(DISTINCT e.visitor) claimers
    FROM site_events e JOIN offers o ON o.id = e.offer_id
    WHERE e.type = 'claim' AND e.day >= ? GROUP BY e.brand, o.id ORDER BY e.brand, claims DESC`).all(since);
  return { since, daily, offers };
}
