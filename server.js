#!/usr/bin/env node

// Zoom License Web UI Server
// Serves a simple UI and exposes APIs for single and batch license assignments.

const path = require('path');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');

// Load .env for server as well
try {
  require('dotenv').config({ path: path.resolve(process.cwd(), '.env') });
} catch {}

const { assignLicense, parseCsvContent } = require('./src/zoomCore');

const app = express();
const upload = multer({ dest: path.join(__dirname, 'uploads') });
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Health
app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Single assignment
app.post('/api/license/single', async (req, res) => {
  try {
    const { email, type = 'licensed', dryRun = false } = req.body || {};
    if (!email) return res.status(400).json({ ok: false, error: 'Missing email' });
    const result = await assignLicense(email, type, { dryRun: !!dryRun, env: process.env });
    return res.json({ ok: true, result });
  } catch (e) {
    return res.status(400).json({ ok: false, error: e.response?.data || e.message });
  }
});

// Batch assignment: either CSV file upload or pasted CSV text
app.post('/api/license/batch', upload.single('file'), async (req, res) => {
  try {
    const type = (req.body?.type || 'licensed').toLowerCase();
    const dryRun = req.body?.dryRun === 'true' || req.body?.dryRun === true;

    let rawCsv = '';
    if (req.file) {
      rawCsv = fs.readFileSync(req.file.path, 'utf8');
      // Clean up the uploaded temp file
      fs.unlink(req.file.path, () => {});
    } else if (req.body?.csvText) {
      rawCsv = String(req.body.csvText);
    }

    if (!rawCsv.trim()) {
      return res.status(400).json({ ok: false, error: 'No CSV provided. Upload a file or paste CSV text.' });
    }

    const emails = parseCsvContent(rawCsv);
    if (emails.length === 0) {
      return res.status(400).json({ ok: false, error: 'No valid emails found in CSV.' });
    }

    const results = [];
    for (const email of emails) {
      try {
        const r = await assignLicense(email, type, { dryRun, env: process.env });
        results.push({ email, ok: true, dryRun, detail: r });
      } catch (err) {
        results.push({ email, ok: false, error: err.response?.data || err.message });
      }
    }

    const okCount = results.filter(r => r.ok).length;
    const failCount = results.length - okCount;
    return res.json({ ok: true, summary: { total: results.length, ok: okCount, fail: failCount }, results });
  } catch (e) {
    return res.status(400).json({ ok: false, error: e.response?.data || e.message });
  }
});

app.listen(PORT, () => {
  console.log(`Zoom License UI server running at http://localhost:${PORT}`);
});
