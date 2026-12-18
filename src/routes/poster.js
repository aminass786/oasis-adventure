// Affiche imprimable avec QR code d'inscription (à poser au comptoir)
const QRCode = require('qrcode');
const config = require('../config');
const { esc } = require('../views');

module.exports = async function poster(b) {
  const url = `${config.baseUrl}/c/${b.slug}`;
  const qr = await QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#000000', light: '#ffffff' } });
  const logo = b.logo_file ? `<img class="plogo" src="/img/${esc(b.slug)}/icon.png" alt="">` : '';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Affiche ${esc(b.name)}</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    @page { size: A5; margin: 0 }
    body { margin: 0; font-family: -apple-system, system-ui, Helvetica, Arial, sans-serif; background: #eee; }
    .sheet { width: 148mm; height: 210mm; margin: 10px auto; background: ${esc(b.bg_color)}; color: ${esc(b.fg_color)};
      display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 12mm; box-sizing: border-box; }
    .plogo { width: 26mm; height: 26mm; object-fit: contain; border-radius: 4mm; background: #fff; margin-bottom: 4mm }
    h1 { font-size: 26pt; margin: 0 0 2mm } h2 { font-size: 15pt; font-weight: 500; margin: 0 0 8mm; opacity: .9 }
    .qr { background: #fff; padding: 5mm; border-radius: 6mm; width: 70mm } .qr svg { display: block; width: 100%; height: auto }
    .reward { margin-top: 8mm; font-size: 16pt; font-weight: 700; background: ${esc(b.stamp_color)}; color: #fff; padding: 3mm 7mm; border-radius: 20mm }
    .wallets { margin-top: 6mm; font-size: 11pt; opacity: .85 }
    .print { text-align: center; margin: 10px } @media print { .print { display: none } body { background: none } .sheet { margin: 0 } }
  </style></head><body>
  <div class="print"><button onclick="print()" style="font-size:16px;padding:10px 20px">🖨️ Imprimer</button></div>
  <div class="sheet">${logo}<h1>${esc(b.name)}</h1><h2>Votre carte de fidélité,<br>directement dans votre téléphone 📱</h2>
    <div class="qr">${qr}</div>
    <div class="reward">${b.stamps_required} tampons = ${esc(b.reward_text)}</div>
    <div class="wallets">Scannez · Apple Wallet · Google Wallet<br>Sans appli, en 10 secondes</div>
  </div></body></html>`;
};
