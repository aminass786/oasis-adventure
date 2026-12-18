# FidPass — cartes de fidélité Apple Wallet & Google Wallet

Logiciel pour vendre des cartes de fidélité digitales aux commerçants.

- **Espace admin** (`/admin`) : tu crées les entreprises, tu personnalises leur carte (logo, couleurs, nombre de tampons, récompense), tu génères les accès commerçant, tu suspends un compte impayé.
- **Espace commerçant** (`/commercant`) : le commerçant scanne la carte du client avec la caméra de son téléphone (ou cherche par téléphone/prénom), ajoute des tampons et valide les récompenses. Il a aussi sa liste de clients, un export CSV et son affiche QR à imprimer.
- **Côté client** (`/c/<commerce>`) : le client scanne l'affiche au comptoir, donne son prénom + téléphone et ajoute la carte dans **Apple Wallet** ou **Google Wallet**. Chaque tampon met à jour la carte dans son téléphone automatiquement, avec une notification quand la carte est complète.

Tant que les certificats Apple/Google ne sont pas branchés, le client a quand même une **carte web** (avec QR code) qui fonctionne avec l'espace commerçant.

## Lancer en local

Il faut Node.js 22.5 ou plus récent.

```bash
npm install
cp .env.example .env     # puis remplis ADMIN_PASSWORD et SESSION_SECRET
npm start
```

- Admin : http://localhost:3000/admin
- Commerçant : http://localhost:3000/commercant

## Mise en ligne (Railway, ~5 $/mois)

Le projet est prêt pour **Railway** (Dockerfile + `railway.json` fournis).

1. Crée un compte sur https://railway.com (connexion avec GitHub) et prends le plan **Hobby**.
2. **New Project → Deploy from GitHub repo** → choisis `oasis-adventure`.
3. Dans le service → onglet **Variables**, ajoute :
   - `ADMIN_PASSWORD` : ton mot de passe admin (8 caractères minimum, sinon le site refuse de démarrer)
   - `SESSION_SECRET` : une longue suite de caractères au hasard (au moins 32)
4. Clic droit sur le service → **Attach volume**, avec le point de montage `/data`. ⚠️ Sans volume, tous les commerces et toutes les cartes sont **effacés à chaque redéploiement**.
5. Onglet **Settings → Networking → Generate Domain** : ça te donne une adresse `https://xxx.up.railway.app`.
6. Ouvre `https://xxx.up.railway.app/admin` et connecte-toi.

`BASE_URL` est détectée automatiquement sur Railway. Si tu branches ton propre nom de domaine (Settings → Networking → Custom Domain), ajoute `BASE_URL=https://ton-domaine.fr` dans les variables.

**Certificats chez l'hébergeur** : ne mets jamais les certificats dans le repo GitHub. Ajoute-les comme variables, encodées en base64 :

```bash
base64 -i certs/signerCert.pem   # → variable APPLE_SIGNER_CERT_BASE64
base64 -i certs/signerKey.pem    # → variable APPLE_SIGNER_KEY_BASE64
base64 -i certs/wwdr.pem         # → variable APPLE_WWDR_CERT_BASE64
base64 -i certs/google-service-account.json   # → GOOGLE_SERVICE_ACCOUNT_FILE_BASE64
```

Ça marche aussi sur Render (avec un disque payant monté sur `/data`), Fly.io ou un VPS avec Docker.

## Brancher Apple Wallet

1. Crée un compte **Apple Developer** (99 $/an) : https://developer.apple.com
2. *Certificates, Identifiers & Profiles* → *Identifiers* → **Pass Type IDs** → crée `pass.fr.tondomaine.fidelite`.
3. Sur ce Pass Type ID, crée un **certificat** (il faut un CSR généré depuis le Trousseau d'accès sur Mac, ou avec openssl), télécharge le `.cer`, importe-le dans le Trousseau et exporte-le en `.p12`.
4. Convertis en PEM :
   ```bash
   openssl pkcs12 -in Certificats.p12 -clcerts -nokeys -out certs/signerCert.pem -legacy
   openssl pkcs12 -in Certificats.p12 -nocerts -out certs/signerKey.pem -legacy   # garde la passphrase
   ```
5. Télécharge le certificat **Apple WWDR G4** (https://www.apple.com/certificateauthority/) et convertis-le :
   `openssl x509 -inform der -in AppleWWDRCAG4.cer -out certs/wwdr.pem`
6. Renseigne dans `.env` : `APPLE_PASS_TYPE_ID`, `APPLE_TEAM_ID` (visible en haut à droite du portail Apple), `APPLE_SIGNER_KEY_PASSPHRASE`.

Le même certificat sert à envoyer les notifications de mise à jour aux iPhones (APNs). Les mises à jour automatiques ne marchent qu'avec une `BASE_URL` en HTTPS.

## Brancher Google Wallet

1. Crée un compte émetteur dans la **Google Pay & Wallet Console** : https://pay.google.com/business/console → section *Google Wallet API*. Note l'**Issuer ID**.
2. Dans **Google Cloud Console**, active l'API *Google Wallet API*, crée un **compte de service**, puis une **clé JSON** → `certs/google-service-account.json`.
3. Dans la Wallet Console → *Utilisateurs*, ajoute l'email du compte de service avec le rôle *Développeur*.
4. Renseigne `GOOGLE_ISSUER_ID` dans `.env`.
5. Au début, seuls les comptes de test peuvent ajouter les cartes. Demande l'**accès production** dans la console (Google vérifie ton site) pour l'ouvrir à tout le monde.

## Comment ça marche

| Étape | Ce qui se passe |
|---|---|
| Le client scanne l'affiche | Page `/c/<commerce>` → prénom + téléphone → carte créée |
| Le client ajoute la carte | `.pkpass` signé (Apple) ou lien « Ajouter à Google Wallet » |
| Le commerçant tamponne | Scan du QR de la carte → +1 → l'iPhone reçoit un push et télécharge la carte à jour ; Google Wallet est mis à jour via l'API |
| Carte complète | Les tampons repartent à 0, une récompense est créditée, le client reçoit une notification |
| Récompense utilisée | Le commerçant appuie sur « Utiliser la récompense » |

Un même numéro de téléphone retrouve toujours la même carte (pas de doublon).

## Structure

```
src/server.js                 serveur Express
src/db.js                     base SQLite (node:sqlite)
src/loyalty.js                logique tampons / récompenses
src/apple.js                  génération .pkpass + push APNs
src/google.js                 Google Wallet (lien d'ajout + mises à jour)
src/images.js                 logos et bandeau de tampons (sharp)
src/routes/admin.js           espace admin
src/routes/merchant.js        espace commerçant + API de tamponnage
src/routes/public.js          pages client, téléchargement des cartes
src/routes/appleWebService.js web service PassKit (mises à jour iPhone)
src/routes/poster.js          affiche QR imprimable
public/                       CSS + script du scanner
```
