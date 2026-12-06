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
  const identity = {}, banned = [], seen = new Set();
  for (const c of cards) {
    const legal = c.legalities && c.legalities.commander;
    if (legal !== 'legal' && legal !== 'banned') continue;
    const name = magicName(c.name);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const id = ORDER.split('').filter((l) => (c.color_identity || []).includes(l)).join('');
    (identity[id] = identity[id] || []).push(name);
    if (legal === 'banned') banned.push(name);
  }
  Object.values(identity).forEach((l) => l.sort());
  banned.sort();
  console.log('  commander: ' + seen.size + ' card names, ' + banned.length + ' banned (Scryfall, ' + String(info.updated_at || '').slice(0, 10) + ')');
  return { builtAt: new Date().toISOString(), source: 'Scryfall (scryfall.com) bulk data', scryfallAt: info.updated_at || null, banned, identity };
}
