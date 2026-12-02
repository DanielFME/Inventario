// Importar ventas desde el reporte "Ventas por cantidad" de SEVEN (.ndr)
(() => {
  let reports = [];
  let preview = null;
  const dmy = (s) => s.split('-').reverse().join('/');

  $('#impInput').addEventListener('change', async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    $('#impError').textContent = '';
    try {
      reports = [];
      for (const f of files) { const buf = await f.arrayBuffer(); reports.push({ ...localStore.parseNdr(buf, f.name), bytes: buf }); }
      reports.sort((a, b) => a.from.localeCompare(b.from));
      preview = await localStore.salesPreview(reports);
      render();
      $('#impDialog').showModal();
    } catch (err) { $('#impError').textContent = err.message; }
  });

  function options(sel, l) {
    const opts = preview.products.map((p) => `<option value="p${p.id}"${sel === 'p' + p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
    return `<option value="ignore"${sel === 'ignore' ? ' selected' : ''}>No descontar (no es de inventario)</option>
      <option value="create"${sel === 'create' ? ' selected' : ''}>＋ Crear producto "${esc(l.name)}"</option>
      <optgroup label="Tus productos">${opts}</optgroup>`;
  }

  function render() {
    const byReport = reports.map((r, ri) => {
      const ls = preview.lines.filter((l) => l.report === ri);
      return `<div class="imp-report">
        <div class="imp-rhead"><strong>${esc(r.point)}</strong>
          <span>${r.from === r.to ? dmy(r.from) : dmy(r.from) + ' a ' + dmy(r.to)}</span>
          <span>${ls.length} líneas · ${fmtMoney(r.sum)}</span>
          ${r.ok ? '<span class="tag dir-entrada">Total cuadra</span>' : `<span class="tag dir-salida">El total del archivo dice ${fmtMoney(r.total)}</span>`}</div>
        <div class="table-wrap"><table class="imp-table"><thead><tr><th>En SEVEN</th><th class="num">Cant.</th><th class="num">Valor</th><th>Descontar de</th><th></th></tr></thead><tbody>
        ${ls.map((l) => {
          const m = l.match;
          const sel = !m || m.ignore ? 'ignore' : 'p' + m.product_id;
          const half = m && m.factor === 0.5;
          return `<tr class="${!m ? 'imp-new' : ''}" data-k="${ri}:${l.idx}">
            <td><small>${esc(l.code)}</small><div>${esc(l.name)}</div></td>
            <td class="num">${fmtNum(l.qty)}</td><td class="num">${fmtMoney(l.value)}</td>
            <td><select class="imp-sel">${options(sel, l)}</select></td>
            <td><label class="imp-half" title="Cada unidad vendida es media porción"><input type="checkbox" class="imp-factor"${half ? ' checked' : ''}> ½</label></td></tr>`;
        }).join('')}</tbody></table></div></div>`;
    }).join('');
    const warn = [];
    if (preview.replaced.length) warn.push(`<p class="imp-warn">Ya habías importado ventas de SEVEN para ${preview.replaced.map((x) => x.from === x.to ? dmy(x.from) : dmy(x.from) + ' a ' + dmy(x.to)).join(', ')}. Se reemplazan por las de este archivo, así no se duplican.</p>`);
    if (preview.manual.count) warn.push(`<label class="check imp-warn"><input type="checkbox" id="impRemoveManual"> Borrar las ${preview.manual.count} ventas que ya están registradas en esas fechas (${fmtMoney(preview.manual.value)}: ${esc(preview.manual.notes.join(', '))}), para no contarlas dos veces</label>`);
    const unmatched = preview.lines.filter((l) => !l.match).length;
    $('#impBody').innerHTML = `
      <h2>Importar ventas de SEVEN</h2>
      <p class="hint">Revisa a qué producto se descuenta cada línea. Lo que elijas queda recordado para la próxima vez.${unmatched ? ` Hay <strong>${unmatched}</strong> ${unmatched === 1 ? 'línea' : 'líneas'} sin producto (en amarillo).` : ''}</p>
      ${warn.join('')}${byReport}
      <p class="error" id="impDlgError"></p>
      <div class="actions"><button type="button" class="secondary" id="impCancel">Cancelar</button><button type="button" id="impGo">Importar ventas</button></div>`;
    $('#impCancel').onclick = () => $('#impDialog').close();
    $('#impGo').onclick = apply;
    for (const s of document.querySelectorAll('#impBody .imp-sel')) s.addEventListener('change', () => s.closest('tr').classList.toggle('imp-new', s.value === 'ignore'));
  }

  async function apply() {
    const choices = {};
    for (const tr of document.querySelectorAll('#impBody tr[data-k]')) {
      const v = tr.querySelector('.imp-sel').value;
      const factor = tr.querySelector('.imp-factor').checked ? 0.5 : 1;
      choices[tr.dataset.k] = v === 'ignore' ? { ignore: true } : v === 'create' ? { create: true } : { product_id: Number(v.slice(1)), factor };
    }
    const rm = document.getElementById('impRemoveManual');
    $('#impGo').disabled = true;
    try {
      const r = await localStore.salesImport(reports, choices, !!(rm && rm.checked));
      $('#impDialog').close();
      const parts = [`${r.count} ventas importadas por ${fmtMoney(r.value)}`];
      if (r.created) parts.push(`${r.created} productos nuevos`);
      if (r.ignored) parts.push(`${r.ignored} líneas sin descontar`);
      if (r.replaced) parts.push('se reemplazó la importación anterior de esas fechas');
      if (r.removed) parts.push(`se borraron ${r.removed} ventas que ya estaban`);
      $('#impResult').textContent = 'Listo: ' + parts.join(' · ') + '.';
      await loadProducts();
      loadSalesFiles();
    } catch (err) { $('#impDlgError').textContent = err.message; }
    $('#impGo').disabled = false;
  }

  // ---------- Archivos de ventas diarias ----------
  const dayLabel = (s) => new Date(s + 'T12:00:00').toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
  let files = [];
  async function loadSalesFiles() {
    files = await localStore.salesFiles();
    const box = $('#salesFiles');
    if (!files.length) { box.innerHTML = '<p class="empty">Todavía no has subido archivos de ventas.</p>'; return; }
    const months = new Map();
    for (const f of files) { const k = f.from.slice(0, 7); if (!months.has(k)) months.set(k, []); months.get(k).push(f); }
    box.innerHTML = [...months.entries()].reverse().map(([m, fs]) => {
      const title = new Date(m + '-15T12:00:00').toLocaleDateString('es-CO', { month: 'long', year: 'numeric' });
      const tot = fs.reduce((s, f) => s + (f.sum ?? f.total ?? 0), 0);
      return `<div class="sf-month"><div class="sf-mhead"><span>${esc(title)}</span><span>${fs.length} ${fs.length === 1 ? 'día' : 'días'} · ${fmtMoney(tot)}</span></div>
        <ul class="list">${fs.map((f) => `<li class="sf-row" data-sf="${f.id}">
          <div class="grow"><span class="sf-day">${esc(f.from === f.to ? dayLabel(f.from) : dayLabel(f.from) + ' a ' + dayLabel(f.to))}</span>
            <small>${esc(f.point)} · ${(f.lines || []).length || f.movements} líneas · subido ${esc(new Date(f.created_at).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}</small></div>
          <strong>${fmtMoney(f.sum ?? f.total)}</strong></li>`).join('')}</ul></div>`;
    }).join('');
  }
  function openSalesFile(id) {
    const f = files.find((x) => x.id === Number(id));
    if (!f) return;
    const lines = f.lines || [];
    $('#impBody').innerHTML = `
      <div class="sh-head"><div><div class="sh-kicker">Ventas SEVEN · ${esc(f.point)}</div>
        <h2 class="sf-title">${esc(f.from === f.to ? dayLabel(f.from) : dayLabel(f.from) + ' a ' + dayLabel(f.to))}</h2></div>
        ${f.total == null || Math.abs((f.sum ?? 0) - f.total) < 1 ? '<span class="tag dir-entrada">Total cuadra</span>' : ''}</div>
      <p class="hint">${esc(f.file || '')} · ${f.movements} ventas descontadas del inventario por ${fmtMoney(f.value)}</p>
      <div class="table-wrap"><table class="sf-table"><thead><tr><th>Producto</th><th class="num">Cant.</th><th class="num">Valor</th></tr></thead>
        <tbody>${lines.map((l) => `<tr><td><small>${esc(l.code)}</small><div>${esc(l.name)}</div></td><td class="num">${fmtNum(l.qty)}</td><td class="num">${fmtMoney(l.value)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Total</td><td class="num">${fmtNum(lines.reduce((s, l) => s + l.qty, 0))}</td><td class="num">${fmtMoney(f.sum ?? f.total)}</td></tr></tfoot></table></div>
      <p class="error" id="sfError"></p>
      <div class="actions">
        <button type="button" class="secondary danger" id="sfDel">Quitar estas ventas</button>
        ${f.has_file ? '<button type="button" class="secondary" id="sfDown">Descargar archivo</button>' : ''}
        <button type="button" id="sfClose">Cerrar</button></div>`;
    $('#sfClose').onclick = () => $('#impDialog').close();
    if (f.has_file) $('#sfDown').onclick = () => localStore.downloadSalesFile(f.id).catch((e) => { $('#sfError').textContent = e.message; });
    $('#sfDel').onclick = async () => {
      if (!confirm('¿Quitar las ventas de este archivo? Vuelven a sumar al inventario y se borra el archivo guardado.')) return;
      await localStore.deleteSalesImport(f.id);
      $('#impDialog').close();
      await loadProducts();
      loadSalesFiles();
    };
    if (!$('#impDialog').open) $('#impDialog').showModal();
  }
  $('#salesFiles').addEventListener('click', (e) => { const r = e.target.closest('[data-sf]'); if (r) openSalesFile(r.dataset.sf); });
  loadSalesFiles();
  window.loadSalesFiles = loadSalesFiles;
})();
