// Card text facts for English Pokémon cards (owner's plan, Dec 4 2026: kms-collection docs/ideas/deck-upgrades.md,
// phase 2). Each English Pokémon card gets:
//   fx   a short hash of the card's game text (name, HP, types, abilities, attacks; a Trainer's or Energy's own text,
//        not the play rules every card of its kind repeats): the same fx = the same card in play, whatever the
//        printing, so the app's decks can count a reprint as the card a list names
//   rg   the regulation mark (D…J; none on older cards and basic Energy): Standard legality, with formats.json
//   ro   the card's roles, read from its text by rules (`rolesOf`: draw, Pokémon search, gust, switch, energy
//        acceleration…), for the decks' "similar job" suggestions; only in meta-pokemon.json (scripts/meta.mjs), not
//        in the set files or card lists
// From pokemontcg.io's data repo on GitHub (its card files), else TCGdex (new sets pokemontcg.io doesn't have yet).
// What the sources answered is kept in the published card-text.json and re-read only when it may have changed: a set
// newer than 120 days, an answer older than 30 days, or (TCGdex) a week for sets still missing.
// pokemontcg.io's own `legalities` aren't used: they lag the rotations (G cards still say Standard after April 2026).
import crypto from 'node:crypto';
import fs from 'node:fs';

const RAW = 'https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/';
const DEX = 'https://api.tcgdex.net/v2/en/';
const UA = { 'User-Agent': 'kms-collection-data-build' };
const CACHE_VERSION = 4;   // 2: each answer is [fx, rg, roles]; 3: role rules changed; 4: + effect (effectOf)
const DAY = 86400000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function json(url, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000), headers: UA });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(url + ' answered ' + res.status);
      return await res.json();
    } catch (e) { if (i >= tries) throw e; await sleep(3000 * (i + 1)); }
  }
}
function norm(s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ''); }
function numKey(n) { return String(n || '').split('/')[0].toLowerCase().replace(/[^a-z0-9]+/g, '').replace(/^0+(?=\d)/, ''); }
// Text to compare: lower case, no accents, punctuation as spaces (the two sources write ×2 / x2, quotes, dashes apart)
function canon(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
// Play rules printed on every card of a kind (and changed in wording between eras), left out of a card's own text
const BOILERPLATE = /^(you may play only|you can play only|you can t have more than|ace spec|pokemon (ex|v|vmax|vstar|gx|tool|tag team)\b.*rule|tera |this card stays|attach a pokemon tool|you may attach|you may play any number|when your pokemon|this stadium|whenever any player plays)/;
function ownText(lines) { return (lines || []).map(canon).filter((t) => t && !BOILERPLATE.test(t)); }

// The same shape from both sources, then a hash
function fxOf(x) {
  const parts = [canon(x.kind), canon(x.name), canon(x.hp), (x.types || []).map(canon).sort().join(',')];
  (x.abilities || []).forEach((a) => parts.push('a:' + canon(a.name) + ':' + canon(a.text)));
  (x.attacks || []).forEach((a) => parts.push('t:' + canon(a.name) + ':' + (a.cost || []).map(canon).sort().join(',') + ':' + canon(a.damage) + ':' + canon(a.text)));
  ownText(x.text).forEach((t) => parts.push('x:' + t));
  return crypto.createHash('sha1').update(parts.join('|')).digest('base64url').slice(0, 8);
}
// Roles (owner's plan: cards that do a similar job): rules on the card's own text, about 30 patterns. A guess that
// backs up what the tournament lists say (scripts/meta.mjs), never the only reason for a suggestion.
const ROLE_RULES = [
  ['draw', /\bdraw (\d+|a|an|cards?|until|that many|up to)\b/],
  ['hand-reset', /\b(each player|your opponent) shuffles (their|his or her) hand|shuffle your hand into your deck/],
  ['hand-disrupt', /your opponent (reveals their hand|shuffles their hand|discards? .* from their hand)|choose .* cards? from your opponent s hand/],
  ['search-pokemon', /search your deck for .*pokemon(?! tool)/],
  ['search-basic', /search your deck for .*basic pokemon/],
  ['search-evolution', /search your deck for .*(evolution|stage 1|stage 2) pokemon|evolves from/],
  ['search-trainer', /search your deck for .*(item|supporter|trainer|tool|stadium) cards?/],
  ['search-energy', /search your deck for .*energy/],
  ['search-any', /search your deck for (a|up to \d+) cards?\b/],
  ['look-top', /look at the top \d+ cards of your deck/],
  ['energy-accel', /attach .*energy.* (from your (deck|discard pile|hand))|attach .*energy cards? from your (deck|discard)/],
  ['energy-recover', /(put|return) .*energy.* from your discard pile into your hand/],
  ['recover', /from your discard pile into your hand|shuffle .* from your discard pile into your deck/],
  ['gust', /switch (in )?1 of your opponent s benched pokemon (with|to) (their|the) active|opponent s benched pokemon .* switch it with their active|switch out your opponent s active pokemon/],
  ['switch', /switch your active pokemon with 1 of your benched|switch it with 1 of your benched pokemon|switch your active/],
  ['retreat', /retreat cost .*(less|no retreat|is \d+ less)|has no retreat cost/],
  ['heal', /heal (\d+|all) damage/],
  ['energy-removal', /discard (an|1|2) energy from (1 of )?your opponent s/],
  ['item-lock', /can t play any item cards/],
  ['ability-lock', /(have no abilities|abilities .* have no effect)/],
  ['spread', /damage (counters )?(to|on) (each of |1 of )?your opponent s benched pokemon/],
  ['damage-boost', /(attacks used by|attacks of) .* do \d+ more damage|do \d+ more damage to your opponent s active/],
  ['protect', /prevent all (damage|effects of attacks)|takes \d+ less damage/],
  ['evolve-skip', /evolve (it|that pokemon|1 of your basic pokemon) .*(stage 2|skipping)|rare candy/],
  ['mill', /discard the top \d+ cards? of your opponent s deck/],
  ['bench-size', /maximum bench size|have up to 8 pokemon on their bench/],
  ['prize-denial', /your opponent can t take any prize cards|takes 1 fewer prize/],
  ['special-condition', /is now (asleep|confused|paralyzed|poisoned|burned)/],
  ['tool-removal', /discard .*pokemon tools?/],
  ['stadium-removal', /discard (a|the) stadium/]
];
function rolesOf(x) {
  const out = [];
  if (x.kind === 'trainer') (x.subtypes || []).forEach((t) => { const k = canon(t).replace(/^pokemon /, ''); if (/^(item|supporter|tool|stadium|ace spec)$/.test(k)) out.push(k.replace(' ', '-')); });
  if (x.kind === 'energy') out.push((x.subtypes || []).some((t) => /special/i.test(t)) ? 'special-energy' : 'basic-energy');
  if (x.kind === 'pokemon') {
    const sub = (x.subtypes || []).map(canon);
    out.push(sub.includes('basic') ? 'basic' : sub.includes('stage 2') ? 'stage-2' : sub.includes('stage 1') ? 'stage-1' : 'pokemon');
    if (sub.some((t) => /^(ex|v|vmax|vstar|gx|mega)$/.test(t))) out.push('multi-prize');
    if ((x.abilities || []).length) out.push('ability');
  }
  const text = [].concat((x.abilities || []).map((a) => a.text), (x.attacks || []).map((a) => a.text), x.kind === 'pokemon' ? [] : ownText(x.text)).map(canon).join(' | ');
  ROLE_RULES.forEach(([role, re]) => { if (re.test(text)) out.push(role); });
  return out.join(',');
}
// A Trainer's / Energy's effect in short: the numbers in its own text (in order of size) and whether it flips a coin.
// The tournament handbook (4.1.3) counts an older printing as the same card when its name is identical and its text
// "functionally identical": reworded printings keep their numbers (Boss's Orders, Copycat), different effects mostly
// don't (Rainbow Energy's "1 damage counter" / "10 damage", Base Set Potion's "2 damage counters" / "Heal 30 damage",
// the old Energy Retrieval's "trade 1 … for up to 2"), and the old Pokémon Catcher had no coin flip. Left out as
// wording: reminder text in brackets (Ultra Ball's "If you can't discard 2 cards…"), "Stage 1/2" (SV Rare Candy adds
// "skipping the Stage 1") and "1 of your / their" (old Switch, Repel).
function effectOf(x) {
  if (x.kind === 'pokemon') return '';
  const t = ownText((x.text || []).map((l) => String(l == null ? '' : l).replace(/\([^)]*\)/g, ' ')))
    .join(' ').replace(/\bstage [12]\b/g, ' ').replace(/\b1 of (your|their|his or her|its)\b/g, ' ');
  return ((t.match(/\d+/g) || []).map(Number).sort((a, b) => a - b).join('.')) + (/\b(flip|coin)\b/.test(t) ? 'c' : '');
}
function fromPtcg(c) {
  const kind = c.supertype === 'Pokémon' ? 'pokemon' : c.supertype === 'Energy' ? 'energy' : 'trainer';
  const x = { kind, name: c.name, hp: c.hp, types: c.types, subtypes: c.subtypes, abilities: c.abilities, attacks: c.attacks, text: kind === 'pokemon' ? [] : c.rules };
  return [fxOf(x), c.regulationMark || '', rolesOf(x), effectOf(x)];
}
function fromDex(c) {
  const kind = c.category === 'Pokemon' ? 'pokemon' : c.category === 'Energy' ? 'energy' : 'trainer';
  const x = { kind, name: c.name, hp: c.hp, types: c.types,
    subtypes: [c.trainerType, c.energyType, c.stage, c.suffix].filter(Boolean),
    abilities: (c.abilities || []).map((a) => ({ name: a.name, text: a.effect })),
    attacks: (c.attacks || []).map((a) => ({ name: a.name, cost: a.cost, damage: a.damage, text: a.effect })),
    text: kind === 'pokemon' ? [] : String(c.effect || '').split(/\n+/) };
  return [fxOf(x), c.regulationMark || '', rolesOf(x), effectOf(x)];
}

// sets: the build's sets ({ game, lang, name, date, cards: [{ id, no, sd }] }); previous: last night's card-text.json.
// Puts fx / rg on the cards and returns tonight's card-text.json.
export async function addCardText(sets, previous) {
  const prev = previous && previous.v === CACHE_VERSION ? previous : { ptcg: {}, dex: {} };
  const out = { v: CACHE_VERSION, ptcg: {}, dex: {} };
  const now = Date.now(), today = new Date(now).toISOString().slice(0, 10);
  const stale = (entry, date, maxAge) => !entry || !entry.at || now - Date.parse(entry.at) > maxAge || (date && now - Date.parse(date) < 120 * DAY);

  let ptcgSets;
  try { ptcgSets = (await json(RAW + 'sets/en.json')) || []; }
  catch (e) { console.warn('  card text: pokemontcg.io set list: ' + e.message + ' (last night\'s answers)'); ptcgSets = null; }
  const ptcgById = {}, ptcgByName = {};
  (ptcgSets || Object.keys(prev.ptcg).map((id) => ({ id, name: prev.ptcg[id].name, releaseDate: prev.ptcg[id].date }))).forEach((s) => {
    ptcgById[s.id] = s;
    (ptcgByName[norm(s.name)] = ptcgByName[norm(s.name)] || []).push(s.id);
  });
  async function ptcgSet(id) {
    if (out.ptcg[id]) return out.ptcg[id];
    const s = ptcgById[id], old = prev.ptcg[id], date = s && String(s.releaseDate || '').replace(/\//g, '-');
    if (!ptcgSets || !stale(old, date, 30 * DAY)) { out.ptcg[id] = old || { at: today, cards: {} }; return out.ptcg[id]; }
    try {
      const cards = (await json(RAW + 'cards/en/' + id + '.json')) || [];
      const map = {};
      cards.forEach((c) => { map[numKey(c.number)] = fromPtcg(c); });
      out.ptcg[id] = { at: today, name: s.name, date, cards: map };
    } catch (e) {
      console.warn('  card text: pokemontcg.io ' + id + ': ' + e.message);
      out.ptcg[id] = old || { at: '', cards: {} };
    }
    return out.ptcg[id];
  }

  // Our English Pokémon sets → pokemontcg.io sets: the card API's card IDs are pokemontcg.io's ("sv3-125"), so a card
  // with one is looked up directly and the set's most common prefix serves its TCGplayer-numbered cards; a set with
  // none goes by its name
  const ours = sets.filter((s) => s.game === 'pokemon' && s.lang === 'en');
  const noPtcg = [];
  const effect = new Map();   // card → effectOf answer, for the Trainer / Energy fx below (not published)
  let withFx = 0, withRg = 0;
  for (const s of ours) {
    const prefixes = {};
    s.cards.forEach((c) => { const m = /^([a-z0-9.]+)-([a-z0-9]+)$/i.exec(c.id); if (m && !/^tcg$/.test(m[1]) && ptcgById[m[1]]) prefixes[m[1]] = (prefixes[m[1]] || 0) + 1; });
    let main = Object.keys(prefixes).sort((a, b) => prefixes[b] - prefixes[a])[0];
    if (!main && ptcgByName[norm(s.name)]) main = ptcgByName[norm(s.name)][0];
    if (!main) { if (s.date && s.date >= '2019-01-01' && s.cards.some((c) => !c.sd)) noPtcg.push(s); continue; }
    const mainSet = await ptcgSet(main);
    for (const c of s.cards) {
      if (c.sd) continue;
      const m = /^([a-z0-9.]+)-([a-z0-9]+)$/i.exec(c.id), own = m && ptcgById[m[1]] ? await ptcgSet(m[1]) : null;
      const hit = (own && own.cards[numKey(m[2])]) || mainSet.cards[numKey(c.no)];
      if (!hit) continue;
      c.fx = hit[0]; withFx++;
      if (hit[1]) { c.rg = hit[1]; withRg++; }
      if (hit[2]) c.ro = hit[2];
      if (hit[3]) effect.set(c, hit[3]);
    }
  }

  // New sets pokemontcg.io doesn't have yet: TCGdex, one card at a time (a few a second), by set name
  let dexSets = null;
  if (noPtcg.length) dexSets = await json(DEX + 'sets').catch((e) => { console.warn('  card text: TCGdex sets: ' + e.message); return null; });
  for (const s of noPtcg) {
    const ds = (dexSets || []).find((x) => norm(x.name) === norm(s.name));
    const id = ds ? ds.id : null, old = id && prev.dex[id];
    if (!id) continue;
    let entry = old;
    if (stale(old, null, 7 * DAY)) {
      try {
        const set = (await json(DEX + 'sets/' + encodeURIComponent(id))) || { cards: [] }, map = {};
        for (const brief of set.cards || []) {
          const c = await json(DEX + 'cards/' + encodeURIComponent(brief.id)).catch(() => null);
          if (c) map[numKey(c.localId)] = fromDex(c);
          await sleep(150);
        }
        entry = { at: today, name: s.name, cards: map };
      } catch (e) { console.warn('  card text: TCGdex ' + id + ': ' + e.message); entry = old || null; }
    }
    if (!entry) continue;
    out.dex[id] = entry;
    for (const c of s.cards) {
      const hit = !c.sd && entry.cards[numKey(c.no)];
      if (!hit) continue;
      c.fx = hit[0]; withFx++;
      if (hit[1]) { c.rg = hit[1]; withRg++; }
      if (hit[2]) c.ro = hit[2];
      if (hit[3]) effect.set(c, hit[3]);
    }
  }
  // Reprint sets neither source has (Prize Pack Series, Jumbo cards…) print the original's number: a card with no fx
  // takes the one of the English cards with the same name and number, when they all agree
  const base = (n) => norm(String(n || '').replace(/\s*[\[(].*$/, '').replace(/\s+-\s+.*$/, '').replace(/\s+\d+\/\d+$/, ''));
  const known = {};
  ours.forEach((s) => s.cards.forEach((c) => {
    if (!c.fx) return;
    const k = base(c.n) + '|' + numKey(c.no), was = known[k];
    known[k] = !was ? [c.fx, c.rg || '', c.ro || '', effect.get(c) || ''] : was[0] === c.fx ? was : 'many';
  }));
  let borrowed = 0;
  // (not Jumbo / oversize cards: they can't be played in a deck)
  ours.forEach((s) => !/jumbo|oversize/i.test(s.name) && s.cards.forEach((c) => {
    if (c.fx || c.sd || c.jb) return;
    const hit = known[base(c.n) + '|' + numKey(c.no)];
    if (!hit || hit === 'many') return;
    c.fx = hit[0]; withFx++; borrowed++;
    if (hit[1]) { c.rg = hit[1]; withRg++; }
    if (hit[2]) c.ro = hit[2];
    if (hit[3]) effect.set(c, hit[3]);
  }));
  // Trainers and Energy: one card per name and effect (owner, Dec 5, 2026: "the old Boss's Orders is the same and
  // legal"; the handbook's reprint rule, effectOf). Their wording changes between printings (Boss's Orders has three),
  // which would split a card in the counts, the Standard check (a reprint makes the older printings legal) and the
  // tournament numbers. Basic Energy: by name alone
  let byName = 0;
  ours.forEach((s) => s.cards.forEach((c) => {
    const kind = c.fx && String(c.ro || '').split(',')[0];
    if (!/^(item|supporter|tool|stadium|special-energy|basic-energy)$/.test(kind || '')) return;
    const eff = kind === 'basic-energy' ? '' : '|' + (effect.get(c) || '');
    c.fx = crypto.createHash('sha1').update('trainer|' + base(c.n) + eff).digest('base64url').slice(0, 8); byName++;
  }));
  // Keep last night's answers for sets not read tonight (a source that was down)
  Object.keys(prev.ptcg).forEach((id) => { if (!out.ptcg[id]) out.ptcg[id] = prev.ptcg[id]; });
  console.log('  card text: ' + withFx + ' English Pokémon cards with fx, ' + withRg + ' with a regulation mark (' + borrowed + ' from a card with the same name and number)' +
    (noPtcg.length ? '; not in pokemontcg.io yet: ' + noPtcg.map((s) => s.name).join(', ') : ''));
  return out;
}

export function writeCardText(file, value) { fs.writeFileSync(file, JSON.stringify(value)); }
