# Inventario

> **Versión que se usa: la local (`docs/`).** Corre completa en el celular: los datos y las fotos se guardan en el dispositivo (IndexedDB), no necesita servidor ni contraseña y funciona sin internet. Se publica gratis con GitHub Pages desde la carpeta `docs/`. Desde **Inicio → Respaldo** se descarga un archivo con todo (incluidas las fotos) y se restaura en otro celular.
>
> La carpeta `docs/` se genera desde `public/` con `scripts/build_docs.py` (la interfaz es la misma; `docs/local-api.js` reemplaza al servidor). El servidor Node (`server.js`) queda como opción por si algún día se quiere usar en varios dispositivos.

App web para llevar el inventario de un punto de venta y ver, al final de cada mes, todos los movimientos día a día.

## Qué hace
- **Catálogo inicial**: la versión local agrega una sola vez los productos del punto (gaseosas, aguas, cervezas, bebidas, lácteos, quesos y frutas en porción y media porción, panadería) sin precios y sin tocar los que ya existan.
- **Productos**: nombre, código, categoría, unidad, precio de costo y de venta, stock mínimo y stock inicial.
- **Movimientos**: entradas (compras), salidas (ventas) y ajustes (pérdidas, daños, conteos). El stock se calcula solo.
- **Traspasos**: registra cada hoja de traspaso (a mano o impresa), marcada como **Entrada** a tu punto o **Salida** de tu punto, con su foto, número, de/para, fecha y artículos (solicitada, entregada, devolución, consumo). Lo entregado entra al inventario, las devoluciones salen y, si se marca, el consumo sale como venta. Con `ANTHROPIC_API_KEY` la app puede leer la foto y prellenar los artículos.
- **Cierre del día**: unidades vendidas en el día por producto y conteo rápido (lo que debería haber contra lo contado) con faltantes y sobrantes. Puede dejar el inventario igual al conteo. Solo inventario, no caja.
- **Inicio**: valor del inventario, ventas y compras del mes, productos con stock bajo y movimientos de hoy.
- **Reporte mensual**: movimientos agrupados por día, totales del mes, resumen por producto (inicial, entradas, salidas, ajustes, final) y descarga en CSV para Excel.

## Variables de entorno
| Variable | Para qué | Por defecto |
|---|---|---|
| `DATABASE_URL` | Conexión a Postgres | `postgres://postgres@localhost:5432/inventario` |
| `APP_PASSWORD` | Contraseña para entrar | `cambiame` (¡cámbiala!) |
| `SESSION_SECRET` | Firma de la sesión | derivada de la contraseña |
| `APP_TZ` | Zona horaria para agrupar por día | `America/Bogota` |
| `ANTHROPIC_API_KEY` | (Opcional) activa la lectura automática de las fotos con Claude | — |
| `PGSSL` | `true` si la base de datos exige SSL | — |
| `PORT` | Puerto | `3000` |

## Correr localmente
```bash
npm install
APP_PASSWORD=mi-clave DATABASE_URL=postgres://... npm start
```
Las tablas se crean solas al arrancar.

## Desplegar en Railway
1. Crear un proyecto con un servicio Postgres y un servicio desde este repositorio.
2. En el servicio de la app: `DATABASE_URL=${{Postgres.DATABASE_URL}}` y `APP_PASSWORD=...`.
3. Generar un dominio público.

## Pendientes en SEVEN

Al guardar una hoja o comanda puedes marcar **Pendiente de hacer en SEVEN**. Las pendientes salen en Inicio, de todos los meses, hasta que toques **Hecho**. En Traspasos cada hoja muestra si está pendiente o ya hecha, y se puede deshacer.

## Importar ventas de SEVEN

En **Registrar → Importar ventas de SEVEN** se sube el archivo `.ndr` del reporte "Ventas por cantidad" (uno o varios días). La app lo lee en el celular, empareja cada línea por código o por nombre (las "1/2 PCN" cuentan como media porción), muestra una vista previa y descuenta las ventas en la fecha final del reporte. Las elecciones quedan recordadas por código. Si se vuelve a importar el mismo punto y fechas, reemplaza la importación anterior. Las ventas que ya estaban registradas a mano en esas fechas solo se borran si se marca la casilla. Por ahora solo en la versión local (docs/).

Los archivos subidos quedan guardados en **Registrar → Ventas diarias de SEVEN**, ordenados por día y agrupados por mes. Cada uno se puede ver, descargar o quitar (sus ventas vuelven al inventario). Si se sube el mismo día otra vez, queda solo la versión más reciente. Los archivos entran en el respaldo.

## Traspasos ágiles

- En Inicio, **Recibir** y **Entregar** abren la hoja con la fecha de hoy y tu punto ya puestos (se recuerda el último que usaste; por defecto Tennis).
- **Foto primero:** si guardas la hoja solo con la foto, queda en "Hojas por completar" en Inicio y la llenas después. Cualquier hoja se puede editar desde su hoja preliminar.
- **Toca para sumar:** los productos que más traspasas aparecen como botones grandes; cada toque suma 1 y el botón − resta.

Edición de hojas y productos frecuentes: solo en la versión local (docs/).

## Sección privada

Se abre manteniendo presionado el título **Inventario** (1 segundo). La primera vez se crea un usuario y una contraseña; se guardan solo en el celular como hash PBKDF2, nunca en el repo. Se cierra sola a los 3 minutos sin uso o al salir de la app.

- **Me deben:** quién se llevó qué, cuánto y cuándo. Descuenta del inventario y cuenta como venta. Se marca "Pagó" por producto o "Pagó todo" por persona.
- **Consumo propio:** lo que te comes. Descuenta del inventario pero no cuenta como venta. Muestra por pagar y pagado del mes a precio de venta, con "Pagué" por producto y "Pagué todo".

La clave solo evita que alguien la vea de pasada: los datos viven en el celular sin cifrar y entran en el respaldo.

## Sincronizar celular y PC

En **Inicio → Sincronizar celular y PC** se conecta un repositorio **privado** de GitHub (por ejemplo `usuario/inventario-datos`) con un token *fine-grained* que solo tenga acceso a ese repositorio con permiso **Contents: Read and write**. El token queda guardado solo en ese equipo.

- `datos.json` guarda todo el estado (productos, movimientos, hojas, cierres, ventas importadas y la sección privada); `fotos/` guarda las fotos y los archivos .ndr.
- Sincroniza al abrir la app, 3 segundos después de cada cambio, cada 2 minutos y al volver el internet. Sin internet sigue funcionando igual.
- La mezcla es por registro (de tres vías contra la última sincronización), así que cambios hechos en dos equipos a la vez no se pisan. Los ids nuevos son únicos entre equipos.
- Al conectar un equipo que ya tiene datos mientras la nube también tiene, pide elegir con cuáles quedarse y descarga antes un respaldo.

## Lectura de fotos con IA (Claude)

En **Inicio → Lectura de fotos con IA** se pega una llave de API de Claude (`sk-ant-…`), que queda solo en ese equipo (no se sincroniza ni se sube al repo). Al tomar la foto de una hoja nueva, la app llama directamente a la API de Anthropic desde el navegador con el SDK oficial (`docs/vendor/anthropic-sdk.js`, `@anthropic-ai/sdk` 1.16.0 empaquetado con esbuild, `dangerouslyAllowBrowser`), modelo `claude-opus-5-5` con salida estructurada (JSON schema) y *fallback* del lado del servidor. Llena número, fecha, De/Para, entrada o salida y los artículos emparejados con tus productos; siempre se revisa antes de guardar.
