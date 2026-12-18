// Écran commerçant : scan du QR code + tamponnage
(function () {
  const $ = (s) => document.querySelector(s);
  let current = null, scanner = null, busy = false;

  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { location.href = '/commercant/login'; throw new Error('session'); }
    if (!r.ok) throw new Error(j.error || 'Erreur');
    return j;
  }

  function toast(msg, type) {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast ' + (type || '');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 3500);
  }

  function render(c) {
    current = c;
    $('#scan-zone').classList.add('hidden'); $('#client-zone').classList.remove('hidden');
    $('#c-name').textContent = c.first_name;
    $('#c-meta').textContent = `${c.phone} · ${c.total_stamps} tampons au total · ${c.rewards_redeemed} récompense(s) utilisée(s)`;
    $('#c-stamps').textContent = c.stamps; $('#c-req').textContent = c.stamps_required;
    const dots = $('#c-dots'); dots.innerHTML = '';
    dots.style.gridTemplateColumns = `repeat(${c.stamps_required <= 6 ? c.stamps_required : Math.ceil(c.stamps_required / 2)},auto)`;
    for (let i = 0; i < c.stamps_required; i++) { const s = document.createElement('span'); s.className = 'stamp' + (i < c.stamps ? ' on' : ''); dots.appendChild(s); }
    const rb = $('#c-reward');
    if (c.rewards_available > 0) { rb.textContent = `🎁 ${c.rewards_available} récompense(s) disponible(s) : ${c.reward_text}`; rb.classList.remove('hidden'); $('#redeem').classList.remove('hidden'); }
    else { rb.classList.add('hidden'); $('#redeem').classList.add('hidden'); }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function open(code) {
    try { render(await api('GET', '/commercant/api/client/' + encodeURIComponent(code))); }
    catch (e) { alert(e.message); }
  }

  function closeClient() {
    current = null; $('#client-zone').classList.add('hidden'); $('#scan-zone').classList.remove('hidden');
    $('#results').innerHTML = ''; $('#q').value = '';
    history.replaceState(null, '', '/commercant');
  }

  async function stopScan() { if (scanner) { try { await scanner.stop(); } catch (e) {} scanner = null; $('#start-scan').textContent = '📷 Ouvrir la caméra'; } }

  $('#start-scan').addEventListener('click', async () => {
    if (scanner) return stopScan();
    if (!window.Html5Qrcode) return alert('Scanner indisponible, utilisez la recherche.');
    scanner = new Html5Qrcode('reader');
    $('#start-scan').textContent = '⏹ Fermer la caméra';
    try {
      await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 240, height: 240 } }, async (text) => {
        if (busy) return; busy = true;
        if (navigator.vibrate) navigator.vibrate(80);
        await stopScan(); await open(text); busy = false;
      });
    } catch (e) { scanner = null; $('#start-scan').textContent = '📷 Ouvrir la caméra'; alert("Impossible d'accéder à la caméra : " + e); }
  });

  $('#search-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('#q').value.trim(); if (q.length < 2) return;
    const list = await api('GET', '/commercant/api/recherche?q=' + encodeURIComponent(q));
    const box = $('#results'); box.innerHTML = '';
    if (!list.length) { box.innerHTML = '<p class="muted">Aucun client trouvé.</p>'; return; }
    list.forEach((c) => {
      const b = document.createElement('button'); b.className = 'result';
      b.innerHTML = `<strong></strong><span></span>`;
      b.querySelector('strong').textContent = c.first_name;
      b.querySelector('span').textContent = `${c.phone} · ${c.stamps}/${c.stamps_required}${c.rewards_available ? ' · 🎁' : ''}`;
      b.onclick = () => render(c); box.appendChild(b);
    });
  });

  document.querySelectorAll('[data-qty]').forEach((btn) => btn.addEventListener('click', async () => {
    if (!current || busy) return; busy = true;
    try {
      const c = await api('POST', '/commercant/api/tampon', { serial: current.serial, qty: +btn.dataset.qty });
      render(c); $('#k-today').textContent = c.today;
      toast(c.unlocked ? `🎉 Carte complète ! ${c.first_name} gagne : ${c.reward_text}` : `✅ +${btn.dataset.qty} tampon — ${c.stamps}/${c.stamps_required}`, c.unlocked ? 'win' : 'ok');
    } catch (e) { toast(e.message, 'err'); }
    busy = false;
  }));

  $('#redeem').addEventListener('click', async () => {
    if (!current || !confirm(`Valider la récompense de ${current.first_name} ?`)) return;
    try { render(await api('POST', '/commercant/api/recompense', { serial: current.serial })); toast('🎁 Récompense utilisée', 'ok'); }
    catch (e) { toast(e.message, 'err'); }
  });

  $('#undo').addEventListener('click', async () => {
    if (!current || !confirm('Retirer un tampon ?')) return;
    try { const c = await api('POST', '/commercant/api/annuler', { serial: current.serial }); render(c); $('#k-today').textContent = c.today; toast('Tampon retiré'); }
    catch (e) { toast(e.message, 'err'); }
  });

  $('#close-client').addEventListener('click', closeClient);

  const pre = new URLSearchParams(location.search).get('client');
  if (pre) open(pre);
})();
