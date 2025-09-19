#!/usr/bin/env node

// Zoom License Assigner
// Usage:
//   Single user (with existing token):
//     ZOOM_TOKEN="<OAuth_Access_Token>" node zoom-license.js --user user@example.com --type licensed
//
//   Single user (client credentials flow):
//     ZOOM_ACCOUNT_ID=xxx ZOOM_CLIENT_ID=xxx ZOOM_CLIENT_SECRET=xxx \
//     node zoom-license.js --user user@example.com --type basic
//
//   Batch from CSV (column 'email' or first column):
//     ZOOM_TOKEN="<OAuth_Access_Token>" node zoom-license.js --csv users.csv --type licensed
//
//   Dry run:
//     node zoom-license.js --csv users.csv --type licensed --dry-run
//
// Notes:
// - Zoom JWT apps are deprecated. Use an OAuth app (account-level) or Server-to-Server OAuth app.
// - Types: 1 = Basic, 2 = Licensed, 3 = On-Prem

const axios = require('axios');
const fs = require('fs');
const path = require('path');

// Load .env if present
try {
  require('dotenv').config({ path: path.resolve(process.cwd(), '.env') });
} catch (e) {
  // dotenv not installed; proceed without .env auto-load
}

// --- Helpers ---
const log = {
  info: (...args) => console.log('[INFO]', ...args),
  ok: (...args) => console.log('✅', ...args),
  warn: (...args) => console.warn('⚠️', ...args),
  err: (...args) => console.error('❌', ...args),
};

// --- Simple CLI arg parsing ---
const argv = process.argv.slice(2);
function getArg(flag, def = undefined) {
  const idx = argv.indexOf(flag);
  if (idx !== -1 && argv[idx + 1]) return argv[idx + 1];
  return def;
}

const userId = getArg('--user') || process.env.ZOOM_USER; // email or userId
const typeArg = (getArg('--type') || process.env.ZOOM_LICENSE_TYPE || 'licensed').toLowerCase();
const csvPath = getArg('--csv');
const dryRun = argv.includes('--dry-run');

// Token sources: explicit token or client-credentials env vars
let token = process.env.ZOOM_TOKEN || getArg('--token');
const accountId = process.env.ZOOM_ACCOUNT_ID || getArg('--account-id');
const clientId = process.env.ZOOM_CLIENT_ID || getArg('--client-id');
const clientSecret = process.env.ZOOM_CLIENT_SECRET || getArg('--client-secret');

if (!csvPath && !userId) {
  console.error('Error: provide either --user <email|userId> or --csv <path>');
  process.exit(1);
}

const TYPE_MAP = {
  basic: 1,
  licensed: 2,
  onprem: 3,
  'on-prem': 3,
};

const licenseType = TYPE_MAP[typeArg];
if (!licenseType) {
  console.error('Error: invalid --type. Use one of: basic, licensed, onprem');
  process.exit(1);
}

// API endpoints
const ZOOM_TOKEN_URL = (accId) => `https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(accId)}`;
const userUrl = (uid) => `https://api.zoom.us/v2/users/${encodeURIComponent(uid)}`;

async function fetchClientCredentialsToken() {
  if (!accountId || !clientId || !clientSecret) return null;
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  try {
    const res = await axios.post(ZOOM_TOKEN_URL(accountId), null, {
      headers: {
        Authorization: `Basic ${basic}`,
      },
      timeout: 15000,
    });
    return res.data && res.data.access_token ? res.data.access_token : null;
  } catch (e) {
    log.err('Failed to fetch token via client credentials:', e.response ? e.response.data : e.message);
    return null;
  }
}

async function ensureToken() {
  if (token) return token;
  token = await fetchClientCredentialsToken();
  if (!token) {
    console.error('Error: missing Zoom access token. Set ZOOM_TOKEN/--token or client credentials (ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID, ZOOM_CLIENT_SECRET).');
    process.exit(1);
  }
  return token;
}

async function assignLicense(uid, licenseType) {
  const t = await ensureToken();
  const url = userUrl(uid);
  if (dryRun) {
    log.info(`[dry-run] PATCH ${url} body: { type: ${licenseType} }`);
    return { ok: true, dryRun: true };
  }
  try {
    await axios.patch(
      url,
      { type: licenseType },
      {
        headers: {
          Authorization: `Bearer ${t}`,
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      }
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      status: err.response?.status,
      data: err.response?.data,
      message: err.message,
    };
  }
}

function parseCsv(filePath) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) throw new Error(`CSV not found: ${abs}`);
  const raw = fs.readFileSync(abs, 'utf8');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  if (lines.length === 0) return [];
  const header = lines[0].split(',').map(s => s.trim().replace(/^"|"$/g, ''));
  const emailIdx = header.findIndex(h => h.toLowerCase() === 'email');
  const rows = [];
  if (emailIdx >= 0) {
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map(s => s.trim().replace(/^"|"$/g, ''));
      const email = cols[emailIdx];
      if (email) rows.push(email);
    }
  } else {
    // No header; assume single-column emails
    for (const line of lines) {
      const val = line.split(',')[0].trim().replace(/^"|"$/g, '');
      if (val && val.toLowerCase() !== 'email') rows.push(val);
    }
  }
  return rows;
}

(async () => {
  // Single user mode
  if (!csvPath) {
    const res = await assignLicense(userId, licenseType);
    if (res.ok) {
      log.ok(`License set to '${typeArg}' for user '${userId}'` + (dryRun ? ' [dry-run]' : ''));
      process.exit(0);
    } else {
      log.err(`Failed to set license for '${userId}'`, res.status ? `status=${res.status}` : '', res.data || res.message || '');
      process.exit(1);
    }
  }

  // CSV batch mode
  let emails = [];
  try {
    emails = parseCsv(csvPath);
  } catch (e) {
    log.err(e.message);
    process.exit(1);
  }

  if (emails.length === 0) {
    log.warn('No emails found in CSV. Nothing to do.');
    process.exit(0);
  }

  log.info(`Processing ${emails.length} users with type='${typeArg}'${dryRun ? ' [dry-run]' : ''}...`);
  const results = [];
  for (const email of emails) {
    const r = await assignLicense(email, licenseType);
    results.push({ email, ...r });
    if (r.ok) log.ok(`✔ ${email}` + (dryRun ? ' [dry-run]' : ''));
    else log.err(`✖ ${email}`, r.status ? `status=${r.status}` : '', r.data || r.message || '');
  }

  const okCount = results.filter(r => r.ok).length;
  const failCount = results.length - okCount;
  console.log('\nSummary');
  console.log('-------');
  console.log(`Success: ${okCount}`);
  console.log(`Failed : ${failCount}`);
  if (failCount > 0) {
    const fails = results.filter(r => !r.ok).map(r => ({ email: r.email, status: r.status, error: r.data || r.message }));
    console.log('Failed details:', JSON.stringify(fails, null, 2));
  }

  process.exit(failCount > 0 ? 1 : 0);
})();
