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
      for (const f of files) reports.push(localStore.parseNdr(await f.arrayBuffer(), f.name));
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
    } catch (err) { $('#impDlgError').textContent = err.message; }
    $('#impGo').disabled = false;
  }
})();
