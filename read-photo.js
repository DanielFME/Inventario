// Lee una hoja de "Traspaso de productos" escrita a mano usando Claude (visión + salida estructurada)
const Anthropic = require('@anthropic-ai/sdk');
const { z } = require('zod');
const { zodOutputFormat } = require('@anthropic-ai/sdk/helpers/zod');

const SheetSchema = z.object({
  number: z.string().describe('Número impreso de la hoja (No.), vacío si no se ve'),
  from_location: z.string().describe('Campo "De:"'),
  to_location: z.string().describe('Campo "Para:"'),
  date: z.string().describe('Fecha de la hoja en formato AAAA-MM-DD, vacío si no se lee'),
  items: z.array(z.object({
    code: z.string().describe('Código o referencia del producto si la hoja lo trae (ej. "AVC011"), vacío si no'),
    description: z.string().describe('Descripción del artículo, corregida a la ortografía normal (ej. "pandeyucas" -> "Pandeyuca")'),
    product_id: z.number().int().nullable().describe('id del producto del catálogo que corresponde, o null si ninguno corresponde'),
    unit: z.string(),
    requested: z.number(),
    delivered: z.number(),
    returned: z.number(),
    consumed: z.number(),
  })),
});

let client;

async function readTransferSheet(photo, mediaType, products) {
  client = client || new Anthropic();
  const catalog = products.map((p) => `${p.id}: ${p.name}${p.sku ? ' (' + p.sku + ')' : ''}`).join('\n') || '(catálogo vacío)';
  const response = await client.beta.messages.parse({
    model: 'claude-opus-5-5',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'high', format: zodOutputFormat(SheetSchema) },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: photo.toString('base64') } },
        {
          type: 'text',
          text: `Esta es una foto de una hoja de traspaso o traslado de productos entre bodegas o puntos de un club en Colombia. Puede ser una hoja escrita a mano ("Traspaso de productos": De, Para, Referencia, Descripción, Unidad, Cantidad solicitada, Cantidad entregada, Devolución, Consumo) o un reporte impreso ("Solicitudes varias" / "Traslado de bodegas": Número, Bodega origen, Bodega destino, Producto (código), Nombre, Cant. solicitada, Cant. aprobada, Cant. entregada).
Transcribe el encabezado (número, de = origen, para = destino, fecha) y cada fila con producto. La foto puede estar girada.
En hojas impresas, si la cantidad entregada está vacía o marcada con un chulo, usa la cantidad aprobada. Si una cantidad impresa está tachada y corregida a mano, usa la corrección.
Un guion o una casilla vacía significa 0. Las fechas en hojas a mano van día/mes/año; en reportes impresos revisa el formato con las demás fechas. Convierte a AAAA-MM-DD.
Ignora otras hojas que se vean parcialmente detrás.
Para cada artículo, si corresponde claramente a un producto de este catálogo (por código o por nombre) pon su id en product_id; si no, pon null:
${catalog}`,
        },
      ],
    }],
  });
  if (response.stop_reason === 'refusal' || !response.parsed_output) {
    const e = new Error('No se pudo leer la hoja. Llénala a mano.');
    e.status = 400;
    throw e;
  }
  const out = response.parsed_output;
  const ids = new Set(products.map((p) => p.id));
  out.items = out.items.map((it) => ({ ...it, product_id: ids.has(it.product_id) ? it.product_id : null }));
  return out;
}

module.exports = { readTransferSheet };
