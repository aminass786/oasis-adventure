// Pages côté client final : inscription, carte, téléchargement Wallet, images
const express = require('express');
const QRCode = require('qrcode');
const config = require('../config');
const db = require('../db');
const auth = require('../auth');
const apple = require('../apple');
const google = require('../google');
const images = require('../images');
const loyalty = require('../loyalty');
const { esc, layout, flash, cardPreview } = require('../views');

const router = express.Router();
const theme = (b) => ({ bg: b.bg_color, fg: b.fg_color, stamp: b.stamp_color });
const logoUrl = (b) => `/img/${b.slug}/icon.png?v=${encodeURIComponent(b.updated_at)}`;

router.get('/', (req, res) => res.redirect('/commercant'));

// Page d'inscription (lien du QR code de l'affiche)
router.get('/c/:slug', (req, res) => {
  const b = loyalty.getBusinessBySlug(req.params.slug);
  if (!b || !b.active) return res.status(404).send(layout({ title: 'Introuvable', body: '<p class="empty">Ce programme de fidélité n\'existe pas ou n\'est plus actif.</p>' }));
  res.send(layout({ title: b.name, theme: theme(b), body: `
    <div class="signup">
      ${cardPreview(b, { stamps: 0, rewards_available: 0, first_name: 'Vous' }, logoUrl(b))}
      <h1>Rejoignez la carte fidélité de ${esc(b.name)}</h1>
      <p class="lead"><strong>${b.stamps_required} tampons = ${esc(b.reward_text)}</strong><br>
      Votre carte s'ajoute dans ${apple.enabled() || google.enabled() ? 'Apple Wallet ou Google Wallet' : 'votre téléphone'}. Pas d'appli, pas de papier.</p>
      ${flash(req.query.err, 'err')}
      <form method="post" action="/c/${esc(b.slug)}" class="stack card">
        <label>Prénom<input name="first_name" required maxlength="40" autocomplete="given-name"></label>
        <label>Téléphone <span class="muted small">(pour retrouver votre carte)</span><input name="phone" type="tel" required autocomplete="tel" inputmode="tel" pattern="[0-9 +.\\-]{8,}"></label>
        <label class="check"><input type="checkbox" name="consent" required> J'accepte que ${esc(b.name)} conserve mon prénom et mon téléphone pour gérer ma carte de fidélité.</label>
        <button class="btn huge">Obtenir ma carte</button>
      </form>
      <p class="muted small center">Déjà inscrit ? Remettez simplement le même numéro : vous retrouverez votre carte.</p>
    </div>` }));
});

router.post('/c/:slug', (req, res) => {
  const b = loyalty.getBusinessBySlug(req.params.slug);
  if (!b || !b.active) return res.status(404).send('Introuvable');
  if (!auth.rateLimit(`signup:${req.ip}`, 30, 60 * 60 * 1000)) return res.status(429).send('Trop de demandes, réessayez plus tard.');
  const name = (req.body.first_name || '').trim();
  const phone = loyalty.normalizePhone(req.body.phone);
  if (!name || phone.replace(/\D/g, '').length < 8 || !req.body.consent) {
    return res.redirect(`/c/${b.slug}?err=Merci+de+remplir+le+pr%C3%A9nom+et+un+num%C3%A9ro+valide`);
  }
  const { customer } = loyalty.findOrCreateCustomer(b, name, phone);
  res.redirect(`/carte/${customer.serial}?t=${customer.auth_token}`);
});

// Accès à une carte : il faut le jeton secret (dans le lien) pour la voir
function loadCard(req, res) {
  const c = loyalty.getCustomer(req.params.serial);
  if (!c || req.query.t !== c.auth_token) { res.status(404).send(layout({ title: 'Carte introuvable', body: '<p class="empty">Carte introuvable.</p>' })); return null; }
  return { c, b: loyalty.getBusiness(c.business_id) };
}

router.get('/carte/:serial', async (req, res) => {
  const r = loadCard(req, res); if (!r) return;
  const { b, c } = r;
  const qr = await QRCode.toString(c.serial, { type: 'svg', margin: 1 });
  const t = encodeURIComponent(c.auth_token);
  const ua = req.get('user-agent') || '';
  const isIOS = /iPhone|iPad|iPod|Macintosh/.test(ua), isAndroid = /Android/.test(ua);
  const appleBtn = apple.enabled() ? `<a class="wallet-btn apple" href="/carte/${c.serial}/apple.pkpass?t=${t}"> Ajouter à Apple Wallet</a>` : '';
  const googleBtn = google.enabled() ? `<a class="wallet-btn google" href="/carte/${c.serial}/google?t=${t}">Ajouter à Google Wallet</a>` : '';
  const buttons = isAndroid ? googleBtn + appleBtn : isIOS ? appleBtn + googleBtn : appleBtn + googleBtn;
  res.send(layout({ title: `Ma carte ${b.name}`, theme: theme(b),
    head: '<meta name="apple-mobile-web-app-capable" content="yes">',
    body: `
    <div class="signup">
      ${cardPreview(b, c, logoUrl(b))}
      ${c.rewards_available > 0 ? `<div class="reward-banner">🎁 Vous avez ${c.rewards_available} récompense(s) : ${esc(b.reward_text)} ! Montrez votre carte en caisse.</div>` : ''}
      ${buttons ? `<div class="wallet-btns">${buttons}</div>` : `<div class="card small">💡 Ajoutez cette page à votre écran d'accueil (bouton Partager → « Sur l'écran d'accueil ») pour retrouver votre carte en un geste.</div>`}
      <div class="card center"><p class="muted small">À montrer en caisse</p><div class="qr-box">${qr}</div>
      <p class="code">${esc(c.serial.slice(0, 8).toUpperCase())}</p></div>
      <p class="muted small center">${b.stamps_required} tampons = ${esc(b.reward_text)}${b.address ? ` · ${esc(b.address)}` : ''}</p>
      <p class="muted small center">Gardez ce lien : c'est votre carte. <button class="link small" onclick="navigator.clipboard&&navigator.clipboard.writeText(location.href);this.textContent='Lien copié ✓'">Copier le lien</button></p>
    </div>
    <script>setTimeout(()=>{ if(document.visibilityState==='visible') location.reload() }, 60000)</script>` }));
});

router.get('/carte/:serial/apple.pkpass', async (req, res) => {
  const r = loadCard(req, res); if (!r) return;
  if (!apple.enabled()) return res.status(503).send('Apple Wallet n\'est pas encore configuré.');
  const buf = await apple.buildPass(r.b, r.c);
  res.set({ 'Content-Type': 'application/vnd.apple.pkpass', 'Content-Disposition': `attachment; filename="${r.b.slug}.pkpass"`,
    'Last-Modified': new Date(r.c.updated_at.replace(' ', 'T') + 'Z').toUTCString() });
  res.send(buf);
});

router.get('/carte/:serial/google', (req, res) => {
  const r = loadCard(req, res); if (!r) return;
  if (!google.enabled()) return res.status(503).send('Google Wallet n\'est pas encore configuré.');
  res.redirect(google.saveUrl(r.b, r.c));
});

// ---------- Images (utilisées par Google Wallet et les pages web) ----------
router.get('/img/:slug/icon.png', async (req, res) => {
  const b = loyalty.getBusinessBySlug(req.params.slug);
  if (!b) return res.sendStatus(404);
  res.type('png').set('Cache-Control', 'public, max-age=3600').send(await images.squareIcon(b, 660));
});

router.get('/img/:slug/strip/:n.png', async (req, res) => {
  const b = loyalty.getBusinessBySlug(req.params.slug);
  if (!b) return res.sendStatus(404);
  const n = Math.max(0, Math.min(b.stamps_required, parseInt(req.params.n, 10) || 0));
  res.type('png').set('Cache-Control', 'public, max-age=86400').send(await images.stripPng(b, n, 1032, 336));
});

module.exports = router;
