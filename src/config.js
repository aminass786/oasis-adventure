require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const resolve = (p) => (p ? path.resolve(root, p) : null);
const readIf = (p) => (p && fs.existsSync(p) ? fs.readFileSync(p) : null);

const env = process.env;

const config = {
  root,
  port: Number(env.PORT || 3000),
  baseUrl: (env.BASE_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
  appName: env.APP_NAME || 'FidPass',
  adminPassword: env.ADMIN_PASSWORD || 'admin',
  sessionSecret: env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  dataDir: resolve(env.DATA_DIR || 'data'),

  apple: {
    passTypeId: env.APPLE_PASS_TYPE_ID || '',
    teamId: env.APPLE_TEAM_ID || '',
    signerCert: readIf(resolve(env.APPLE_SIGNER_CERT || 'certs/signerCert.pem')),
    signerKey: readIf(resolve(env.APPLE_SIGNER_KEY || 'certs/signerKey.pem')),
    signerKeyPassphrase: env.APPLE_SIGNER_KEY_PASSPHRASE || undefined,
    wwdr: readIf(resolve(env.APPLE_WWDR_CERT || 'certs/wwdr.pem')),
  },

  google: {
    issuerId: env.GOOGLE_ISSUER_ID || '',
    serviceAccount: (() => {
      const buf = readIf(resolve(env.GOOGLE_SERVICE_ACCOUNT_FILE || 'certs/google-service-account.json'));
      try { return buf ? JSON.parse(buf.toString()) : null; } catch { return null; }
    })(),
  },
};

config.apple.enabled = Boolean(
  config.apple.passTypeId && config.apple.teamId && config.apple.signerCert && config.apple.signerKey && config.apple.wwdr
);
config.google.enabled = Boolean(config.google.issuerId && config.google.serviceAccount);

if (!env.SESSION_SECRET) {
  console.warn('[config] SESSION_SECRET non défini : les sessions seront perdues à chaque redémarrage.');
}
if (config.adminPassword === 'admin') {
  console.warn('[config] ADMIN_PASSWORD non défini : mot de passe admin par défaut "admin". À changer avant la mise en ligne !');
}

module.exports = config;
