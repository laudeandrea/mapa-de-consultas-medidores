import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInThisContext } from 'node:vm';
import { expect, test } from 'vitest';
import { armarXlsx } from '../src/exportar/xlsx';

/*
 * El Excel que se baja (exportar/xlsx.ts), con datos inventados, leido con la
 * SheetJS de vendor/: cada numero llega con el valor que tenia.
 */

type SheetJs = { read(b: Uint8Array, o: object): { Sheets: Record<string, Record<string, { t: string; v: unknown }>> } };

test('los numeros llegan iguales: una coordenada con 3 decimales no son miles', async () => {
  const ruta = fileURLToPath(new URL('../vendor/xlsx-0.20.3.full.min.js', import.meta.url));
  runInThisContext(readFileSync(ruta, 'utf8'), { filename: ruta });
  const XLSX = (globalThis as unknown as { XLSX: SheetJs }).XLSX;
  const valores = ['-34.657', '-58.6', '-34.6571234', '12,5', '1500', '06', '1000234-340'];
  const bytes = await armarXlsx({ hoja: 'Medidores', marca: 'Prueba', columnas: [{ titulo: 'Latitud', num: true }, { titulo: 'Placa' }], filas: valores.map((v) => [v, v]) });
  const hoja = XLSX.read(bytes, { type: 'array' }).Sheets['Medidores']!;
  // Los datos empiezan en la fila 3 (la marca y los titulos). Un cero adelante es un codigo: queda como texto.
  expect(valores.map((_, i) => hoja[`A${i + 3}`]!.v)).toEqual([-34.657, -58.6, -34.6571234, 12.5, 1500, '06', '1000234-340']);
  // Una columna que no es de numeros va tal cual.
  expect(valores.map((_, i) => hoja[`B${i + 3}`]!.v)).toEqual(valores);
});
