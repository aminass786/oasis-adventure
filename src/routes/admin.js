const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const config = require('../config');
const db = require('../db');
const auth = require('../auth');
const images = require('../images');
const google = require('../google');
const apple = require('../apple');
const loyalty = require('../loyalty');
const { esc, layout, adminNav, flash, cardPreview } = require('../views');

const router = express.Router();
const upload = multer({ limits: { fileSize: 5 * 1024 * 1024 }, storage: multer.memoryStorage() });

const slugify = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'commerce';
const genPassword = () => crypto.randomBytes(6).toString('base64url');
const isHex = (v) => /^#[0-9a-fA-F]{6}$/.test(v || '');

function uniqueSlug(name, exceptId = 0) {
  const base = slugify(name);
  let slug = base, i = 2;
  while (db.get('SELECT id FROM businesses WHERE slug = ? AND id != ?', slug, exceptId)) slug = `${base}-${i++}`;
  return slug;
}

// ---------- Connexion ----------
router.get('/login', (req, res) => {
  res.send(layout({ title: 'Connexion admin', body: `
    <div class="auth-box"><h1>${esc(config.appName)}</h1><p class="muted">Espace administrateur</p>
    ${flash(req.query.err && 'Mot de passe incorrect.', 'err')}
    <form method="post" action="/admin/login" class="stack">
      <label>Mot de passe<input type="password" name="password" required autofocus></label>
      <button class="btn">Se connecter</button></form></div>` }));
});

router.post('/login', (req, res) => {
  if (!auth.rateLimit(`admin:${req.ip}`)) return res.status(429).send('Trop de tentatives, réessayez dans 15 minutes.');
  if (auth.safeEqual(req.body.password || '', config.adminPassword)) {
    auth.login(res, { role: 'admin' });
    return res.redirect('/admin');
  }
  res.redirect('/admin/login?err=1');
});

router.post('/logout', (req, res) => { auth.logout(res); res.redirect('/admin/login'); });

router.use(auth.requireAdmin);

// ---------- Tableau de bord ----------
router.get('/', (req, res) => {
  const list = db.all(`SELECT b.*, (SELECT COUNT(*) FROM customers c WHERE c.business_id = b.id) AS customers,
    (SELECT COALESCE(SUM(qty),0) FROM events e WHERE e.business_id = b.id AND e.type='stamp' AND e.created_at >= datetime('now','-30 days')) AS stamps30
    FROM businesses b ORDER BY b.created_at DESC`);
  const active = list.filter((b) => b.active).length;
  const walletStatus = `<div class="wallet-status">
    <span class="pill ${apple.enabled() ? 'ok' : 'warn'}">Apple Wallet : ${apple.enabled() ? 'activé' : 'non configuré'}</span>
    <span class="pill ${google.enabled() ? 'ok' : 'warn'}">Google Wallet : ${google.enabled() ? 'activé' : 'non configuré'}</span>
    ${!apple.enabled() || !google.enabled() ? '<span class="muted small">Voir le README pour brancher les certificats. En attendant, les clients ont une carte web.</span>' : ''}
  </div>`;
  const rows = list.map((b) => `<tr>
    <td><a href="/admin/entreprises/${b.id}"><strong>${esc(b.name)}</strong></a><br><span class="muted small">${esc(b.merchant_email)}</span></td>
    <td>${b.customers}</td><td>${b.stamps30}</td>
    <td>${b.active ? '<span class="pill ok">Actif</span>' : '<span class="pill">Suspendu</span>'}</td>
    <td class="small muted">${esc(b.plan_note || '')}</td></tr>`).join('');
  res.send(layout({ title: 'Entreprises', nav: adminNav(), body: `
    ${flash(req.query.ok)}
    <div class="row between"><h1>Entreprises</h1><a class="btn" href="/admin/entreprises/nouvelle">+ Nouvelle entreprise</a></div>
    ${walletStatus}
    <div class="kpis"><div class="kpi"><b>${active}</b><span>entreprises actives</span></div>
      <div class="kpi"><b>${list.reduce((s, b) => s + b.customers, 0)}</b><span>cartes clients</span></div>
      <div class="kpi"><b>${list.reduce((s, b) => s + b.stamps30, 0)}</b><span>tampons (30 j)</span></div></div>
    ${list.length ? `<div class="table-wrap"><table><thead><tr><th>Entreprise</th><th>Clients</th><th>Tampons 30 j</th><th>Statut</th><th>Note</th></tr></thead>
    <tbody>${rows}</tbody></table></div>` : '<p class="empty">Aucune entreprise pour le moment. Crée la première !</p>'}
  ` }));
});

// ---------- Formulaire entreprise ----------
function businessForm(b, action, submitLabel) {
  const v = (k, d = '') => esc(b?.[k] ?? d);
  const logoUrl = b?.logo_file ? `/img/${b.slug}/icon.png?v=${encodeURIComponent(b.updated_at)}` : null;
  const preview = cardPreview({
    name: b?.name || 'Mon commerce', stamps_required: b?.stamps_required || 10, reward_text: b?.reward_text || 'Un café offert',
    bg_color: b?.bg_color || '#1f2937', fg_color: b?.fg_color || '#ffffff', stamp_color: b?.stamp_color || '#f59e0b',
  }, { stamps: 3, rewards_available: 0, first_name: 'Sarah' }, logoUrl);
  return `<div class="grid-2">
  <form method="post" action="${action}" enctype="multipart/form-data" class="stack card" id="bizform">
    <h3>Le commerce</h3>
    <label>Nom du commerce *<input name="name" required maxlength="40" value="${v('name')}"></label>
    <label>Email du commerçant (identifiant de connexion) *<input type="email" name="merchant_email" required value="${v('merchant_email')}"></label>
    ${b ? '' : '<label>Mot de passe commerçant <span class="muted small">(laisser vide = généré automatiquement)</span><input name="merchant_password" minlength="6"></label>'}
    <div class="grid-2 tight"><label>Adresse<input name="address" value="${v('address')}"></label>
    <label>Téléphone<input name="phone" value="${v('phone')}"></label></div>
    <label>Site / Instagram<input name="website" value="${v('website')}"></label>
    <h3>La carte</h3>
    <label>Titre de la carte<input name="card_title" maxlength="40" value="${v('card_title', 'Carte de fidélité')}"></label>
    <div class="grid-2 tight"><label>Nombre de tampons pour la récompense<input type="number" name="stamps_required" min="2" max="20" value="${v('stamps_required', 10)}"></label>
    <label>Récompense<input name="reward_text" maxlength="60" value="${v('reward_text', 'Un café offert')}" required></label></div>
    <div class="grid-3 tight"><label>Fond<input type="color" name="bg_color" value="${v('bg_color', '#1f2937')}"></label>
    <label>Texte<input type="color" name="fg_color" value="${v('fg_color', '#ffffff')}"></label>
    <label>Tampons<input type="color" name="stamp_color" value="${v('stamp_color', '#f59e0b')}"></label></div>
    <label>Logo (PNG/JPG, carré idéalement)<input type="file" name="logo" accept="image/*"></label>
    <label>Conditions (au dos de la carte)<textarea name="terms" rows="2">${v('terms')}</textarea></label>
    <h3>Suivi (privé)</h3>
    <label>Note interne <span class="muted small">(ex : "payé 100€ le 12/01, 20€/mois")</span><input name="plan_note" value="${v('plan_note')}"></label>
    <button class="btn">${submitLabel}</button>
  </form>
  <div><h3>Aperçu</h3><div id="preview">${preview}</div>
  <p class="muted small">Aperçu indicatif : dans Apple Wallet / Google Wallet les tampons s'affichent dans un bandeau image, avec les mêmes couleurs.</p></div>
  </div>
  <script>
  (function(){
    const f=document.getElementById('bizform'), p=document.getElementById('preview');
    function upd(){
      const c=p.querySelector('.wcard'); if(!c) return;
      c.style.background=f.bg_color.value; c.style.color=f.fg_color.value;
      c.querySelector('.wcard-name').textContent=f.name.value||'Mon commerce';
      const n=Math.max(2,Math.min(20,+f.stamps_required.value||10));
      const s=c.querySelector('.stamps'); s.innerHTML=''; s.style.gridTemplateColumns='repeat('+(n<=6?n:Math.ceil(n/2))+',auto)';
      const ph=c.querySelector('.wcard-logo.ph'); if(ph) ph.textContent=(f.name.value||'M').slice(0,1).toUpperCase();
      for(let i=0;i<n;i++){const e=document.createElement('span');e.className='stamp'+(i<3?' on':'');
        if(i<3){e.style.background=f.stamp_color.value;e.style.borderColor=f.stamp_color.value}else{e.style.borderColor=f.fg_color.value+'55'} s.appendChild(e);}
      c.querySelector('.wcard-count').innerHTML='<small>TAMPONS</small>3/'+n;
      c.querySelectorAll('.wcard-foot div')[1].innerHTML='<small>RÉCOMPENSE</small>'+(f.reward_text.value||'').replace(/[<>&]/g,'');
    }
    f.addEventListener('input',upd);
  })();
  </script>`;
}

function readForm(req) {
  const b = req.body;
  const num = Math.max(2, Math.min(20, parseInt(b.stamps_required, 10) || 10));
  return {
    name: (b.name || '').trim().slice(0, 40),
    merchant_email: (b.merchant_email || '').trim().toLowerCase(),
    card_title: (b.card_title || 'Carte de fidélité').trim().slice(0, 40),
    stamps_required: num,
    reward_text: (b.reward_text || '').trim().slice(0, 60),
    bg_color: isHex(b.bg_color) ? b.bg_color : '#1f2937',
    fg_color: isHex(b.fg_color) ? b.fg_color : '#ffffff',
    stamp_color: isHex(b.stamp_color) ? b.stamp_color : '#f59e0b',
    address: (b.address || '').trim() || null,
    phone: (b.phone || '').trim() || null,
    website: (b.website || '').trim() || null,
    terms: (b.terms || '').trim() || null,
    plan_note: (b.plan_note || '').trim() || null,
  };
}

router.get('/entreprises/nouvelle', (req, res) => {
  res.send(layout({ title: 'Nouvelle entreprise', nav: adminNav(), body: `
    <h1>Nouvelle entreprise</h1>${flash(req.query.err, 'err')}
    ${businessForm(null, '/admin/entreprises', 'Créer l\'entreprise')}` }));
});

router.post('/entreprises', upload.single('logo'), async (req, res) => {
  const f = readForm(req);
  if (!f.name || !f.merchant_email || !f.reward_text) return res.redirect('/admin/entreprises/nouvelle?err=Champs+obligatoires+manquants');
  if (db.get('SELECT id FROM businesses WHERE merchant_email = ?', f.merchant_email)) {
    return res.redirect('/admin/entreprises/nouvelle?err=Cet+email+commer%C3%A7ant+est+d%C3%A9j%C3%A0+utilis%C3%A9');
  }
  const password = (req.body.merchant_password || '').trim() || genPassword();
  let logo = null;
  if (req.file) { try { logo = await images.saveLogo(req.file.buffer); } catch { /* image invalide : ignorée */ } }
  const r = db.run(`INSERT INTO businesses (slug, name, merchant_email, merchant_password_hash, card_title, stamps_required, reward_text,
    bg_color, fg_color, stamp_color, logo_file, address, phone, website, terms, plan_note)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    uniqueSlug(f.name), f.name, f.merchant_email, bcrypt.hashSync(password, 10), f.card_title, f.stamps_required, f.reward_text,
    f.bg_color, f.fg_color, f.stamp_color, logo, f.address, f.phone, f.website, f.terms, f.plan_note);
  google.syncClass(loyalty.getBusiness(r.lastInsertRowid));
  res.send(credentialsPage(loyalty.getBusiness(r.lastInsertRowid), password, 'Entreprise créée ✅'));
});

function credentialsPage(b, password, title) {
  return layout({ title, nav: adminNav(), body: `
    <h1>${esc(title)}</h1>
    <div class="card stack">
      <p>Identifiants à transmettre au commerçant <strong>${esc(b.name)}</strong> (le mot de passe ne sera plus affiché) :</p>
      <div class="creds"><div><small>Lien</small><code>${esc(config.baseUrl)}/commercant</code></div>
      <div><small>Email</small><code>${esc(b.merchant_email)}</code></div>
      <div><small>Mot de passe</small><code>${esc(password)}</code></div></div>
      <p>Lien d'inscription pour ses clients : <code>${esc(config.baseUrl)}/c/${esc(b.slug)}</code></p>
      <div class="row"><a class="btn" href="/admin/entreprises/${b.id}">Voir la fiche</a>
      <a class="btn ghost" href="/admin/entreprises/${b.id}/affiche" target="_blank">Imprimer l'affiche QR</a></div>
    </div>` });
}

router.get('/entreprises/:id', (req, res) => {
  const b = loyalty.getBusiness(req.params.id);
  if (!b) return res.status(404).send('Introuvable');
  const s = loyalty.stats(b.id);
  res.send(layout({ title: b.name, nav: adminNav(), body: `
    ${flash(req.query.ok)}${flash(req.query.err, 'err')}
    <div class="row between"><h1>${esc(b.name)} ${b.active ? '' : '<span class="pill">Suspendu</span>'}</h1>
      <div class="row"><a class="btn ghost" href="/c/${esc(b.slug)}" target="_blank">Page client</a>
      <a class="btn ghost" href="/admin/entreprises/${b.id}/affiche" target="_blank">Affiche QR</a></div></div>
    <div class="kpis"><div class="kpi"><b>${s.customers}</b><span>clients</span></div><div class="kpi"><b>${s.newCustomers30}</b><span>nouveaux (30 j)</span></div>
      <div class="kpi"><b>${s.stamps30}</b><span>tampons (30 j)</span></div><div class="kpi"><b>${s.redeemed30}</b><span>récompenses (30 j)</span></div></div>
    <p class="small">Lien client : <code>${esc(config.baseUrl)}/c/${esc(b.slug)}</code> · Espace commerçant : <code>${esc(config.baseUrl)}/commercant</code> (${esc(b.merchant_email)})</p>
    ${businessForm(b, `/admin/entreprises/${b.id}`, 'Enregistrer')}
    <div class="card danger-zone stack">
      <h3>Gestion</h3>
      <div class="row">
        <form method="post" action="/admin/entreprises/${b.id}/mot-de-passe"><button class="btn ghost">Réinitialiser le mot de passe commerçant</button></form>
        <form method="post" action="/admin/entreprises/${b.id}/statut"><button class="btn ghost">${b.active ? 'Suspendre (impayé…)' : 'Réactiver'}</button></form>
        <form method="post" action="/admin/entreprises/${b.id}/supprimer" onsubmit="return prompt('Tape SUPPRIMER pour confirmer : toutes les cartes clients seront effacées.')==='SUPPRIMER'">
          <button class="btn danger">Supprimer</button></form>
      </div></div>` }));
});

router.post('/entreprises/:id', upload.single('logo'), async (req, res) => {
  const b = loyalty.getBusiness(req.params.id);
  if (!b) return res.status(404).send('Introuvable');
  const f = readForm(req);
  if (!f.name || !f.merchant_email || !f.reward_text) return res.redirect(`/admin/entreprises/${b.id}?err=Champs+obligatoires+manquants`);
  if (db.get('SELECT id FROM businesses WHERE merchant_email = ? AND id != ?', f.merchant_email, b.id)) {
    return res.redirect(`/admin/entreprises/${b.id}?err=Email+d%C3%A9j%C3%A0+utilis%C3%A9`);
  }
  let logo = b.logo_file;
  if (req.file) { try { logo = await images.saveLogo(req.file.buffer); } catch { /* ignorée */ } }
  db.run(`UPDATE businesses SET name=?, merchant_email=?, card_title=?, stamps_required=?, reward_text=?, bg_color=?, fg_color=?, stamp_color=?,
    logo_file=?, address=?, phone=?, website=?, terms=?, plan_note=?, updated_at=datetime('now') WHERE id=?`,
    f.name, f.merchant_email, f.card_title, f.stamps_required, f.reward_text, f.bg_color, f.fg_color, f.stamp_color,
    logo, f.address, f.phone, f.website, f.terms, f.plan_note, b.id);
  // Mettre à jour toutes les cartes déjà installées (nouveau design)
  db.run("UPDATE customers SET updated_at = datetime('now') WHERE business_id = ?", b.id);
  const nb = loyalty.getBusiness(b.id);
  google.syncClass(nb);
  for (const c of db.all('SELECT * FROM customers WHERE business_id = ?', b.id)) {
    apple.notifyPassUpdated(c.serial).catch(() => {});
    google.updateObject(nb, c);
  }
  res.redirect(`/admin/entreprises/${b.id}?ok=Modifications+enregistr%C3%A9es`);
});

router.post('/entreprises/:id/mot-de-passe', (req, res) => {
  const b = loyalty.getBusiness(req.params.id);
  if (!b) return res.status(404).send('Introuvable');
  const password = genPassword();
  db.run('UPDATE businesses SET merchant_password_hash = ? WHERE id = ?', bcrypt.hashSync(password, 10), b.id);
  res.send(credentialsPage(b, password, 'Nouveau mot de passe'));
});

router.post('/entreprises/:id/statut', (req, res) => {
  db.run('UPDATE businesses SET active = 1 - active WHERE id = ?', req.params.id);
  res.redirect(`/admin/entreprises/${req.params.id}?ok=Statut+mis+%C3%A0+jour`);
});

router.post('/entreprises/:id/supprimer', (req, res) => {
  db.run('DELETE FROM businesses WHERE id = ?', req.params.id);
  res.redirect('/admin?ok=Entreprise+supprim%C3%A9e');
});

router.get('/entreprises/:id/affiche', async (req, res) => {
  const b = loyalty.getBusiness(req.params.id);
  if (!b) return res.status(404).send('Introuvable');
  res.send(await require('./poster')(b));
});

module.exports = router;
