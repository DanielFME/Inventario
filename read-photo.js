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
          text: `Esta es una foto de una hoja "Traspaso de productos" diligenciada a mano en una tienda en Colombia.
Transcribe el encabezado y cada fila con artículo. Las columnas son: Referencia, Descripción del artículo, Unidad, Cantidad solicitada, Cantidad entregada, Devolución, Consumo.
Un guion o una casilla vacía significa 0. La fecha está escrita como día / mes / año (dos dígitos), conviértela a AAAA-MM-DD.
Ignora otras hojas que se vean parcialmente detrás.
Para cada artículo, si corresponde claramente a un producto de este catálogo pon su id en product_id; si no, pon null:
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
