const crypto = require('crypto');
const config = require('./config');

const COOKIE = 'fp_session';
const MAX_AGE_MS = 30 * 24 * 3600 * 1000;

function sign(data) {
  const payload = Buffer.from(JSON.stringify(data)).toString('base64url');
  const mac = crypto.createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
  return `${payload}.${mac}`;
}

function verify(token) {
  if (!token || typeof token !== 'string') return null;
  const [payload, mac] = token.split('.');
  if (!payload || !mac) return null;
  const expected = crypto.createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (data.exp && data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function login(res, data) {
  res.cookie(COOKIE, sign({ ...data, exp: Date.now() + MAX_AGE_MS }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.baseUrl.startsWith('https://'),
    maxAge: MAX_AGE_MS,
  });
}

function logout(res) {
  res.clearCookie(COOKIE);
}

function session(req, _res, next) {
  req.session = verify(req.cookies?.[COOKIE]) || {};
  next();
}

function requireAdmin(req, res, next) {
  if (req.session.role === 'admin') return next();
  res.redirect('/admin/login');
}

function requireMerchant(req, res, next) {
  if (req.session.role === 'merchant' && req.session.businessId) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Session expirée, reconnectez-vous.' });
  res.redirect('/commercant/login');
}

// Comparaison à temps constant pour le mot de passe admin
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Anti-bruteforce très simple en mémoire
const attempts = new Map();
function rateLimit(key, max = 10, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  const entry = attempts.get(key) || { count: 0, start: now };
  if (now - entry.start > windowMs) { entry.count = 0; entry.start = now; }
  entry.count += 1;
  attempts.set(key, entry);
  return entry.count <= max;
}

module.exports = { login, logout, session, requireAdmin, requireMerchant, safeEqual, rateLimit };
