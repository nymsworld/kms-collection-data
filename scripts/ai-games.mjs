// Roles learned from play (owner's plan, Dec 8 2026: kms-collection docs/ideas/deck-upgrades.md, "Roles from AI
// games"). Kaggle's Pokémon TCG AI Battle Challenge publishes each day's top-rated bot games as a public dataset (CC0):
// kaggle.com/datasets/kaggle/the-pokemon-company-ptcg-ai-battle-challenge-playground-episodes-<date>. Each game file
// holds both 60-card decks and, in step 0's `visualize` frames, the board and the event log (who attacked, what Energy
// went where, what a Trainer fetched). From those, per card name:
//   Pokémon   matches it was in play, its attacks, Energy attached to it
//   Trainers  times played, and what came out of the deck right after (Pokémon / Energy / Trainers)
// The bots play their own meta (Dec 2026: Latias / Ogerpon, Dragapult, Lucario…), so a card they never play has no
// numbers: `addRoles` can then guess from what the card's text says it does (a small model trained on the played
// cards), once that model tests well enough (MODEL_MIN_*).
// Published as ai-games-pokemon.json, which is also tomorrow night's starting point (days already read are kept).
import { gunzipSync } from 'node:zlib';

const DATASET = 'kaggle/the-pokemon-company-ptcg-ai-battle-challenge-playground-episodes-';
const DL = 'https://www.kaggle.com/api/v1/datasets/download/';
const UA = { 'User-Agent': 'kms-collection-data-build' };
const KEEP_DAYS = 21;      // days of games kept (the bots' meta moves too)
const NEW_DAYS = 3;        // days read in one night (a first night, or after a gap)
const PER_DAY = 100;       // games read per day: the top-rated ones (about 11 MB each)
const AREA = { DECK: 1, HAND: 2, BENCH: 5, LOOKING: 12 };   // the engine's AreaType (LOOKING: Pokégear's top 7)

export function norm(s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ''); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, tries = 2) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120000), headers: UA, redirect: 'follow' });
      if (res.status === 404 || res.status === 403) return null;
      if (!res.ok) throw new Error(url + ' answered ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      return buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf;
    } catch (e) { if (i >= tries) throw e; await sleep(3000 * (i + 1)); }
  }
}

// One game file → its numbers. Pokémon by name and printed HP ("munkidori|110": two cards of one name are told apart
// by HP), Trainers and Energy by name.
export function readMatch(j) {
  const frames = j && j.steps && j.steps[0] && j.steps[0][0] && j.steps[0][0].visualize;
  if (!Array.isArray(frames) || !frames.length) return null;
  const names = {}, pokemon = {}, hpOf = {};
  (function walk(o) {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== 'object') return;
    if (typeof o.id === 'number' && typeof o.name === 'string') names[o.id] = o.name;
    for (const k in o) if (o[k] && typeof o[k] === 'object') walk(o[k]);
  })(frames[0]);
  // In play: any card seen in an Active or Bench spot (printed HP: the smallest max HP seen, before Tools add to it)
  const inPlay = [new Set(), new Set()];
  frames.forEach((f) => ((f.current && f.current.players) || []).forEach((p, i) => {
    [].concat(p.active || [], p.bench || []).forEach((m) => {
      if (!m || typeof m.id !== 'number') return;
      pokemon[m.id] = 1;
      inPlay[i] && inPlay[i].add(m.id);
      if (m.maxHp && (!hpOf[m.id] || m.maxHp < hpOf[m.id])) hpOf[m.id] = m.maxHp;
    });
  }));
  const logs = frames.flatMap((f) => f.logs || []);
  logs.forEach((l) => { if (l.type === 'Evolve') pokemon[l.cardId] = 1; });
  const isEnergy = (id) => /\benergy\b/i.test(names[id] || '');
  const key = (id) => pokemon[id] ? norm(names[id]) + '|' + (hpOf[id] || 0) : norm(names[id]);
  const out = { pokemon: {}, trainers: {}, names: {} };
  const P = (id) => {
    const k = key(id);
    out.names[k] = names[id] || '#' + id;
    return (out.pokemon[k] = out.pokemon[k] || [0, 0, 0]);   // [matches in play, attacks, Energy attached]
  };
  inPlay.forEach((s) => s.forEach((id) => { P(id)[0]++; }));
  let last = null;   // the Trainer just played, for what it fetches: [player, row]
  logs.forEach((l) => {
    if (l.type === 'Attack') { P(l.cardId)[1]++; last = null; }
    else if (l.type === 'Attach' && isEnergy(l.cardId) && pokemon[l.cardIdTarget]) P(l.cardIdTarget)[2]++;
    else if (l.type === 'Play' && names[l.cardId] && !pokemon[l.cardId] && !isEnergy(l.cardId)) {
      const k = key(l.cardId);
      out.names[k] = names[l.cardId];
      const t = out.trainers[k] = out.trainers[k] || [0, 0, 0, 0];   // [played, fetched Pokémon, Energy, Trainers]
      t[0]++;
      last = [l.playerIndex, t];
    } else if (l.type === 'MoveCard' && last && l.playerIndex === last[0] && (l.fromArea === AREA.DECK || l.fromArea === AREA.LOOKING) && (l.toArea === AREA.HAND || l.toArea === AREA.BENCH) && names[l.cardId]) {
      last[1][pokemon[l.cardId] ? 1 : isEnergy(l.cardId) ? 2 : 3]++;
    } else if (l.type === 'TurnEnd' || (l.type === 'Play' && pokemon[l.cardId])) last = null;
  });
  return out;
}

// Adds a match's (or a day's) numbers into a day's (or the totals); games: how many games m stands for
function addInto(day, m, games) {
  day.games += games;
  for (const k in m.pokemon) { const a = day.pokemon[k] = day.pokemon[k] || [0, 0, 0]; m.pokemon[k].forEach((v, i) => { a[i] += v; }); }
  for (const k in m.trainers) { const a = day.trainers[k] = day.trainers[k] || [0, 0, 0, 0]; m.trainers[k].forEach((v, i) => { a[i] += v; }); }
  Object.assign(day.names, m.names);
}

// Last night's file + the days of the last KEEP_DAYS it doesn't have yet (newest first, NEW_DAYS at most). Null when
// nothing could be read
// and there's no last night.
export async function gatherAiGames(previous, opts) {
  const perDay = (opts && opts.perDay) || PER_DAY, newDays = (opts && opts.days) || NEW_DAYS;
  const days = Object.assign({}, (previous && previous.days) || {});
  const today = new Date();
  const want = [];
  for (let back = 0; back < KEEP_DAYS; back++) {
    const d = new Date(today.getTime() - back * 86400000).toISOString().slice(0, 10);
    if (!days[d]) want.push(d);
  }
  // Not every day has a dataset (Dec 7 2026 has none): a missing day doesn't use up one of the night's days
  let read = 0, daysRead = 0;
  for (const d of want) {
    if (daysRead >= newDays) break;
    let manifest;
    try { manifest = await get(DL + DATASET + d + '/manifest.csv'); }
    catch (e) { console.warn('  ai games: ' + d + ' manifest: ' + e.message); continue; }
    if (!manifest) continue;   // no dataset for that day (yet)
    const rows = manifest.toString('utf8').trim().split(/\r?\n/).slice(1).map((r) => r.split(','))
      .map((r) => ({ id: r[0], score: Number(r[2]) })).filter((r) => /^\d+$/.test(r.id))
      .sort((a, b) => b.score - a.score).slice(0, perDay);
    const day = { games: 0, pokemon: {}, trainers: {}, names: {} };
    let i = 0;
    const worker = async () => {
      while (i < rows.length) {
        const r = rows[i++];
        try {
          const buf = await get(DL + DATASET + d + '/' + r.id + '.json');
          const m = buf && readMatch(JSON.parse(buf.toString('utf8')));
          if (m) addInto(day, m, 1);
        } catch (e) { console.warn('  ai games: ' + d + ' ' + r.id + ': ' + e.message); }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (day.games) { days[d] = day; read += day.games; daysRead++; }
  }
  const keep = Object.keys(days).sort().reverse().slice(0, KEEP_DAYS);
  const kept = {};
  keep.forEach((d) => { kept[d] = days[d]; });
  if (!keep.length) return null;
  console.log('  ai games: ' + read + ' new games read; ' + keep.length + ' days kept (' + keep[keep.length - 1] + ' to ' + keep[0] + ')');
  return { builtAt: new Date().toISOString(), source: 'Kaggle: The Pokémon Company PTCG AI Battle Challenge, daily top-rated episodes (CC0)', days: kept };
}

// All kept days added up: { pokemon: { 'name|hp': [inPlay, attacks, energy] }, trainers: {...}, names, games }
export function totals(ai) {
  const t = { games: 0, pokemon: {}, trainers: {}, names: {} };
  Object.values((ai && ai.days) || {}).forEach((d) => addInto(t, d, d.games));
  return t;
}

// ---- Roles: attacker or support, from the games, else guessed from the card text ----
const MIN_PLAYED = 10;       // matches in play before a card's own numbers count
const ATTACKER = 0.75;       // attacks per match in play: at or over = attacker (the bots attack with Munkidori ~0.4
                             // when nothing better is ready; real attackers are 1.5+)
const CLEAR = [0.3, 1];      // training labels only from clear cases: support ≤ 0.3, attacker ≥ 1
const MODEL_MIN_CARDS = 20, MODEL_MIN_ACCURACY = 0.8;   // the model's guesses count only past both
const SURE = 0.8;            // a guess is kept only this sure (else the card keeps its text needs)

function sigmoid(z) { return 1 / (1 + Math.exp(-z)); }
// Logistic regression on standardized features (plain gradient descent, a little L2): small, no library
function train(X, y) {
  const d = X[0].length, mean = new Array(d).fill(0), sd = new Array(d).fill(0);
  X.forEach((x) => x.forEach((v, i) => { mean[i] += v / X.length; }));
  X.forEach((x) => x.forEach((v, i) => { sd[i] += (v - mean[i]) ** 2 / X.length; }));
  for (let i = 0; i < d; i++) sd[i] = Math.sqrt(sd[i]) || 1;
  const Z = X.map((x) => x.map((v, i) => (v - mean[i]) / sd[i]));
  const w = new Array(d).fill(0);
  let b = 0;
  for (let it = 0; it < 1500; it++) {
    const gw = new Array(d).fill(0);
    let gb = 0;
    Z.forEach((z, k) => {
      const e = sigmoid(b + z.reduce((s, v, i) => s + v * w[i], 0)) - y[k];
      gb += e;
      z.forEach((v, i) => { gw[i] += e * v; });
    });
    b -= 0.3 * gb / Z.length;
    for (let i = 0; i < d; i++) w[i] -= 0.3 * (gw[i] / Z.length + 0.1 * w[i]);   // L2: few examples (the bots play ~25 Pokémon)
  }
  return (x) => sigmoid(b + x.reduce((s, v, i) => s + ((v - mean[i]) / sd[i]) * w[i], 0));
}

// cards: works rows (scripts/card-text.mjs buildWorks; role / roleFrom filled here), extra: { key: { f, ae } } for
// Pokémon, ai: ai-games-pokemon.json or null. A support Pokémon's attack costs (energy:<type>, accel) leave its needs,
// so the decks don't suggest Energy for a Pokémon that never attacks; Energy its Ability asks for (ae) stays.
// Returns a line for the build log.
export function addRoles(cards, extra, ai) {
  const t = ai ? totals(ai) : null;
  const keys = Object.keys(extra);
  // Pre-evolutions (a Standard card evolves from them): they rarely attack because they evolve, not because they're
  // support, so the model leaves them out; one with no numbers of its own takes its evolutions' role (below)
  const evolvesTo = {};
  keys.forEach((k) => { const from = norm(cards[k][6]); if (from) (evolvesTo[from] = evolvesTo[from] || []).push(k); });
  const isPre = (k) => !!evolvesTo[norm(cards[k][0])];
  // A game card → ours: same name, the printed HP closest at or under what the game showed (a Tool adds HP: "Mega
  // Lucario ex 440" is the 340 one with Hero's Cape); one card of that name takes them all
  const byName = {}, sums = {};
  keys.forEach((k) => { const n = norm(cards[k][0]); (byName[n] = byName[n] || []).push(k); });
  if (t) Object.keys(t.pokemon).forEach((gk) => {
    const [n, hp] = gk.split('|'), mine = byName[n];
    if (!mine) return;
    const fit = mine.length === 1 ? mine[0] : mine.filter((k) => extra[k].f[0] <= Number(hp)).sort((a, b) => extra[b].f[0] - extra[a].f[0])[0];
    if (!fit) return;
    const a = sums[fit] = sums[fit] || [0, 0, 0];
    t.pokemon[gk].forEach((v, i) => { a[i] += v; });
  });
  const played = {};
  Object.keys(sums).forEach((k) => { if (sums[k][0] >= MIN_PLAYED) played[k] = sums[k][1] / sums[k][0]; });
  // The model: trained on the played cards (not pre-evolutions) with a clear role, checked on 5 folds
  const lab = Object.keys(played).filter((k) => !isPre(k) && (played[k] <= CLEAR[0] || played[k] >= CLEAR[1]));
  const y = lab.map((k) => (played[k] >= CLEAR[1] ? 1 : 0));
  let guess = null, accuracy = null;
  if (lab.length >= 12 && y.filter(Boolean).length >= 4 && y.filter((v) => !v).length >= 4) {
    let right = 0;
    for (let fold = 0; fold < 5; fold++) {
      const tr = lab.map((k, i) => i).filter((i) => i % 5 !== fold), te = lab.map((k, i) => i).filter((i) => i % 5 === fold);
      const m = train(tr.map((i) => extra[lab[i]].f), tr.map((i) => y[i]));
      te.forEach((i) => { if ((m(extra[lab[i]].f) >= 0.5 ? 1 : 0) === y[i]) right++; });
    }
    accuracy = right / lab.length;
    // Used only once it tests well: on Dec 8 2026 the bots played ~25 Pokémon and the model was right 63% of the
    // time on held-out cards (Bloodmoon Ursaluna ex as support, Shaymin as an attacker): worse than no guess
    if (lab.length >= MODEL_MIN_CARDS && accuracy >= MODEL_MIN_ACCURACY) guess = train(lab.map((k) => extra[k].f), y);
  }
  const role = {}, from = {};
  keys.forEach((k) => {
    if (k in played) { role[k] = played[k] >= ATTACKER ? 'attacker' : 'support'; from[k] = 'games'; }
    else if (guess && !isPre(k)) {
      const p = guess(extra[k].f);
      if (p >= SURE || p <= 1 - SURE) { role[k] = p >= SURE ? 'attacker' : 'support'; from[k] = 'guess'; }
    }
  });
  // A pre-evolution with no numbers: support when everything it evolves into is (Snorunt → Froslass); twice, for
  // Stage 2 lines
  for (let pass = 0; pass < 2; pass++) keys.forEach((k) => {
    if (role[k] || !isPre(k)) return;
    const to = evolvesTo[norm(cards[k][0])];
    if (to.every((e) => role[e] === 'support')) { role[k] = 'support'; from[k] = from[to[0]] === 'games' && to.every((e) => from[e] === 'games') ? 'games' : 'guess'; }
  });
  let fromGames = 0, guessed = 0;
  keys.forEach((k) => {
    const row = cards[k], x = extra[k];
    row[8] = role[k] || '';
    row[9] = from[k] || '';
    // 'ability' when the card has one, + ':<type>' for each Energy type the Ability asks for (the app: a Pokémon with
    // an Ability in a deck with none of its attack Energy is there for the Ability, so that Energy isn't suggested)
    row[10] = x.f[4] > 0 ? ['ability'].concat(x.ae).join(':') : '';
    if (from[k] === 'games') fromGames++; else if (from[k]) guessed++;
    let needs = row[3] ? row[3].split(',') : [];
    if (role[k] === 'support') needs = needs.filter((n) => n.indexOf('energy:') !== 0 && n !== 'accel');
    x.ae.forEach((ty) => { if (needs.indexOf('energy:' + ty) < 0) needs.push('energy:' + ty); });
    row[3] = needs.join(',');
  });
  // Trainers the games show fetching Pokémon / Energy that the text rules don't read as a search (a rule to fix)
  if (t) {
    const byName = {};
    Object.keys(cards).forEach((k) => { if (!extra[k]) byName[norm(cards[k][0])] = cards[k]; });
    const missed = Object.keys(t.trainers).filter((n) => {
      const r = t.trainers[n], row = byName[n];
      if (!row || r[0] < 10) return false;
      const g = row[5] || '';
      return (r[1] / r[0] >= 0.5 && !/search-(pokemon|basic|evolution|any)/.test(g)) || (r[2] / r[0] >= 0.5 && !/search-(energy|any)|accel/.test(g));
    });
    if (missed.length) console.log('  ai games: Trainers that fetch in play but whose text rules don\'t say so: ' + missed.map((n) => t.names[n] || n).join(', '));
  }
  return fromGames + ' from ' + (t ? t.games : 0) + ' AI games, ' + guessed + ' guessed' +
    (accuracy != null ? ' (model on ' + lab.length + ' played cards, ' + Math.round(accuracy * 100) + '% right on held-out cards' + (guess ? ')' : ': not used yet)') : ' (too few played cards for the model)');
}
