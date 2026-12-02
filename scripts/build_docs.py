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
    ('<script src="app.js"></script>', '<script src="local-api.js"></script>\n<script src="app.js"></script>'),
], 'html')
open(DST + 'index.html', 'w').write(html)

# ---------- styles.css ----------
css = open(SRC + 'styles.css').read() + '''
.file-btn { flex:0 0 auto; flex-direction:row; margin:0; min-width:0; cursor:pointer; }
.file-btn input { display:none; }
#backupBtn { flex:0 0 auto; }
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
