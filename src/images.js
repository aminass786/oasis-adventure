const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const config = require('./config');
const { esc } = require('./views');

const logoPath = (b) => (b.logo_file ? path.join(config.dataDir, 'logos', b.logo_file) : null);

function letterSvg(b, size) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
    <rect width="100%" height="100%" rx="${size * 0.22}" fill="${esc(b.bg_color)}"/>
    <text x="50%" y="50%" dy=".35em" text-anchor="middle" font-family="Helvetica, Arial, sans-serif"
      font-weight="700" font-size="${size * 0.55}" fill="${esc(b.fg_color)}">${esc(b.name.slice(0, 1).toUpperCase())}</text></svg>`);
}

// Icône carrée (logo de l'entreprise ou initiale)
async function squareIcon(b, size) {
  const lp = logoPath(b);
  if (lp && fs.existsSync(lp)) {
    return sharp(lp).resize(size, size, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer();
  }
  return sharp(letterSvg(b, size)).png().toBuffer();
}

// Logo rectangulaire pour l'en-tête du pass Apple (max 160x50 @1x)
async function headerLogo(b, scale = 1) {
  const w = 160 * scale, h = 50 * scale;
  const lp = logoPath(b);
  if (lp && fs.existsSync(lp)) {
    return sharp(lp).resize(w, h, { fit: 'inside' }).png().toBuffer();
  }
  return sharp(letterSvg(b, h)).png().toBuffer();
}

// Bandeau avec les tampons (image "strip" Apple / "hero" Google)
function stripSvg(b, stamps, width, height) {
  const n = b.stamps_required;
  const rows = n <= 6 ? 1 : 2;
  const perRow = Math.ceil(n / rows);
  const padX = width * 0.06;
  const cellW = (width - padX * 2) / perRow;
  const cellH = height / rows;
  const r = Math.min(cellW, cellH) * 0.36;
  const strokeW = Math.max(2, r * 0.12);
  let shapes = '';
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    const inRow = row === rows - 1 ? n - perRow * (rows - 1) : perRow;
    const offset = ((perRow - inRow) * cellW) / 2;
    const cx = padX + offset + cellW * col + cellW / 2;
    const cy = cellH * row + cellH / 2;
    if (i < stamps) {
      shapes += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${esc(b.stamp_color)}"/>
        <path d="M ${cx - r * 0.42} ${cy + r * 0.02} L ${cx - r * 0.1} ${cy + r * 0.34} L ${cx + r * 0.45} ${cy - r * 0.3}"
          stroke="#ffffff" stroke-width="${r * 0.18}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    } else {
      shapes += `<circle cx="${cx}" cy="${cy}" r="${r - strokeW / 2}" fill="none" stroke="${esc(b.fg_color)}"
        stroke-opacity="0.45" stroke-width="${strokeW}" stroke-dasharray="${r * 0.35} ${r * 0.2}"/>`;
    }
  }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="${esc(b.bg_color)}"/>${shapes}</svg>`);
}

async function stripPng(b, stamps, width, height) {
  return sharp(stripSvg(b, stamps, width, height)).png().toBuffer();
}

async function saveLogo(buffer) {
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`;
  await sharp(buffer).resize(600, 600, { fit: 'inside', withoutEnlargement: true }).png().toFile(path.join(config.dataDir, 'logos', name));
  return name;
}

module.exports = { squareIcon, headerLogo, stripPng, saveLogo, logoPath };
