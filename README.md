# Library Manager

A web app for cataloguing a private collection of about 3,000 books, plus films, games, Erzgebirge folk art and other items. All devices share one online database.

The app is in [`library/`](library/). It runs on Cloudflare's free plan behind a login.

## Contents

- [What it does](#what-it-does)
- [How it works](#how-it-works)
- [Development](#development)
- [Deployment](#deployment)
- [Backup](#backup)
- [The old app](#the-old-app)

## What it does

| Page | Made for | Purpose |
|---|---|---|
| `/?view=scanner` | Android 15 devices with a built-in barcode scanner | Look up, add and shelve items, take inventory |
| `/handy` | Phones | Search, filter, view, edit and lend |
| `/verwalten` | PC and phone | Overview, bulk editing, genres, series, loans, trash |
| `/raeume` | PC and phone | Assign shelves to rooms |
| `/import` | PC | Import JSON exports |

- **Adding:** scanning an ISBN or EAN fills in the details and the cover. An existing entry is shown instead of creating a duplicate, and several copies can be counted on one entry.
- **Shelving:** scan a shelf or compartment label, then everything that goes there.
- **Inventory:** scan a shelf and see what is missing or in the wrong place.
- **Bulk editing:** change many entries at once, with undo. Genres can be suggested from catalogue data.
- **Safety:** deleted entries go to the trash, earlier versions are kept, and two people editing the same entry cannot overwrite each other unnoticed.
- **Languages:** German, English, French, Spanish, Chinese and Japanese.

The scanner screen needs a network connection; there is no offline mode.

### Shelf labels

| Label | Meaning |
|---|---|
| `R14`, `REG-1` | Shelf |
| `R14F03` | Compartment 3 of shelf 14 |
| `F03`, `FACH-3` | Compartment of the shelf scanned before |
| `K7`, `KARTON-7` | Box |

### Online lookups

| Category | Services | Key needed |
|---|---|---|
| Books | German National Library, Open Library, openBD (Japanese books) | No |
| Films | TMDB, OMDb | Yes |
| Games | Steam, Nintendo, IGDB | IGDB only |
| Other barcodes | UPCitemdb (limited free use) | No |

Keys are entered in the app's settings and stay on the server.

## How it works

```mermaid
flowchart TD
    R["library.eidner.online<br/>redirect at STRATO"] --> L
    S["Scanner devices"] --> L["Cloudflare Access<br/>login"]
    P["Phones and PC"] --> L
    L --> W["Cloudflare Worker library-shared<br/>pages and API"]
    W --> D1[("D1<br/>entries, history, settings")]
    W --> KV[("Workers KV<br/>photos")]
    W --> X["Online lookup services"]
```

| Folder in `library/` | Contents |
|---|---|
| `src/` | The Worker: API, login check, lookups, import |
| `public/` | The pages, in plain HTML, CSS and JavaScript without a build step |
| `migrations/` | Database structure, applied in order |
| `test/` | Automated tests |
| `backup/` | Backup script and its test |
| `wrangler.jsonc` | Cloudflare configuration |

The Worker checks the Cloudflare Access login itself on every request, including those for pages and files. If the login is not configured, it refuses everyone.

Photos are in Workers KV rather than R2 because KV stops at its free limit instead of charging. The free limits are 1 GB of photos and 1,000 new photos per day.

## Development

Requires Node.js 22.19 or newer.

```sh
cd library
npm ci
echo 'DEV_USER=test@example.com' > .dev.vars
npm run db:local
npm run dev
```

`DEV_USER` replaces the login and only works on `localhost`. The local copy has its own empty database.

Run the tests:

```sh
npm test
python3 backup/test_backup.py
```

To change the database, add a new numbered file to `migrations/`. Never edit a migration that has already been applied. A migration must also work with the version of the app that is still live, because it runs shortly before the new version goes online.

**This repository is public. Never commit exports, backups, lookup keys or email addresses.**

## Deployment

Cloudflare publishes every push to `main` automatically. These settings are in the Cloudflare dashboard, under the Worker `library-shared`, **Settings → Builds**:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Preview builds | Off |
| Root directory | `library` |
| Build command | `npm test` |
| Deploy command | `npx wrangler d1 migrations apply library-shared --remote && npx wrangler deploy` |

The build's API token needs the **D1: Edit** permission in addition to Cloudflare's defaults. If a test or migration fails, the live version stays online.

To deploy by hand, run the deploy command in `library/` after `npx wrangler login`.

To go back to an earlier version, open the Worker's **Deployments** in the dashboard and choose **Rollback**. This does not undo database migrations.

## Backup

A separate private repository copies all entries, their history and all photos out of Cloudflare every night, using `library/backup/backup.py`. Its README explains how to restore them. The lookup keys are not part of the backup.

The script there is a copy. After changing it here, update it there as well.

## The old app

`index.html`, `css/`, `js/`, `manifest.json`, `icon.png` and `translations.json` in the top folder belong to the first version, which stored its data separately in each browser. It is retired and no longer published from this repository.
