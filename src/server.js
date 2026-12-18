const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const config = require('./config');
const auth = require('./auth');
require('./db');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.get('/healthz', (req, res) => res.send('ok'));
app.use('/static', express.static(path.join(config.root, 'public'), { maxAge: '1h' }));
app.get('/vendor/html5-qrcode.min.js', (req, res) =>
  res.sendFile(path.join(config.root, 'node_modules/html5-qrcode/html5-qrcode.min.js')));

app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));
app.use(cookieParser());
app.use(auth.session);

// Protection CSRF simple : les requêtes POST doivent venir de notre propre site
app.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.path.startsWith('/apple/')) return next();
  const origin = req.get('origin');
  if (origin && origin !== config.baseUrl && origin !== `${req.protocol}://${req.get('host')}`) {
    return res.status(403).send('Origine refusée');
  }
  next();
});

app.use('/apple', require('./routes/appleWebService'));
app.use('/admin', require('./routes/admin'));
app.use('/commercant', require('./routes/merchant'));
app.use('/', require('./routes/public'));

app.use((req, res) => res.status(404).send('Page introuvable'));
app.use((err, req, res, _next) => {
  console.error(err);
  if (req.path.includes('/api/')) return res.status(500).json({ error: 'Erreur serveur' });
  res.status(500).send('Erreur serveur');
});

app.listen(config.port, () => {
  console.log(`${config.appName} démarré sur ${config.baseUrl}`);
  console.log(`  Admin       : ${config.baseUrl}/admin`);
  console.log(`  Commerçants : ${config.baseUrl}/commercant`);
  console.log(`  Apple Wallet : ${config.apple.enabled ? 'activé' : 'non configuré'} · Google Wallet : ${config.google.enabled ? 'activé' : 'non configuré'}`);
});
