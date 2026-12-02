# Inventario

App web para llevar el inventario de un punto de venta y ver, al final de cada mes, todos los movimientos día a día.

## Qué hace
- **Productos**: nombre, código, categoría, unidad, precio de costo y de venta, stock mínimo y stock inicial.
- **Movimientos**: entradas (compras), salidas (ventas) y ajustes (pérdidas, daños, conteos). El stock se calcula solo.
- **Traspasos**: registra cada hoja de traspaso (a mano o impresa), marcada como **Entrada** a tu punto o **Salida** de tu punto, con su foto, número, de/para, fecha y artículos (solicitada, entregada, devolución, consumo). Lo entregado entra al inventario, las devoluciones salen y, si se marca, el consumo sale como venta. Con `ANTHROPIC_API_KEY` la app puede leer la foto y prellenar los artículos.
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
