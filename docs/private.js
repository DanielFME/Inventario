// Sección privada: se abre manteniendo presionado el título "Inventario".
// Ojo: la clave solo evita que alguien la vea de pasada en este celular. Los datos están en el celular, sin cifrar.
(() => {
  const P = localStore.priv;
  let unlocked = false, mode = 'login', lockTimer = null;
  const AUTO_LOCK_MS = 3 * 60 * 1000;
  const dmy = (s) => new Date(s + 'T12:00:00').toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });

  // Mantener presionado 1 segundo el título
  let holdTimer = null;
  const brand = $('#brand');
  const startHold = () => { clearTimeout(holdTimer); holdTimer = setTimeout(openGate, 900); };
  const stopHold = () => clearTimeout(holdTimer);
  brand.addEventListener('pointerdown', startHold);
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => brand.addEventListener(ev, stopHold));
  brand.addEventListener('contextmenu', (e) => e.preventDefault());

  async function openGate() {
    if (unlocked) { show(); return; }
    const { configured } = await P.status();
    setMode(configured ? 'login' : 'setup');
    $('#pvDialog').showModal();
  }
  function setMode(m) {
    mode = m;
    const f = $('#pvForm'); f.reset();
    $('#pvError').textContent = '';
    $('#pvTitle').textContent = m === 'setup' ? 'Crea tu acceso' : m === 'change' ? 'Cambiar clave' : 'Privado';
    $('#pvHint').textContent = m === 'setup' ? 'Elige un usuario y una contraseña. Solo quedan en este celular.' : m === 'change' ? 'Escribe la contraseña actual y la nueva.' : '';
    $('#pvPassLabel').textContent = m === 'login' ? 'Contraseña' : 'Contraseña nueva';
    $('#pvPass2Wrap').classList.toggle('hidden', m === 'login');
    $('#pvOldWrap').classList.toggle('hidden', m !== 'change');
    f.pass.autocomplete = m === 'login' ? 'current-password' : 'new-password';
    $('#pvOk').textContent = m === 'login' ? 'Entrar' : 'Guardar';
  }
  $('#pvCancel').addEventListener('click', () => $('#pvDialog').close());
  $('#pvForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    $('#pvError').textContent = '';
    try {
      if (mode !== 'login' && f.pass.value !== f.pass2.value) throw new Error('Las contraseñas no coinciden');
      if (mode === 'setup') await P.setup(f.user.value, f.pass.value);
      else if (mode === 'change') { await P.changePassword(f.old.value, f.user.value, f.pass.value); $('#pvDialog').close(); return; }
      else if (!(await P.login(f.user.value, f.pass.value))) throw new Error('Usuario o contraseña incorrectos');
      $('#pvDialog').close();
      unlocked = true;
      show();
    } catch (err) { $('#pvError').textContent = err.message; }
  });

  function show() {
    $$('header nav button').forEach((b) => b.classList.remove('active'));
    $$('main > section').forEach((s) => s.classList.toggle('hidden', s.id !== 'tab-privado'));
    const t = today();
    for (const f of ['#debtForm', '#ownForm']) if (!$(f).date.value) $(f).date.value = t;
    if (!$('#ownMonth').value) $('#ownMonth').value = t.slice(0, 7);
    touch();
    load();
  }
  function lock() {
    unlocked = false;
    clearTimeout(lockTimer);
    $('#debtList').innerHTML = $('#paidList').innerHTML = $('#ownList').innerHTML = '';
    if (!$('#tab-privado').classList.contains('hidden')) openTab('inicio');
  }
  function touch() { clearTimeout(lockTimer); if (unlocked) lockTimer = setTimeout(lock, AUTO_LOCK_MS); }
  $('#tab-privado').addEventListener('click', touch);
  $('#tab-privado').addEventListener('input', touch);
  document.addEventListener('visibilitychange', () => { if (document.hidden) lock(); });
  $$('header nav button').forEach((b) => b.addEventListener('click', () => $('#tab-privado').classList.add('hidden')));
  $('#pvLock').addEventListener('click', lock);
  $('#pvSettings').addEventListener('click', () => { setMode('change'); $('#pvDialog').showModal(); });

  $$('#pvTabs button').forEach((b) => b.addEventListener('click', () => {
    $$('#pvTabs button').forEach((x) => x.classList.toggle('active', x === b));
    $('#pvDebts').classList.toggle('hidden', b.dataset.pv !== 'debts');
    $('#pvOwn').classList.toggle('hidden', b.dataset.pv !== 'own');
  }));

  async function load() {
    if (!unlocked) return;
    const d = await P.data($('#ownMonth').value || today().slice(0, 7));
    $('#pvPeople').innerHTML = d.people.map((p) => `<option value="${esc(p)}">`).join('');
    // Me deben, agrupado por persona
    const pending = d.debts.filter((x) => !x.paid_at), paid = d.debts.filter((x) => x.paid_at);
    const byPerson = new Map();
    for (const x of pending) { if (!byPerson.has(x.person)) byPerson.set(x.person, []); byPerson.get(x.person).push(x); }
    const total = pending.reduce((s, x) => s + x.quantity * x.price, 0);
    $('#debtTotal').textContent = pending.length ? `${byPerson.size} ${byPerson.size === 1 ? 'persona' : 'personas'} · ${fmtMoney(total)}` : '';
    const item = (x, withPay) => `<div class="debt-item"><div class="grow"><span>${fmtNum(x.quantity)} ${esc(x.name)}</span>
        <small>${esc(dmy(x.date))}${x.note ? ' · ' + esc(x.note) : ''}${x.paid_at ? ' · pagó el ' + esc(new Date(x.paid_at).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })) : ''}</small></div>
        <span class="amt">${fmtMoney(x.quantity * x.price)}</span>
        ${withPay ? `<button type="button" class="small secondary" data-pay="${x.id}">Pagó</button>` : `<button type="button" class="small link" data-unpay="${x.id}">Deshacer</button>`}
        <button type="button" class="small link" data-deldebt="${x.id}" aria-label="Borrar">✕</button></div>`;
    $('#debtList').innerHTML = byPerson.size ? [...byPerson.entries()]
      .sort((a, b) => b[1].reduce((s, x) => s + x.quantity * x.price, 0) - a[1].reduce((s, x) => s + x.quantity * x.price, 0))
      .map(([person, xs]) => `<div class="debt-person"><div class="dp-head"><strong>${esc(person)}</strong>
          <span class="dp-total">${fmtMoney(xs.reduce((s, x) => s + x.quantity * x.price, 0))}</span>
          <button type="button" class="small" data-payall="${xs.map((x) => x.id).join(',')}">Pagó todo</button></div>
          ${xs.map((x) => item(x, true)).join('')}</div>`).join('')
      : '<p class="empty">Nadie te debe nada. 🎉</p>';
    $('#paidList').innerHTML = paid.length ? paid.slice(0, 50).map((x) => item({ ...x, name: x.person + ' · ' + x.name }, false)).join('') : '<p class="empty">Todavía no hay pagos.</p>';
    // Consumo propio del mes
    const owe = d.own.filter((x) => !x.paid_at), done = d.own.filter((x) => x.paid_at);
    const sum = (xs) => xs.reduce((s, x) => s + x.ref, 0);
    $('#ownTotal').innerHTML = d.own.length ? `<span class="grow">Por pagar <b>${fmtMoney(sum(owe))}</b> · Pagado <b>${fmtMoney(sum(done))}</b></span>
      ${owe.length ? `<button type="button" class="small" data-payownall="${owe.map((x) => x.id).join(',')}">Pagué todo</button>` : ''}` : '';
    $('#ownList').innerHTML = d.own.length ? `<ul class="list">${[...owe, ...done].map((x) => `<li class="${x.paid_at ? 'paid' : ''}"><div class="grow"><span>${fmtNum(x.quantity)} ${esc(x.name)}</span>
      <small>${esc(dmy(x.date))}${x.paid_at ? ' · pagado el ' + esc(new Date(x.paid_at).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })) : ''}</small></div>
      <small>${fmtMoney(x.ref)}</small>
      ${x.paid_at ? `<button type="button" class="small link" data-unpayown="${x.id}">Deshacer</button>` : `<button type="button" class="small secondary" data-payown="${x.id}">Pagué</button>`}
      <button type="button" class="small link" data-delown="${x.id}" aria-label="Borrar">✕</button></li>`).join('')}</ul>` : '<p class="empty">No has anotado consumo este mes.</p>';
  }
  $('#ownMonth').addEventListener('change', load);
  window.reloadPrivate = load;

  $('#tab-privado').addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t || !unlocked) return;
    const ds = t.dataset;
    if (ds.pay) await P.payDebts([Number(ds.pay)], true);
    else if (ds.unpay) await P.payDebts([Number(ds.unpay)], false);
    else if (ds.payall) await P.payDebts(ds.payall.split(',').map(Number), true);
    else if (ds.deldebt) { if (!confirm('¿Borrar esta deuda? El producto vuelve al inventario.')) return; await P.delDebt(Number(ds.deldebt)); }
    else if (ds.payown) await P.payOwn([Number(ds.payown)], true);
    else if (ds.unpayown) await P.payOwn([Number(ds.unpayown)], false);
    else if (ds.payownall) await P.payOwn(ds.payownall.split(',').map(Number), true);
    else if (ds.delown) { if (!confirm('¿Borrar este registro? El producto vuelve al inventario.')) return; await P.delOwn(Number(ds.delown)); }
    else return;
    await loadProducts();
    load();
  });

  // Al elegir el producto se propone su precio de venta
  $('#debtForm').product.addEventListener('change', (e) => {
    const p = findProduct(e.target.value.trim());
    if (p && p.sale_price) $('#debtForm').price.placeholder = fmtMoney(p.sale_price);
  });
  $('#debtForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target; $('#debtError').textContent = '';
    try {
      const p = findProduct(f.product.value.trim());
      if (!p) throw new Error('Elige un producto de la lista');
      await P.addDebt({ person: f.person.value, product_id: p.id, quantity: f.quantity.value, price: f.price.value, date: f.date.value, note: f.note.value });
      const person = f.person.value, date = f.date.value;
      f.reset(); f.person.value = person; f.date.value = date; f.quantity.value = 1;
      await loadProducts(); load();
    } catch (err) { $('#debtError').textContent = err.message; }
  });
  $('#ownForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target; $('#ownError').textContent = '';
    try {
      const p = findProduct(f.product.value.trim());
      if (!p) throw new Error('Elige un producto de la lista');
      await P.addOwn({ product_id: p.id, quantity: f.quantity.value, date: f.date.value });
      const date = f.date.value; f.reset(); f.date.value = date; f.quantity.value = 1;
      await loadProducts(); load();
    } catch (err) { $('#ownError').textContent = err.message; }
  });
})();
