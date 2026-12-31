import { expect, test } from 'vitest';
import { FORMATO_DATOS, formatoDe, paginaLee } from '@visualizador/shared/reglas/formato';
import { controlarPagina, formatoDeLaPagina } from '../pipeline/formato-pagina.ts';

/* publicar no sube datos que la pagina publicada no sabe leer (shared/src/reglas/formato.ts). */

const responde = (cuerpo: unknown, status = 200) => async () => new Response(JSON.stringify(cuerpo), { status });

test('sin el campo es el formato 1 (las paginas y los manifiestos de antes)', () => {
  expect(formatoDe({})).toBe(1);
  expect(formatoDe(null)).toBe(1);
  expect(formatoDe({ formato: 'x' })).toBe(1);
  expect(formatoDe({ formato: 3 })).toBe(3);
  expect(paginaLee(1, 1)).toBe(true);
  expect(paginaLee(2, 1)).toBe(true);
  expect(paginaLee(1, 2)).toBe(false);
});

test('lee el formato de config-web.json de la pagina publicada', async () => {
  let pedida = '';
  const f = await formatoDeLaPagina('mi-proyecto', async (url) => {
    pedida = url;
    return new Response(JSON.stringify({ apiKey: 'k', proyecto: 'mi-proyecto', formato: 2 }));
  });
  expect(pedida).toBe('https://mi-proyecto.web.app/config-web.json');
  expect(f).toBe(2);
  // La pagina publicada hoy no tiene el campo: es la del formato 1.
  expect(await formatoDeLaPagina('p', responde({ apiKey: 'k', proyecto: 'p' }))).toBe(1);
});

test('publica si la pagina lee el formato; si es mas vieja o no se sabe, no', async () => {
  expect(await controlarPagina('p', FORMATO_DATOS, responde({ formato: FORMATO_DATOS }))).toBeNull();
  expect(await controlarPagina('p', 1, responde({}))).toBeNull();
  expect(await controlarPagina('p', 2, responde({ formato: 1 }))).toMatch(/web:desplegar/);
  expect(await controlarPagina('p', 1, responde({}, 404))).toMatch(/No se pudo saber.*404/);
  expect(
    await controlarPagina('p', 1, async () => {
      throw new Error('sin red');
    }),
  ).toMatch(/sin red/);
});
