// Cartes Google Wallet (lien "Ajouter à Google Wallet" + mise à jour des tampons)
const crypto = require('crypto');
const config = require('./config');

const API = 'https://walletobjects.googleapis.com/walletobjects/v1';
const enabled = () => config.google.enabled;

const b64url = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
function signJwt(payload) {
  const sa = config.google.serviceAccount;
  const unsigned = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url(payload)}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(unsigned), sa.private_key).toString('base64url');
  return `${unsigned}.${sig}`;
}

let cachedToken = null;
async function accessToken() {
  if (cachedToken && cachedToken.exp > Date.now() + 60000) return cachedToken.token;
  const sa = config.google.serviceAccount;
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/wallet_object.issuer',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!res.ok) throw new Error(`Google OAuth: ${res.status} ${await res.text()}`);
  const j = await res.json();
  cachedToken = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return cachedToken.token;
}

async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

const classId = (b) => `${config.google.issuerId}.biz_${b.slug.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
const objectId = (c) => `${config.google.issuerId}.${c.serial}`;
const logoUrl = (b) => `${config.baseUrl}/img/${b.slug}/icon.png?v=${encodeURIComponent(b.updated_at)}`;
const heroUrl = (b, c) => `${config.baseUrl}/img/${b.slug}/strip/${c.stamps}.png?v=${encodeURIComponent(b.updated_at)}`;

function classBody(b) {
  return {
    id: classId(b),
    issuerName: b.name,
    programName: b.card_title,
    programLogo: { sourceUri: { uri: logoUrl(b) }, contentDescription: { defaultValue: { language: 'fr', value: b.name } } },
    hexBackgroundColor: b.bg_color,
    reviewStatus: 'UNDER_REVIEW',
    countryCode: 'FR',
    multipleDevicesAndHoldersAllowedStatus: 'ONE_USER_ALL_DEVICES',
  };
}

function objectBody(b, c) {
  const text = [{ id: 'reward', header: 'Récompense', body: `${b.stamps_required} tampons = ${b.reward_text}` }];
  if (b.address) text.push({ id: 'address', header: 'Adresse', body: b.address });
  if (b.terms) text.push({ id: 'terms', header: 'Conditions', body: b.terms });
  return {
    id: objectId(c),
    classId: classId(b),
    state: 'ACTIVE',
    accountId: c.serial.slice(0, 8).toUpperCase(),
    accountName: c.first_name,
    loyaltyPoints: { label: 'Tampons', balance: { string: `${c.stamps}/${b.stamps_required}` } },
    secondaryLoyaltyPoints: { label: 'Récompenses', balance: { int: c.rewards_available } },
    barcode: { type: 'QR_CODE', value: c.serial, alternateText: c.serial.slice(0, 8).toUpperCase() },
    heroImage: { sourceUri: { uri: heroUrl(b, c) } },
    textModulesData: text,
    linksModuleData: { uris: [{ uri: `${config.baseUrl}/carte/${c.serial}?t=${c.auth_token}`, description: 'Ma carte en ligne', id: 'card' }] },
  };
}

// Lien "Ajouter à Google Wallet" (la classe et l'objet sont créés à l'enregistrement)
function saveUrl(b, c) {
  const sa = config.google.serviceAccount;
  const jwt = signJwt({
    iss: sa.client_email, aud: 'google', typ: 'savetowallet', iat: Math.floor(Date.now() / 1000),
    origins: [config.baseUrl],
    payload: { loyaltyClasses: [classBody(b)], loyaltyObjects: [objectBody(b, c)] },
  });
  return `https://pay.google.com/gp/v/save/${jwt}`;
}

async function syncClass(b) {
  if (!enabled()) return;
  try {
    const r = await api('PUT', `/loyaltyClass/${classId(b)}`, classBody(b));
    if (r.status === 404) await api('POST', '/loyaltyClass', classBody(b));
  } catch (e) { console.warn('[google] syncClass', e.message); }
}

async function updateObject(b, c) {
  if (!enabled()) return;
  try {
    const r = await api('PUT', `/loyaltyObject/${objectId(c)}`, objectBody(b, c));
    if (r.status !== 200 && r.status !== 404) console.warn('[google] updateObject', r.status, JSON.stringify(r.data));
  } catch (e) { console.warn('[google] updateObject', e.message); }
}

module.exports = { enabled, saveUrl, syncClass, updateObject };
