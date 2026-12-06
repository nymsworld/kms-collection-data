// What strong Standard Pokémon decks play (owner's plan, Dec 4 2026: kms-collection docs/ideas/deck-upgrades.md, phase
// 3), from Limitless's open tournament API (play.limitlesstcg.com/api; no key: owner's choice, only the keyless
// endpoints, at most 50 calls in 5 minutes as its RateLimit header says). Published as meta-pokemon.json, which the app
// downloads only with Settings → Decks → "Suggest upgrades" on.
//
// 1. Finished online Standard tournaments of 32+ players (not "BANLIST" / GLC events: other formats) in the window:
//    the last 4 weeks, starting over when a new Standard set comes out (owner's choice). Each one's standings (every
//    player's list, placing, record, Limitless's archetype) are read once and kept in .cache/meta/lists.json (kept
//    between nights by actions/cache like the picture copies; never published).
// 2. Each list line (printed set code + number + name) → our English card → its `fx` (scripts/card-text.mjs), so
//    every printing of a card counts as one; codes are learned from the lists (the set where that number has that
//    name), basic Energy by type. A line no card matches is counted by its name.
// 3. Per archetype (10+ lists): each card's inclusion, usual count, and lift (how much more often lists with a winning
//    record or a top placing play it); newer weeks weigh more. Substitutes: cards that fill the same slot in an
//    archetype (rarely together, played with the same other cards). Roles: from the card text.
import fs from 'node:fs';
import path from 'node:path';

const API = 'https://play.limitlesstcg.com/api/';
const UA = { 'User-Agent': 'kms-collection-data-build' };
const CACHE_VERSION = 1;
const DAY = 86400000;
const MIN_PLAYERS = 32;
const OTHER_FORMATS = /\b(banlist|ban list|glc|gym leader|retro|expanded|unlimited|theme deck)\b/i;
const MAX_NEW = 300;          // tournaments read in one night at most (the first night reads the whole window)
const MIN_LISTS = 10;         // an archetype is published from this many lists (the app shows numbers from 30)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function norm(s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ''); }
function numKey(n) { return String(n || '').split('/')[0].toLowerCase().replace(/[^a-z0-9]+/g, '').replace(/^0+(?=\d)/, ''); }
function baseName(n) { return norm(String(n || '').replace(/\s*[\[(].*$/, '').replace(/\s+-\s+.*$/, '')); }
const ENERGY_TYPES = { g: 'grass', r: 'fire', w: 'water', l: 'lightning', p: 'psychic', f: 'fighting', d: 'darkness', m: 'metal', y: 'fairy' };
// "Basic {R} Energy", "Basic Fire Energy", "Fire Energy" → 'energy:fire' (the app uses the same key)
function basicEnergy(name) {
  let m = /^basic \{([a-z])\} energy$/i.exec(name);
  if (m) return ENERGY_TYPES[m[1].toLowerCase()] ? 'energy:' + ENERGY_TYPES[m[1].toLowerCase()] : null;
  m = /^(?:basic )?(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy) energy$/i.exec(String(name || '').trim());
  return m ? 'energy:' + m[1].toLowerCase() : null;
}

// ---- Limitless, politely ----
let left = 50, resetAt = 0, calls = 0;
async function api(p) {
  if (left <= 1 && Date.now() < resetAt) await sleep(resetAt - Date.now() + 1500);
  for (let i = 0; ; i++) {
    const res = await fetch(API + p, { headers: UA, signal: AbortSignal.timeout(60000) }).catch((e) => ({ ok: false, status: 0, e }));
    calls++;
    // RateLimit: "50-in-5min"; r=<left>; t=<seconds to reset>
    const rl = res.headers && res.headers.get('ratelimit');
    const m = rl && /r=(\d+);\s*t=(\d+)/.exec(rl);
    if (m) { left = +m[1]; resetAt = Date.now() + +m[2] * 1000; }
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500 || res.status === 0) && i < 4) { await sleep(res.status === 429 ? Math.max(60000, resetAt - Date.now() + 1500) : 10000 * (i + 1)); continue; }
    throw new Error(API + p + ' answered ' + (res.status || (res.e && res.e.message)));
  }
}

// The window's first day: 4 weeks ago, or the newest Standard set's release if later (the meta starts over with it)
function windowStart(sets, formats, now) {
  const marks = (formats && formats.standard && formats.standard.marks) || [];
  const today = new Date(now).toISOString().slice(0, 10);
  let newest = '', newestName = '';
  for (const s of sets) {
    if (s.game !== 'pokemon' || s.lang !== 'en' || !s.date || s.date > today || /promo|energ|jumbo|prize|deck|collection|celebration/i.test(s.name)) continue;
    const cards = s.cards.filter((c) => !c.sd);
    if (cards.length < 60 || !cards.some((c) => c.rg && marks.includes(c.rg))) continue;
    if (s.date > newest) { newest = s.date; newestName = s.name; }
  }
  const fourWeeks = new Date(now - 28 * DAY).toISOString().slice(0, 10);
  return newest > fourWeeks ? { from: newest, reason: 'since ' + newestName + ' came out' } : { from: fourWeeks, reason: 'the last 4 weeks' };
}

// ---- Matching list lines to our cards ----
function cardIndex(sets) {
  const byNameNo = new Map(), bySetNo = new Map(), fxName = {};
  for (const s of sets) {
    if (s.game !== 'pokemon' || s.lang !== 'en' || /jumbo|oversize/i.test(s.name)) continue;
    for (const c of s.cards) {
      if (c.sd) continue;
      const k = baseName(c.n) + '|' + numKey(c.no);
      if (!byNameNo.has(k)) byNameNo.set(k, []);
      byNameNo.get(k).push([s.key, c]);
      bySetNo.set(s.key + '|' + numKey(c.no), c);
      if (c.fx && !fxName[c.fx]) fxName[c.fx] = String(c.n).replace(/\s*[\[(].*$/, '').trim();
    }
  }
  return { byNameNo, bySetNo, fxName };
}
// Printed code → our set key: the set where most of that code's lines find a card with that number and name
function learnCodes(lists, idx) {
  const votes = {};
  lists.forEach((l) => l.cards.forEach(([, code, num, name]) => {
    if (!code) return;
    const hits = idx.byNameNo.get(baseName(name) + '|' + numKey(num)) || [];
    const keys = new Set(hits.map((h) => h[0]));
    keys.forEach((k) => { votes[code] = votes[code] || {}; votes[code][k] = (votes[code][k] || 0) + 1 / keys.size; });
  }));
  const codes = {};
  Object.keys(votes).forEach((code) => { codes[code] = Object.keys(votes[code]).sort((a, b) => votes[code][b] - votes[code][a])[0]; });
  return codes;
}
function lineKey([, code, num, name], idx, codes) {
  const e = basicEnergy(name);
  if (e) return e;
  const c = codes[code] && idx.bySetNo.get(codes[code] + '|' + numKey(num));
  if (c && c.fx && baseName(c.n) === baseName(name)) return c.fx;
  // Else the same name and number anywhere, when every such card is the same card
  const hits = (idx.byNameNo.get(baseName(name) + '|' + numKey(num)) || []).map((h) => h[1].fx).filter(Boolean);
  if (hits.length && hits.every((f) => f === hits[0])) return hits[0];
  return 'n:' + baseName(name);
}

// ---- The numbers ----
// The kind a card's roles start with (item, supporter, tool, stadium, special-energy, basic, stage-1…), and its
// other roles (what it does)
const KINDS = ['item', 'supporter', 'tool', 'stadium', 'ace-spec', 'special-energy', 'basic-energy', 'basic', 'stage-1', 'stage-2', 'pokemon'];
function kindOf(r) { return (r || []).filter((x) => KINDS.includes(x) && x !== 'ace-spec')[0] || ''; }
function jobs(r) { return (r || []).filter((x) => !KINDS.includes(x) && x !== 'multi-prize' && x !== 'ability'); }
// Two cards can stand in for each other: the same kind, and a shared job when both have one
function sameSlot(a, b, roles) {
  const ra = roles[a] && roles[a].split(','), rb = roles[b] && roles[b].split(',');
  if (!ra || !rb) return !ra && !rb && a.startsWith('n:') && b.startsWith('n:');   // unknown text: only two unmatched names
  if (kindOf(ra) !== kindOf(rb)) return false;
  const ja = jobs(ra), jb = jobs(rb);
  // Pokémon need a shared job (two tech Basics with no tagged job aren't a swap); Trainers of the same kind with no
  // tagged job can be
  return ja.some((x) => jb.includes(x)) || (!ja.length && !jb.length && !/^(basic|stage|pokemon)/.test(kindOf(ra)));
}

function stats(lists, idx, codes, now, roles) {
  const keyed = lists.map((l) => {
    const counts = {}, secs = {};
    l.cards.forEach((line) => {
      const k = lineKey(line, idx, codes);
      counts[k] = (counts[k] || 0) + line[4];
      secs[k] = line[0];
    });
    const games = l.w + l.l + l.t;
    const good = (games >= 4 && l.w / games >= 0.6) || l.placing <= Math.max(8, Math.ceil(l.players / 8));
    const age = (now - Date.parse(l.date)) / DAY;
    return { arch: l.deck, counts, secs, good, weight: Math.pow(0.5, age / 14) };
  });
  const names = {}, sections = {};
  lists.forEach((l) => l.cards.forEach((line) => {
    const k = lineKey(line, idx, codes);
    if (!names[k]) names[k] = k.startsWith('energy:') ? 'Basic ' + k.slice(7)[0].toUpperCase() + k.slice(8) + ' Energy' : (idx.fxName[k] || line[3]);
    sections[k] = line[0];
  }));
  const byArch = {};
  keyed.forEach((l) => { (byArch[l.arch.id] = byArch[l.arch.id] || { arch: l.arch, lists: [] }).lists.push(l); });

  const archetypes = [], subs = {};
  Object.values(byArch).forEach(({ arch, lists: ls }) => {
    // "Other" is Limitless's bucket for lists of no known archetype: not one deck
    if (ls.length < MIN_LISTS || arch.id === 'other') return;
    const W = ls.reduce((a, l) => a + l.weight, 0), Wg = ls.filter((l) => l.good).reduce((a, l) => a + l.weight, 0);
    const per = {};
    ls.forEach((l) => Object.keys(l.counts).forEach((k) => {
      const p = per[k] = per[k] || { w: 0, wg: 0, n: 0, sum: 0, sumG: 0, at: {} };
      p.w += l.weight; p.n++; p.sum += l.counts[k] * l.weight;
      if (l.good) { p.wg += l.weight; p.sumG += l.counts[k] * l.weight; }
      p.at[l.counts[k]] = (p.at[l.counts[k]] || 0) + l.weight;
    }));
    const cards = Object.keys(per).map((k) => {
      const p = per[k], incl = p.w / W;
      if (incl < 0.03) return null;
      // Usual count: the weighted median among lists that play it; share at 1-4 copies
      const at = Object.keys(p.at).map(Number).sort((a, b) => a - b);
      let acc = 0, median = at[0];
      for (const c of at) { acc += p.at[c]; if (acc >= p.w / 2) { median = c; break; } }
      const share = [1, 2, 3, 4].map((c) => Math.round((p.at[c] || 0) / p.w * 100) / 100);
      // Lift: inclusion in good lists over all (smoothed toward 1 for small samples)
      const inclGood = (p.wg + incl) / (Wg + 1), lift = Math.round(inclGood / incl * 100) / 100;
      const avg = p.sum / p.w, avgGood = p.wg ? p.sumG / p.wg : avg;
      return [k, Math.round(incl * 1000) / 1000, median, share, lift, Math.round(avg * 10) / 10, Math.round(avgGood * 10) / 10];
    }).filter(Boolean).sort((a, b) => b[1] - a[1] || b[5] - a[5]);
    archetypes.push({ id: arch.id, name: arch.name, icons: arch.icons || [], lists: ls.length, good: ls.filter((l) => l.good).length,
      weight: Math.round(W * 10) / 10, cards });

    // Substitutes in this archetype: two cards that are rarely together (well under what their inclusions predict)
    // but go with the same other cards
    if (ls.length < 30) return;
    const cand = cards.filter((c) => c[1] >= 0.08 && c[1] <= 0.92 && !c[0].startsWith('energy:') && !/(^|,)(basic|special)-energy(,|$)/.test(roles[c[0]] || '')).map((c) => c[0]);
    const vec = {};
    cand.forEach((a) => {
      const v = {};
      ls.forEach((l) => { if (l.counts[a]) Object.keys(l.counts).forEach((x) => { if (x !== a) v[x] = (v[x] || 0) + l.weight; }); });
      Object.keys(v).forEach((x) => { v[x] /= per[a].w; });
      vec[a] = v;
    });
    const cos = (a, b) => {
      let dot = 0, na = 0, nb = 0;
      const keys = new Set(Object.keys(vec[a]).concat(Object.keys(vec[b])));
      keys.forEach((x) => { if (x === a || x === b) return; const p = vec[a][x] || 0, q = vec[b][x] || 0; dot += p * q; na += p * p; nb += q * q; });
      return na && nb ? dot / Math.sqrt(na * nb) : 0;
    };
    for (let i = 0; i < cand.length; i++) for (let j = i + 1; j < cand.length; j++) {
      const a = cand[i], b = cand[j];
      if (sections[a] !== sections[b] || !sameSlot(a, b, roles)) continue;
      let both = 0;
      ls.forEach((l) => { if (l.counts[a] && l.counts[b]) both += l.weight; });
      const expected = (per[a].w / W) * (per[b].w / W) * W, ratio = expected ? both / expected : 1;
      if (ratio >= 0.5) continue;
      const sim = cos(a, b);
      if (sim < 0.85) continue;
      // The best archetype's score (adding them up favoured cards of different decks over real swaps)
      const score = (1 - ratio) * sim * Math.min(1, ls.length / 100);
      (subs[a] = subs[a] || {})[b] = Math.max(subs[a][b] || 0, score);
      (subs[b] = subs[b] || {})[a] = Math.max(subs[b][a] || 0, score);
    }
  });
  archetypes.sort((a, b) => b.weight - a.weight);
  const substitutes = {};
  Object.keys(subs).forEach((a) => {
    substitutes[a] = Object.keys(subs[a]).sort((x, y) => subs[a][y] - subs[a][x]).slice(0, 5).map((b) => [b, Math.round(subs[a][b] * 100) / 100]);
  });
  return { archetypes, substitutes, names, sections };
}

// sets: the build's sets with keys, fx / rg / ro on the English Pokémon cards (scripts/card-text.mjs); formats: the
// repo's formats.json; cacheDir: where lists.json is kept. → meta-pokemon.json's content, or null when nothing was read
export async function buildMeta(sets, formats, cacheDir, now = Date.now()) {
  const file = path.join(cacheDir, 'lists.json');
  let cache = { v: CACHE_VERSION, t: {} };
  try { const c = JSON.parse(fs.readFileSync(file, 'utf8')); if (c.v === CACHE_VERSION) cache = c; } catch (e) { /* first night */ }
  const win = windowStart(sets, formats, now);
  const fromMs = Date.parse(win.from + 'T00:00:00Z');

  // Tournaments in the window (newest first), finished at least a day ago
  const found = [];
  try {
    for (let page = 1; page <= 10; page++) {
      const list = await api('tournaments?game=PTCG&format=STANDARD&limit=500&page=' + page);
      found.push(...list);
      if (!list.length || Date.parse(list[list.length - 1].date) < fromMs) break;
    }
  } catch (e) { console.warn('  meta: Limitless tournaments: ' + e.message + ' (lists read before only)'); }
  const wanted = found.filter((t) => t.players >= MIN_PLAYERS && !OTHER_FORMATS.test(t.name) &&
    Date.parse(t.date) >= fromMs && Date.parse(t.date) < now - DAY);
  let read = 0;
  for (const t of wanted) {
    if (cache.t[t.id] || read >= MAX_NEW) continue;
    try {
      const standings = await api('tournaments/' + t.id + '/standings');
      const lists = [];
      (standings || []).forEach((p) => {
        if (!p.decklist || !p.deck || !p.deck.id) return;
        const cards = [];
        [['pokemon', p.decklist.pokemon], ['trainer', p.decklist.trainer], ['energy', p.decklist.energy]].forEach(([sec, rows]) => {
          (rows || []).forEach((r) => cards.push([sec, r.set || '', String(r.number || ''), r.name || '', Number(r.count) || 1]));
        });
        const rec = p.record || {};
        lists.push({ deck: { id: p.deck.id, name: p.deck.name || p.deck.id, icons: p.deck.icons || [] }, placing: p.placing || 999,
          w: rec.wins || 0, l: rec.losses || 0, t: rec.ties || 0, cards });
      });
      cache.t[t.id] = { date: t.date, name: t.name, players: t.players, lists };
      read++;
    } catch (e) { console.warn('  meta: ' + t.name + ': ' + e.message); }
  }
  // Keep 5 weeks (a new set can move the window back no further than that)
  Object.keys(cache.t).forEach((id) => { if (Date.parse(cache.t[id].date) < now - 35 * DAY) delete cache.t[id]; });
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cache));

  const inWindow = Object.values(cache.t).filter((t) => Date.parse(t.date) >= fromMs);
  const lists = [];
  inWindow.forEach((t) => t.lists.forEach((l) => lists.push(Object.assign({ date: t.date, players: t.players }, l))));
  console.log('  meta: ' + inWindow.length + ' tournaments (' + read + ' read tonight, ' + calls + ' Limitless calls), ' + lists.length + ' lists, ' + win.reason);
  if (!lists.length) return null;

  const idx = cardIndex(sets), codes = learnCodes(lists, idx);
  // Roles of every Standard-legal card (by fx), for "similar job" on any card of a deck (basic Energy has no mark)
  const marks = (formats && formats.standard && formats.standard.marks) || [];
  const roles = {};
  sets.forEach((s) => s.game === 'pokemon' && s.lang === 'en' && s.cards.forEach((c) => {
    if (c.fx && c.ro && (marks.includes(c.rg) || (!c.rg && /basic-energy/.test(c.ro))) && !roles[c.fx]) roles[c.fx] = c.ro;
  }));
  const st = stats(lists, idx, codes, now, roles);
  let lines = 0, byName = 0;
  lists.forEach((l) => l.cards.forEach((line) => { lines++; if (lineKey(line, idx, codes).startsWith('n:')) byName++; }));
  console.log('  meta: ' + st.archetypes.length + ' archetypes, ' + Object.keys(st.substitutes).length + ' cards with substitutes, ' +
    Math.round(byName / lines * 1000) / 10 + '% of lines matched by name only');
  return {
    builtAt: new Date(now).toISOString(), source: 'Limitless TCG (play.limitlesstcg.com), online tournaments',
    window: { from: win.from, to: new Date(now).toISOString().slice(0, 10), reason: win.reason },
    tournaments: inWindow.length, lists: lists.length, minPlayers: MIN_PLAYERS,
    // cols of each archetype's cards: key (fx, 'energy:<type>' or 'n:<name>'), inclusion, usual count, share at 1-4,
    // lift, average count, average count in good lists
    cols: ['key', 'incl', 'median', 'share1to4', 'lift', 'avg', 'avgGood'],
    archetypes: st.archetypes, substitutes: st.substitutes, names: st.names, sections: st.sections, roles, codes
  };
}
