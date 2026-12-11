# Library Manager

A web app for cataloguing a private collection of about 3,000 books, plus films, games, folk art and other items.

**Status (December 2026):** the current app is live and stores its data separately in each browser. A new version with one shared online database is planned. Nothing of the new version has been built yet.

## Contents

- [Goals](#goals)
- [Current app](#current-app)
- [Planned architecture](#planned-architecture)
- [Protecting the existing data](#protecting-the-existing-data)
- [Roadmap](#roadmap)
- [What happens next](#what-happens-next)

## Goals

- **Keep all existing data**, including photos.
- **Sync across devices**: scanner devices are for entering items, everyday smartphones for viewing them.
- **Work on Android and iPhone** from the same link, without app stores.
- **Stay private**: only people with a login can see the collection.
- **Run at no extra cost**, using Cloudflare's free allowances.

## Current app

### Features

- **Quick scan** of EAN, ISBN, inventory or shelf codes with a scanner that types like a keyboard
- **Two modes**: look up an item (*Abfragen*) or enter one (*Erfassen*)
- **Automatic lookup** of titles, authors, covers and other details
- **Photos**, taken with the camera and cropped in the app
- **Locations, loans, wishlist, condition, estimated value and ratings**
- **Search**, with JSON export/import and CSV export
- **Six languages**: German, English, French, Spanish, Chinese and Japanese (some text is still German only)

### How it works

The app is plain HTML, CSS and JavaScript. It has no backend, build step or automated tests.

```mermaid
flowchart LR
    D["Browser on each device"] --> DB[("IndexedDB<br/>entries and photos<br/>on that device only")]
    D --> API["Online lookup services"]
    CF["Cloudflare Workers"] -->|delivers the app| D
    GH["GitHub, main branch"] -->|automatic deployment| CF
```

| File | Purpose |
|---|---|
| `index.html` | Page structure and forms |
| `css/styles.css` | Design |
| `js/app.js` | Interface, scanning, saving, search, export and import |
| `js/api.js` | Online lookups |
| `js/database.js` | Local storage in IndexedDB |
| `js/config.js` | Shared app state and settings |
| `translations.json` | Interface text in six languages |
| `manifest.json`, `icon.png` | Home screen installation |

### Where data is stored

| Data | Location |
|---|---|
| Entries | IndexedDB `SammlungsManagerDB`, store `items` |
| Photos | Same database, store `images` (covers found online are saved only as links) |
| Lookup keys and language | The browser's `localStorage` |

Each entry has an internal ID based on the time it was created. It also records:

- **Identification:** category, inventory barcode, ISBN/EAN
- **Description:** title, subtitle, author, publisher, year, edition, genre, tags, pages, language, description
- **Place and status:** location, shelf, format, status, loaned to, loan date
- **Assessment:** condition, estimated value, rating, notes
- **Date** the entry was created

### Online lookups

| Category | Service | Key needed |
|---|---|---|
| Books | Google Books, then Open Library | No |
| Films | OMDb | Yes |
| Games | IGDB, through `corsproxy.io` | Yes |
| Barcodes of films, games and other items | UPCitemdb (limited free use) | No |

### Run it locally

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>. This local copy has its own empty collection.

### Deployment

Cloudflare Workers deploys every push to `main` automatically. The deployment settings are in the Cloudflare dashboard, not in this repository. Netlify is also connected to the repository, but it is unclear whether it is still used.

### Known problems

| Problem | Effect |
|---|---|
| Import clears the collection before checking the file | A faulty file can erase everything |
| Data exists only in one browser | No sync, and no backup except manual exports |
| Scanning a new code with an unsaved entry open | Details of two items can get mixed up |
| CSV export stops at a `#` | The exported file can be incomplete |
| Imported and online text is inserted as HTML | Harmful content could run in the app |
| IGDB lookups go through a third-party proxy | The access token is exposed to that service |
| Any non-numeric code containing an "F" counts as a shelf | Some inventory codes cannot be scanned |
| The language menu shows DE after a reload | The wrong language appears selected |
| The back button never leaves the app | Awkward on phones |
| No service worker | The app is not reliable offline |

## Planned architecture

The new version remains a web app that can be added to the home screen. All devices share one online database.

```mermaid
flowchart TD
    R["library.eidner.online<br/>redirect at STRATO"] --> L
    S["Scanner devices<br/>data entry"] --> L["Cloudflare Access<br/>login"]
    P["Android and iPhone<br/>viewing"] --> L
    L --> W["Cloudflare Worker<br/>app and API"]
    W --> D1[("D1<br/>entries")]
    W --> R2[("R2<br/>photos")]
    W --> X["Online lookup services"]
```

| Part | Role |
|---|---|
| **Scanner screen** | Runs on the Android 15 devices with built-in barcode scanners. Scan, check and save. Entries wait on the device if Wi-Fi drops and upload later. |
| **Smartphone screen** | Search, filters, covers, locations, loans and wishlist. Editing is possible but secondary. |
| **Cloudflare Worker** | Delivers the app, handles data and runs lookups with the keys kept secret |
| **Cloudflare D1** | Shared database for entries |
| **Cloudflare R2** | Shared storage for photos |
| **Cloudflare Access** | Login in front of the whole app |
| **Backups** | Automatic, with the option to restore deleted entries |

### Decisions

| Decision | Reason |
|---|---|
| Web app instead of native apps | One app for Android, iPhone and scanners, with no app stores or developer fees |
| Cloudflare instead of STRATO hosting | Ready-made login, and deployment from GitHub is already set up |
| Redirect from `library.eidner.online` | Easy to remember, and leaves the domain's email and website settings alone |
| New app at a separate address | The current app and its data stay untouched until the switch |

### Expected storage

| | Estimated use | Free allowance |
|---|---|---|
| Entries (D1) | about 10 MB | 500 MB per database |
| Photos (R2) | 0.3–0.6 GB | 10 GB |

These are estimates for 3,000 books. The allowances need to be checked against Cloudflare's current pricing before setup, and R2 may require a payment card on file.

## Protecting the existing data

Until the switch is complete, on **every device that has entries**:

1. Use **JSON Export** and store the file safely, with the device name in the filename.
2. Check that the file opens and is not empty.
3. **Never import one device's file on another device.** Import replaces everything there.
4. Do not clear the browser data or uninstall the browser.

**Never add exports or lookup keys to this repository. It is public.**

## Roadmap

- [x] Review the current app
- [x] Choose the architecture and web address
- [ ] **1. Database and login:** create the shared storage, API and protected access
- [ ] **2. Migration:** combine all exports, review possible duplicates, and compare entry and photo counts with the originals
- [ ] **3. Scanner screen:** reuse the lookups, fix the scan mix-ups and add offline entry
- [ ] **4. Smartphone screen:** build the viewing app and test it on Android and iPhone
- [ ] **5. Switchover:** stop entering data in the old app, import a final export and set up the redirect

The known problems above are fixed as part of these steps. The current app stays available as a fallback after the switchover.

## What happens next

**Claude will start with step 1:**

1. Create a separate development branch, so `main` and the live app stay unchanged.
2. Set up the project for a second, separate Cloudflare Worker.
3. Create the database structure, covering every field in the current app.
4. Build the API for entries and photos.
5. Build and test an importer for the JSON export files that never overwrites existing entries.
6. Test everything locally with made-up data before anything goes online.

**The owner's part:**

1. Export the data from every device, as described above.
2. Clarify which devices hold entries, and whether these are separate collections.
3. Approve setting up the Cloudflare database, photo storage and login, after a check of current prices.
