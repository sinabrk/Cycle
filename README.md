# Cycle: private period tracker (PWA)

## Files
- `index.html`: page layout and styles
- `app.js`: app logic (kept out of the HTML so the Content-Security-Policy can forbid inline scripts)
- `sw.js`: offline support
- `manifest.webmanifest`, `icon.svg`, `icon-192.png`, `icon-512.png`: install metadata and icons

## Host it (free, HTTPS required)
1. Create a GitHub repo (e.g. `cycle`) and push these files to the root.
2. Repo Settings > Pages > Source: `main` branch, `/ (root)`.
3. Open `https://<user>.github.io/cycle/` on her phone.

## Install on her phone
- iPhone (Safari): Share > Add to Home Screen.
- Android (Chrome): menu > Install app.

Open it from the home-screen icon from then on. On iPhone, installed apps keep their data; a plain Safari tab can lose it after 7 days without use.

## Data
- Stored only in the phone's browser storage (`localStorage`, key `cycle-data-v1`). Nothing is sent anywhere.
- Back up / Restore uses a JSON file (save it to iCloud Drive or Files).

## Updating the app
Change the files, bump `CACHE` in `sw.js` (e.g. `cycle-v3`), push. The app picks up the new version on the next launch or two.

## How predictions work
- Average of her last 6 cycle lengths (cycles under 15 or over 60 days are ignored as logging gaps). Default 28 until there are two periods.
- Ovulation = next expected start minus 14 days. Fertile window = 5 days before to 1 day after.
- Marked days with at most one unmarked day between them count as one period.

## Security notes
- The page sets a Content-Security-Policy: scripts only from this site, no inline scripts, no connections to other sites.
- Settings read from storage or from a restored backup are validated, so a tampered backup file cannot inject code or freeze the app.
- Anyone who can push to this repo can change the app on her phone. Keep 2FA on the GitHub account.
- Every GitHub Pages project under the same `<user>.github.io` shares one browser storage area. Don't host other projects with third-party scripts there, or move this app to its own domain.
