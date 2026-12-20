// Sincronización entre equipos (celular y PC) con un repositorio privado de GitHub
(() => {
  const S = localStore.sync;
  const ago = (iso) => {
    const s = Math.round((Date.now() - new Date(iso)) / 1000);
    if (s < 60) return 'hace un momento';
    if (s < 3600) return `hace ${Math.round(s / 60)} min`;
    return new Date(iso).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  };

  function render() {
    const cfg = S.config(), st = S.status();
    $('#syncOff').classList.toggle('hidden', !!cfg);
    $('#syncOn').classList.toggle('hidden', !cfg);
    const chip = $('#syncChip');
    chip.classList.toggle('hidden', !cfg);
    if (!cfg) return;
    $('#syncRepo').textContent = cfg.repo;
    const label = { syncing: 'Sincronizando…', pending: 'Sin subir', ok: 'Sincronizado', offline: 'Sin internet', error: 'Error al sincronizar', off: '' }[st.state] || 'Conectado';
    chip.textContent = label;
    chip.className = 'sync-chip ' + (st.state || '');
    $('#syncInfo').textContent = st.state === 'ok' && st.at ? `Última sincronización: ${ago(st.at)}.`
      : st.state === 'offline' ? 'Sin internet. Todo queda guardado aquí y se sincroniza solo cuando vuelva la conexión.'
      : st.state === 'error' ? st.error || 'No se pudo sincronizar.'
      : st.state === 'syncing' ? 'Sincronizando…' : '';
  }
  window.addEventListener('inventario-sync', render);
  setInterval(render, 30000);

  // Si llegan cambios de otro equipo, refresca lo que se está viendo (sin tocar formularios abiertos)
  let pendingRefresh = false;
  async function refresh() {
    const busy = [...document.querySelectorAll('dialog')].some((d) => d.open) || !$('#trForm').classList.contains('hidden');
    if (busy) { pendingRefresh = true; return; }
    pendingRefresh = false;
    await loadProducts();
    if (!$('#tab-privado').classList.contains('hidden')) { if (window.reloadPrivate) window.reloadPrivate(); return; }
    const active = document.querySelector('header nav button.active');
    const tab = active ? active.dataset.tab : 'inicio';
    if (tab === 'movimiento') { loadRecent(); if (window.loadSalesFiles) window.loadSalesFiles(); } else openTab(tab);
  }
  window.addEventListener('inventario-data-changed', refresh);
  setInterval(() => { if (pendingRefresh) refresh(); }, 5000);

  $('#syncConnect').addEventListener('click', async () => {
    const btn = $('#syncConnect');
    $('#syncError').textContent = '';
    btn.disabled = true; btn.textContent = 'Conectando…';
    try {
      const r = await S.connect($('#syncRepoInput').value, $('#syncToken').value);
      $('#syncToken').value = '';
      if (r.needsChoice) $('#syncChoice').showModal();
      await refresh();
    } catch (e) { $('#syncError').textContent = e.message; }
    btn.disabled = false; btn.textContent = 'Conectar';
    render();
  });
  for (const b of document.querySelectorAll('#syncChoice [data-mode]')) b.addEventListener('click', async () => {
    const mode = b.dataset.mode;
    $('#syncChoiceError').textContent = '';
    try {
      // Antes de reemplazar algo, descarga una copia de respaldo de este equipo
      await localStore.backup();
      await S.choose(mode);
      $('#syncChoice').close();
      await refresh();
    } catch (e) { $('#syncChoiceError').textContent = e.message; }
    render();
  });
  $('#syncChoiceCancel').addEventListener('click', async () => { await S.disconnect(); $('#syncChoice').close(); render(); });
  $('#syncNow').addEventListener('click', () => S.now().catch(() => {}).finally(render));
  $('#syncOffBtn').addEventListener('click', async () => {
    if (!confirm('¿Desconectar este equipo? Tus datos se quedan aquí y en la nube, pero dejan de sincronizarse.')) return;
    await S.disconnect(); render();
  });
  $('#syncChip').addEventListener('click', () => { openTab('ajustes'); navPush({ tab: 'ajustes' }); $('#syncCard').scrollIntoView({ block: 'center' }); });
  // Borrar movimientos y empezar de cero
  $('#resetBtn').addEventListener('click', () => { $('#resetForm').reset(); $('#resetError').textContent = ''; $('#resetDialog').showModal(); });
  $('#resetCancel').addEventListener('click', () => $('#resetDialog').close());
  $('#resetForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.confirm.value.trim().toUpperCase() !== 'BORRAR') { $('#resetError').textContent = 'Escribe BORRAR para confirmar'; return; }
    try {
      await localStore.backup();
      const r = await localStore.resetData(f.stock.value);
      $('#resetDialog').close();
      await loadProducts();
      openTab('inicio');
      alert(`Listo: quedaron ${r.products} productos${r.movements ? ` con ${r.movements} cantidades de inventario inicial` : ' con el stock en 0'}.`);
    } catch (err) { $('#resetError').textContent = err.message; }
  });
  // Llave de Claude para leer fotos
  function renderAi() {
    const on = localStore.ai.hasKey();
    $('#aiOff').classList.toggle('hidden', on); $('#aiOn').classList.toggle('hidden', !on);
    photoReading = on;
  }
  $('#aiSave').addEventListener('click', () => {
    $('#aiError').textContent = '';
    try { localStore.ai.setKey($('#aiKey').value); $('#aiKey').value = ''; renderAi(); } catch (e) { $('#aiError').textContent = e.message; }
  });
  $('#aiRemove').addEventListener('click', () => { if (confirm('¿Quitar la llave de este equipo?')) { localStore.ai.clearKey(); renderAi(); } });
  renderAi();
  render();
})();
