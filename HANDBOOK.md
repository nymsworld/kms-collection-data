Last updated: 2026-12-07 - covers commits up to 8c64345

# Recovery Handbook: kms-collection-data

Written so you (or a hired developer) can keep this project running without an AI assistant. Plain English. Where something could not be verified it says so. No secret values are in this file; it only names where they live.

## 1. What this is and who it's for

This project builds the **card database** behind the free "Misplay Collecting" app/website (collect.kantomisplay.cc). Every night a computer at GitHub gathers every set, card and sealed product of Pokemon, Magic: The Gathering and Yu-Gi-Oh!, with TCGplayer market prices, packs it into files, and publishes them to a free Cloudflare website. The app downloads those files so it never needs its own server for card data. It is public on GitHub on purpose (public repos get free automation minutes). It contains no secrets and no collector data.

## 2. Big-picture map

```
 Card.api (GitHub, your repo)  --Pokemon prices, set names, KMS price rules, condition prices-->
 tcgcsv.com                    --TCGplayer sets/products/prices for Magic, Yu-Gi-Oh!-------------->  build-data.mjs
 api.tcgdex.net                --Pokemon artists, English dates/eras, energy types---------------->  (runs nightly on
 Scryfall, pokemontcg.io,      --pictures for cards TCGplayer has none for----------------------->   GitHub Actions)
 TCGdex, official Pokemon sites, YGOPRODeck, jsDelivr dataset                                            |
 play.limitlesstcg.com (tournament deck lists), Scryfall bulk data (Commander colors/bans) ------------>  |
                                                                                                         v
                                                              out/ folder -> Cloudflare Pages project "kms-collection-data"
                                                                       https://kms-collection-data.pages.dev/data/
                                                                                                         |
                                                                                                         v
                                                       kms-collection (private repo): website + Android app read the files
```

Sibling projects in `C:\Users\nmartin\Documents\GitHub`:
- **Card.api**: READ by this project (prices.json, price_rules.json, prices_magic.json, prices_yugioh.json). This project never writes to it. It runs its own price run; this build is timed to start after it (about 09:50 UTC finish, build at 10:45 UTC).
- **kms-collection**: the app/website that consumes this project's output. It has copies of some logic (e.g. `web/js/pricing.js` learned-ratio groups must match `scripts/cond-ratios.mjs` here).
- **kms-app**, **tcg-pull-app**, **nightcheck**, **wakeband**: no direct connection seen in this repo's files (kms-app is related to kms-collection, not to this one directly).

## 3. Folder/file guide

- `README.md`: short public description and source list.
- `CLAUDE.md`: detailed owner/AI notes on every data rule (set merging, eras, pictures, condition ratios). Read it; it is the best technical documentation.
- `scripts/build-data.mjs` (about 950 lines): the main build. Reads all sources, merges and fixes Pokemon sets, writes the output files. Its top comment lists every output file.
- `scripts/images.mjs`: finds pictures for products TCGplayer has none for (another printing, Scryfall, pokemontcg.io, TCGdex, YGOPRODeck); caches answers in `pictures.json`.
- `scripts/official-pictures.mjs`: pictures from the official Pokemon card sites (Traditional Chinese, Japanese) and a Chinese dataset on jsDelivr. One request at a time.
- `scripts/hosted-pictures.mjs`: makes small 250 px WebP copies of big pictures and hosts them on the data site. Needs the `sharp` image library.
- `scripts/cond-ratios.mjs`: learns the typical "condition price / Near Mint price" ratios (for Lightly Played etc.) from cards that have real condition prices.
- `scripts/card-text.mjs`: reads each English Pokemon card's game text (from pokemontcg.io's data, else TCGdex) and gives it a short "text fingerprint" (`fx`) so reprints count as the same card, plus its regulation mark (`rg`). Also works out what each Standard card needs and gives (for deck suggestions) into `works-pokemon.json`.
- `scripts/meta.mjs`: reads recent online Standard Pokemon tournaments from Limitless TCG's free public API (no key) and writes `meta-pokemon.json`: what each deck type plays, with substitutes and card roles. Tournament lists are saved between nights in `.cache/meta` so only new tournaments are read.
- `scripts/commander.mjs`: downloads Scryfall's free daily "Oracle Cards" file once a night and writes `magic-commander.json` (each Magic card's color identity and the official Commander banned list).
- `formats.json` (repo root, **kept by hand**): the regulation marks allowed in Standard (now H, I, J). **Change it at each Standard rotation** (usually once a year); the app's deck check reads it.
- `scripts/headers.mjs`: writes `out/_headers` (lets anyone read the files, 5 minute cache) and a tiny `out/index.html`.
- `.github/workflows/build-data.yml`: the nightly job (section 8).
- `pictures/ygo/`: first hand-downloaded Yu-Gi-Oh! pictures, used as a starting set.
- `out/`: the build's output folder (not committed; regenerated). `.cache/`, `.wrangler/`, `.claude/`: local scratch/tool folders (not committed). `.gitignore` lists `out`, `node_modules`, `.wrangler`, `.cache`.
- No `package.json` exists in this repo (the workflow installs `sharp` directly).

Output files published at `https://kms-collection-data.pages.dev/data/`: `sets.json`, `sets/<key>.json`, `catalog-<game>.json` (and `catalog.json` for old app versions), `pricing.json` (with `fx`, the Bank of Canada's USD→CAD rate, since Dec 17 2026, for the app's Canadian dollar setting), `artists.json`, `types.json`, `pictures.json`, and (since Dec 2026, for the app's deck tools) `card-text.json`, `formats.json`, `meta-pokemon.json`, `works-pokemon.json`, `magic-commander.json`.

## 4. Accounts and services

| Service | What for | Secrets (names only) | If lost |
|---|---|---|---|
| GitHub (account `nymsworld`) | Hosts this public repo and runs the nightly job | none in the repo | Account recovery via GitHub; the code can be re-pushed from your PC copy |
| Cloudflare (Pages project `kms-collection-data`) | Hosts the published data files for free | Actions secrets `CLOUDFLARE_API_TOKEN` (a Pages-only token) and `CLOUDFLARE_ACCOUNT_ID` (stored in this repo's GitHub Settings > Secrets and variables > Actions) | Make a new API token in Cloudflare (permission: Cloudflare Pages: Edit), paste it into the GitHub secret of the same name. The account ID is shown in the Cloudflare dashboard |
| Outside data sources (no accounts): Card.api, tcgcsv.com, Limitless TCG (play.limitlesstcg.com API, max 50 calls in 5 minutes), Scryfall, pokemontcg.io, TCGdex, official Pokemon card sites, YGOPRODeck, jsDelivr | Card data and pictures | none | If one disappears, the build fails (by design) and the site keeps last night's data (Limitless and Scryfall's Commander file are softer: a night they don't answer just keeps the previous file). A developer must replace that source in the scripts |

Never add a `pull_request` trigger to the workflow: forks' runs could then see the secrets.

## 5. Tools to install on a fresh PC

- **Git** (`git --version`): downloads/saves code history.
- **Node.js 22** (`node --version`; the workflow uses 22): runs the scripts.
- Optional, for testing picture copies: `sharp` (an image library; command in section 6).
- Optional, for manual deploy: Wrangler (Cloudflare's tool; run through `npx`, no install needed). Check with `npx wrangler@4.149.0 --version`.
- GitHub CLI `gh` is helpful (`gh --version`) but not required.

## 6. Step by step

Get the code:
```
git clone https://github.com/nymsworld/kms-collection-data.git
cd kms-collection-data
```
(Repo location inferred from the organization named in CLAUDE.md; verify the URL on GitHub.)

Run a quick local test (builds only Pokemon, using a local copy of Card.api sitting next to this folder):
```
node scripts/build-data.mjs --card-api ../Card.api --games pokemon
```
This writes `out/data/`. Options: `--games pokemon,magic,yugioh`, `--out <folder>`, `--previous <URL>` (last night's site, used to keep some data). Some sources (the card API) do not answer from every network; local runs use fallbacks.

Optional (small picture copies):
```
npm install --no-save --no-package-lock sharp@0.35.5
```
Without it, original big pictures are kept.

Then write the headers file:
```
node scripts/headers.mjs
```

Deploy by hand (normally not needed; the nightly job does it): needs Cloudflare login (`npx wrangler@4.149.0 login`).
```
npx wrangler@4.149.0 pages deploy out --project-name kms-collection-data --branch main --commit-dirty=true
```
Or simply go to GitHub > Actions > "Build Card Data" > Run workflow. This is the easiest way to publish.

There is no app to build in this repo.

## 7. Everyday tasks

- **Rebuild the data right now:** GitHub > Actions > Build Card Data > Run workflow.
- **Turn on another game (One Piece, Lorcana):** in `scripts/build-data.mjs`, the `GAMES` table near the top: change `on: false` to `on: true` for that game. The app side also needs a switch (see kms-collection's CLAUDE.md).
- **Fix two sets that should be one (or a wrongly split set):** see the set-merging tables in `build-data.mjs` (e.g. `EN_SAME_SET`) and the explanation in CLAUDE.md. Every dropped ID goes into `sets.json` `moved` so the app can remap people's saved cards. History shows most commits are of this kind.
- **Fix a set's era:** `pokemonEra`, `API_SERIES`, `NAME_ERAS`, `ERA_STARTS` in `build-data.mjs`.
- **Fix a missing or wrong picture:** `images.mjs` / `official-pictures.mjs`; add a new picture host also to the app's `privacy.html` (in kms-collection).
- **Standard rotation happened** (new regulation mark legal, an old one dropped): edit `formats.json` in the repo root (the `marks` list and `updated` date), commit, push, and run the nightly job by hand.
- **Check what the nightly build produced:** open `https://kms-collection-data.pages.dev/data/sets.json` in a browser.
- After any change, test with the local command in section 6, then commit and push to `main`.

## 8. Automatic jobs

One scheduled workflow: **Build Card Data** (`.github/workflows/build-data.yml`), every day at 10:45 UTC (also runnable by hand). Steps: check out code, install Node 22, install `sharp`, restore the saved picture-copy cache and the saved tournament lists (`.cache/meta`), run `build-data.mjs`, save the cache, write headers, deploy `out/` to Cloudflare Pages.

Healthy check: GitHub > Actions > "Build Card Data" shows a green tick for the latest day; and `sets.json` on the data site has a recent build date (exact field name: not verified). If a source is down the run fails red and the live site stays on the last good night (not harmful). GitHub may pause scheduled jobs in repos with no activity for 60 days (general GitHub behavior; re-enable on the Actions page).

## 9. Troubleshooting

- **Red run, message like "<url> answered 500/404":** an outside source is down or changed. Re-run later; if it persists, a developer must adapt the script.
- **Deploy step fails with authentication error:** the `CLOUDFLARE_API_TOKEN` secret expired or was changed; make a new Pages-only token and update the secret.
- **App shows old data:** data is cached 5 minutes and the app downloads once per nightly build; check the latest run succeeded.
- **Sets duplicated or cards missing in the app:** see CLAUDE.md's set-fixing rules; fix the tables in `build-data.mjs`.
- **Pictures missing:** the picture caches live in `.cache/pictures` (GitHub Actions cache); misses are re-asked weekly/monthly. Check `pictures.json`.
- **Deck upgrade suggestions in the app look stale or empty:** check that `meta-pokemon.json` on the data site has a recent date; Limitless may have been down (the first night after the cache is lost re-reads about 15 minutes of tournaments).
- **Merge conflict markers (`<<<<<<<`) in a script:** a past commit once shipped these by accident; search files for them if a run fails with a syntax error.

## 10. Rules and gotchas the owner set

- Public repo on purpose (free Actions minutes): never put secrets or private code here.
- Never add a `pull_request` trigger to the workflow.
- **Never scrape TCGplayer's website** (only tcgcsv.com's public data). Official card-database scraping was explicitly allowed for pictures ("not for profit"), one request at a time.
- tcgcsv's rules: send a User-Agent, no hammering (few requests at a time).
- A failing source must fail the run, so the live data stays on the last good night.
- Card IDs follow Card.api's format (`tcg-<product>`, `-foil`, `-1st-edition`, `-reverse`) so KMS shop prices line up.
- `cond-ratios.mjs` groups must match the app's `learnedRatio` in kms-collection `web/js/pricing.js`.
- Other Claude/AI sessions may work in sibling folders at once: commit with explicit paths, never `git add -A`.
- The app has no monetization ever; not affiliated with The Pokemon Company, Wizards of the Coast, Konami or TCGplayer.

## 11. Glossary

- **Repo / repository:** a project folder tracked by Git, kept on GitHub.
- **GitHub Actions:** GitHub's free robots that run jobs on a schedule.
- **Workflow:** the instruction file for one Actions job.
- **Cloudflare Pages:** free static website hosting.
- **Wrangler:** Cloudflare's command-line tool.
- **Node.js:** runs JavaScript outside a browser; the scripts are `.mjs` files.
- **API:** a web address a program can ask for data.
- **tcgcsv:** a site republishing TCGplayer's catalog/prices as files.
- **Card.api:** your own repo of Pokemon prices.
- **Catalog:** a compact table of every card of a game.
- **Moved map:** list of old card/set IDs that were merged into new ones.
- **Condition ratio:** how much less a Lightly Played etc. card is worth than Near Mint.
- **sharp:** library that shrinks pictures. **WebP:** a small image format.
- **Secret:** a stored key hidden from the public.
- **Cron:** schedule syntax (`45 10 * * *` = 10:45 UTC daily).
- **Regulation mark / Standard:** the letter printed on newer Pokemon cards; the Standard tournament format only allows certain letters.
- **Meta / archetype:** what decks people play in tournaments now; an archetype is a common deck type.
- **Hash (fx):** a short code computed from a card's text; same text gives the same code.
- **Color identity / Commander:** a Magic deck format; each card's colors decide which decks it may go in.
- **Commit / push:** save a change / send it to GitHub.

## 12. Getting help without an AI

Hire a freelance **JavaScript/Node.js developer** with GitHub Actions and Cloudflare Pages experience (a few hours of work for most fixes). Give them: this file, `CLAUDE.md`, `README.md`, access to the GitHub repo, and (only if needed, via their own safe channel) a Cloudflare token. Search terms: "Node.js scripts GitHub Actions scheduled workflow", "Cloudflare Pages deploy wrangler", "fix failing GitHub Action". Also give them the sibling repos Card.api and kms-collection since the three work together.

## Change log (auto-updated daily)

- 2026-12-07:
  - Pokemon artists, energy types and set dates now come from **TCGdex** (api.tcgdex.net) instead of carddex.
  - New **card text** step (`scripts/card-text.mjs`): each English Pokemon card gets a text fingerprint and regulation mark, so reprints (e.g. Boss's Orders) count as the same card; Trainers/Energy with the same name but a different effect (Base Set Potion, the old Energy Retrieval) stay separate, as the tournament handbook says.
  - New hand-kept `formats.json` with the Standard regulation marks (H, I, J): update it at each rotation.
  - New **tournament meta** file (`meta-pokemon.json`, from Limitless TCG) for the app's deck upgrade suggestions; the nightly job now saves tournament lists between nights.
  - New `works-pokemon.json` (what each Standard card needs and gives) and `magic-commander.json` (Magic color identity and Commander bans, from Scryfall's daily bulk file).

- 2026-12-04: Initial handbook written.

Last commit covered: 8c64345
