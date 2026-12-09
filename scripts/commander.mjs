// Magic Commander facts for the app's deck rules check (owner's request, Dec 6 2026: "add color identity and ban list
// checks for commander"), from Scryfall's free bulk data (the "Oracle Cards" file: one entry per card name, updated
// daily; Scryfall's own recommended way to read many cards, no API calls per card). Published as
// magic-commander.json, which the app downloads only when a Commander deck is opened:
//   identity   card names grouped by color identity ('' = colorless, else letters in WUBRG order): Scryfall's
//              color_identity already counts mana symbols in the rules text, color indicators and both faces
//   banned     names banned in Commander (legalities.commander), so the list follows the official one by itself
// Names are written the way the app compares them (decks.js magicName: lower case, no accents, front face of a
// two-faced card). Only cards Commander knows (legal or banned): no tokens, Art Series, un-cards or Alchemy versions.
// A night Scryfall doesn't answer keeps last night's file (build-data.mjs).
import zlib from 'node:zlib';

const BULK = 'https://api.scryfall.com/bulk-data/oracle-cards';
const UA = { 'User-Agent': 'kms-collection-data-build', Accept: 'application/json' };
const ORDER = 'WUBRG';

// The same as the app's magicName() in web/js/screens/decks.js (keep them the same)
export function magicName(n) {
  return String(n || '').split(' // ')[0].replace(/\s*\([^)]*\)/g, '').replace(/\s*\[[^\]]*\]/g, '').replace(/\s+-\s+\S+\/\S+$/, '')
    .toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
}

export async function buildCommander() {
  const info = await fetch(BULK, { headers: UA, signal: AbortSignal.timeout(60000) }).then((r) => {
    if (!r.ok) throw new Error('Scryfall bulk data answered ' + r.status);
    return r.json();
  });
  // Now a gzipped file of one card per line (jsonl_download_uri); older answers gave one JSON list (download_uri)
  const url = info.jsonl_download_uri || info.download_uri;
  if (!url) throw new Error('Scryfall bulk data gave no file');
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(600000) });
  if (!res.ok) throw new Error('Scryfall oracle cards answered ' + res.status);
  let body = Buffer.from(await res.arrayBuffer());
  if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
  const text = body.toString('utf8');
  const cards = /^\s*\[/.test(text) ? JSON.parse(text) : text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
  const identity = {}, banned = [], gameChangers = [], seen = new Set(), maybe = [];
  for (const c of cards) {
    const legal = c.legalities && c.legalities.commander;
    if (legal !== 'legal' && legal !== 'banned') continue;
    const name = magicName(c.name);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const id = ORDER.split('').filter((l) => (c.color_identity || []).includes(l)).join('');
    (identity[id] = identity[id] || []).push(name);
    if (legal === 'banned') banned.push(name);
    if (c.game_changer) gameChangers.push(name);
    const text = [c.oracle_text || ''].concat((c.card_faces || []).map((f) => f.oracle_text || '')).join('\n');
    if (MAYBE.test(text)) maybe.push(c.name);
  }
  Object.values(identity).forEach((l) => l.sort());
  banned.sort();
  gameChangers.sort();
  // Mass land denial and extra-turn cards, for the power bracket: Commander Spellbook marks them (its own reading of
  // Wizards' bracket rules); its bracket estimate answers for up to 600 cards a call, so only cards whose text could be
  // one are asked (a few calls a night). A night it doesn't answer leaves the two lists out (the app says so)
  const flags = await spellbookFlags(maybe).catch((e) => { console.warn('  commander: Commander Spellbook flags: ' + e.message); return null; });
  console.log('  commander: ' + seen.size + ' card names, ' + banned.length + ' banned, ' + gameChangers.length + ' Game Changers' +
    (flags ? ', ' + flags.massLandDenial.length + ' mass land denial, ' + flags.extraTurns.length + ' extra turns (of ' + maybe.length + ' asked)' : '') +
    ' (Scryfall, ' + String(info.updated_at || '').slice(0, 10) + ')');
  return Object.assign({ builtAt: new Date().toISOString(), source: 'Scryfall (scryfall.com) bulk data' + (flags ? '; Commander Spellbook (commanderspellbook.com)' : ''),
    scryfallAt: info.updated_at || null, banned, gameChangers }, flags || {}, { identity });
}

// Cards whose text could make them mass land denial or an extra turn (Spellbook decides which are)
const MAYBE = /extra turn|\blands?\b[^.]*\b(destroy|sacrific|exile|untap|return|are (mountains|swamps|islands|plains|forests))|\b(destroy|sacrifice|exile|return)\b[^.]*\blands?\b|nonbasic lands?\b|don't untap|doesn't untap|can't untap/i;
const SPELLBOOK = 'https://backend.commanderspellbook.com';
const SB_UA = { 'User-Agent': 'kms-collection-data-build (github.com/nymsworld/kms-collection-data)', 'Content-Type': 'application/json', Accept: 'application/json' };

async function spellbookFlags(names) {
  const massLandDenial = new Set(), extraTurns = new Set();
  for (let i = 0; i < names.length; i += 600) {
    const main = names.slice(i, i + 600).map((card) => ({ card, quantity: 1 }));
    const r = await fetch(SPELLBOOK + '/estimate-bracket', { method: 'POST', headers: SB_UA, body: JSON.stringify({ commanders: [], main }), signal: AbortSignal.timeout(120000) });
    if (!r.ok) throw new Error('bracket estimate answered ' + r.status);
    const j = await r.json();
    for (const c of j.cards || []) {
      const name = magicName(c.card && typeof c.card === 'object' ? c.card.name : c.card);
      if (c.massLandDenial) massLandDenial.add(name);
      if (c.extraTurn) extraTurns.add(name);
    }
    await new Promise((res) => setTimeout(res, 1000)); // well under its 80 calls a minute
  }
  return { massLandDenial: [...massLandDenial].sort(), extraTurns: [...extraTurns].sort() };
}

// Two-card combos for the power bracket (magic-combos.json): from Commander Spellbook's published combo list (its bulk
// file, ~35 MB gzipped and over 500 MB unpacked, too big to read whole: read one combo at a time). Only combos of
// exactly two cards that Spellbook doesn't rate harmless (its tags: E Exhibition and C Core are fine in any bracket;
// O Oddball, P Powerful, S Spicy = Bracket 3; R Ruthless = early or cheap, Bracket 4; B = uses a banned card). Each
// combo: [card, card, tag, what it makes (its first result), Spellbook id]
const COMBOS = 'https://json.commanderspellbook.com/variants.json.gz';

export async function buildCombos() {
  const res = await fetch(COMBOS, { headers: { 'User-Agent': SB_UA['User-Agent'] }, signal: AbortSignal.timeout(600000) });
  if (!res.ok) throw new Error('Commander Spellbook combos answered ' + res.status);
  const { Readable } = await import('node:stream');
  const combos = [], seen = new Set();
  let all = 0;
  for await (const v of objectsIn(gunzipped(Readable.fromWeb(res.body)), 'variants')) {
    all++;
    if (v.status !== 'OK' || !v.uses || v.uses.length !== 2 || 'EC'.indexOf(v.bracketTag) >= 0) continue;
    const pair = v.uses.map((u) => magicName(u.card && u.card.name)).sort();
    if (!pair[0] || !pair[1] || pair[0] === pair[1]) continue;
    const key = pair.join('|');
    if (seen.has(key)) continue; // the same two cards: the first is enough
    seen.add(key);
    const made = (v.produces || []).map((p) => p.feature && p.feature.name).filter(Boolean);
    combos.push([pair[0], pair[1], v.bracketTag, made.filter((m) => /^win the game$/i.test(m))[0] || made[0] || '', v.id]);
  }
  if (all < 1000) throw new Error('Commander Spellbook combos: only ' + all + ' read');
  console.log('  combos: ' + combos.length + ' two-card combos (of ' + all + ' in Commander Spellbook)');
  return { builtAt: new Date().toISOString(), source: 'Commander Spellbook (commanderspellbook.com)', combos };
}

// The file unpacked: fetch already unpacks it when the server says it's gzipped, so look at its first bytes
async function* gunzipped(stream) {
  const it = stream[Symbol.asyncIterator]();
  const first = await it.next();
  if (first.done) return;
  const rest = (async function* () { yield first.value; for (let x = await it.next(); !x.done; x = await it.next()) yield x.value; })();
  if (first.value[0] === 0x1f && first.value[1] === 0x8b) {
    const { Readable } = await import('node:stream');
    yield* Readable.from(rest).pipe(zlib.createGunzip());
  } else yield* rest;
}

// Each object inside the top-level array `key` of a JSON document, read from a byte stream without holding it all
async function* objectsIn(stream, key) {
  let depth = 0, inStr = false, esc = false, keyBuf = null, lastKey = '', inList = false, capturing = false, parts = [];
  for await (const chunk of stream) {
    const s = chunk.toString('latin1'); // one character per byte; an object's bytes are decoded as UTF-8 once whole
    let start = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (c === 92) esc = true;
        else if (c === 34) { inStr = false; if (keyBuf !== null) lastKey = keyBuf; keyBuf = null; }
        else if (keyBuf !== null) keyBuf += s[i];
        continue;
      }
      if (c === 34) { inStr = true; keyBuf = depth === 1 ? '' : null; continue; }
      if (c === 123 || c === 91) {
        depth++;
        if (depth === 2) inList = c === 91 && lastKey === key;
        else if (depth === 3 && inList && c === 123) { capturing = true; start = i; parts = []; }
      } else if (c === 125 || c === 93) {
        if (depth === 3 && capturing && c === 125) {
          parts.push(s.slice(start, i + 1));
          capturing = false;
          yield JSON.parse(Buffer.from(parts.join(''), 'latin1').toString('utf8'));
        }
        depth--;
      }
    }
    if (capturing) parts.push(s.slice(start));
  }
}
