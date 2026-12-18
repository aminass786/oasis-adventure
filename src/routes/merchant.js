const express = require('express');
const bcrypt = require('bcryptjs');
const config = require('../config');
const db = require('../db');
const auth = require('../auth');
const loyalty = require('../loyalty');
const { esc, layout, merchantNav, flash } = require('../views');

const router = express.Router();

router.get('/login', (req, res) => {
  const errs = { 1: 'Email ou mot de passe incorrect.', 2: 'Compte suspendu : contactez votre prestataire.', 3: 'Trop de tentatives, réessayez dans 15 minutes.' };
  res.send(layout({ title: 'Espace commerçant', body: `
    <div class="auth-box"><h1>Espace commerçant</h1><p class="muted">Tamponnez les cartes de vos clients</p>
    ${flash(errs[req.query.err], 'err')}
    <form method="post" action="/commercant/login" class="stack">
      <label>Email<input type="email" name="email" required autofocus autocomplete="username"></label>
      <label>Mot de passe<input type="password" name="password" required autocomplete="current-password"></label>
      <button class="btn">Se connecter</button></form></div>` }));
});

router.post('/login', (req, res) => {
  const email = (req.body.email || '').trim().toLowerCase();
  if (!auth.rateLimit(`m:${req.ip}:${email}`)) return res.redirect('/commercant/login?err=3');
  const b = db.get('SELECT * FROM businesses WHERE merchant_email = ?', email);
  if (!b || !bcrypt.compareSync(req.body.password || '', b.merchant_password_hash)) return res.redirect('/commercant/login?err=1');
  if (!b.active) return res.redirect('/commercant/login?err=2');
  auth.login(res, { role: 'merchant', businessId: b.id });
  res.redirect('/commercant');
});

router.post('/logout', (req, res) => { auth.logout(res); res.redirect('/commercant/login'); });

router.use(auth.requireMerchant);
router.use((req, res, next) => {
  const b = loyalty.getBusiness(req.session.businessId);
  if (!b || !b.active) {
    auth.logout(res);
    if (req.path.startsWith('/api/')) return res.status(403).json({ error: 'Compte suspendu.' });
    return res.redirect('/commercant/login?err=2');
  }
  req.business = b;
  next();
});

const publicCustomer = (b, c) => ({
  serial: c.serial, first_name: c.first_name, phone: c.phone, stamps: c.stamps, stamps_required: b.stamps_required,
  rewards_available: c.rewards_available, total_stamps: c.total_stamps, rewards_redeemed: c.rewards_redeemed,
  created_at: c.created_at, reward_text: b.reward_text,
});

// ---------- Écran principal : scanner + tamponner ----------
router.get('/', (req, res) => {
  const b = req.business;
  const s = loyalty.stats(b.id);
  const theme = { bg: b.bg_color, fg: b.fg_color, stamp: b.stamp_color };
  res.send(layout({
    title: 'Tamponner', nav: merchantNav(b), theme,
    head: '<script src="/vendor/html5-qrcode.min.js" defer></script><script src="/static/merchant.js" defer></script>',
    body: `
    <div class="kpis small-kpis"><div class="kpi"><b id="k-today">${s.stampsToday}</b><span>tampons aujourd'hui</span></div>
      <div class="kpi"><b>${s.customers}</b><span>clients</span></div><div class="kpi"><b>${s.redeemed30}</b><span>récompenses (30 j)</span></div></div>

    <section id="scan-zone" class="card">
      <h2>Scanner la carte du client</h2>
      <div id="reader"></div>
      <div class="row center"><button class="btn" id="start-scan">📷 Ouvrir la caméra</button></div>
      <div class="divider"><span>ou</span></div>
      <form id="search-form" class="row"><input id="q" placeholder="Rechercher : téléphone ou prénom" autocomplete="off" inputmode="search">
        <button class="btn ghost">Chercher</button></form>
      <div id="results"></div>
    </section>

    <section id="client-zone" class="card hidden">
      <div class="row between"><div><h2 id="c-name"></h2><div class="muted small" id="c-meta"></div></div>
        <button class="btn ghost" id="close-client">✕ Fermer</button></div>
      <div id="c-reward" class="reward-banner hidden"></div>
      <div class="big-count"><span id="c-stamps"></span><small> / <span id="c-req"></span> tampons</small></div>
      <div class="stamps big" id="c-dots"></div>
      <div class="stamp-buttons">
        <button class="btn huge" data-qty="1">+1 tampon</button>
        <button class="btn ghost" data-qty="2">+2</button><button class="btn ghost" data-qty="3">+3</button>
      </div>
      <div class="row center"><button class="btn reward hidden" id="redeem">🎁 Utiliser la récompense</button></div>
      <div class="row center"><button class="link small" id="undo">Retirer un tampon (erreur)</button></div>
      <div id="toast" class="toast hidden"></div>
    </section>` }));
});

router.get('/clients', (req, res) => {
  const b = req.business;
  const q = (req.query.q || '').trim();
  const list = q
    ? db.all(`SELECT * FROM customers WHERE business_id = ? AND (first_name LIKE ? OR phone LIKE ?) ORDER BY updated_at DESC LIMIT 200`,
      b.id, `%${q}%`, `%${loyalty.normalizePhone(q) || q}%`)
    : db.all('SELECT * FROM customers WHERE business_id = ? ORDER BY updated_at DESC LIMIT 200', b.id);
  const rows = list.map((c) => `<tr><td><strong>${esc(c.first_name)}</strong></td><td>${esc(c.phone)}</td>
    <td>${c.stamps}/${b.stamps_required}</td><td>${c.rewards_available ? `🎁 ${c.rewards_available}` : '–'}</td>
    <td>${c.total_stamps}</td><td class="small muted">${esc(c.updated_at.slice(0, 10))}</td>
    <td><a class="btn small" href="/commercant?client=${esc(c.serial)}">Ouvrir</a></td></tr>`).join('');
  res.send(layout({ title: 'Clients', nav: merchantNav(b), body: `
    <div class="row between"><h1>Clients</h1><a class="btn ghost" href="/commercant/clients.csv">Exporter CSV</a></div>
    <form class="row" method="get"><input name="q" value="${esc(q)}" placeholder="Téléphone ou prénom"><button class="btn ghost">Chercher</button></form>
    ${list.length ? `<div class="table-wrap"><table><thead><tr><th>Prénom</th><th>Téléphone</th><th>Carte</th><th>Récompenses</th><th>Total</th><th>Dernière visite</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div>` : '<p class="empty">Aucun client pour le moment. Imprimez l\'affiche QR et posez-la au comptoir !</p>'}` }));
});

router.get('/clients.csv', (req, res) => {
  const b = req.business;
  const list = db.all('SELECT * FROM customers WHERE business_id = ? ORDER BY created_at', b.id);
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = ['Prénom;Téléphone;Tampons;Récompenses dispo;Total tampons;Récompenses utilisées;Inscrit le']
    .concat(list.map((c) => [c.first_name, c.phone, c.stamps, c.rewards_available, c.total_stamps, c.rewards_redeemed, c.created_at].map(cell).join(';')))
    .join('\n');
  res.type('text/csv').attachment(`clients-${b.slug}.csv`).send('\ufeff' + csv);
});

router.get('/affiche', async (req, res) => res.send(await require('./poster')(req.business)));

// ---------- API utilisée par l'écran de scan ----------
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const serialFrom = (v) => (String(v || '').match(UUID_RE) || [])[0]?.toLowerCase();

router.get('/api/client/:code', (req, res) => {
  const serial = serialFrom(req.params.code);
  const c = serial && db.get('SELECT * FROM customers WHERE serial = ? AND business_id = ?', serial, req.business.id);
  if (!c) return res.status(404).json({ error: 'Carte inconnue (elle appartient peut-être à un autre commerce).' });
  res.json(publicCustomer(req.business, c));
});

router.get('/api/recherche', (req, res) => {
  const q = (req.query.q || '').trim();
  if (q.length < 2) return res.json([]);
  const list = db.all(`SELECT * FROM customers WHERE business_id = ? AND (first_name LIKE ? OR phone LIKE ?) ORDER BY updated_at DESC LIMIT 10`,
    req.business.id, `%${q}%`, `%${loyalty.normalizePhone(q) || q}%`);
  res.json(list.map((c) => publicCustomer(req.business, c)));
});

router.post('/api/tampon', (req, res) => {
  const r = loyalty.addStamps(req.business, serialFrom(req.body.serial), req.body.qty);
  if (!r) return res.status(404).json({ error: 'Carte introuvable.' });
  res.json({ ...publicCustomer(req.business, r.customer), unlocked: r.unlocked, today: loyalty.stats(req.business.id).stampsToday });
});

router.post('/api/annuler', (req, res) => {
  const r = loyalty.removeStamp(req.business, serialFrom(req.body.serial));
  if (!r) return res.status(400).json({ error: 'Aucun tampon à retirer.' });
  res.json({ ...publicCustomer(req.business, r.customer), today: loyalty.stats(req.business.id).stampsToday });
});

router.post('/api/recompense', (req, res) => {
  const r = loyalty.redeem(req.business, serialFrom(req.body.serial));
  if (!r) return res.status(400).json({ error: 'Aucune récompense disponible.' });
  res.json(publicCustomer(req.business, r.customer));
});

module.exports = router;
