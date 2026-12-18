// Logique métier : clients, tampons, récompenses
const crypto = require('crypto');
const db = require('./db');
const apple = require('./apple');
const google = require('./google');

const normalizePhone = (p) => {
  let d = String(p || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+33')) d = '0' + d.slice(3);
  if (d.startsWith('0033')) d = '0' + d.slice(4);
  return d;
};

const getBusiness = (id) => db.get('SELECT * FROM businesses WHERE id = ?', id);
const getBusinessBySlug = (slug) => db.get('SELECT * FROM businesses WHERE slug = ?', slug);
const getCustomer = (serial) => db.get('SELECT * FROM customers WHERE serial = ?', serial);

function findOrCreateCustomer(business, firstName, phone) {
  const p = normalizePhone(phone);
  const existing = db.get('SELECT * FROM customers WHERE business_id = ? AND phone = ?', business.id, p);
  if (existing) return { customer: existing, created: false };
  const serial = crypto.randomUUID();
  const token = crypto.randomBytes(24).toString('hex');
  return db.tx(() => {
    const r = db.run('INSERT INTO customers (business_id, serial, auth_token, first_name, phone) VALUES (?, ?, ?, ?, ?)',
      business.id, serial, token, firstName.trim().slice(0, 40), p);
    db.run("INSERT INTO events (business_id, customer_id, type) VALUES (?, ?, 'signup')", business.id, r.lastInsertRowid);
    return { customer: getCustomer(serial), created: true };
  });
}

// Prévenir les téléphones (Apple Wallet + Google Wallet) en arrière-plan
function propagate(business, customer) {
  Promise.allSettled([apple.notifyPassUpdated(customer.serial), google.updateObject(business, customer)])
    .catch(() => {});
}

function addStamps(business, serial, qty = 1) {
  qty = Math.max(1, Math.min(20, Number(qty) || 1));
  const result = db.tx(() => {
    const c = db.get('SELECT * FROM customers WHERE serial = ? AND business_id = ?', serial, business.id);
    if (!c) return null;
    let stamps = c.stamps + qty;
    let unlocked = 0;
    while (stamps >= business.stamps_required) { stamps -= business.stamps_required; unlocked++; }
    db.run(`UPDATE customers SET stamps = ?, rewards_available = rewards_available + ?, total_stamps = total_stamps + ?,
      updated_at = datetime('now') WHERE id = ?`, stamps, unlocked, qty, c.id);
    db.run("INSERT INTO events (business_id, customer_id, type, qty) VALUES (?, ?, 'stamp', ?)", business.id, c.id, qty);
    if (unlocked) db.run("INSERT INTO events (business_id, customer_id, type, qty) VALUES (?, ?, 'reward_unlocked', ?)", business.id, c.id, unlocked);
    return { customer: getCustomer(serial), unlocked };
  });
  if (result) propagate(business, result.customer);
  return result;
}

function removeStamp(business, serial) {
  const result = db.tx(() => {
    const c = db.get('SELECT * FROM customers WHERE serial = ? AND business_id = ?', serial, business.id);
    if (!c || c.stamps <= 0) return null;
    db.run(`UPDATE customers SET stamps = stamps - 1, total_stamps = MAX(total_stamps - 1, 0), updated_at = datetime('now') WHERE id = ?`, c.id);
    db.run("INSERT INTO events (business_id, customer_id, type, qty) VALUES (?, ?, 'undo', 1)", business.id, c.id);
    return { customer: getCustomer(serial) };
  });
  if (result) propagate(business, result.customer);
  return result;
}

function redeem(business, serial) {
  const result = db.tx(() => {
    const c = db.get('SELECT * FROM customers WHERE serial = ? AND business_id = ?', serial, business.id);
    if (!c || c.rewards_available <= 0) return null;
    db.run(`UPDATE customers SET rewards_available = rewards_available - 1, rewards_redeemed = rewards_redeemed + 1,
      updated_at = datetime('now') WHERE id = ?`, c.id);
    db.run("INSERT INTO events (business_id, customer_id, type) VALUES (?, ?, 'redeem')", business.id, c.id);
    return { customer: getCustomer(serial) };
  });
  if (result) propagate(business, result.customer);
  return result;
}

function stats(businessId) {
  const one = (sql) => db.get(sql, businessId)?.n || 0;
  return {
    customers: one('SELECT COUNT(*) n FROM customers WHERE business_id = ?'),
    stampsToday: one("SELECT COALESCE(SUM(qty),0) n FROM events WHERE business_id = ? AND type='stamp' AND date(created_at)=date('now')"),
    stamps30: one("SELECT COALESCE(SUM(qty),0) n FROM events WHERE business_id = ? AND type='stamp' AND created_at >= datetime('now','-30 days')"),
    redeemed30: one("SELECT COUNT(*) n FROM events WHERE business_id = ? AND type='redeem' AND created_at >= datetime('now','-30 days')"),
    newCustomers30: one("SELECT COUNT(*) n FROM events WHERE business_id = ? AND type='signup' AND created_at >= datetime('now','-30 days')"),
  };
}

module.exports = { normalizePhone, getBusiness, getBusinessBySlug, getCustomer, findOrCreateCustomer, addStamps, removeStamp, redeem, stats };
