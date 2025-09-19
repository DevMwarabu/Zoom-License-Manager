# Zoom License Manager

A simple tool to assign Zoom licenses to users individually or in bulk.

It includes:
- CLI script: `zoom-license.js`
- Shared core: `src/zoomCore.js`
- Web server + UI: `server.js` + `public/index.html`

## Features
- Single or CSV batch assignment
- Dry-run mode
- Uses Server-to-Server OAuth (client credentials) via `.env` or a direct `ZOOM_TOKEN`

## Setup
1. Create a `.env` file next to `zoom-license.js`:
```
ZOOM_ACCOUNT_ID=YOUR_ACCOUNT_ID
ZOOM_CLIENT_ID=YOUR_CLIENT_ID
ZOOM_CLIENT_SECRET=YOUR_CLIENT_SECRET
# Or provide a direct token instead:
# ZOOM_TOKEN=YOUR_OAUTH_ACCESS_TOKEN
```

2. Install dependencies:
```
npm install
```

## CLI Usage
- Single user:
```
node zoom-license.js --user user@example.com --type licensed
```
- Batch from CSV (header `email` or first column):
```
node zoom-license.js --csv users.csv --type basic
```
- Dry run:
```
node zoom-license.js --csv users.csv --type licensed --dry-run
```

## Web UI
Start server and open http://localhost:3000
```
npm start
```

## Security
- Do not commit `.env` (already in `.gitignore`).
- Rotate any leaked secrets.
