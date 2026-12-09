# KMS Collection data: notes for future changes

Public repo (owner's choice, Nov 2026: public repos get free Actions minutes) holding only the card data build for
KMS Collection (the app is the private repo `nymsworld/kms-collection`). No secrets or private code here: the
workflow's Cloudflare token comes from the repo's Actions secrets (`CLOUDFLARE_API_TOKEN`, Pages-only;
`CLOUDFLARE_ACCOUNT_ID`). Never add a `pull_request` trigger (forks' runs must never see the secrets).

- `scripts/build-data.mjs`: everything about the data (its top comment lists the files). Games are the `GAMES`
  table: Pokémon from Card.api's prices.json; Magic, Yu-Gi-Oh! (and One Piece / Lorcana when turned on, the owner's
  plan) from tcgcsv's TCGplayer categories. Sealed products are in each set's file (`sd: 1`, after the cards).
  IDs follow Card.api's (`tcg-<product>`, `-foil`, `-1st-edition`, `-reverse`) so KMS staff prices line up.
- Pokémon sets fixed up after reading (owner's reports, Nov 2026), in this order:
  - Card.api lists many English sets twice: the card API's half (dated, its series = the era) and TCGplayer's
    (undated). `mergeSameName` joins names equal apart from accents and punctuation ("Pokemon GO" / "Pokémon GO";
    letters of every script count, so Chinese names don't collide), `mergeSplitSets` one name inside the other on the
    same date ("Scarlet & Violet" / "… Base Set"), `mergeNamedTwice` the rest: the `EN_SAME_SET` table (base sets,
    every Black Star promo series, trainer kits, Classic / Radiant Collection), "XY - X" / "SM - X" → "X", "Power
    Keepers" + "EX Power Keepers" → "EX Power Keepers", "Macdonald's Collection YYYY" → "McDonald's Promos YYYY",
    Japanese "M-P Promotional Cards" → "M-P Promos", and Chinese-named few-card halves into the English-named set with
    the same code and total. `joinSets` keeps the biggest half's key and drops a card already there (same ID, same
    product + printing + number, or no product and same number + name).
  - `attachSubsets`: "Set: Piece" / "Set (…)" (Shiny Vault, Radiant Collection, Base Set (Shadowless)) takes its
    set's date and era, so it's listed next to it. Subsets stay their own lists (as TCGplayer and the card API have them).
  - `pokemonEra`: McDonald's by year (`mcdonaldsEra`); English: the card API's series (`API_SERIES` maps its odd ones:
    Call of Legends → HGSS, "Trainer kits" / "McDonald's Collection" → by name), else the name's prefix (`NAME_ERAS`),
    else a code with a digit, else the date (`ERA_STARTS`); other languages: era names / "X-P" promos by name, else
    the code (`ERAS`, case-sensitive and anchored: "MCAP", "MG", "SAMPLE" aren't eras) if it fits the date, else the
    date. Japanese TCGplayer groups without a code keep their date (they're real release dates) unless re-listed in
    the last 180 days. "Promos, decks & more" (no era) is for products of no one era: league/prize/championship
    cards, Battle Academy, Trick or Trade, misc products, Japanese promo grab-bags.
  - Energy types (Nov 30, 2026, the app's folder "Energy type" sort): each English Pokémon card's first type from the
    card API (same pages as the artists; `types.json` keeps last night's), set files' `ty`, the card lists' `type`
    column; other cards borrow the most common type of their Pokémon (`fillTypes`, `typeName`). TCGdex's English
    logos fill in for English sets with no pokemontcg.io logo and no pack picture; sets left with `ik: 'card'` get a
    drawn badge in the app.
  - `splitDeckExclusives` (owner's request, Nov 30, 2026): English "Deck Exclusives" becomes one set per era
    ("Deck Exclusives (XY)", key `en-deck-exclusives-<era>`); card IDs stay, so it's not in `moved` (the app finds a
    moved card by ID). A card's era: a tag in its name (era prefix, a year, an English set's name), a letter prefix on
    its number, the same name + number + total (or name + total) in one era's sets, else for TCGplayer products since
    2017 the nearest set by product ID among eras with that total. The few it can't place stay in "Deck Exclusives".
  - `dropPatternReverses` (Ascended Heroes: a Poké Ball / Energy Symbol pattern card's "-reverse" twin is the same
    card) and `dropSameProduct` (one card under the card API's ID and TCGplayer's in one set; keeps the staff-priced,
    else non-sealed, else `tcg-` one).
  - Every ID or set key dropped that way is in sets.json `moved` ({ cards: {old: kept}, sets: {oldKey: newKey} },
    carried over from last night's build while the old one stays gone) so the app can remap saved copies / folders.
  - English dates and eras: the card API, else pokemontcg.io's set list, else last night's sets.json (the card API
    doesn't answer from every network: local runs use the fallbacks).
- `scripts/images.mjs` (owner's request, Nov 2026: cards with no picture): TCGplayer products with no picture
  (tcgcsv `imageCount` 0; Pokémon's products are read from tcgcsv for this) get `ni: 1` plus `ip` (another printing's
  product with a picture: same set + number, same name + number, Magic / Yu-Gi-Oh! also name alone) or `img` from
  Scryfall (Magic, by TCGplayer id), pokemontcg.io's data repo / TCGdex (Pokémon, set + number). Outside answers are
  cached in the published `pictures.json` (misses re-asked weekly). The catalog's last column `picture` = '' (own
  product), a product id, a URL or '-'. Then (owner's decision, Nov 2026: "scrape what we need to, it's not for
  profit") `scripts/official-pictures.mjs`: Traditional Chinese from asia.pokemon-card.com/tw, Simplified Chinese
  from the GitHub dataset duanxr/PTCG-CHS-Datasets (via cdn.jsdelivr.net), Japanese from www.pokemon-card.com (cards
  from 2006 on; full-size pictures, its thumbs are patchy). One request at a time per site; misses re-asked monthly. Yu-Gi-Oh!: YGOPRODeck's
  picture by card name (cardinfo.php, nightly for cards not looked up that week). Never TCGplayer's site. The app's
  privacy page lists every picture host: add new ones.
- `scripts/hosted-pictures.mjs` (owner's request, Nov 2026): big pictures (official Pokémon sites, the jsDelivr dataset,
  pokemontcg.io PNGs; 165-300 KB) get a 250 px WebP copy (~15-20 KB) on the data site at `/pictures/s/<sha1>.webp`
  (`img` = copy, `il` = original for the card window); YGOPRODeck's are copied as they are to `/pictures/ygo/` and
  never shown from its server (YGOPRODeck asks for that). Copies are kept between nights in `.cache/pictures` by
  actions/cache (a missing one is taken from the live site, else made again); needs `sharp` (the workflow installs
  it; `npm install --no-save --no-package-lock sharp@0.35.5` locally, without it originals are kept). `pictures/ygo/`
  in the repo = the first hand-downloaded copies (seed).
- `scripts/cond-ratios.mjs` (owner's request, Nov 28, 2026; never scrape TCGplayer): `pricing.json` `condRatios`, the
  typical condition / Near Mint ratio (median, 1.5 IQR outliers dropped) learned from every card with real condition
  prices (`cm`), by NM band (<$5, 5-20, 20-50, 50-200, 200+) x game x set age (vintage <2003, older <2017, modern) x
  rarity group; a group is published per condition only with 12+ cards, and the app (kms-collection
  `web/js/pricing.js` `learnedRatio`, same groups: keep them the same) walks `lookup` from finest to coarsest.
  `check` = a 20% held-out test against the old flat percents (printed in the build log). The cards with `cm` are
  Card.api's JustTCG choice (shop stock and cards over $50), mostly Pokémon.
- `scripts/card-text.mjs` (owner's plan for decks, Dec 4, 2026; kms-collection `docs/ideas/deck-upgrades.md` phase 2):
  every English Pokémon card's `fx` (8-character hash of its game text: name, HP, types, abilities, attacks; a
  Trainer's / Energy's fx is its name, without a character in brackets, plus `effectOf`: the numbers in its text and
  whether it flips a coin (owner, Dec 5, 2026: the old Boss's Orders is the same card and legal; its wording changed
  between printings and pokemontcg.io names one "Boss's Orders (Ghetsis)"; the Play! Pokémon tournament handbook,
  4.1.3: same name and "functionally identical" text, so Base Set Potion or the old Energy Retrieval aren't the
  current card), so reprints share it and a reprint in Standard makes older printings legal in the app) and `rg`
  (regulation mark), in set files and as the catalog's last two columns. From pokemontcg.io's data repo (the card API's
  IDs are pokemontcg.io's, so a set's most common ID prefix finds its file; TCGplayer-numbered cards go by number),
  else TCGdex card by card for English sets pokemontcg.io doesn't have yet (by name). Answers kept in the published
  `card-text.json` and re-read for sets under 120 days old or answers over 30 days (TCGdex misses: weekly).
  pokemontcg.io's `legalities` lag rotations, so Standard comes from **`formats.json` (repo root, kept by hand: the
  Standard regulation marks; change it at each rotation)**, copied to the data site. Also each card's `ro` (roles
  from its text by ~30 rules, `rolesOf`), published only in meta-pokemon.json.
  **Works** (phase 6, Dec 5, 2026): `worksOf` reads what each card **needs** (colored attack costs → `energy:<type>`,
  `accel` for 3+ Energy attacks, `switch` for retreat 3+, Stage 1 / 2 → `search-evolution` / `evolve-skip`, Energy in
  the discard pile, a Tool, a Stadium…), its **hard** needs (`type:<type>` from "your Fire Pokémon", `stage-2` for Rare
  Candy, `ancient` / `future` / `tera`) and what it **gives** (its roles, `accel:<type|any>:<deck|discard|hand>`,
  `discard-energy`, `discard`, `tool`, `stadium`, its Ancient / Future / Tera tag, basic Energy's type), plus
  `evolvesFrom`, one sentence at a time (the keys are listed above `worksOf`; the app's `WORKS_MEETS` in decks.js
  matches them: keep both the same). `buildWorks` publishes **`works-pokemon.json`** (~200 KB, every Standard card
  by fx and basic Energy as `energy:<type>`: name, kind, type, needs, hard, gives, evolvesFrom, first release date)
  every night, with or without Limitless; the app downloads it only with "Suggest upgrades" on. The set files don't
  carry it (`wk` is deleted like `ro`). Since Dec 8 2026 (cache v6) `worksOf` also gives `ae` (Energy types an Ability
  asks for: "if this Pokémon has any {D} Energy attached") and `f` (a Pokémon's text as numbers, `FEATURES`), and works
  rows have three more columns: role, roleFrom, ability (filled by `ai-games.mjs` `addRoles`).
- `scripts/ai-games.mjs` (owner's request, Dec 8 2026: deck suggestions treated support Pokémon as attackers):
  **`ai-games-pokemon.json`** from Kaggle's PTCG AI Battle Challenge daily episode datasets (public, CC0, no account;
  `.../datasets/download/kaggle/the-pokemon-company-ptcg-ai-battle-challenge-playground-episodes-<date>/<file>`). Each
  night: up to 3 new days of the last 21 (some days have no dataset), the top 100 games of each by rating (~11 MB a
  game, ~2.5 minutes), read from step 0's `visualize` frames (the per-player logs double-count): per Pokémon by name
  and printed HP, matches in play / attacks / Energy attached; per Trainer, plays and what left the deck right after.
  The file is also the next night's starting point (no actions/cache); a night Kaggle fails keeps last night's.
  `addRoles` (called by `buildWorks`): attacker at 0.75+ attacks per match in play, else support (support drops its
  attack costs from needs, keeps its Ability's Energy); pre-evolutions nobody played follow their evolutions; a small
  logistic regression on `f` guesses the rest but is used only once it's 80%+ right on 20+ held-out cards (Dec 8
  2026: 16 cards, 63%, off). The build log names Trainers seen fetching that the text rules don't read as a search.
- `scripts/meta.mjs` (same plan, phase 3): `meta-pokemon.json` from Limitless's open API (play.limitlesstcg.com/api,
  no key: owner's choice; it allows 50 calls in 5 minutes and says so in a `RateLimit` header, which `api()` follows).
  Finished online Standard tournaments of 32+ players (not BANLIST / GLC events) in the window: the last 4 weeks, or
  since the newest Standard set's release if later (owner's choice). Each tournament's standings are read once into
  `.cache/meta/lists.json` (actions/cache, never published; the first night reads the whole window, ~15 minutes).
  List lines → our card → `fx` (printed set codes are learned from the lists: the set where that number has that
  name), basic Energy as `energy:<type>`, else `n:<name>`. Per archetype (10+ lists; Limitless's own label): each card's
  inclusion, usual count, lift (good lists = 60%+ wins or a top-eighth placing), newer weeks weigh more; substitutes
  (rarely together, same company: co-occurrence ratio + cosine of context); roles of Standard cards; the learned codes.
  A night Limitless doesn't answer keeps the lists read before, else last night's file.
- `scripts/commander.mjs` (owner's request, Dec 6 2026): `magic-commander.json` for the app's Commander deck check,
  from Scryfall's free bulk data (the daily "Oracle Cards" file, ~25 MB gzipped, one download a night; never per-card
  calls): each card name's color identity (names grouped by identity, '' = colorless; Scryfall's `color_identity`
  counts rules-text mana symbols, color indicators and both faces) and the Commander banned list
  (`legalities.commander`), so the ban list follows the official one with no hand-kept list. Only cards legal or banned
  in Commander. Names use the app's `magicName()` (decks.js; keep the two the same). ~630 KB (~230 KB gzipped); a night
  Scryfall doesn't answer keeps last night's file. Scryfall has no "banned as commander" field (none on the list now).
  **Power bracket** (owner's request, Dec 8 2026): the same file has `gameChangers` (Scryfall's `game_changer`, the
  official list), `massLandDenial` and `extraTurns` (Commander Spellbook's marks, read with a few calls to its
  `/estimate-bracket` for the ~1,350 cards whose text could be one: `MAYBE`; a night it fails keeps last night's two
  lists), and `buildCombos` writes `magic-combos.json`: every two-card combo in Spellbook's bulk file
  (`variants.json.gz`, ~35 MB gzipped, 500+ MB unpacked, so read one combo at a time by `objectsIn`) that its bracket tag
  doesn't call harmless (E / C left out): `[card, card, tag, result, id]`, ~3,600 (~320 KB, ~70 KB gzipped). The app's
  bracket rules are in decks.js `bracketOf`.
- `scripts/magic-printings.mjs` (owner's request, Dec 8 2026: a deck copied into Moxfield left cards out): `magic-printings.json`,
  Scryfall's set code and number for each Magic printing whose TCGplayer code / number differ (~31,000 of 168,000; ~14,000
  more Scryfall doesn't have at all, written as "" = copy by name only), matched by TCGplayer product ID, else the same name
  in the same set. From Scryfall's "Default Cards" bulk file (~80 MB gzipped, read as a stream); a night it fails keeps
  last night's. The app's Magic decks copy with Scryfall's codes and accept both when a list is pasted.
- `.github/workflows/build-data.yml`: nightly at 10:45 UTC, deploys `out/` to the Pages project
  `kms-collection-data`. A failing source fails the run: the live data stays on the last good night.
- Local test: `node scripts/build-data.mjs --card-api ../Card.api --games pokemon` (any subset of games).
