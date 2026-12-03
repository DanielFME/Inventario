"""Genera la versión local (docs/) a partir de la interfaz de public/."""
import shutil
import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'public') + '/'
DST = os.path.join(ROOT, 'docs') + '/'

def patch(s, pairs, name):
    for old, new in pairs:
        assert old in s, (name, old[:70])
        s = s.replace(old, new)
    return s

# ---------- index.html ----------
html = open(SRC + 'index.html').read()
html = patch(html, [
    ('<title>Inventario</title>', '''<title>Inventario</title>
<meta name="theme-color" content="#2563eb">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes">'''),
    ('    <button id="logout" class="link">Salir</button>\n', ''),
    ('<strong id="brand">Inventario</strong>', '<strong id="brand">Inventario</strong><button type="button" id="syncChip" class="sync-chip hidden"></button>'),
    ('''      <div class="card">
        <h2>Movimientos de hoy</h2>
        <div id="todayMovs"></div>
      </div>''', '''      <div class="card">
        <h2>Movimientos de hoy</h2>
        <div id="todayMovs"></div>
      </div>
      <div class="card" id="aiCard">
        <h2>Lectura de fotos con IA</h2>
        <div id="aiOff">
          <p class="hint" style="margin:0 0 12px">Pega tu llave de Claude (empieza por sk-ant-) para que al tomar la foto de una hoja o comanda se llenen solos los campos. La llave queda solo en este equipo.</p>
          <label>Llave de Claude<input id="aiKey" type="password" placeholder="sk-ant-…" autocomplete="off"></label>
          <button type="button" id="aiSave">Guardar llave</button>
          <p class="error" id="aiError"></p>
        </div>
        <div id="aiOn" class="hidden">
          <p class="hint" style="margin:0 0 12px">Activa. Al tomar la foto en una hoja nueva, Claude la lee y llena los campos. Revisa antes de guardar.</p>
          <button type="button" class="secondary" id="aiRemove">Quitar llave</button>
        </div>
      </div>
      <div class="card" id="syncCard">
        <h2>Sincronizar celular y PC</h2>
        <div id="syncOff">
          <p class="hint" style="margin:0 0 12px">Guarda todo en un repositorio <b>privado</b> de tu GitHub para tener lo mismo en todos tus equipos. Sigue funcionando sin internet y sincroniza al volver. Necesitas el nombre del repositorio y un token (te explico cómo crearlos en el chat).</p>
          <label>Repositorio<input id="syncRepoInput" placeholder="DanielFME/inventario-datos" autocapitalize="none" autocomplete="off"></label>
          <label>Token<input id="syncToken" type="password" placeholder="github_pat_…" autocomplete="off"></label>
          <button type="button" id="syncConnect">Conectar</button>
          <p class="error" id="syncError"></p>
        </div>
        <div id="syncOn" class="hidden">
          <p style="margin:0 0 4px">Conectado a <b id="syncRepo"></b></p>
          <p class="hint" id="syncInfo" style="margin:0 0 12px"></p>
          <div class="row"><button type="button" class="secondary" id="syncNow">Sincronizar ahora</button><button type="button" class="secondary" id="syncOffBtn">Desconectar</button></div>
        </div>
      </div>
      <div class="card">
        <h2>Respaldo de tus datos</h2>
        <p class="hint" style="margin:0 0 12px">Todo se guarda solo en este celular. Descarga un respaldo cada semana y guárdalo en Drive o envíatelo por WhatsApp. Si cambias de celular, lo restauras aquí.</p>
        <div class="row">
          <button id="backupBtn">Descargar respaldo</button>
          <label class="button secondary file-btn">Restaurar respaldo<input type="file" id="restoreInput" accept="application/json,.json"></label>
        </div>
        <p class="hint" id="backupInfo"></p>
        <button type="button" class="link danger" id="resetBtn" style="margin-top:6px;padding-left:0">Borrar movimientos y empezar de cero…</button>
      </div>'''),
    ('Descargar Excel (CSV)</a>', 'Descargar para Excel</a>'),
    ('    <section id="tab-movimiento" class="hidden">\n', '''    <section id="tab-movimiento" class="hidden">
      <div class="card">
        <h2>Importar ventas de SEVEN</h2>
        <p class="hint" style="margin:0 0 12px">Sube el archivo .ndr del reporte "Ventas por cantidad". Puedes subir varios días a la vez. Antes de guardar ves una vista previa.</p>
        <label class="button secondary file-btn">Subir archivo de ventas<input type="file" id="impInput" accept=".ndr" multiple></label>
        <p class="error" id="impError"></p>
        <p class="hint" id="impResult"></p>
      </div>
      <div class="card">
        <h2>Ventas diarias de SEVEN</h2>
        <p class="hint" style="margin:0 0 8px">Los archivos que subes quedan guardados aquí, por día. Toca uno para ver el detalle o descargarlo.</p>
        <div id="salesFiles"></div>
      </div>
'''),
    ('    <section id="tab-reporte" class="hidden">', '''    <section id="tab-privado" class="hidden">
      <div class="page-head priv-head"><h1>Privado</h1><div class="priv-actions"><button type="button" class="small secondary" id="pvSettings">Cambiar clave</button><button type="button" class="small" id="pvLock">Cerrar</button></div></div>
      <div class="segmented" id="pvTabs"><button type="button" data-pv="debts" class="active">Me deben</button><button type="button" data-pv="own">Consumo propio</button></div>
      <div id="pvDebts">
        <form class="card" id="debtForm">
          <h2>Anotar lo que se llevó</h2>
          <label>Persona<input name="person" list="pvPeople" placeholder="Ej. Don Carlos" required autocomplete="off"></label>
          <datalist id="pvPeople"></datalist>
          <label>Producto<input name="product" list="productList" placeholder="Busca el producto" required autocomplete="off"></label>
          <div class="row">
            <label>Cantidad<input type="number" name="quantity" step="any" min="0" inputmode="decimal" value="1" required></label>
            <label>Precio<input type="number" name="price" step="any" min="0" inputmode="decimal" placeholder="Precio de venta"></label>
          </div>
          <div class="row">
            <label>Fecha<input type="date" name="date"></label>
            <label>Nota<input name="note" placeholder="Opcional"></label>
          </div>
          <button type="submit">Anotar</button>
          <p class="error" id="debtError"></p>
        </form>
        <div class="card"><div class="toolbar"><h2>Me deben</h2><span class="hint" id="debtTotal"></span></div><div id="debtList"></div></div>
        <details class="card pv-paid"><summary>Ya pagaron</summary><div id="paidList"></div></details>
      </div>
      <div id="pvOwn" class="hidden">
        <form class="card" id="ownForm">
          <h2>Anotar lo que me comí</h2>
          <label>Producto<input name="product" list="productList" placeholder="Busca el producto" required autocomplete="off"></label>
          <div class="row">
            <label>Cantidad<input type="number" name="quantity" step="any" min="0" inputmode="decimal" value="1" required></label>
            <label>Fecha<input type="date" name="date"></label>
          </div>
          <button type="submit">Anotar</button>
          <p class="error" id="ownError"></p>
        </form>
        <div class="card"><div class="toolbar"><h2>Este mes</h2><input type="month" id="ownMonth"></div>
          <div class="own-sum" id="ownTotal"></div><div id="ownList"></div></div>
      </div>
    </section>

    <section id="tab-reporte" class="hidden">'''),
    ('<dialog id="photoDialog"', '''<dialog id="resetDialog" class="pv-dialog"><form id="resetForm" method="dialog">
  <h2>Empezar de cero</h2>
  <p class="hint">Se borran todos los traspasos, entradas, salidas, ventas, cierres, archivos de SEVEN, fotos y lo anotado en la sección privada. Quedan los productos con sus precios y tu clave privada. Antes se descarga un respaldo.</p>
  <div class="choice-list">
    <label class="check"><input type="radio" name="stock" value="count" checked> Dejar el conteo de la toma física del 01/12</label>
    <label class="check"><input type="radio" name="stock" value="zero"> Dejar el stock de todos los productos en 0</label>
    <label class="check"><input type="radio" name="stock" value="keep"> Dejar las cantidades que hay ahora</label>
  </div>
  <label style="margin-top:12px">Para confirmar escribe BORRAR<input name="confirm" autocomplete="off" autocapitalize="characters"></label>
  <p class="error" id="resetError"></p>
  <div class="actions"><button type="button" class="secondary" id="resetCancel">Cancelar</button><button type="submit" class="danger-fill">Borrar</button></div>
</form></dialog>
<dialog id="syncChoice" class="pv-dialog"><div>
  <h2>Este equipo ya tiene datos</h2>
  <p class="hint">En la nube también hay datos. ¿Con cuáles te quedas? Antes de cambiar nada se descarga un respaldo de este equipo.</p>
  <div class="choice-list">
    <button type="button" data-mode="cloud"><b>Usar los de la nube</b><small>Recomendado si ya conectaste otro equipo. Reemplaza lo de este equipo.</small></button>
    <button type="button" class="secondary" data-mode="local"><b>Subir los de este equipo</b><small>Reemplaza lo que hay en la nube con lo de aquí.</small></button>
  </div>
  <p class="error" id="syncChoiceError"></p>
  <div class="actions"><button type="button" class="link" id="syncChoiceCancel">Cancelar</button></div>
</div></dialog>
<dialog id="pvDialog" class="pv-dialog"><form id="pvForm" method="dialog">
  <div class="pv-lock">🔒</div><h2 id="pvTitle">Privado</h2><p class="hint" id="pvHint"></p>
  <label id="pvOldWrap" class="hidden">Contraseña actual<input type="password" name="old" autocomplete="current-password"></label>
  <label>Usuario<input name="user" autocomplete="username" autocapitalize="none" required></label>
  <label><span id="pvPassLabel">Contraseña</span><input type="password" name="pass" autocomplete="current-password" required></label>
  <label id="pvPass2Wrap" class="hidden">Repite la contraseña<input type="password" name="pass2" autocomplete="new-password"></label>
  <p class="error" id="pvError"></p>
  <div class="actions"><button type="button" class="secondary" id="pvCancel">Cancelar</button><button type="submit" id="pvOk">Entrar</button></div>
</form></dialog>
<dialog id="photoDialog"'''),
    ('<dialog id="photoDialog"', '<dialog id="impDialog" class="imp-dialog"><div id="impBody"></div></dialog>\n<dialog id="photoDialog"'),
    ('<script src="app.js"></script>', '<script src="local-api.js"></script>\n<script src="app.js"></script>\n<script src="import-sales.js"></script>\n<script src="private.js"></script>\n<script src="sync.js"></script>'),
], 'html')
open(DST + 'index.html', 'w').write(html)

# ---------- styles.css ----------
css = open(SRC + 'styles.css').read() + '''
.file-btn { flex:0 0 auto; flex-direction:row; margin:0; min-width:0; cursor:pointer; }
.file-btn input { display:none; }
#backupBtn { flex:0 0 auto; }
.imp-dialog { width: min(820px, 96vw); max-height: 92vh; overflow: auto; }
.imp-report { margin-top: 14px; }
.imp-rhead { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; margin-bottom: 6px; font-size: 14px; }
.imp-rhead span { color: var(--muted); }
.imp-table td { vertical-align: middle; font-size: 14px; }
.imp-table td small { color: var(--muted); font-size: 11px; }
.imp-table select { min-width: 170px; max-width: 230px; padding: 8px; font-size: 13px; }
.imp-table tr.imp-new td { background: color-mix(in srgb, #f59e0b 14%, transparent); }
.imp-half { display: flex; flex-direction: row; gap: 4px; align-items: center; font-size: 13px; color: var(--muted); white-space: nowrap; margin: 0; }
.imp-half input { width: auto; }
.imp-warn { background: var(--field); border-radius: 12px; padding: 10px 12px; font-size: 14px; margin: 10px 0; }
.imp-dialog .actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 16px; flex-wrap: wrap; }
.sf-month + .sf-month { margin-top: 14px; }
#syncCard label { margin-bottom: 10px; }
.sync-chip { font-size: 12px; padding: 3px 10px; border-radius: 99px; border: none; background: var(--field); color: var(--muted); margin: 0 auto 0 10px; cursor: pointer; min-height: 0; box-shadow: none; font-weight: 500; }
.sync-chip.ok { background: var(--in-bg); color: var(--in); }
.sync-chip.error { background: var(--out-bg); color: var(--out); }
.sync-chip.offline { background: color-mix(in srgb, #f59e0b 16%, transparent); color: #b45309; }
.choice-list { display: grid; gap: 8px; margin-top: 12px; }
.choice-list button { display: flex; flex-direction: column; align-items: flex-start; text-align: left; gap: 2px; padding: 12px 14px; height: auto; }
.choice-list small { font-weight: 400; opacity: .8; font-size: 12.5px; }
.pick-panel { background: var(--field); border-radius: 12px; padding: 10px 12px; margin: -4px 0 12px; font-size: 14px; }
.pick-panel p { margin: 0 0 8px; }
.pick-panel .pk-list { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.pick-panel .row { gap: 8px; margin: 8px 0; }
.pick-panel input { background: var(--surface); }
.pick-panel summary { cursor: pointer; font-weight: 600; }
.danger-fill { background: var(--out) !important; color: #fff !important; }
#resetDialog .check { flex-direction: row; align-items: center; gap: 8px; font-size: 14px; }
#resetDialog .check input { width: auto; }
#brand { user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; cursor: default; }
.pv-dialog { width: min(380px, 92vw); }
.pv-lock { font-size: 28px; text-align: center; }
.pv-dialog h2 { text-align: center; margin-bottom: 4px; }
.pv-dialog .hint { text-align: center; }
.pv-dialog .actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px; }
.priv-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.priv-actions { display: flex; gap: 6px; }
#pvTabs { margin-bottom: 14px; }
.debt-person { border: 1px solid var(--line); border-radius: 14px; padding: 12px 14px; margin-top: 10px; }
.debt-person .dp-head { display: flex; align-items: center; gap: 10px; }
.debt-person .dp-head strong { font-size: 16px; flex: 1; }
.debt-person .dp-total { font-weight: 700; font-variant-numeric: tabular-nums; }
.debt-item { display: flex; align-items: center; gap: 8px; padding: 7px 0; border-top: 1px solid var(--line); font-size: 14px; }
.debt-item:first-of-type { border-top: none; }
.debt-item .grow { flex: 1; display: flex; flex-direction: column; }
.debt-item small { color: var(--muted); font-size: 12px; }
.debt-item .amt { font-variant-numeric: tabular-nums; white-space: nowrap; }
.pv-paid summary { cursor: pointer; font-weight: 600; }
.own-sum { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 4px 0 8px; font-size: 14px; color: var(--muted); }
.own-sum b { color: var(--ink); font-variant-numeric: tabular-nums; }
.own-sum .grow { flex: 1; }
#ownList li.paid span { color: var(--muted); }
.sf-mhead { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; color: var(--muted); padding: 6px 0; border-bottom: 1px solid var(--line); }
.sf-mhead span:first-child { display: inline-block; font-weight: 600; color: var(--ink); }
.sf-mhead span:first-child::first-letter { text-transform: uppercase; }
.sf-row { cursor: pointer; }
.sf-row:hover .sf-day { text-decoration: underline; text-underline-offset: 3px; }
.sf-day::first-letter, .sf-title::first-letter { text-transform: uppercase; }
.sf-title { font-size: 20px; margin: 2px 0 6px; }
.sf-table td { font-size: 14px; } .sf-table td small { color: var(--muted); font-size: 11px; }
.sf-table tfoot td { font-weight: 700; border-top: 2px solid var(--line); }
'''
open(DST + 'styles.css', 'w').write(css)

# ---------- app.js ----------
js = open(SRC + 'app.js').read()
js = patch(js, [
    ("$('#logout').addEventListener('click', async () => { await api('/api/logout', { method: 'POST' }); showLogin(); });\n", ''),
    ("""// ---------- Inicio de la app ----------""", """// ---------- Respaldo (versión local) ----------
function showBackupInfo() {
  const last = localStore.lastBackup();
  $('#backupInfo').textContent = last
    ? 'Último respaldo: ' + new Date(last).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })
    : 'Todavía no has descargado ningún respaldo.';
}
$('#backupBtn').addEventListener('click', async () => {
  try { await localStore.backup(); showBackupInfo(); } catch (e) { alert('No se pudo crear el respaldo: ' + e.message); }
});
$('#restoreInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (!confirm('Restaurar reemplaza TODOS los datos de este celular por los del respaldo. ¿Continuar?')) return;
  try {
    const r = await localStore.restore(file);
    alert(`Listo: ${r.products} productos, ${r.movements} movimientos y ${r.transfers} hojas restauradas.`);
    openTab('inicio');
  } catch (err) { alert('No se pudo restaurar: ' + err.message); }
});
$('#csvLink').addEventListener('click', (e) => {
  e.preventDefault();
  localStore.downloadCsv($('#reportMonth').value || today().slice(0, 7));
});
showBackupInfo();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // Cuando hay una versión nueva de la app, se activa y la página se recarga sola una vez
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
}

// ---------- Inicio de la app ----------"""),
], 'app')
open(DST + 'app.js', 'w').write(js)
print('ok')
