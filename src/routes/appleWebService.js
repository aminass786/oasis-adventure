// Web service PassKit : l'iPhone s'enregistre et vient chercher la carte à jour après un push
// Spécification : https://developer.apple.com/documentation/walletpasses/adding_a_web_service_to_update_passes
const express = require('express');
const config = require('../config');
const db = require('../db');
const apple = require('../apple');
const loyalty = require('../loyalty');

const router = express.Router();

function authorized(req, serial) {
  const c = loyalty.getCustomer(serial);
  const header = req.get('authorization') || '';
  return c && header === `ApplePass ${c.auth_token}` ? c : null;
}

const checkType = (req, res, next) => (req.params.passTypeId === config.apple.passTypeId ? next() : res.sendStatus(404));

router.post('/v1/devices/:deviceId/registrations/:passTypeId/:serial', checkType, (req, res) => {
  if (!authorized(req, req.params.serial)) return res.sendStatus(401);
  const token = req.body?.pushToken;
  if (!token) return res.sendStatus(400);
  const existing = db.get('SELECT 1 FROM apple_registrations WHERE device_library_id = ? AND serial = ?', req.params.deviceId, req.params.serial);
  db.run(`INSERT INTO apple_registrations (device_library_id, push_token, serial) VALUES (?, ?, ?)
    ON CONFLICT(device_library_id, serial) DO UPDATE SET push_token = excluded.push_token`, req.params.deviceId, token, req.params.serial);
  res.sendStatus(existing ? 200 : 201);
});

router.delete('/v1/devices/:deviceId/registrations/:passTypeId/:serial', checkType, (req, res) => {
  if (!authorized(req, req.params.serial)) return res.sendStatus(401);
  db.run('DELETE FROM apple_registrations WHERE device_library_id = ? AND serial = ?', req.params.deviceId, req.params.serial);
  res.sendStatus(200);
});

router.get('/v1/devices/:deviceId/registrations/:passTypeId', checkType, (req, res) => {
  const since = req.query.passesUpdatedSince || '';
  const rows = db.all(`SELECT c.serial, c.updated_at FROM apple_registrations r JOIN customers c ON c.serial = r.serial
    WHERE r.device_library_id = ? AND c.updated_at >= ?`, req.params.deviceId, since);
  if (!rows.length) return res.sendStatus(204);
  res.json({ serialNumbers: rows.map((r) => r.serial), lastUpdated: rows.map((r) => r.updated_at).sort().pop() });
});

router.get('/v1/passes/:passTypeId/:serial', checkType, async (req, res) => {
  const c = authorized(req, req.params.serial);
  if (!c) return res.sendStatus(401);
  const lastModified = new Date(c.updated_at.replace(' ', 'T') + 'Z');
  const ims = req.get('if-modified-since');
  if (ims && new Date(ims) >= new Date(Math.floor(lastModified / 1000) * 1000)) return res.sendStatus(304);
  const buf = await apple.buildPass(loyalty.getBusiness(c.business_id), c);
  res.set({ 'Content-Type': 'application/vnd.apple.pkpass', 'Last-Modified': lastModified.toUTCString() }).send(buf);
});

router.post('/v1/log', (req, res) => {
  for (const l of req.body?.logs || []) console.log('[wallet-log]', l);
  res.sendStatus(200);
});

module.exports = router;
