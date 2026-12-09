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
import { addRoles } from './ai-games.mjs';

const RAW = 'https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/';
const DEX = 'https://api.tcgdex.net/v2/en/';
const UA = { 'User-Agent': 'kms-collection-data-build' };
const CACHE_VERSION = 6;   // 2: each answer is [fx, rg, roles]; 3: role rules changed; 4: + effect (effectOf); 5: + works (worksOf);
                           // 6: "search their deck" (Spikemuth Gym), "look at the top 7 … Pokémon" (Bug Catching Set), works' ae
                           // (ability Energy) and f (features)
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
  ['search-pokemon', /search (your|their) deck for .*pokemon(?! tool)|look at the top \d+ cards of your deck .*\bpokemon(?! tool)/],
  ['search-basic', /search (your|their) deck for .*basic pokemon/],
  ['search-evolution', /search (your|their) deck for .*(evolution|stage 1|stage 2) pokemon|evolves from/],
  ['search-trainer', /search (your|their) deck for .*(item|supporter|trainer|tool|stadium) cards?/],
  ['search-energy', /search (your|their) deck for .*energy|look at the top \d+ cards of your deck .*\benergy/],
  ['search-any', /search (your|their) deck for (a|up to \d+) cards?\b/],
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
// What a card needs and gives (owner's plan phase 6, Dec 5 2026: "works with" before any tournament lists), read from
// its text by rules, one sentence at a time. Short keys the app matches (kms-collection web/js/screens/decks.js,
// `WORKS_MEETS`):
//   n  needs (soft, weighted by the deck's count): energy:<type> (colored attack costs), accel (an attack costing 3+,
//      or counting attached Energy), switch (retreat 3+), evolve-skip (Stage 2), search-evolution (Stage 1 / 2),
//      discard-energy[:<type>] (attaches or counts Energy in the discard pile), bench (counts Benched Pokémon), tool,
//      stadium, draw (counts cards in hand), discard (counts cards in the discard pile), special-condition
//   h  hard needs (the card does nothing without them): type:<type> ("your Fire Pokémon"), stage-2 (Rare Candy),
//      ancient, future, tera
//   g  gives: the role jobs (ROLE_RULES), accel:<type|any>:<deck|discard|hand>, discard-energy, discard, tool,
//      stadium, ancient / future / tera (a Pokémon's own tag), energy:<type> (basic Energy)
//   e  evolves from (name), t  type (a Pokémon's first type, a basic Energy's), k  kind (rolesOf's first role)
// Lists as comma strings; null when there's nothing to say.
const TYPES = 'grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy|dragon|colorless';
const ETYPES = 'grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy';
const sentences = (s) => String(s == null ? '' : s).split(/(?<=[.!?])\s+|\n+/).map(canon).filter(Boolean);
const DISCARD_E = new RegExp('\\bdiscard (an?|\\d+|up to \\d+|all|any amount of|1 or more|that many)? ?(basic )?((' + ETYPES + ') )?energy( cards?)? (from (your hand|this pokemon|1 of your pokemon|your pokemon|each of your)|attached to (this|your|1 of your))');
const DISCARD_ANY = /\bdiscard (\d+|up to \d+|a|an|any number of|any amount of)? ?(other )?cards? from your hand|discard the top \d+ cards? of your deck|discard your hand/;
function worksOf(x, roles) {
  const needs = new Set(), hard = new Set(), gives = new Set(), abilityEnergy = new Set();
  const sub = (x.subtypes || []).map((s) => canon(s).replace(/\s+/g, ''));
  const own = x.kind === 'pokemon' ? [] : (x.text || []).flatMap(sentences).filter((t) => !BOILERPLATE.test(t));
  const ability = (x.abilities || []).flatMap((a) => sentences(a.text));
  const attack = (x.attacks || []).flatMap((a) => sentences(a.text));
  const r = String(roles || '').split(','), kind = r[0];
  r.slice(1).forEach((j) => { if (j && !/^(ace-spec|multi-prize|ability|basic|stage-[12]|pokemon|item|supporter|tool|stadium)$/.test(j)) gives.add(j); });
  const typeIn = (t) => { const m = new RegExp('\\b(' + ETYPES + ') energy').exec(t); return m ? m[1] : ''; };
  own.concat(ability, attack).forEach((t) => {
    // Energy put into play: from where, of which type
    if (/\battach/.test(t) && /\benergy\b/.test(t) && !/attach (a |this )?pokemon tool|attach this card/.test(t) && !/opponent s (deck|discard|hand)/.test(t)) {
      const from = /(your|their) discard pile/.test(t) ? 'discard' : /search your deck|from (your|the top of your|their) deck|top \d+ cards? of your deck/.test(t) ? 'deck' : /from (your|their) hand/.test(t) ? 'hand' : '';
      if (from) {
        const ty = typeIn(t) || 'any';
        gives.add('accel:' + ty + ':' + from);
        if (from === 'discard') needs.add('discard-energy' + (ty !== 'any' ? ':' + ty : ''));
      }
    }
    if (DISCARD_E.test(t)) gives.add('discard-energy');
    if (DISCARD_ANY.test(t)) gives.add('discard');
    if (new RegExp('for each (basic )?((' + ETYPES + ') )?energy( cards?)? in your discard pile').test(t)) needs.add('discard-energy');
    else if (/for each .*cards? in your discard pile|for each pokemon in your discard pile/.test(t)) needs.add('discard');
    if (x.kind === 'pokemon') {
      if (/for each (\w+ )?energy attached to (this pokemon|all of your pokemon|your pokemon)/.test(t)) needs.add('accel');
      if (/for each of your benched pokemon/.test(t)) needs.add('bench');
      if (/pokemon tool attached to (it|this pokemon)|has a pokemon tool attached/.test(t)) needs.add('tool');
      if (/stadium (card )?is in play|if there is (a|any) stadium/.test(t)) needs.add('stadium');
      if (/for each card in your hand/.test(t)) needs.add('draw');
      if (/(opponent s active pokemon|defending pokemon) is (poisoned|burned|asleep|confused|paralyzed)|affected by a special condition/.test(t)) needs.add('special-condition');
    }
  });
  // "your Fire Pokémon", "Ancient Pokémon" in a Trainer's or an Ability's text: it works only with those
  own.concat(ability).forEach((t) => {
    const re = new RegExp('\\b(' + ETYPES + '|dragon) pokemon\\b', 'g');
    let m;
    while ((m = re.exec(t))) hard.add('type:' + m[1]);
    ['ancient', 'future', 'tera'].forEach((k) => { if (new RegExp('\\b' + k + ' pokemon\\b').test(t)) hard.add(k); });
  });
  let type = '';
  if (x.kind === 'pokemon') {
    type = canon((x.types || [])[0]);
    (x.attacks || []).forEach((a) => {
      const cost = (a.cost || []).map(canon).filter((c) => c && c !== 'free');
      cost.forEach((ty) => { if (ty !== 'colorless') needs.add('energy:' + ty); });
      if (cost.length >= 3) needs.add('accel');
    });
    if ((x.retreat || 0) >= 3) needs.add('switch');
    if (sub.includes('stage2')) { needs.add('evolve-skip'); needs.add('search-evolution'); }
    else if (sub.includes('stage1')) needs.add('search-evolution');
    ['ancient', 'future', 'tera'].forEach((k) => { if (sub.includes(k)) gives.add(k); });
    // Energy an Ability asks for ("if this Pokémon has any {D} Energy attached", Munkidori): needed even when the
    // Pokémon never attacks (scripts/ai-games.mjs addRoles drops a support Pokémon's attack costs, not these)
    ability.forEach((t) => {
      const m = /\b(has|have) (any |at least \d+ |\d+ or more )?(\w+) energy attached/.exec(t);
      const ty = m && (ELETTER[m[3]] || (new RegExp('^(' + ETYPES + ')$').test(m[3]) ? m[3] : ''));
      if (ty) abilityEnergy.add(ty);
    });
  } else {
    if (kind === 'tool' || kind === 'stadium') gives.add(kind);
    // Rare Candy: "…a Stage 2 card that evolves from it" isn't a search
    if (gives.has('evolve-skip')) { hard.add('stage-2'); gives.delete('search-evolution'); }
    if (kind === 'basic-energy') { const ty = typeIn(canon(x.name)); if (ty) { type = ty; gives.add('energy:' + ty); } }
  }
  const w = { n: [...needs].join(','), h: [...hard].join(','), g: [...gives].join(','), e: x.evolvesFrom || '', t: type, k: kind,
    ae: [...abilityEnergy].join(','), f: x.kind === 'pokemon' ? featOf(x, sub, ability, abilityEnergy).join(',') : '' };
  Object.keys(w).forEach((k) => { if (!w[k]) delete w[k]; });
  return Object.keys(w).length ? w : null;
}
// Energy symbols as canon() leaves them ("{D}" → "d")
const ELETTER = { g: 'grass', r: 'fire', w: 'water', l: 'lightning', p: 'psychic', f: 'fighting', d: 'darkness', m: 'metal', y: 'fairy' };
// What a Pokémon's text says it does, as numbers (scripts/ai-games.mjs: the role model learns from the cards the AI
// games play and guesses the rest; the same numbers can later say which decks a new card fits). Order = FEATURES.
export const FEATURES = ['hp', 'stage', 'multiPrize', 'retreat', 'abilities', 'abSearch', 'abDraw', 'abAccel', 'abDamage', 'abLock',
  'abProtect', 'abEnergy', 'attacks', 'maxDamage', 'bestPerEnergy', 'cheapestHit', 'effectOnly'];
function featOf(x, sub, ability, abilityEnergy) {
  const ab = ability.join(' | ');
  const hits = (x.attacks || []).map((a) => {
    const cost = (a.cost || []).map(canon).filter((c) => c && c !== 'free').length;
    return { cost, dmg: parseInt(String(a.damage || '').replace(/[^0-9]/g, ''), 10) || 0 };
  });
  const dmg = hits.filter((h) => h.dmg > 0);
  return [
    parseInt(x.hp, 10) || 0,
    sub.includes('stage2') ? 2 : sub.includes('stage1') ? 1 : 0,
    sub.some((t) => /^(ex|v|vmax|vstar|gx|mega)$/.test(t)) ? 1 : 0,
    x.retreat || 0,
    (x.abilities || []).length,
    /search (your|their) deck/.test(ab) ? 1 : 0,
    /\bdraw\b/.test(ab) ? 1 : 0,
    /\battach\b.*\benergy\b/.test(ab) ? 1 : 0,
    /damage counters?|\bdamage to\b|\bmore damage\b/.test(ab) ? 1 : 0,
    /can t (play|use|attach|retreat)|have no abilities|abilities .* no effect/.test(ab) ? 1 : 0,
    /\bheal\b|prevent all|takes? \d+ less damage/.test(ab) ? 1 : 0,
    abilityEnergy.size ? 1 : 0,
    hits.length,
    dmg.length ? Math.max(...dmg.map((h) => h.dmg)) : 0,
    dmg.length ? Math.max(...dmg.map((h) => h.dmg / Math.max(1, h.cost))) : 0,
    dmg.length ? Math.min(...dmg.map((h) => h.cost)) : 9,
    hits.filter((h) => !h.dmg).length
  ].map((v) => Math.round(v * 10) / 10);
}
export function fromPtcg(c) {
  const kind = c.supertype === 'Pokémon' ? 'pokemon' : c.supertype === 'Energy' ? 'energy' : 'trainer';
  const x = { kind, name: c.name, hp: c.hp, types: c.types, subtypes: c.subtypes, abilities: c.abilities, attacks: c.attacks, text: kind === 'pokemon' ? [] : c.rules,
    retreat: c.convertedRetreatCost || (c.retreatCost || []).length, evolvesFrom: c.evolvesFrom };
  const roles = rolesOf(x);
  return [fxOf(x), c.regulationMark || '', roles, effectOf(x), worksOf(x, roles)];
}
function fromDex(c) {
  const kind = c.category === 'Pokemon' ? 'pokemon' : c.category === 'Energy' ? 'energy' : 'trainer';
  const x = { kind, name: c.name, hp: c.hp, types: c.types,
    // TCGdex writes stages as "Stage1" / "Stage2"
    subtypes: [c.trainerType, c.energyType, String(c.stage || '').replace(/^stage\s*(\d)$/i, 'Stage $1'), c.suffix].filter(Boolean),
    abilities: (c.abilities || []).map((a) => ({ name: a.name, text: a.effect })),
    attacks: (c.attacks || []).map((a) => ({ name: a.name, cost: a.cost, damage: a.damage, text: a.effect })),
    text: kind === 'pokemon' ? [] : String(c.effect || '').split(/\n+/), retreat: c.retreat, evolvesFrom: c.evolveFrom };
  const roles = rolesOf(x);
  return [fxOf(x), c.regulationMark || '', roles, effectOf(x), worksOf(x, roles)];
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
      if (hit[4]) c.wk = hit[4];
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
      if (hit[4]) c.wk = hit[4];
    }
  }
  // Reprint sets neither source has (Prize Pack Series, Jumbo cards…) print the original's number: a card with no fx
  // takes the one of the English cards with the same name and number, when they all agree
  const base = (n) => norm(String(n || '').replace(/\s*[\[(].*$/, '').replace(/\s+-\s+.*$/, '').replace(/\s+\d+\/\d+$/, ''));
  const known = {};
  ours.forEach((s) => s.cards.forEach((c) => {
    if (!c.fx) return;
    const k = base(c.n) + '|' + numKey(c.no), was = known[k];
    known[k] = !was ? [c.fx, c.rg || '', c.ro || '', effect.get(c) || '', c.wk || null] : was[0] === c.fx ? was : 'many';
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
    if (hit[4]) c.wk = hit[4];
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

// works-pokemon.json (phase 6): what every Standard-legal card needs and gives, from its text alone (worksOf), so the
// app's decks can suggest cards that work together before any tournament list plays them. Independent of Limitless:
// built every night from the cards' text. Keys as in meta-pokemon.json: the card's fx, 'energy:<type>' for basic
// Energy. sets: the build's sets after addCardText (fx / rg / ro / wk on the cards); formats: the repo's formats.json.
// ai: tonight's ai-games-pokemon.json (scripts/ai-games.mjs) or null: adds each Pokémon's role (attacker / support),
// from the AI games or guessed from its text, and drops a support Pokémon's attack costs from its needs.
export function buildWorks(sets, formats, ai) {
  const marks = (formats && formats.standard && formats.standard.marks) || [];
  const base = (n) => String(n || '').replace(/\s*[\[(].*$/, '').replace(/\s+-\s+.*$/, '').trim();
  const cards = {}, legal = new Set(), extra = {};
  let pokemon = 0;
  const english = sets.filter((s) => s.game === 'pokemon' && s.lang === 'en' && !/jumbo|oversize/i.test(s.name));
  // A card is legal when any printing has a Standard mark (an older printing of a reprint counts as the same card)
  english.forEach((s) => s.cards.forEach((c) => { if (c.fx && marks.includes(c.rg)) legal.add(c.fx); }));
  for (const s of english) {
    for (const c of s.cards) {
      if (c.sd || !c.fx || !c.wk) continue;
      const energy = c.wk.k === 'basic-energy';
      if (!energy && !legal.has(c.fx)) continue;
      const key = energy ? (c.wk.t ? 'energy:' + c.wk.t : null) : c.fx;
      if (!key) continue;
      const w = c.wk, was = cards[key];
      if (was) { if (s.date && (!was[7] || s.date < was[7])) was[7] = s.date; continue; }
      cards[key] = [energy ? 'Basic ' + w.t[0].toUpperCase() + w.t.slice(1) + ' Energy' : base(c.n), w.k || '', w.t || '', w.n || '', w.h || '', w.g || '', w.e || '', s.date || '', '', '', ''];
      if (w.f) extra[key] = { f: w.f.split(',').map(Number), ae: w.ae ? w.ae.split(',') : [] };
      if (w.k && /^(basic|stage-[12]|pokemon)$/.test(w.k)) pokemon++;
    }
  }
  const roles = addRoles(cards, extra, ai);
  console.log('  works: ' + Object.keys(cards).length + ' Standard cards (' + pokemon + ' Pokémon) with needs / gives from their text; roles: ' + roles);
  return { builtAt: new Date().toISOString(), marks, source: 'card text (pokemontcg.io, TCGdex), read by rules: not tournament results' +
    (ai ? '; roles from ' + ai.source : ''),
    cols: ['name', 'kind', 'type', 'needs', 'hard', 'gives', 'evolvesFrom', 'firstDate', 'role', 'roleFrom', 'ability'], cards };
}
