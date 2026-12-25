import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { horasDeLectura, leerHoja } from '@visualizador/shared/reglas/reporte';
import type { Registro } from '@visualizador/shared/reglas/reporte';
import { abrirZip, escribirZip, filas, hojasDelLibro, letras, textosCompartidos } from '../pipeline/xlsx.ts';

/*
 * El mismo Excel leido por npm run importar (importar-reporte.ts, a la base) y
 * por la pagina al cargarlo (leerHoja, Cargar reportes) da las mismas filas:
 * si no, la misma visita quedaria con dos claves distintas. Un reporte chico
 * con lo que el Excel trae mal: la fecha como numero de Excel con la hora
 * pegada, la hora como fraccion, fechas en texto, coordenadas sin el punto,
 * codigos de una cifra o con ceros de mas, y ordenativos sin columna de hora.
 */

type Fila = (string | number)[];

/** Un .xlsx minimo (lo que lee xlsx.ts): cada hoja con sus filas; '' es una celda vacia. */
function escribirLibro(ruta: string, hojas: [nombre: string, filas: Fila[]][]): void {
  const celda = (v: string | number, ref: string) =>
    typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
  const hoja = (fs: Fila[]) =>
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    fs.map((f, i) => `<row r="${i + 1}">${f.map((v, j) => (v === '' ? '' : celda(v, `${letras(j)}${i + 1}`))).join('')}</row>`).join('') +
    '</sheetData></worksheet>';
  escribirZip(ruta, [
    [
      'xl/workbook.xml',
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        hojas.map(([n], i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
        '</sheets></workbook>',
    ],
    [
      'xl/_rels/workbook.xml.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        hojas
          .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
          .join('') +
        '</Relationships>',
    ],
    ...hojas.map(([, fs], i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, hoja(fs)]),
  ]);
}

// 46288 es el 23/09/2026 en Excel; 0.4375, las 10:30.
const LECTURAS: Fila[] = [
  ['Número Medidor', 'Fecha de Lectura', 'Horario de Lectura', 'Tipo Actividad', 'Latitud', 'Longitud', 'Ruta', 'Lector', 'kWh', 'Modo Lectura'],
  ['1000234-340', 46288.4375, '', 'Lectura', '-346372189', '-585012345', '0101', 'JPEREZ', 1234, 'N'],
  ['1000235-340', '2026-09-23', 0.5, 'Lectura', '-34.61', '-58.52', '0101', 'JPEREZ', '', 'I'],
  ['1000236-340', '23/09/2026', '9:05', 'Revisita', '-34.62', '-58.53', '0102', '', 10, 'N'],
];
// Sin columna de hora: la trae la fecha o sale de la lectura del medidor ese dia.
const ORDENATIVOS: Fila[] = [
  ['Nº Placa', 'Fecha Lectura', 'Ordenativo', 'Orden', 'Desc Dato'],
  ['1000234-340', '23-09-2026 10:30:00', 6, 1, ''],
  ['1000235-340', '2026-09-23', '006', 1, 'PERRO'],
  ['1000236-340', 46288, 531, 2, ''],
];

test('importar y la pagina leen el mismo Excel igual', async () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'importar-reporte-'));
  try {
    const archivo = join(carpeta, 'Reporte de prueba.xlsx');
    escribirLibro(archivo, [
      ['Total Lecturas', LECTURAS],
      ['Ordenativos', ORDENATIVOS],
    ]);
    const script = fileURLToPath(new URL('../pipeline/importar-reporte.ts', import.meta.url));
    const r = spawnSync(process.execPath, [script, archivo, '--sin-rearmar'], { cwd: carpeta, encoding: 'utf8', timeout: 60_000 });
    expect(r.status, r.stderr + r.stdout).toBe(0);

    // La pagina: las mismas celdas como texto, por leerHoja.
    const zip = abrirZip(archivo);
    const compartidos = textosCompartidos(zip);
    const hojas = hojasDelLibro(zip);
    const celdas = async (hoja: string) => {
      const out: string[][] = [];
      for await (const f of filas(zip, hojas.get(hoja)!, compartidos)) out.push(Array.from(f, (v) => v ?? ''));
      return out;
    };
    const lecturas = leerHoja(await celdas('Total Lecturas'), 'lecturas', 'Total Lecturas');
    const ordenativos = leerHoja(await celdas('Ordenativos'), 'ordenativos', 'Ordenativos', horasDeLectura(lecturas));

    // La PC: lo que guardo el importador, sin sus columnas propias.
    const db = new DatabaseSync(join(carpeta, 'medidores.db'), { readOnly: true });
    try {
      const guardadas = (tabla: string): Registro[] =>
        (db.prepare(`SELECT * FROM ${tabla} ORDER BY rowid`).all() as Record<string, unknown>[]).map((fila) => {
          const { clave: _c, medidor: _m, archivo: _a, importado: _i, ...resto } = fila;
          return Object.fromEntries(Object.entries(resto).map(([k, v]) => [k, v == null ? null : String(v)]));
        });
      expect(guardadas('reporte_lecturas')).toEqual(lecturas);
      expect(guardadas('reporte_ordenativos')).toEqual(ordenativos);
    } finally {
      db.close();
    }

    // Y las correcciones son las esperadas (si las dos se rompieran igual, esto lo ve).
    expect(lecturas.map((l) => [l['fecha_lectura'], l['horario_lectura'], l['latitud'], l['longitud']])).toEqual([
      ['2026-09-23', '10:30:00', '-34.6372189', '-58.5012345'],
      ['2026-09-23', '12:00:00', '-34.61', '-58.52'],
      ['2026-09-23', '09:05:00', '-34.62', '-58.53'],
    ]);
    expect(lecturas[0]?.['fecha_hora']).toBe('2026-09-23T10:30:00.000-03:00');
    expect(ordenativos.map((o) => [o['placa'], o['fecha_lectura'], o['horario_lectura'], o['ordenativo']])).toEqual([
      ['1000234-340', '2026-09-23', '10:30:00', '06'],
      ['1000235-340', '2026-09-23', '12:00:00', '06'],
      ['1000236-340', '2026-09-23', '09:05:00', '531'],
    ]);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
}, 120_000);
