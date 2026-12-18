const config = require('./config');

const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Tag de template qui échappe automatiquement les valeurs (sauf celles marquées raw)
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Raw(s);
function html(strings, ...values) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < values.length) {
      const v = values[i];
      if (v instanceof Raw) out += v.s;
      else if (Array.isArray(v)) out += v.map((x) => (x instanceof Raw ? x.s : esc(x))).join('');
      else if (v === null || v === undefined || v === false) out += '';
      else out += esc(v);
    }
  });
  return raw(out);
}

function layout({ title, body, nav = '', theme = null, head = '' }) {
  const themeCss = theme
    ? `<style>:root{--brand:${theme.bg};--brand-fg:${theme.fg};--stamp:${theme.stamp};}</style>`
    : '';
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)} · ${esc(config.appName)}</title>
<link rel="stylesheet" href="/static/style.css">
${themeCss}
${head}
</head>
<body>
${nav}
<main class="container">
${body}
</main>
</body>
</html>`;
}

function adminNav() {
  return `<header class="topbar"><a class="logo" href="/admin">${esc(config.appName)} <span class="tag">Admin</span></a>
  <nav><a href="/admin">Entreprises</a><a href="/admin/entreprises/nouvelle">+ Nouvelle</a>
  <form method="post" action="/admin/logout" class="inline"><button class="link">Déconnexion</button></form></nav></header>`;
}

function merchantNav(business) {
  return `<header class="topbar"><a class="logo" href="/commercant">${esc(business.name)}</a>
  <nav><a href="/commercant">Tamponner</a><a href="/commercant/clients">Clients</a><a href="/commercant/affiche">Affiche QR</a>
  <form method="post" action="/commercant/logout" class="inline"><button class="link">Déconnexion</button></form></nav></header>`;
}

function flash(msg, type = 'ok') {
  return msg ? `<div class="flash ${type}">${esc(msg)}</div>` : '';
}

// Rendu HTML d'une carte de fidélité (aperçu web)
function cardPreview(b, c = { stamps: 0, rewards_available: 0, first_name: 'Prénom' }, logoUrl = null) {
  const dots = Array.from({ length: b.stamps_required }, (_, i) =>
    `<span class="stamp ${i < c.stamps ? 'on' : ''}" style="${i < c.stamps ? `background:${esc(b.stamp_color)};border-color:${esc(b.stamp_color)}` : `border-color:${esc(b.fg_color)}55`}"></span>`
  ).join('');
  return `<div class="wcard" style="background:${esc(b.bg_color)};color:${esc(b.fg_color)}">
    <div class="wcard-head">
      ${logoUrl ? `<img src="${esc(logoUrl)}" alt="" class="wcard-logo">` : `<div class="wcard-logo ph">${esc(b.name.slice(0, 1))}</div>`}
      <div class="wcard-name">${esc(b.name)}</div>
      <div class="wcard-count"><small>TAMPONS</small>${c.stamps}/${b.stamps_required}</div>
    </div>
    <div class="stamps" style="grid-template-columns:repeat(${b.stamps_required <= 6 ? b.stamps_required : Math.ceil(b.stamps_required / 2)},auto)">${dots}</div>
    <div class="wcard-foot">
      <div><small>CLIENT</small>${esc(c.first_name)}</div>
      <div><small>RÉCOMPENSE</small>${c.rewards_available > 0 ? `🎁 ${c.rewards_available} dispo` : esc(b.reward_text)}</div>
    </div>
  </div>`;
}

module.exports = { esc, html, raw, layout, adminNav, merchantNav, flash, cardPreview };
