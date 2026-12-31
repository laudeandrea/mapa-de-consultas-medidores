import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInThisContext } from 'node:vm';
import { beforeAll, describe, expect, test } from 'vitest';
import {
  armarInformes,
  COLUMNAS_SEMANA,
  ErrorDeDatos,
  fechaDe,
  formatoFecha,
  limpiarEntero,
  limpiarTexto,
  mesDePeriodo,
  nombreDeArchivo,
  periodoParaNombre,
  archivoConPeriodo,
  rangoDeFechas,
  solapaEnArchivo,
} from '../src/pestanas/informes/bolson/datos';
import { anchosDelExcel, crearDocx, partesDelDocx } from '../src/pestanas/informes/bolson/docx';
import { avisosDeCasos, historialDeCaso, instante, leerHistorial, tablasDelCaso } from '../src/pestanas/informes/bolson/historial';
import { nombreDelZip, solapasPorDefecto } from '../src/pestanas/informes/bolson/generar';
import { dibujarGrafico } from '../src/pestanas/informes/bolson/grafico';
import type { Lienzo } from '../src/pestanas/informes/bolson/grafico';
import { esExcel, tamanoLegible } from '../src/pestanas/informes/docx';
import type { JSZip as JSZipTipo } from '../src/pestanas/informes/librerias';

/*
 * Los informes de errores de bolson (web/src/pestanas/informes/bolson/, la
 * pestana Errores de bolson):
 * la limpieza de los valores del Excel (la de generar_informe_semanal.py),
 * los informes por lector y el acumulado, el Word de cada uno (armado con el
 * JSZip de vendor/, el que carga la pestana) y el grafico. Con datos inventados. Que Word lo abra y como queda impreso se
 * revisa con Word.
 */

const fecha = (v: unknown): string => formatoFecha(fechaDe(v));

describe('limpieza de los valores', () => {
  test('texto: sin _x000D_ ni saltos (tampoco "\\n" escrito), un solo espacio; vacio o solo guiones es "-"', () => {
    expect(limpiarTexto('se multa por error_x000D_\r\nde lectura\r\n')).toBe('se multa por error de lectura');
    expect(limpiarTexto('ver\\nfoto')).toBe('ver foto');
    expect(limpiarTexto('  a   b  ')).toBe('a b');
    for (const v of [null, undefined, '', '   ', '-', '-   -', '  -   -', '-----', '_']) expect(limpiarTexto(v)).toBe('-');
    expect(limpiarTexto('.')).toBe('.');
    expect(limpiarTexto('05sl')).toBe('05sl');
    expect(limpiarTexto(35656)).toBe('35656');
    expect(limpiarTexto(0)).toBe('0');
    expect(limpiarTexto(12.5)).toBe('12.5');
  });

  test('cuenta y ruta: enteros, sin decimales ni notacion cientifica', () => {
    expect(limpiarEntero(8061234567)).toBe('8061234567');
    expect(limpiarEntero(8.061234567e9)).toBe('8061234567');
    expect(limpiarEntero(494065.0000001)).toBe('494065');
    expect(limpiarEntero('8061234567.0')).toBe('8061234567');
    expect(limpiarEntero('8.061234567E+09')).toBe('8061234567');
    expect(limpiarEntero(null)).toBe('-');
  });

  test('fechas: de Excel (con hora), texto d/m/aaaa o aaaa-mm-dd; vacio o basura es "-"', () => {
    expect(fecha(46281.35277777778)).toBe('16/09/2026');
    expect(fecha(46281)).toBe('16/09/2026');
    expect(fecha('26/8/2026')).toBe('26/08/2026');
    expect(fecha('26-08-26')).toBe('26/08/2026');
    expect(fecha('2026-08-26')).toBe('26/08/2026');
    expect(fecha('2026-08-26T10:00:00')).toBe('26/08/2026');
    expect(fecha(' 16/9/2026 ')).toBe('16/09/2026');
    for (const v of [null, '', '  -   -', 'sin fecha', '31/02/2026', '13/13/2026', 0, -5]) expect(fecha(v)).toBe('-');
    expect(formatoFecha(fechaDe(44819, true))).toBe('16/09/2026');
  });

  test('rango de fechas: del primero al ultimo, o la fecha sola', () => {
    expect(rangoDeFechas([fechaDe(46290.4), fechaDe(46286.3), null, fechaDe(46288)])).toBe('21/09/2026 al 25/09/2026');
    expect(rangoDeFechas([fechaDe(46286.3), fechaDe(46286.9)])).toBe('21/09/2026');
    expect(rangoDeFechas([null])).toBe('-');
  });

  test('el mes del periodo', () => {
    expect(mesDePeriodo('Octubre')).toBe(9);
    expect(mesDePeriodo(' octubre 2026')).toBe(9);
    expect(mesDePeriodo('Setiembre')).toBe(8);
    expect(mesDePeriodo('SEP')).toBe(8);
    expect(mesDePeriodo('Mayo')).toBe(4);
    expect(mesDePeriodo(2)).toBe(1);
    expect(mesDePeriodo(46281)).toBe(8);
    // El numero de mes escrito como texto, solo o con el anio ("10" daba enero: el dia 10 de Excel).
    for (const v of ['10', '10/2026', '10-2026', '2026-10', '2026/10']) expect(mesDePeriodo(v), v).toBe(9);
    // Lo que no dice un mes: el anio solo o un numero suelto (Excel los lee como un dia de 1900 o 1905).
    for (const v of ['', null, 'xx', '13', 13, '2026', 2026]) expect(mesDePeriodo(v), String(v)).toBe(null);
  });

  test('nombres de archivo: sin tildes, mayuscula inicial, lo demas a guion bajo', () => {
    expect(nombreDeArchivo('PEREZ ANA')).toBe('Perez_Ana');
    // El usuario, 2026-12-17: "que todos los informes usen la ñ, como viñas".
    expect(nombreDeArchivo('MUÑOZ IÑAKI')).toBe('Muñoz_Iñaki');
    expect(nombreDeArchivo('VIÑAS ÑANDÚ')).toBe('Viñas_Ñandu');
    expect(nombreDeArchivo('Peña,  josé / 2 ')).toBe('Peña_Jose_2');
    // Escrita en dos partes (n y la tilde aparte, como llega de algunos Excel), tambien.
    expect(nombreDeArchivo('VIN\u0303AS')).toBe('Viñas');
    expect(nombreDeArchivo('  ')).toBe('Sin_Nombre');
    expect(solapaEnArchivo('Octubre')).toBe('Octubre');
    expect(solapaEnArchivo('Semana 2/3')).toBe('Semana 2_3');
  });
});

// Una solapa como la da SheetJS (header: 1): un renglon de titulo, el encabezado y las filas.
const fila = (o: Record<string, unknown>): unknown[] => COLUMNAS_SEMANA.map((c) => o[c] ?? null);
const caso = (o: Record<string, unknown>): Record<string, unknown> => ({
  cuenta: 1234567890, Ruta: 123459, convenio: 'Uocra', tipomulta: 'Error de lectura', detallemulta: 'Error de estado en activa',
  fechaerror: 46280, estadoerr: 1000, ordenaterr: '06', fechapost: '18/9/2026', estadopost: 1100, tipomedi: 'MECANICO',
  observac: 'se multa por error_x000D_\r\nde lectura', ciclo: 'CB12', direccion: 'CALLE FALSA Nro:123', partido: 'Ombu', placa: '1000000-100', ...o,
});
const SEMANA: unknown[][] = [
  ['Errores de la semana', null],
  [...COLUMNAS_SEMANA, '$'],
  fila(caso({ lector: 990001, Nombre: 'PÉREZ ANA ', fechapenal: 46289.5 })),
  fila(caso({ lector: 990002, Nombre: 'GOMEZ LUIS', fechapenal: 46287.4, cuenta: 9.87654321e9 })),
  fila(caso({ lector: 990001, Nombre: 'PÉREZ ANA', fechapenal: 46286.3, Ruta: '555.0' })),
  fila(caso({ lector: 990003, Nombre: 'NUÑEZ JOSE', fechapenal: 46288, fechapost: '  -   -', estadopost: '-----' })),
  fila({ Nombre: 'SIN CUENTA', lector: 990009, fechapenal: 46288 }),
  [],
];
const ANUAL: unknown[][] = [
  ['cuenta', 'lector', 'periodo'],
  [1, 990001, 'Enero'],
  [2, 990001, 'Enero'],
  [3, 990001, 'Marzo'],
  [4, '990001', 'Mayo'],
  [5, 990002, 'Mayo'],
  [null, 990001, 'Mayo'],
  [6, 990099, 'Junio'],
];

describe('los informes', () => {
  const datos = armarInformes({ semana: SEMANA, anual: ANUAL, solapaSemana: 'Octubre', solapaAnual: 'acumulado 2026', hoy: new Date(2026, 9, 6, 15) });

  test('un informe por Nombre, ordenados por nombre, sin las filas sin cuenta', () => {
    expect(datos.casos).toBe(4);
    expect(datos.informes.map((i) => i.nombre)).toEqual(['GOMEZ LUIS', 'NUÑEZ JOSE', 'PÉREZ ANA']);
    // Como el informe de ejemplo del usuario: Apellido_Nombre_Errores_Bolson (el resto lo agrega el).
    expect(datos.informes.map((i) => i.archivo)).toEqual(['Gomez_Luis_Errores_Bolson.docx', 'Nuñez_Jose_Errores_Bolson.docx', 'Perez_Ana_Errores_Bolson.docx']);
    expect(datos.emision).toBe('06/10/2026');
    expect(datos.anio).toBe(2026);
    expect(datos.penalizaciones).toBe('21/09/2026 al 24/09/2026');
  });

  test('el anio es el de la solapa anual, aunque las penalizaciones sean del anterior; si no lo dice, el de la ultima', () => {
    // Su Excel del 24/12/2026: en "Enero 27" y "Acumulado 2027", todas las penalizaciones son de diciembre de 2026.
    const anio = (solapaAnual: string): number => armarInformes({ semana: SEMANA, anual: ANUAL, solapaSemana: 'Enero 27', solapaAnual, hoy: new Date(2028, 0, 4) }).anio;
    expect(anio('Acumulado 2027')).toBe(2027);
    expect(anio('Acumulado total')).toBe(2026);
  });

  test('los casos de un lector, por fechapenal y con los valores limpios', () => {
    const ana = datos.informes[2]!;
    expect(ana.legajo).toBe('990001');
    expect(ana.convenio).toBe('Uocra');
    expect(ana.penalizaciones).toBe('21/09/2026 al 24/09/2026');
    expect(ana.casos.map((c) => c.fechaPenal)).toEqual(['21/09/2026', '24/09/2026']);
    expect(ana.tipos).toEqual(['Error de lectura']);
    expect(ana.casos[0]).toMatchObject({ ruta: '555', cuenta: '1234567890', fechaError: '15/09/2026', fechaPost: '18/09/2026', estadoErr: '1000', ordenatErr: '06', observacion: 'se multa por error de lectura' });
    expect(datos.informes[0]!.casos[0]!.cuenta).toBe('9876543210');
    expect(datos.informes[1]!.casos[0]).toMatchObject({ fechaPost: '-', estadoPost: '-' });
    expect(datos.informes[1]!.penalizaciones).toBe('23/09/2026');
  });

  test('el acumulado: de la solapa anual por legajo y mes, de enero al ultimo mes con datos', () => {
    expect(datos.meses).toEqual(['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio']);
    // Los casos de la semana no se suman: ya estan en la anual. La fila sin cuenta no cuenta.
    expect(datos.informes[2]!.acumulado).toEqual([2, 0, 1, 0, 1, 0]);
    expect(datos.informes[2]!.total).toBe(4);
    expect(datos.informes[0]!.acumulado).toEqual([0, 0, 0, 0, 1, 0]);
    expect(datos.informes[1]!.total).toBe(0);
  });

  test('lo que no se puede contar se avisa: un mes que no se entiende, una fila sin lector y un lector sin legajo', () => {
    expect(datos.avisos).toEqual([]);
    const semana = [...SEMANA, fila(caso({ lector: null, Nombre: 'SIN LEGAJO UNO', fechapenal: 46288 }))];
    const d = armarInformes({ semana, anual: [...ANUAL, [7, 990001, 'xx'], [8, 990001, null], [9, null, 'Mayo']], solapaSemana: 'Octubre', solapaAnual: 'acumulado 2026' });
    expect(d.avisos).toEqual([
      'En la solapa «acumulado 2026» hay 2 filas que no se contaron, porque no se entiende su mes («xx», vacío).',
      'En la solapa «acumulado 2026» hay 1 fila que no se contó, porque no tiene lector.',
      'Sin legajo en la solapa «Octubre»: SIN LEGAJO UNO. En su Word, el acumulado del año va con un guion.',
    ]);
    // Los demas, como siempre; el que no tiene legajo, sin numeros (no con los de las filas sin lector).
    expect(d.informes.find((i) => i.legajo === '990001')!.total).toBe(4);
    expect(d.informes.find((i) => i.nombre === 'SIN LEGAJO UNO')).toMatchObject({ legajo: '-', acumulado: null, total: null });
  });

  test('si falta una columna, dice cual', () => {
    const sinPlaca = SEMANA.map((f) => f.slice(0, COLUMNAS_SEMANA.indexOf('placa')));
    expect(() => armarInformes({ semana: sinPlaca, anual: ANUAL, solapaSemana: 'Octubre', solapaAnual: 'acumulado 2026' })).toThrow(
      new ErrorDeDatos('En la solapa "Octubre" falta la columna "placa".'),
    );
    expect(() => armarInformes({ semana: SEMANA, anual: [['cuenta', 'Nombre']], solapaSemana: 'Octubre', solapaAnual: 'acumulado 2026' })).toThrow(
      'En la solapa "acumulado 2026" faltan las columnas "lector", "periodo".',
    );
  });
});

/** Que un XML este bien formado: cada etiqueta cerrada en orden y ningun & suelto. */
function bienFormado(xml: string): boolean {
  const pila: string[] = [];
  for (const [, cierre, nombre, resto] of xml.replace(/<\?xml[^>]*\?>/, '').matchAll(/<(\/?)([\w:]+)([^>]*)>/g)) {
    if (resto!.endsWith('/')) continue;
    if (!cierre) pila.push(nombre!);
    else if (pila.pop() !== nombre) return false;
  }
  return pila.length === 0 && !/&(?!(amp|lt|gt|quot|apos);)/.test(xml);
}

/** Lo que dice el documento, sin las etiquetas (los <w:t> de corrido, separados por un espacio). */
const textoDe = (xml: string): string => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(' ');

describe('el Word', () => {
  let JSZip: JSZipTipo & { loadAsync(b: Uint8Array): Promise<{ files: Record<string, unknown>; file(n: string): { async(t: 'string'): Promise<string>; async(t: 'uint8array'): Promise<Uint8Array> } } > };
  beforeAll(() => {
    // El mismo archivo que carga la pagina, como script comun (UMD: deja JSZip en globalThis).
    const ruta = fileURLToPath(new URL('../vendor/jszip-3.10.2.min.js', import.meta.url));
    runInThisContext(readFileSync(ruta, 'utf8'), { filename: ruta });
    JSZip = (globalThis as unknown as { JSZip: typeof JSZip }).JSZip;
  });

  const conCasos = (n: number, o: Record<string, unknown> = {}) => {
    const semana = [[...COLUMNAS_SEMANA], ...Array.from({ length: n }, (_, i) => fila(caso({ lector: 990001, Nombre: 'PÉREZ ANA', fechapenal: 46286 + i, ...o })))];
    return armarInformes({ semana, anual: ANUAL, solapaSemana: 'Octubre', solapaAnual: 'acumulado 2026', hoy: new Date(2026, 9, 6) });
  };
  const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64'));

  test('las partes del .docx, bien formadas; A4 apaisado con los margenes del script', () => {
    const d = conCasos(2);
    const partes = partesDelDocx(d, d.informes[0]!);
    expect(Object.keys(partes).sort()).toEqual([
      '[Content_Types].xml', '_rels/.rels', 'docProps/app.xml', 'docProps/core.xml',
      'word/_rels/document.xml.rels', 'word/_rels/header1.xml.rels', 'word/document.xml', 'word/footer1.xml', 'word/header1.xml', 'word/settings.xml', 'word/styles.xml',
    ]);
    for (const [nombre, xml] of Object.entries(partes)) expect(bienFormado(xml), nombre).toBe(true);
    const doc = partes['word/document.xml']!;
    expect(doc).toContain('<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>');
    expect(doc).toContain('w:top="680" w:right="794" w:bottom="850" w:left="794"');
  });

  test('lo que dice: datos del lector, acumulado, casos (con su detalle), detalle, observaciones y el pie', () => {
    const d = conCasos(2, { Nombre: 'NUÑEZ JOSÉ', detallemulta: null });
    const partes = partesDelDocx(d, d.informes[0]!, { elaboradoPor: ' Ana Gómez ' });
    const texto = textoDe(partes['word/document.xml']!);
    for (const t of [
      'Informe de errores de bolsón', 'Empresa contratista · Unidad de negocio Lecturas', 'LECTOR', 'NUÑEZ JOSÉ', 'LEGAJO DISTRIBUIDORA', '990001',
      'PERIODO Octubre', 'PENALIZACIONES DEL', '21/09/2026 al 22/09/2026', 'TOTAL DE ERRORES', 'ELABORADO POR Ana Gómez', 'FECHA DE EMISIÓN 06/10/2026',
      '1. Acumulado de errores de bolsón 2026', 'Período', 'Ene', 'Jun', 'Total', 'Errores',
      '2. Errores de la semana NUÑEZ JOSÉ · legajo 990001 · 2 caso(s)', 'Tipo de multa / Detalle', 'Observación', 'Dirección',
      'Error de lectura', 'CALLE FALSA Nro:123', 'Ombu', 'Tipos de multa: Error de lectura',
      '3. Detalle Caso 1 Caso 2 4. Observaciones Caso 1 *  Caso 2 *',
    ]) {
      expect(texto).toContain(t);
    }
    // Las conclusiones y las firmas ya no van: el ejemplo del usuario no las tiene.
    expect(texto).not.toContain('Firma');
    expect(texto).not.toContain('Conclusiones');
    // Sin importes; el detalle vacio es "-", como en el script.
    expect(texto).not.toContain('$');
    expect(texto).toContain('Error de lectura -');
    expect(textoDe(partes['word/footer1.xml']!)).toContain('Empresa contratista - Lecturas | Informe de errores de bolsón | Octubre');
    expect(partes['word/footer1.xml']).toContain('<w:instrText xml:space="preserve"> PAGE </w:instrText>');
  });

  test('un lector sin legajo: el acumulado con un guion en cada mes y en el total, sin el grafico', () => {
    const d = conCasos(1, { lector: null });
    const doc = partesDelDocx(d, d.informes[0]!)['word/document.xml']!;
    expect(textoDe(doc)).toContain('Jun Total Errores - - - - - - - 2. Errores de la semana');
    expect(doc).not.toContain('rIdGrafico');
    expect(partesDelDocx(conCasos(1), conCasos(1).informes[0]!)['word/document.xml']).toContain('rIdGrafico');
  });

  test('el encabezado de la tabla se repite en cada hoja; la seccion 2 va junta; detalle y observaciones en su hoja', () => {
    const d = conCasos(3);
    const doc = partesDelDocx(d, d.informes[0]!)['word/document.xml']!;
    expect(doc.split('<w:tblHeader/>').length - 1).toBe(1);
    // Ninguna fila se parte; todo "conservar con el siguiente" hasta la ultima fila de casos.
    const casos = doc.slice(doc.indexOf('2. Errores de la semana'), doc.indexOf('Tipos de multa'));
    const filas = casos.split('<w:tr>').slice(1).map((f) => f.slice(0, f.indexOf('</w:tr>')));
    expect(filas.length).toBe(1 + 1 + 3);
    expect(filas.slice(0, -1).every((f) => f.includes('<w:keepNext/>'))).toBe(true);
    expect(filas.at(-1)).not.toContain('<w:keepNext/>');
    expect(doc.split('<w:pageBreakBefore/>').length - 1).toBe(2);
    for (const t of ['3. Detalle', '4. Observaciones']) expect(doc.slice(doc.lastIndexOf('<w:p>', doc.indexOf(t)), doc.indexOf(t))).toContain('<w:pageBreakBefore/>');
    expect(textoDe(doc).split('Caso ').length - 1).toBe(6);
    // El logo, en el encabezado de cada hoja.
    expect(doc).toContain('<w:headerReference w:type="default" r:id="rIdEncabezado"/>');
  });

  test('los textos raros quedan escapados y sin caracteres de control', () => {
    const d = conCasos(1, { observac: 'A & B <foto> "ok"\u0007', Nombre: 'O\'NEIL & CIA' });
    const partes = partesDelDocx(d, d.informes[0]!);
    for (const xml of Object.values(partes)) expect(bienFormado(xml)).toBe(true);
    expect(partes['word/document.xml']).toContain('A &amp; B &lt;foto&gt; "ok"');
    expect(partes['word/document.xml']).not.toContain('\u0007');
    expect(d.informes[0]!.archivo).toBe('O_Neil_Cia_Errores_Bolson.docx');
  });

  test('el .docx es un zip con todas sus partes, el grafico y el logo', async () => {
    const d = conCasos(1);
    const bytes = await crearDocx(JSZip, d, d.informes[0]!, PNG);
    expect(Buffer.from(bytes.subarray(0, 2)).toString()).toBe('PK');
    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files)).toContain('word/media/grafico.png');
    expect(Object.keys(zip.files)).toContain('word/document.xml');
    expect(await zip.file('word/_rels/document.xml.rels')!.async('string')).toContain('Target="media/grafico.png"');
    expect(await zip.file('word/_rels/header1.xml.rels')!.async('string')).toContain('Target="media/logo.jpeg"');
    const logo = await zip.file('word/media/logo.jpeg')!.async('uint8array');
    expect([logo[0], logo[1], logo[2]]).toEqual([0xff, 0xd8, 0xff]);
  });
});

describe('la pantalla (generar.ts, la de la pagina y la de la pestana)', () => {
  test('las solapas por defecto: la ultima de mes y el ultimo acumulado, o la ultima y la primera', () => {
    expect(solapasPorDefecto(['Hoja1', 'acumulado 2026', 'Septiembre', 'Octubre'])).toEqual({ semana: 'Octubre', semanas: ['Octubre', 'Septiembre'], anual: 'acumulado 2026' });
    expect(solapasPorDefecto(['acumulado 2025', 'acumulado 2027', 'Hoja1', 'Diciembre'])).toEqual({ semana: 'Diciembre', semanas: ['Diciembre'], anual: 'acumulado 2027' });
    expect(solapasPorDefecto(['A', 'B'])).toEqual({ semana: 'B', semanas: ['B'], anual: 'A' });
    // Su Excel del 24/12/2026: los dos acumulados y los meses con el anio (y una "TEne" atras, como la "TNov").
    expect(solapasPorDefecto(['Acumulado total', 'acumulado 2026', 'Acumulado 2027', 'Ene 26', 'Noviembre 26', 'TNov', 'Diciembre 26', 'Enero 27', 'TEne'])).toEqual({
      semana: 'Enero 27', semanas: ['Enero 27', 'Diciembre 26', 'Noviembre 26'], anual: 'Acumulado 2027',
    });
  });

  test('la semana por defecto: la ultima solapa con nombre de mes (no "oct" ni "TOct"); si no hay, la ultima', () => {
    expect(solapasPorDefecto(['Hoja1', 'acumulado 2026', 'oct', 'nov', 'dic', 'TOct', 'Octubre', 'Noviembre', 'Hoja3'])).toEqual({ semana: 'Noviembre', semanas: ['Noviembre', 'Octubre'], anual: 'acumulado 2026' });
  });

  test('el zip, el tipo de archivo y el tamano', () => {
    expect(nombreDelZip('Octubre')).toBe('informes_Octubre.zip');
    expect(nombreDelZip('Octubre', '05-10 al 15-10')).toBe('Errores_Bolson_05-10 al 15-10.zip');
    expect(esExcel('Acumulado.XLSX') && esExcel('a.xlsm') && !esExcel('a.xls') && !esExcel('a.csv')).toBe(true);
    expect(tamanoLegible(8702034)).toBe('8,3 MB');
    expect(tamanoLegible(500)).toBe('1 KB');
  });
});

/*
 * El Excel de cada caso ("Reporte de lecturas por Cuenta" del portal), como
 * los del usuario: la hoja Lecturas (con las columnas que el ocultaba) y la
 * de Ordenativos. Datos inventados, con la forma de su caso de ejemplo.
 */
const TITULOS_LECTURAS = ['Código', 'Lector', 'N° Legajo', 'Tipo Actividad', 'Origen Lectura', 'Fecha Lectura', 'TPL', 'Número Medidor', 'Tipo Medidor', 'Cuenta', 'Cliente', 'Calle', 'Número', 'Piso', 'Dpto', 'Entre calle 1', 'Entre calle 2', 'Localidad', 'Ciclo', 'Recorrido', 'Nuevo Recorrido', 'Contratista', 'Pto. Servicio', 'Ruta', 'Densidad Ruta', 'Zona', 'Tarifa', 'Modo Lectura', 'Consulta Lect. Ant.', 'KWH', 'KWH2', 'KVARH', 'ICM', 'Latitud', 'Longitud'];
const lectura = (legajo: number, nombre: string, fecha: string, kwh: number | null, o: Record<string, unknown> = {}): unknown[] => {
  const v: Record<string, unknown> = {
    Código: legajo, Lector: nombre, 'N° Legajo': legajo, 'Tipo Actividad': 'lectura', 'Origen Lectura': 'TPL', 'Fecha Lectura': fecha, TPL: 1038, 'Número Medidor': '1000000-100', 'Tipo Medidor': 'ME1NUM',
    Cuenta: 1234567890, Cliente: 'CLIENTE INVENTADO', Calle: 'CALLE FALSA', Número: 123, Ciclo: 'CB25', Recorrido: 8690, Contratista: 'cont', Ruta: 125720, Zona: 'OMBU', Tarifa: 'T1R', 'Modo Lectura': 'M', 'Consulta Lect. Ant.': 'No', KWH: kwh, Latitud: '-34.6', Longitud: '-58.6', ...o,
  };
  return TITULOS_LECTURAS.map((t) => v[t] ?? null);
};
const LECTURAS = [
  TITULOS_LECTURAS,
  lectura(990001, 'PEREZ ANA', '02-10-2026 08:45:11', 58765),
  lectura(990002, 'GOMEZ LUIS', '06-05-2026 12:16:08', 57614),
  lectura(990001, 'PEREZ ANA', '15-09-2026 09:02:11', 58866),
  lectura(990003, 'DIAZ EVA', '04-06-2026 08:27:53', 57868),
  lectura(990004, 'OTRO', '08-10-2026 13:35:49', 58803, { 'Tipo Actividad': 'LECT - Recupero de Lectura (sin puesta a cero) BOLSON' }),
];
const ORDENATIVOS = [
  ['N° Placa', 'Fecha Lectura', 'Ordenativo', 'Orden', 'Desc. Dato', 'Valor'],
  ['1000000-100', '15-09-2026 09:02:11', 6, 1, null, null],
  ['1000000-100', '08-10-2026 13:35:49', '99', 1, 'texto_adicional', 'Vec....2200001. 162'],
  ['1000000-100', '02-10-2026 08:45:11', '06', 1, null, null],
];

describe('el Excel de cada caso (historial.ts)', () => {
  const h = leerHistorial('Reporte de lecturas por Cuenta_20261016-1234567890.xlsx', LECTURAS, ORDENATIVOS)!;
  const caso = { cuenta: '1234567890', placa: '1000000-100', fechaError: '15/09/2026', tipoMulta: 'Error de lectura' };

  test('la fecha y hora del portal, de Excel o con el anio corto', () => {
    expect(instante('03-09-2026 09:02:11')).toBeCloseTo(46268 + (9 * 3600 + 2 * 60 + 11) / 86400, 6);
    expect(instante('3/9/26 9:02')).toBeCloseTo(46268 + (9 * 60 + 2) / 1440, 6);
    expect(instante(46268.5)).toBe(46268.5);
    expect(instante('')).toBeNull();
    expect(instante('sin fecha')).toBeNull();
  });

  test('se lee: sus cuentas y placas; no es de un caso si no tiene la hoja Lecturas con Fecha Lectura y Cuenta', () => {
    expect([...h.cuentas]).toEqual(['1234567890']);
    expect([...h.placas]).toEqual(['1000000-100']);
    expect(leerHistorial('x.xlsx', [['cuenta', 'fechapenal'], [1, 2]], null)).toBeNull();
    expect(leerHistorial('x.xlsx', [TITULOS_LECTURAS], null)).toBeNull();
  });

  test('cada caso, su Excel: por la cuenta (si no, la placa); de dos, el de la lectura mas nueva', () => {
    const viejo = leerHistorial('viejo.xlsx', LECTURAS.slice(0, 3), null)!;
    expect(historialDeCaso([viejo, h], caso)).toBe(h);
    expect(historialDeCaso([h, viejo], caso)).toBe(h);
    expect(historialDeCaso([h], { cuenta: '999', placa: '1000000-100' })).toBe(h);
    expect(historialDeCaso([h], { cuenta: '999', placa: '-' })).toBeNull();
  });

  test('Detalle: las columnas que el usuario dejaba a la vista, por fecha, y el Consumo (lo leido menos la lectura anterior)', () => {
    const { detalle } = tablasDelCaso(h, caso, '990001');
    expect(detalle.titulos.map((t) => t.texto)).toEqual(['Lector', 'N° Legajo', 'Tipo Actividad', 'Fecha Lectura', 'Número Medidor', 'Cuenta', 'Cliente', 'Calle', 'Número', 'Ciclo', 'Recorrido', 'Ruta', 'Zona', 'Tarifa', 'Modo Lectura', 'Consulta Lect. Ant.', 'KWH', 'Consumo']);
    expect(detalle.titulos.at(-1)).toEqual({ texto: 'Consumo', rojo: true });
    const col = (t: string): string[] => detalle.filas.map((f) => f[detalle.titulos.findIndex((x) => x.texto === t)]!.texto);
    expect(col('Fecha Lectura')).toEqual(['06-05-2026 12:16:08', '04-06-2026 08:27:53', '15-09-2026 09:02:11', '02-10-2026 08:45:11', '08-10-2026 13:35:49']);
    expect(col('Consumo')).toEqual(['', '254', '998', '-101', '38']);
    expect(col('Cuenta')[0]).toBe('1234567890');
  });

  test('la lectura del error, en amarillo una sola celda (el consumo en un error de lectura); lector y fecha en negrita; y el codigo de sus ordenativos', () => {
    const t = tablasDelCaso(h, caso, '990001');
    expect(t.marcada).toBe(true);
    const fila = t.detalle.filas[2]!;
    const en = (titulo: string) => fila[t.detalle.titulos.findIndex((x) => x.texto === titulo)]!;
    expect(en('Lector')).toMatchObject({ texto: 'PEREZ ANA', negrita: true });
    expect(en('Lector').amarillo).toBeUndefined();
    expect(en('Fecha Lectura')).toMatchObject({ negrita: true });
    expect(en('Consumo')).toMatchObject({ texto: '998', amarillo: true, negrita: true, rojo: true });
    // El usuario, 2026-12-01: "que no pinten todas las celdas amarillas sino una sola".
    expect(t.detalle.filas.flat().filter((c) => c.amarillo).length).toBe(1);
    // Observaciones: la hoja entera, por fecha; el codigo con sus dos cifras; de la del error, solo el codigo en amarillo.
    expect(t.observaciones!.titulos.map((x) => x.texto)).toEqual(['N° Placa', 'Fecha Lectura', 'Ordenativo', 'Orden', 'Desc. Dato', 'Valor']);
    expect(t.observaciones!.filas.map((f) => `${f[1]!.texto} ${f[2]!.texto}${f[2]!.amarillo ? ' *' : ''}`)).toEqual(['15-09-2026 09:02:11 06 *', '02-10-2026 08:45:11 06', '08-10-2026 13:35:49 99']);
    expect(t.observaciones!.filas.flat().filter((c) => c.amarillo).length).toBe(1);
    expect(t.observaciones!.filas[0]!.every((c) => c.negrita)).toBe(true);
    // Un error de observacion: la fecha, sin el consumo.
    const obs = tablasDelCaso(h, { ...caso, tipoMulta: 'Observación no/mal inf' }, '990001');
    const pintadas = obs.detalle.filas[2]!.flatMap((c, k) => (c.amarillo ? [obs.detalle.titulos[k]!.texto] : []));
    expect(pintadas).toEqual(['Fecha Lectura']);
    // Lo amarillo, siempre en negrita.
    for (const x of [t, obs]) expect([...x.detalle.filas, ...x.observaciones!.filas].flat().filter((c) => c.amarillo).every((c) => c.negrita)).toBe(true);
    // Sin marcar: nada en amarillo.
    const sin = tablasDelCaso(h, caso, '990001', { marcar: false });
    expect([...sin.detalle.filas, ...sin.observaciones!.filas].flat().some((c) => c.amarillo)).toBe(false);
  });

  test('si el Excel del caso trae celdas pintadas, en amarillo y negrita van esas y nada mas (en Observaciones, su fila entera)', () => {
    // Pintadas a mano: el KWH de la lectura del 02/10 (renglon 1 de la matriz) y el codigo 06 del 02/10 (renglon 3 de Ordenativos).
    const iKwh = TITULOS_LECTURAS.indexOf('KWH');
    const pint = leerHistorial('p.xlsx', LECTURAS, ORDENATIVOS, false, { lecturas: [undefined, [iKwh]], ordenativos: [undefined, undefined, undefined, [2]] })!;
    const t = tablasDelCaso(pint, caso, '990001');
    expect(t.marcada).toBe(true);
    const amarillas = (tabla: { titulos: { texto: string }[]; filas: { texto: string; amarillo?: boolean }[][] }) =>
      tabla.filas.flatMap((f) => f.flatMap((c, k) => (c.amarillo ? [`${tabla.titulos[k]!.texto}=${c.texto}`] : [])));
    expect(amarillas(t.detalle)).toEqual(['KWH=58765']);
    // El usuario, 2026-12-14: "que se marque toda la fila en amarillo, no solo donde hay texto".
    expect(amarillas(t.observaciones!)).toEqual(['N° Placa=1000000-100', 'Fecha Lectura=02-10-2026 08:45:11', 'Ordenativo=06', 'Orden=1', 'Desc. Dato=', 'Valor=']);
    // El usuario, 2026-12-14: "que se marquen en negrita las celdas pintadas de amarillo"; las demas, no.
    for (const tabla of [t.detalle, t.observaciones!]) expect(tabla.filas.flat().filter((c) => c.amarillo).every((c) => c.negrita)).toBe(true);
    expect(t.observaciones!.filas.flat().filter((c) => !c.amarillo).some((c) => c.negrita)).toBe(false);
    // La lectura del error ya no se marca aparte (ni en negrita).
    expect(t.detalle.filas[2]!.some((c) => c.negrita && !c.rojo)).toBe(false);
    // Sin marcar, tampoco las pintadas.
    expect(tablasDelCaso(pint, caso, '990001', { marcar: false }).detalle.filas.flat().some((c) => c.amarillo)).toBe(false);
    // Una celda vacia pintada no cuenta; una hoja con casi todo pintado es su formato, no lo marcado.
    const vacia = leerHistorial('v.xlsx', LECTURAS, null, false, { lecturas: [undefined, [TITULOS_LECTURAS.indexOf('Piso')]] })!;
    expect(tablasDelCaso(vacia, caso, '990001').detalle.filas.flat().filter((c) => c.amarillo).length).toBe(1);
    const toda = leerHistorial('t.xlsx', LECTURAS, null, false, { lecturas: LECTURAS.map(() => [0]) })!;
    expect(tablasDelCaso(toda, caso, '990001').detalle.filas.flat().filter((c) => c.amarillo).map((c) => c.texto)).toEqual(['998']);
  });

  test('si el Excel ya trae el Consumo del usuario, va ese; KWH2 / KVARH / ICM solo si tienen algo', () => {
    const titulos = [...TITULOS_LECTURAS.slice(0, 30), 'Consumo', ...TITULOS_LECTURAS.slice(30)];
    const conConsumo = LECTURAS.map((f, i) => (i === 0 ? titulos : [...f.slice(0, 30), i === 1 ? 'mio' : null, ...f.slice(30)]));
    conConsumo[2]![titulos.indexOf('KVARH')] = 22029;
    const t = tablasDelCaso(leerHistorial('a.xlsx', conConsumo, null)!, caso, '990001');
    expect(t.detalle.titulos.map((x) => x.texto).slice(-3)).toEqual(['KWH', 'Consumo', 'KVARH']);
    expect(t.detalle.filas.map((f) => f.at(-2)!.texto)).toContain('mio');
    expect(t.observaciones).toBeNull();
  });

  test('los avisos: sin su Excel, o sin una lectura de la fecha error', () => {
    const t = tablasDelCaso(h, { ...caso, fechaError: '01/01/2026' }, '990001');
    expect(t.marcada).toBe(false);
    expect(avisosDeCasos('PEREZ ANA', [{ cuenta: '1', fechaError: '15/09/2026' }, { cuenta: '1234567890', fechaError: '01/01/2026' }], [null, t], true)).toEqual([
      'PEREZ ANA, caso 1 (cuenta 1): no está su Excel; Detalle y Observaciones quedan en blanco para pegar.',
      'PEREZ ANA, caso 2 (cuenta 1234567890): en Reporte de lecturas por Cuenta_20261016-1234567890.xlsx no hay una lectura del 01/01/2026 (la fecha error): sale sin amarillo.',
    ]);
    expect(avisosDeCasos('PEREZ ANA', [{ cuenta: '1234567890', fechaError: '01/01/2026' }], [t], false)).toEqual([]);
  });

  test('las fechas del nombre: de la primera a la ultima fechapenal de la solapa', () => {
    expect(periodoParaNombre([fechaDe(46310.4), fechaDe(46300), null, fechaDe(46305)])).toBe('05-10 al 15-10');
    expect(periodoParaNombre([fechaDe(46300), fechaDe(46300.9)])).toBe('05-10');
    expect(periodoParaNombre([null])).toBe('');
    expect(archivoConPeriodo('Perez_Ana_Errores_Bolson.docx', '05-10 al 15-10')).toBe('Perez_Ana_Errores_Bolson_05-10 al 15-10.docx');
    expect(archivoConPeriodo('Perez_Ana_Errores_Bolson.docx', '  ')).toBe('Perez_Ana_Errores_Bolson.docx');
    expect(archivoConPeriodo('A.docx', '05/10 al 15/10')).toBe('A_05-10 al 15-10.docx');
  });

  test('en el Word: Detalle y Observaciones con sus tablas (titulos grises, la del error en amarillo); sin su Excel, el renglon para pegar', () => {
    const datos = armarInformes({ semana: SEMANA, anual: ANUAL, solapaSemana: 'Octubre', solapaAnual: 'acumulado 2026', hoy: new Date(2026, 9, 6) });
    const ana = datos.informes[2]!;
    const tablas = [tablasDelCaso(h, ana.casos[0]!, ana.legajo), null];
    const doc = partesDelDocx(datos, ana, { casos: tablas })['word/document.xml']!;
    expect(bienFormado(doc)).toBe(true);
    const detalle = doc.slice(doc.indexOf('3. Detalle'), doc.indexOf('4. Observaciones'));
    expect(textoDe(detalle)).toContain('Lector');
    expect(textoDe(detalle)).toContain('CLIENTE INVENTADO');
    expect(detalle).toContain('w:fill="8C8C8C"');
    expect(detalle).toContain('w:fill="FFFF00"');
    // La celda amarilla, con su texto en negrita.
    const amarillas = [...doc.matchAll(/w:fill="FFFF00".*?<\/w:tc>/g)].map((m) => m[0]);
    expect(amarillas.length).toBeGreaterThan(0);
    expect(amarillas.every((c) => c.includes('<w:b/>'))).toBe(true);
    expect(detalle.split('<w:tbl>').length - 1).toBe(1);
    const obs = doc.slice(doc.indexOf('4. Observaciones'));
    expect(textoDe(obs)).toContain('texto_adicional');
    expect(obs.split('<w:tbl>').length - 1).toBe(1);
    // Los anchos de las lecturas: a todo el ancho de la hoja, sin cortar numeros ni fechas.
    const anchos = anchosDelExcel(tablas[0]!.detalle, 6.5, true);
    expect(anchos.reduce((a, b) => a + b, 0)).toBe(16838 - 794 * 2);
    expect(anchos[3]).toBeGreaterThan(anchos[1]!);
  });
});

describe('el grafico', () => {
  /** Un contexto de canvas que anota lo que se dibuja. */
  function contexto(): Lienzo & { textos: string[]; barras: number[] } {
    const textos: string[] = [];
    const barras: number[] = [];
    const nada = (): void => {};
    const ctx = {
      textos,
      barras,
      fillStyle: '' as Lienzo['fillStyle'],
      strokeStyle: '' as Lienzo['strokeStyle'],
      lineWidth: 1,
      font: '',
      textAlign: 'start' as CanvasTextAlign,
      textBaseline: 'alphabetic' as CanvasTextBaseline,
      save: nada, restore: nada, scale: nada, beginPath: nada, moveTo: nada, lineTo: nada, stroke: nada,
      fillRect(_x: number, _y: number, _w: number, h: number): void {
        if (ctx.fillStyle === '#1F3A5F') barras.push(h);
      },
      strokeRect: nada,
      fillText: (t: string): void => {
        textos.push(t);
      },
    };
    return ctx;
  }

  test('una barra por mes, con su numero y su nombre; el eje de 0 al maximo + 2', () => {
    const ctx = contexto();
    dibujarGrafico(ctx, ['Enero', 'Febrero', 'Marzo'], [0, 8, 4], 1);
    expect(ctx.barras.length).toBe(3);
    expect(ctx.barras[0]).toBe(0);
    expect(ctx.barras[1]).toBeGreaterThan(ctx.barras[2]!);
    expect(ctx.textos).toEqual(expect.arrayContaining(['0', '8', '4', 'Enero', 'Febrero', 'Marzo', '10']));
    // Maximo 8: el eje va de a 2 (0, 2, ... 10).
    expect(ctx.textos).not.toContain('9');
    const chico = contexto();
    dibujarGrafico(chico, ['Enero'], [3], 1);
    expect(chico.textos).toEqual(expect.arrayContaining(['1', '2', '3', '4', '5']));
  });
});
