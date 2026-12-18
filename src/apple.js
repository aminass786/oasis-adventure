// Génération des cartes Apple Wallet (.pkpass) + notifications de mise à jour (APNs)
const http2 = require('http2');
const { PKPass } = require('passkit-generator');
const config = require('./config');
const db = require('./db');
const images = require('./images');

const enabled = () => config.apple.enabled;

async function buildPass(business, customer) {
  const b = business, c = customer;
  const [icon, icon2x, icon3x, logo, logo2x, strip, strip2x, strip3x] = await Promise.all([
    images.squareIcon(b, 29), images.squareIcon(b, 58), images.squareIcon(b, 87),
    images.headerLogo(b, 1), images.headerLogo(b, 2),
    images.stripPng(b, c.stamps, 375, 123), images.stripPng(b, c.stamps, 750, 246), images.stripPng(b, c.stamps, 1125, 369),
  ]);

  const hex = (h) => {
    const n = parseInt(h.replace('#', ''), 16);
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
  };

  const pass = new PKPass(
    {
      'icon.png': icon, 'icon@2x.png': icon2x, 'icon@3x.png': icon3x,
      'logo.png': logo, 'logo@2x.png': logo2x,
      'strip.png': strip, 'strip@2x.png': strip2x, 'strip@3x.png': strip3x,
    },
    {
      wwdr: config.apple.wwdr,
      signerCert: config.apple.signerCert,
      signerKey: config.apple.signerKey,
      signerKeyPassphrase: config.apple.signerKeyPassphrase,
    },
    {
      formatVersion: 1,
      passTypeIdentifier: config.apple.passTypeId,
      teamIdentifier: config.apple.teamId,
      serialNumber: c.serial,
      organizationName: b.name,
      description: `${b.card_title} ${b.name}`,
      logoText: b.name,
      backgroundColor: hex(b.bg_color),
      foregroundColor: hex(b.fg_color),
      labelColor: hex(b.fg_color),
      webServiceURL: `${config.baseUrl}/apple`,
      authenticationToken: c.auth_token,
      sharingProhibited: true,
    }
  );
  pass.type = 'storeCard';

  pass.headerFields.push({ key: 'stamps', label: 'TAMPONS', value: `${c.stamps}/${b.stamps_required}`,
    changeMessage: 'Nouveau tampon ! Vous avez maintenant %@' });
  pass.secondaryFields.push({ key: 'name', label: 'CLIENT', value: c.first_name });
  pass.secondaryFields.push({
    key: 'rewards', label: 'RÉCOMPENSES', value: c.rewards_available > 0 ? `${c.rewards_available} 🎁 disponible(s)` : '0',
    changeMessage: '%@ — montrez votre carte en caisse !', textAlignment: 'PKTextAlignmentRight',
  });
  pass.backFields.push({ key: 'reward', label: 'Récompense', value: `${b.stamps_required} tampons = ${b.reward_text}` });
  pass.backFields.push({ key: 'total', label: 'Tampons cumulés', value: String(c.total_stamps) });
  if (b.address) pass.backFields.push({ key: 'address', label: 'Adresse', value: b.address });
  if (b.phone) pass.backFields.push({ key: 'phone', label: 'Téléphone', value: b.phone });
  if (b.website) pass.backFields.push({ key: 'web', label: 'Site', value: b.website });
  if (b.terms) pass.backFields.push({ key: 'terms', label: 'Conditions', value: b.terms });
  pass.backFields.push({ key: 'card', label: 'Ma carte en ligne', value: `${config.baseUrl}/carte/${c.serial}?t=${c.auth_token}` });

  pass.setBarcodes({ message: c.serial, format: 'PKBarcodeFormatQR', messageEncoding: 'iso-8859-1', altText: c.serial.slice(0, 8).toUpperCase() });

  return pass.getAsBuffer();
}

// --- Push APNs : prévient l'iPhone qu'une carte a changé (il redemande la carte au serveur) ---
let session = null;
function apnsSession() {
  if (session && !session.closed && !session.destroyed) return session;
  session = http2.connect('https://api.push.apple.com', {
    cert: config.apple.signerCert,
    key: config.apple.signerKey,
    passphrase: config.apple.signerKeyPassphrase,
  });
  session.on('error', (e) => { console.error('[apns]', e.message); session = null; });
  session.unref();
  return session;
}

function pushOne(token) {
  return new Promise((resolve) => {
    let s;
    try { s = apnsSession(); } catch (e) { return resolve({ token, ok: false, error: e.message }); }
    const req = s.request({
      ':method': 'POST', ':path': `/3/device/${token}`,
      'apns-topic': config.apple.passTypeId, 'apns-push-type': 'background', 'apns-priority': '5',
    });
    let status = 0, body = '';
    req.on('response', (h) => { status = h[':status']; });
    req.on('data', (d) => { body += d; });
    req.on('end', () => resolve({ token, ok: status === 200, status, body }));
    req.on('error', (e) => resolve({ token, ok: false, error: e.message }));
    req.setTimeout(10000, () => { req.close(); resolve({ token, ok: false, error: 'timeout' }); });
    req.end('{}');
  });
}

async function notifyPassUpdated(serial) {
  if (!enabled()) return;
  const regs = db.all('SELECT DISTINCT push_token FROM apple_registrations WHERE serial = ?', serial);
  const results = await Promise.all(regs.map((r) => pushOne(r.push_token)));
  for (const r of results) {
    if (r.status === 410) db.run('DELETE FROM apple_registrations WHERE push_token = ?', r.token); // appareil désinscrit
    else if (!r.ok) console.warn('[apns] échec push', r.status || '', r.error || r.body);
  }
}

module.exports = { enabled, buildPass, notifyPassUpdated };
