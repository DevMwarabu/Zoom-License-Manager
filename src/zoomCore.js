// Shared core for Zoom license assignment (CLI and Web UI)
const axios = require('axios');
const fs = require('fs');
const path = require('path');

// Load .env if present
try {
  require('dotenv').config({ path: path.resolve(process.cwd(), '.env') });
} catch {}

const TYPE_MAP = {
  basic: 1,
  licensed: 2,
  onprem: 3,
  'on-prem': 3,
};

const ZOOM_TOKEN_URL = (accId) => `https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(accId)}`;
const userUrl = (uid) => `https://api.zoom.us/v2/users/${encodeURIComponent(uid)}`;

function typeToCode(typeArg) {
  const code = TYPE_MAP[(typeArg || '').toLowerCase()];
  if (!code) throw new Error("Invalid type. Use: basic, licensed, onprem");
  return code;
}

async function fetchClientCredentialsToken({ accountId, clientId, clientSecret }) {
  if (!accountId || !clientId || !clientSecret) return null;
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await axios.post(ZOOM_TOKEN_URL(accountId), null, {
    headers: { Authorization: `Basic ${basic}` },
    timeout: 15000,
  });
  return res.data?.access_token || null;
}

async function ensureToken(env = process.env) {
  if (env.ZOOM_TOKEN) return env.ZOOM_TOKEN;
  const token = await fetchClientCredentialsToken({
    accountId: env.ZOOM_ACCOUNT_ID,
    clientId: env.ZOOM_CLIENT_ID,
    clientSecret: env.ZOOM_CLIENT_SECRET,
  });
  if (!token) throw new Error('Missing token. Set ZOOM_TOKEN or Server-to-Server OAuth env (ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID, ZOOM_CLIENT_SECRET).');
  return token;
}

async function assignLicense(emailOrUserId, typeArg, { dryRun = false, env = process.env } = {}) {
  const licenseType = typeToCode(typeArg);
  const url = userUrl(emailOrUserId);
  if (dryRun) {
    return { ok: true, dryRun: true, request: { method: 'PATCH', url, body: { type: licenseType } } };
  }
  const token = await ensureToken(env);
  await axios.patch(url, { type: licenseType }, {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    timeout: 15000,
  });
  return { ok: true };
}

function parseCsvContent(rawCsv) {
  const lines = rawCsv.split(/\r?\n/).filter(Boolean);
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
    for (const line of lines) {
      const val = line.split(',')[0].trim().replace(/^"|"$/g, '');
      if (val && val.toLowerCase() !== 'email') rows.push(val);
    }
  }
  return rows;
}

function parseCsvFile(filePath) {
  const abs = path.resolve(filePath);
  const raw = fs.readFileSync(abs, 'utf8');
  return parseCsvContent(raw);
}

module.exports = {
  TYPE_MAP,
  typeToCode,
  ensureToken,
  fetchClientCredentialsToken,
  assignLicense,
  parseCsvContent,
  parseCsvFile,
};
