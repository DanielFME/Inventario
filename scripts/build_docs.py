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
    ('''      <div class="card">
        <h2>Movimientos de hoy</h2>
        <div id="todayMovs"></div>
      </div>''', '''      <div class="card">
        <h2>Movimientos de hoy</h2>
        <div id="todayMovs"></div>
      </div>
      <div class="card">
        <h2>Respaldo de tus datos</h2>
        <p class="hint" style="margin:0 0 12px">Todo se guarda solo en este celular. Descarga un respaldo cada semana y guárdalo en Drive o envíatelo por WhatsApp. Si cambias de celular, lo restauras aquí.</p>
        <div class="row">
          <button id="backupBtn">Descargar respaldo</button>
          <label class="button secondary file-btn">Restaurar respaldo<input type="file" id="restoreInput" accept="application/json,.json"></label>
        </div>
        <p class="hint" id="backupInfo"></p>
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
    ('<dialog id="photoDialog"', '<dialog id="impDialog" class="imp-dialog"><div id="impBody"></div></dialog>\n<dialog id="photoDialog"'),
    ('<script src="app.js"></script>', '<script src="local-api.js"></script>\n<script src="app.js"></script>\n<script src="import-sales.js"></script>'),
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
