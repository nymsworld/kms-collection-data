// Scryfall's set code and collector number for each Magic printing whose TCGplayer code / number (sets.json `code`,
// the card's `no`) differs (owner's report, Dec 8 2026: a deck copied from the app into Moxfield left cards out).
// Moxfield, Archidekt and MTG Arena use Scryfall's codes; ours come from TCGplayer, which differs for ~18% of
// printings: The List (LIST vs PLST), prerelease promos (PPFRA 91 vs PFRA 91p), World Championship decks (WCD vs
// WC97…), Collectors' Edition (IED vs CEI) and others. Published as magic-printings.json, read by the app's Magic
// decks: Copy list writes Scryfall's code, and pasting a list matches either code (both are aliases of one card).
//   ids   card ID → "SET number" (Scryfall's), or "" = Scryfall has no such printing (foreign, Art Series…): copied by
//         name only. Printings whose TCGplayer code and number already match aren't listed.
// Matched by TCGplayer product ID (Scryfall's tcgplayer_id / tcgplayer_etched_id), else the same name in the same set.
// From Scryfall's free "Default Cards" bulk file (every English printing, updated daily; ~80 MB gzipped, read as a
// stream). A night Scryfall doesn't answer keeps last night's file (build-data.mjs).
import zlib from 'node:zlib';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { magicName } from './commander.mjs';

const BULK = 'https://api.scryfall.com/bulk-data/default-cards';
const UA = { 'User-Agent': 'kms-collection-data-build', Accept: 'application/json' };

// sets: the build's sets (game, code, cards with id / n / no / pr / sd)
export async function buildMagicPrintings(sets) {
  const info = await fetch(BULK, { headers: UA, signal: AbortSignal.timeout(60000) }).then((r) => {
    if (!r.ok) throw new Error('Scryfall bulk data answered ' + r.status);
    return r.json();
  });
  const url = info.jsonl_download_uri;
  if (!url) throw new Error('Scryfall bulk data gave no JSON lines file');
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(900000) });
  if (!res.ok || !res.body) throw new Error('Scryfall default cards answered ' + res.status);
  let input = Readable.fromWeb(res.body);
  if (/\.gz$/.test(url) && res.headers.get('content-encoding') !== 'gzip') input = input.pipe(zlib.createGunzip());
  const byProduct = new Map(), bySetNum = new Map(), bySetName = new Map();
  for await (const line of readline.createInterface({ input, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    const c = JSON.parse(line);
    if (c.lang !== 'en' || !c.set || !c.collector_number) continue;
    const at = c.set.toUpperCase() + ' ' + c.collector_number, name = magicName(c.name);
    if (c.tcgplayer_id) byProduct.set(String(c.tcgplayer_id), at);
    if (c.tcgplayer_etched_id) byProduct.set(String(c.tcgplayer_etched_id), at);
    bySetNum.set(at, name);
    const k = c.set.toUpperCase() + '|' + name;
    if (!bySetName.has(k)) bySetName.set(k, at);
  }
  const ids = {};
  let cards = 0, same = 0, byId = 0, byName = 0, none = 0;
  for (const s of sets) {
    if (s.game !== 'magic') continue;
    const code = String(s.code || '').toUpperCase();
    for (const c of s.cards) {
      if (c.sd) continue;
      cards++;
      const ours = code + ' ' + (c.no || ''), name = magicName(c.n);
      let at = c.pr && byProduct.get(String(c.pr));
      if (at) byId++;
      else if (bySetNum.get(ours) === name) at = ours;
      else if ((at = bySetName.get(code + '|' + name))) byName++;
      if (at === ours) { same++; continue; }
      if (!at) none++;
      ids[c.id] = at || '';
    }
  }
  console.log('  magic printings: ' + cards + ' cards, ' + same + ' same as Scryfall, ' + (cards - same - none) + ' with Scryfall\'s code (' +
    byId + ' by product, ' + byName + ' by name in the set), ' + none + ' name only (Scryfall, ' + String(info.updated_at || '').slice(0, 10) + ')');
  return { builtAt: new Date().toISOString(), source: 'Scryfall (scryfall.com) bulk data', scryfallAt: info.updated_at || null, ids };
}
