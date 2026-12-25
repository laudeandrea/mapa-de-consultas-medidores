import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInThisContext } from 'node:vm';
import { beforeAll, describe, expect, test } from 'vitest';
import { apellidoYNombre, armarAuditorias, COLUMNAS_AUDITORIA, esColumnaAuditor, medidoresDe, excedido, maximoTexto, nombreDePersona, ordenativosDe, periodoDe, porcentajeTexto, resultadoDe, SolapaVacia, solapasPorDefecto, textoDeError, tipoDeError, zipDeAuditorias } from '../src/pestanas/informes/auditoria/datos';
import { crearDocxAuditoria, hojasDelExcel, partesAuditoria } from '../src/pestanas/informes/auditoria/docx';
import type { HojaDeError } from '../src/pestanas/informes/auditoria/docx';
import { casosDeFotos, detalleDe, fotosDeAuditorias, leerNombreDeFoto, observacionesDe, ordenativosDeCaso } from '../src/pestanas/informes/auditoria/fotos';
import { ErrorDeDatos } from '../src/pestanas/informes/bolson/datos';
import type { JSZip as JSZipTipo } from '../src/pestanas/informes/librerias';

/*
 * Los informes de auditoria interna (pestana Auditoria interna): leer el
 * Excel de las auditorias (una fila por tipo de error) y armar el Word de
 * cada una, como el ejemplo del usuario. Con datos inventados.
 */

/** Una fila del Excel, en el orden de COLUMNAS_AUDITORIA (las fechas como numero de serie, como las da SheetJS). */
const fila = (o: Partial<Record<string, unknown>> = {}): unknown[] => {
  const base: Record<string, unknown> = {
    LEGAJO: 99001,
    'APELLIDO Y NOMBRES': 'PÉREZ ANA MARÍA',
    DISTRIBUIDORA: 990001,
    'Fecha realizada': 46283, // 18/09/2026
    Ruta: 132000,
    Muestra: 200,
    Errores: 1,
    Ordenativo: 'no inf 40-47',
    'Fecha Auditoria': 46293, // 28/09/2026
  };
  return COLUMNAS_AUDITORIA.map((c) => ({ ...base, ...o })[c] ?? null);
};
const matriz = (filas: unknown[][]): unknown[][] => [[...COLUMNAS_AUDITORIA, '%', 'CANT'], ...filas];

describe('auditorias: los datos', () => {
  test('el periodo sale de la solapa o del nombre del archivo', () => {
    expect(periodoDe('Auditorias 16-09 al 15-10')).toEqual({ periodo: 'OCTUBRE', rango: '16-09 al 15-10' });
    expect(periodoDe('Auditorias 1/10 al 31/10')).toEqual({ periodo: 'OCTUBRE', rango: '01-10 al 31-10' });
    expect(periodoDe('Auditorias_Internas_Octubre.xlsx')).toEqual({ periodo: 'OCTUBRE', rango: '16-09 al 15-10' });
    expect(periodoDe('Hoja1')).toEqual({ periodo: '', rango: '' });
    // Las solapas del acumulado del usuario: el mes abreviado, y su periodo del 16 del mes anterior al 15 (2026-12-24).
    expect(periodoDe('Oct int 26')).toEqual({ periodo: 'OCTUBRE', rango: '16-09 al 15-10' });
    expect(periodoDe('Sep int 26')).toEqual({ periodo: 'SEPTIEMBRE', rango: '16-08 al 15-09' });
    expect(periodoDe('Nov int 26')).toEqual({ periodo: 'NOVIEMBRE', rango: '16-10 al 15-11' });
    expect(periodoDe('Ene Int 27')).toEqual({ periodo: 'ENERO', rango: '16-12 al 15-01' });
    expect(periodoDe('Feb Int 26 ')).toEqual({ periodo: 'FEBRERO', rango: '16-01 al 15-02' });
    expect(periodoDe('Set int 26').periodo).toBe('SEPTIEMBRE');
    expect(periodoDe('Ene Int').periodo).toBe('ENERO');
    expect(periodoDe('Dic int 26').periodo).toBe('DICIEMBRE');
    expect(periodoDe('Acumulado control de Calidad hasta 2026 16.10.xlsx')).toEqual({ periodo: '', rango: '' });
    expect(solapasPorDefecto(['Resumen', 'Auditorías 16-09 al 15-10'])).toEqual(['Auditorías 16-09 al 15-10']);
    expect(solapasPorDefecto(['Hoja1', 'Hoja2'])).toEqual(['Hoja1']);
    expect(solapasPorDefecto([])).toEqual([]);
  });

  test('de entrada, la solapa mensual de auditorias internas mas reciente', () => {
    // Como las solapas del acumulado del usuario (2026-10-17): las de 2025 sin anio, las cruzadas, los totales y el mes
    // que recien empieza (vacio); antes se elegia "Auditor Cruzadas", la primera que decia "audit".
    const solapas = ['Ene Int', 'Oct int', 'Dic int', 'Total Internas', 'Datos Internas', 'Ene Int 26', 'Feb Int 26 ', 'Ene Cruz', 'Mar Int 26', 'Sep int 26', 'Oct int 26', 'Nov int 26', 'Auditor Cruzadas', 'Auditor Internas', 'Septiembre C 26', 'Octubre C 26'];
    expect(solapasPorDefecto(solapas)).toEqual(['Nov int 26', 'Oct int 26', 'Sep int 26']);
    expect(solapasPorDefecto(['Ene Int', 'Oct int', 'Dic int', 'Total Internas'])).toEqual(['Dic int', 'Oct int', 'Ene Int']);
    expect(solapasPorDefecto(['Septiembre internas', 'Octubre internas 2026'])).toEqual(['Octubre internas 2026', 'Septiembre internas']);
  });

  test('una solapa vacia (el mes que recien empieza) es SolapaVacia; la tabla dinamica de abajo no es una auditoria', () => {
    expect(() => armarAuditorias({ solapa: 'Nov int 26', matriz: matriz([]) })).toThrow(SolapaVacia);
    expect(() => armarAuditorias({ solapa: 'Dic int 26', matriz: [] })).toThrow(SolapaVacia);
    expect(() => armarAuditorias({ solapa: 'Mal', matriz: [['Otra cosa']] })).toThrow(ErrorDeDatos);
    expect(() => armarAuditorias({ solapa: 'Mal', matriz: [['Otra cosa']] })).not.toThrow(SolapaVacia);
    // Como enero y febrero de 2026 del acumulado: unas filas vacias y una tabla dinamica con la suma por lector.
    const vacia = COLUMNAS_AUDITORIA.map(() => null);
    const d = armarAuditorias({
      solapa: 'Ene Int 26',
      matriz: matriz([
        fila({ LEGAJO: 1, 'APELLIDO Y NOMBRES': 'UNO LECTOR', Errores: 2, Ordenativo: 'no inf 24' }),
        fila({ LEGAJO: 1, 'APELLIDO Y NOMBRES': 'UNO LECTOR', Errores: 1, Ordenativo: 'mal inf 31' }),
        fila({ LEGAJO: 2, 'APELLIDO Y NOMBRES': 'DOS LECTOR', Errores: 0, Ordenativo: '-' }),
        vacia,
        [null, 'Etiquetas de fila', 'Suma de Errores'],
        [null, 'UNO LECTOR', 3],
        [null, 'DOS LECTOR', 0],
        [null, 'Total general', 3],
      ]),
    });
    expect(d.periodo).toBe('ENERO');
    expect(d.auditorias.map((a) => [a.nombre, a.total])).toEqual([['Uno Lector', 3], ['Dos Lector', 0]]);
  });

  test('el texto, la clase y los codigos de cada error', () => {
    expect(textoDeError('no inf 40-47')).toBe('No informa 40-47');
    expect(textoDeError('no inf 40 - se coloca 45')).toBe('No informa 40, se coloca 45');
    expect(textoDeError('mal inf 31 va 32')).toBe('Mal informa 31, va 32');
    expect(textoDeError('mal inf 531')).toBe('Mal informa 531');
    expect(tipoDeError('no inf 24')).toBe('omision');
    expect(tipoDeError('mal inf 531')).toBe('mal');
    expect(tipoDeError('Error de lectura')).toBe('lectura');
    // La columna "Tipo de error"; y lo que no es ninguno de los tres, null (no hay "otro").
    expect(['Omisión', 'Mal informado', 'Error de lectura'].map(tipoDeError)).toEqual(['omision', 'mal', 'lectura']);
    expect([null, '-', '24', 'mal estado', 'Foto borrosa'].map(tipoDeError)).toEqual([null, null, null, null, null]);
    expect(ordenativosDe('no inf 40-47')).toBe('40-47');
    expect(ordenativosDe('no inf 40 - se coloca 45')).toBe('40-45');
    expect(ordenativosDe('mal inf 32 va 531')).toBe('32 (va 531)');
    expect(ordenativosDe('Foto borrosa')).toBe('-');
    expect(nombreDePersona('PÉREZ ANA MARÍA')).toBe('Pérez Ana María');
    // Para los resumenes, el apellido (con "D'", "De la" y el doble con -ez) y el primer nombre.
    const cortos = { 'Pérez Ana María': 'Pérez Ana', 'Gomez Luis': 'Gomez Luis', "D' Angelo Luis Juan": "D' Angelo Luis", 'De La Cruz Ana Maria': 'De La Cruz Ana', 'Lopez Gomez Luis Juan': 'Lopez Gomez Luis', 'Lopez Gomez': 'Lopez Gomez', 'Perez': 'Perez', '': '' };
    expect(Object.keys(cortos).map(apellidoYNombre)).toEqual(Object.values(cortos));
  });

  test('una auditoria por lector, ruta y fechas; los errores sumados y el porcentaje con la muestra', () => {
    const d = armarAuditorias({
      solapa: 'Auditorias 16-09 al 15-10',
      matriz: matriz([
        fila({ Errores: 1, Ordenativo: 'no inf 40-47' }),
        fila({ Errores: 2, Ordenativo: 'no inf 40 - se coloca 45' }),
        // Otro lector, auditado antes: va primero.
        fila({ LEGAJO: 99002, 'APELLIDO Y NOMBRES': 'GOMEZ LUIS', Ruta: 140000, Muestra: 400, Errores: 2, Ordenativo: 'mal inf 531', 'Fecha Auditoria': 46290 }),
        // Un renglon vacio no cuenta.
        COLUMNAS_AUDITORIA.map(() => null),
      ]),
    });
    expect(d.periodo).toBe('OCTUBRE');
    expect(d.rango).toBe('16-09 al 15-10');
    expect(d.errores).toBe(5);
    expect(d.lectores).toBe(2);
    expect(d.auditorias.map((a) => a.nombre)).toEqual(['Gomez Luis', 'Pérez Ana María']);
    const ana = d.auditorias[1]!;
    expect(ana).toMatchObject({ legajoEmpresa: '99001', legajoDistribuidora: '990001', fechaLectura: '18/09/2026', fechaAuditoria: '28/09/2026', ruta: '132000', muestra: 200, total: 3 });
    expect(ana.porcentaje).toBeCloseTo(0.015);
    expect(ana.archivo).toBe('Perez_Ana_Maria_Auditoria_Interna_Ruta_132000_28-09-2026.docx');
    expect(porcentajeTexto(ana.porcentaje)).toBe('1,50%');
    expect(excedido(ana, 1)).toBe(true);
    expect(excedido(ana, 1.5)).toBe(false);
    expect(maximoTexto(1)).toBe('1%');
    expect(maximoTexto(1.5)).toBe('1,5%');
    expect(zipDeAuditorias('OCTUBRE')).toBe('Auditorias_Internas_Octubre.zip');
  });

  test('el auditor de cada ruta, si el Excel tiene la columna (el usuario, 2026-12-10); si no, vacio', () => {
    for (const t of ['Auditor', 'AUDITOR', 'Auditora', 'Auditor/a', 'Nombre del auditor', 'Auditado por', 'Auditó']) expect(esColumnaAuditor(t)).toBe(true);
    for (const t of ['Fecha Auditoria', 'Auditoria', 'Auditorias', 'LEGAJO']) expect(esColumnaAuditor(t)).toBe(false);
    const con = (filas: unknown[][]): unknown[][] => [[...COLUMNAS_AUDITORIA, 'Auditor'], ...filas];
    const d = armarAuditorias({
      solapa: 'Oct int 26',
      matriz: con([
        [...fila({ Errores: 1 }), 'MARTINEZ JORGE'],
        // Celdas combinadas: la fila de abajo es de la misma auditoria, y sin auditor.
        [...COLUMNAS_AUDITORIA.map((c) => (c === 'Errores' ? 2 : c === 'Ordenativo' ? 'mal inf 31 va 32' : null)), null],
        // Otra auditoria con el auditor solo en la segunda fila.
        [...fila({ Ruta: 140000 }), null],
        [...fila({ Ruta: 140000, Ordenativo: 'no inf 24' }), 'Lopez Carla'],
        // Y una sin auditor.
        [...fila({ Ruta: 150000 }), ''],
      ]),
    });
    expect(d.auditorias.map((a) => [a.ruta, a.auditor, a.total])).toEqual([
      ['132000', 'Martinez Jorge', 3],
      ['140000', 'Lopez Carla', 2],
      ['150000', '', 1],
    ]);
    // Sin la columna, vacio.
    expect(armarAuditorias({ solapa: 'Oct int 26', matriz: matriz([fila()]) }).auditorias[0]!.auditor).toBe('');
  });

  test('lo que falta se dice', () => {
    expect(() => armarAuditorias({ solapa: 'A', matriz: [['LEGAJO', 'Ruta']] })).toThrow(/falt/);
    expect(() => armarAuditorias({ solapa: 'A', matriz: matriz([fila({ Errores: 'dos' })]) })).toThrow(/Errores/);
    expect(() => armarAuditorias({ solapa: 'A', matriz: matriz([fila({ Muestra: null })]) })).toThrow(/Muestra/);
    expect(() => armarAuditorias({ solapa: 'A', matriz: matriz([]) })).toThrow(/no tiene auditorías/);
    // Un codigo solo, sin la columna "Tipo de error": se pide el tipo (salvo que no tenga errores).
    expect(() => armarAuditorias({ solapa: 'A', matriz: matriz([fila({ Ordenativo: 24 })]) })).toThrow(/PÉREZ ANA MARÍA \(24\) no dice el tipo de error/);
    expect(armarAuditorias({ solapa: 'A', matriz: matriz([fila({ Errores: 0, Ordenativo: 0 })]) }).auditorias[0]!.errores).toEqual([]);
  });

  test('celdas combinadas: las filas de abajo de una auditoria (sin lector) son de esa auditoria', () => {
    // Las 4 auditorias que mando el usuario el 2026-10-17 (nombres inventados; las muestras y los errores, los suyos): la
    // pagina contaba solo la primera fila de cada una (5, 0, 4 y 2 en lugar de 13, 0, 6 y 4).
    const abajo = (Errores: number, Ordenativo: string): unknown[] =>
      fila({ LEGAJO: null, 'APELLIDO Y NOMBRES': null, DISTRIBUIDORA: null, 'Fecha realizada': null, Ruta: null, Muestra: null, 'Fecha Auditoria': null, Errores, Ordenativo });
    const d = armarAuditorias({
      solapa: 'Auditorias 16-09 al 15-10',
      matriz: matriz([
        fila({ LEGAJO: 1, 'APELLIDO Y NOMBRES': 'UNO LECTOR', Ruta: 132915, Muestra: 227, Errores: 5, Ordenativo: 'no inf 24' }),
        abajo(3, 'mal inf 531'),
        abajo(1, 'no inf 39'),
        abajo(1, 'no inf 47-99'),
        abajo(1, 'mal inf 38'),
        abajo(1, 'no inf 40-47'),
        abajo(1, 'mal inf 31'),
        fila({ LEGAJO: 2, 'APELLIDO Y NOMBRES': 'DOS LECTOR', Ruta: 132825, Muestra: 245, Errores: 0, Ordenativo: '-' }),
        fila({ LEGAJO: 3, 'APELLIDO Y NOMBRES': 'TRES LECTOR', Ruta: 132460, Muestra: 205, Errores: 4, Ordenativo: 'no inf 28 - se coloca 45' }),
        abajo(2, 'no inf 40 - se coloca 45'),
        fila({ LEGAJO: 4, 'APELLIDO Y NOMBRES': 'CUATRO LECTOR', Ruta: 132455, Muestra: 194, Errores: 2, Ordenativo: 'no inf 40 - se coloca 45' }),
        abajo(1, 'no inf 30-47'),
        abajo(1, 'no inf 39'),
        // Un renglon de totales (sin lector ni Ordenativo) no es de nadie.
        fila({ LEGAJO: null, 'APELLIDO Y NOMBRES': null, DISTRIBUIDORA: null, 'Fecha realizada': null, Ruta: null, Muestra: null, 'Fecha Auditoria': null, Errores: 23, Ordenativo: null }),
      ]),
    });
    expect(d.auditorias.map((a) => [a.nombre, a.total, a.errores.length, porcentajeTexto(a.porcentaje)])).toEqual([
      ['Uno Lector', 13, 7, '5,73%'],
      ['Dos Lector', 0, 0, '0,00%'],
      ['Tres Lector', 6, 2, '2,93%'],
      ['Cuatro Lector', 4, 3, '2,06%'],
    ]);
    expect(d.errores).toBe(23);

    // Las mismas, en formato de base de datos (cada fila con todos sus datos; el usuario, 2026-10-17: "a partir de ahora
    // voy a hacerlo en formato de bases de datos"): el mismo resultado.
    const uno = { LEGAJO: 1, 'APELLIDO Y NOMBRES': 'UNO LECTOR', Ruta: 132915, Muestra: 227 };
    const tres = { LEGAJO: 3, 'APELLIDO Y NOMBRES': 'TRES LECTOR', Ruta: 132460, Muestra: 205 };
    const cuatro = { LEGAJO: 4, 'APELLIDO Y NOMBRES': 'CUATRO LECTOR', Ruta: 132455, Muestra: 194 };
    const base = armarAuditorias({
      solapa: 'Auditorias 16-09 al 15-10',
      matriz: matriz([
        ...([[5, 'no inf 24'], [3, 'mal inf 531'], [1, 'no inf 39'], [1, 'no inf 47-99'], [1, 'mal inf 38'], [1, 'no inf 40-47'], [1, 'mal inf 31']] as const).map(([Errores, Ordenativo]) => fila({ ...uno, Errores, Ordenativo })),
        fila({ LEGAJO: 2, 'APELLIDO Y NOMBRES': 'DOS LECTOR', Ruta: 132825, Muestra: 245, Errores: 0, Ordenativo: '-' }),
        fila({ ...tres, Errores: 4, Ordenativo: 'no inf 28 - se coloca 45' }),
        fila({ ...tres, Errores: 2, Ordenativo: 'no inf 40 - se coloca 45' }),
        fila({ ...cuatro, Errores: 2, Ordenativo: 'no inf 40 - se coloca 45' }),
        fila({ ...cuatro, Errores: 1, Ordenativo: 'no inf 30-47' }),
        fila({ ...cuatro, Errores: 1, Ordenativo: 'no inf 39' }),
      ]),
    });
    expect(base.auditorias).toEqual(d.auditorias);
  });
});

/** Lo que dice el documento, sin las etiquetas. */
const textoDe = (xml: string): string => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');

describe('auditorias: el Word', () => {
  let JSZip: JSZipTipo;
  beforeAll(() => {
    const ruta = fileURLToPath(new URL('../vendor/jszip-3.10.2.min.js', import.meta.url));
    runInThisContext(readFileSync(ruta, 'utf8'), { filename: ruta });
    JSZip = (globalThis as unknown as { JSZip: JSZipTipo }).JSZip;
  });

  const una = (filas: unknown[][]) => armarAuditorias({ solapa: 'Auditorias 16-09 al 15-10', matriz: matriz(filas) }).auditorias[0]!;
  const opciones = { periodo: 'OCTUBRE', rango: '16-09 al 15-10', maximo: 1 };

  test('la hoja 1 como el ejemplo, y una hoja por error', () => {
    const a = una([fila({ Errores: 1, Ordenativo: 'no inf 40-47' }), fila({ Errores: 2, Ordenativo: 'no inf 40 - se coloca 45' })]);
    const doc = partesAuditoria(a, opciones)['word/document.xml']!;
    const t = textoDe(doc);
    expect(t).toContain('AUDITORIAS INTERNAS PERIODO OCTUBRE');
    expect(t).toContain('Pérez Ana María');
    expect(t).toContain('1,50%');
    expect(t).toContain('Omisión de ordenativos: 3140-47240, se coloca 45Buen día');
    expect(t).toContain('Buen día, se informa Resultado de Auditorías INTERNAS correspondiente a OCTUBRE del 16-09 al 15-10');
    expect(t).toContain('Error de omisión de ordenativos: 3');
    // Los tres tipos, siempre.
    expect(t).toContain('Error de ordenativo mal informado: 0');
    expect(t).toContain('Error de Lectura: 0');
    expect(t).toContain('Resultado EXCEDIDO');
    // Un "ERROR N" por error (3), cada uno en su hoja, con su tipo y sus codigos.
    expect(t.match(/ERROR \d/g)).toEqual(['ERROR 1', 'ERROR 2', 'ERROR 3']);
    expect(doc.match(/<w:pageBreakBefore\/>/g)).toHaveLength(3);
    expect(t).toContain('Tipo de errorOmisión');
    expect(t).toContain('40-45');
    // A4 con margenes de 1,5 cm.
    expect(doc).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
    expect(doc).toContain('w:top="850" w:right="850" w:bottom="850" w:left="850"');
  });

  test('el auditor va en los datos de la hoja 1; sin auditor, el renglon no va', () => {
    const a = una([fila()]);
    const t = textoDe(partesAuditoria(a, { ...opciones, auditor: 'Martinez Jorge' })['word/document.xml']!);
    expect(t).toContain('Fecha Auditoría: 28/09/2026Auditor: Martinez JorgeRuta: 132000');
    expect(textoDe(partesAuditoria(a, opciones)['word/document.xml']!)).not.toContain('Auditor:');
    expect(textoDe(partesAuditoria(a, { ...opciones, auditor: '  ' })['word/document.xml']!)).not.toContain('Auditor:');
  });

  test('dentro del maximo, los mal informados y sin errores', () => {
    const a = una([fila({ Muestra: 400, Errores: 2, Ordenativo: 'mal inf 31 va 32' })]);
    const t = textoDe(partesAuditoria(a, opciones)['word/document.xml']!);
    expect(t).toContain('Resultado DENTRO DEL LÍMITE');
    expect(t).toContain('Error de ordenativo mal informado: 2');
    expect(t).toContain('31 (va 32)');
    const sin = una([fila({ Errores: 0, Ordenativo: null })]);
    const ts = textoDe(partesAuditoria(sin, opciones)['word/document.xml']!);
    expect(ts).toContain('Sin errores');
    expect(ts).not.toContain('DETALLE DE ERRORES');
  });

  test('el .docx: un zip con sus partes, el logo y XML que se puede leer', async () => {
    const a = una([fila()]);
    const bytes = await crearDocxAuditoria(JSZip, a, opciones);
    const zip = await (JSZip as unknown as { loadAsync: (b: Uint8Array) => Promise<{ files: Record<string, unknown>; file: (n: string) => { async: (t: 'string') => Promise<string> } | null }> }).loadAsync(bytes);
    expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(['word/document.xml', 'word/header1.xml', 'word/footer1.xml', 'word/media/logo.jpeg', '[Content_Types].xml']));
    const pie = await zip.file('word/footer1.xml')!.async('string');
    expect(pie).toContain('Auditoría interna – Página ');
    // Lo que se escribe del Excel va escapado.
    const raro = una([fila({ 'APELLIDO Y NOMBRES': 'O<BRIEN & CIA' })]);
    expect(partesAuditoria(raro, opciones)['word/document.xml']).toContain('O&lt;brien &amp; Cia');
  });
});

describe('auditorias: el resultado, los tipos agrupados y las fotos', () => {
  let JSZip: JSZipTipo;
  beforeAll(() => {
    const ruta = fileURLToPath(new URL('../vendor/jszip-3.10.2.min.js', import.meta.url));
    runInThisContext(readFileSync(ruta, 'utf8'), { filename: ruta });
    JSZip = (globalThis as unknown as { JSZip: JSZipTipo }).JSZip;
  });
  const opciones = { periodo: 'OCTUBRE', rango: '16-09 al 15-10', maximo: 1 };
  const auditorias = (filas: unknown[][]) => armarAuditorias({ solapa: 'Auditorias 16-09 al 15-10', matriz: matriz(filas) }).auditorias;

  test('EXCELENTE con 0 %, DENTRO DEL LÍMITE PERMITIDO hasta el maximo, EXCEDIDO si lo pasa (el usuario, 2026-10-20)', () => {
    const [cero] = auditorias([fila({ Errores: 0, Ordenativo: null })]);
    const [dentro] = auditorias([fila({ Muestra: 400, Errores: 2 })]);
    const [pasa] = auditorias([fila({ Muestra: 100, Errores: 2 })]);
    expect(resultadoDe(cero!, 1)).toBe('EXCELENTE');
    expect(resultadoDe(dentro!, 1)).toBe('DENTRO DEL LÍMITE PERMITIDO');
    expect(resultadoDe(pasa!, 1)).toBe('EXCEDIDO');
    expect(textoDe(partesAuditoria(cero!, opciones)['word/document.xml']!)).toContain('Resultado EXCELENTE');
    expect(textoDe(partesAuditoria(dentro!, opciones)['word/document.xml']!)).toContain('Resultado DENTRO DEL LÍMITE PERMITIDO');
  });

  test('los errores agrupados por tipo: en la tabla y en el detalle, omision primero', () => {
    const [a] = auditorias([fila({ Muestra: 500, Errores: 1, Ordenativo: 'mal inf 31 va 32' }), fila({ Muestra: 500, Errores: 2, Ordenativo: 'no inf 24' }), fila({ Muestra: 500, Errores: 1, Ordenativo: 'no inf 39' })]);
    const doc = partesAuditoria(a!, opciones)['word/document.xml']!;
    const t = textoDe(doc);
    // La tabla de la hoja 1: una banda por tipo con su total.
    expect(t.indexOf('Omisión de ordenativos: 3')).toBeLessThan(t.indexOf('Ordenativos mal informados: 1'));
    // Debajo de cada banda, solo los ordenativos (el usuario, 2026-12-24).
    expect(t).toContain('ErroresOrdenativoOmisión de ordenativos: 3224139Ordenativos mal informados: 1131, va 32Buen día');
    expect(doc).toContain('<w:gridSpan w:val="2"/>');
    // Los de lectura, sin ordenativo: cuantos casos.
    const conLectura = (n: number): string => textoDe(partesAuditoria(auditorias([fila({ Errores: 1, Ordenativo: 'no inf 24' }), fila({ Errores: n, Ordenativo: 'Error de lectura' })])[0]!, opciones)['word/document.xml']!);
    expect(conLectura(2)).toContain('Omisión de ordenativos: 1124Errores de lectura: 2 casosBuen día');
    expect(conLectura(1)).toContain('Errores de lectura: 1 casoBuen día');
    // El detalle: las omisiones (24, 24, 39) y despues el mal informado; una banda al empezar cada tipo.
    expect(t).toContain('OMISIÓN DE ORDENATIVOS (3)');
    expect(t).toContain('ORDENATIVOS MAL INFORMADOS (1)');
    expect(t.match(/ERROR \d+ {3}[^·]+· \d de \d/g)).toEqual(['ERROR 1   Omisión · 1 de 3', 'ERROR 2   Omisión · 2 de 3', 'ERROR 3   Omisión · 3 de 3', 'ERROR 4   Mal informado · 1 de 1']);
    // Una hoja por error, como antes.
    expect(doc.match(/<w:pageBreakBefore\/>/g)).toHaveLength(4);
    expect(medidoresDe(a!).map((m) => m.map((e) => [e.n, e.tipo]))).toEqual([[[0, 'mal']], [[1, 'omision']], [[2, 'omision']], [[3, 'omision']]]);
  });

  // Como los nombres de las fotos de las cuatro auditorias del usuario del 14 y 15/10 (las cuentas y secuencias, inventadas).
  const NOMBRES: Record<string, string> = {
    '28': 'Puerta del gabinete floja s/ etiqueta de aviso (Prev',
    '39': 'Cable suelto junto al gabinete',
    '40': 'Gabinete con bisagra rota',
    '47': 'Etiqueta de aviso existente',
    '531': 'Visita sin dato con o sin movimiento',
    '55': 'Gabinete para limpiar S/Dato (T3)',
  };
  const nombre = (c: string): string => NOMBRES[String(Number(c))] ?? '';
  const RUTA = [
    '132000/Ruta 132000 sec 750 cuenta 111 no inf 24 kiosco de la esquina.jpg',
    '132000/Ruta 132000 sec 1200 cuenta 222 mal inf 531-A.jpg',
    '132000/Ruta 132000 sec 1200 cuenta 222 mal inf 531-B.jpg',
    '132000/Ruta 132000 sec 5150 cuenta 333 531 mal inf-A.jpg',
    '132000/Ruta 132000 sec 9800 cuenta 444 24 mal inf, no hay kiosco ni cartel, es una casa.jpg',
    '132000/Ruta 132000 sec 2150 cuenta 555 mal inf 38 va 55 hojas en el gabinete.jpg',
    '132000/Ruta 132000 sec 1320 cuenta 666 no inf 39.jpg',
    '132000/Ruta 132000 sec 6700 cuenta 777 no informa 40 informar 45-Antes.jpg',
    '132000/Ruta 132000 sec 6700 cuenta 777 no informa 40, informar 45-Despues.jpeg',
    '132000/Ruta 132000 sec 960 cuenta 888 no inf 28 puerta floja, informar 45-Antes-B.jpg',
    '132000/Ruta 132000 sec 960 cuenta 888 no inf 28 puerta floja, informar 45-Antes-A.jpg',
    '132000/Ruta 132000 sec 960 cuenta 888 no inf 28 puerta floja, informar 45-Despues.jpg',
    '132000/Ruta 132000 sec 17400 cuenta 999 no informa 39 , cable sale del gabinete vecino.jpg',
    '132000/132000.pdf',
  ];

  test('lo que dice el nombre de una foto: los codigos antes o despues de "no inf"/"mal inf", lo que correspondia y el detalle', () => {
    expect(leerNombreDeFoto('Oct/132000/Ruta 132000 sec 3200 cuenta 0012345 no inf 24 kiosco al lado-A.jpg')).toMatchObject({
      ruta: '132000', secuencia: '3200', cuenta: '0012345', tipo: 'omision', codigos: ['24'], correccion: [], descripcion: 'kiosco al lado', momento: '', letra: 'a',
    });
    expect(leerNombreDeFoto('x/Ruta 1 sec 2 cuenta 3 531 mal inf-A.jpg')).toMatchObject({ tipo: 'mal', codigos: ['531'], descripcion: '' });
    expect(leerNombreDeFoto('x/Ruta 1 sec 2 cuenta 3 24 mal inf, es una casa.jpg')).toMatchObject({ tipo: 'mal', codigos: ['24'], descripcion: 'es una casa' });
    expect(leerNombreDeFoto('x/Ruta 1 sec 2 cuenta 3 mal inf 38 va 55 hojas en el gabinete.jpg')).toMatchObject({ tipo: 'mal', codigos: ['38'], correccion: ['55'], descripcion: 'hojas en el gabinete' });
    expect(leerNombreDeFoto('x/Ruta 1 sec 2 cuenta 3 No inf 40 informar 45-Antes.jpg')).toMatchObject({ tipo: 'omision', codigos: ['40'], correccion: ['45'], descripcion: '', momento: 'antes' });
    expect(leerNombreDeFoto('x/Ruta 1 sec 2 cuenta 3 no inf 28 puerta floja, informar 45-Antes-C.jpg')).toMatchObject({ codigos: ['28'], correccion: ['45'], descripcion: 'puerta floja', momento: 'antes', letra: 'c' });
    expect(leerNombreDeFoto('x/Ruta 1 sec 2 cuenta 3 no informa 39 , cable sale del gabinete.jpg')).toMatchObject({ codigos: ['39'], descripcion: 'cable sale del gabinete' });
    // Los numeros del detalle no son codigos.
    expect(leerNombreDeFoto('x/Ruta 1 sec 2 cuenta 3 mal inf 531 bien identificado dep 1 y dep 2.jpg')).toMatchObject({ codigos: ['531'], descripcion: 'bien identificado dep 1 y dep 2' });
    expect(leerNombreDeFoto('x/Ruta 1 sec 2 cuenta 3 no inf 47-99 caja sin medidor.jpg')).toMatchObject({ codigos: ['47', '99'], descripcion: 'caja sin medidor' });
    // Sin "Ruta" en el nombre, la de la carpeta.
    expect(leerNombreDeFoto('Octubre/124775/sec 650 cta 99 med 556677 no inf 39.jpg')).toMatchObject({ ruta: '124775', secuencia: '650', cuenta: '99', medidor: '556677' });
  });

  test('cada medidor es una hoja: su Detalle, sus Ordenativo/s, Observaciones y las fotos de antes arriba y las de despues abajo', () => {
    const { casos, sinDatos } = casosDeFotos(RUTA);
    expect(sinDatos).toEqual([]);
    const por = (sec: string) => casos.find((c) => c.secuencia === sec)!;
    const hoja = (sec: string) => [por(sec).tipo, ordenativosDeCaso(por(sec)), detalleDe(por(sec), nombre), observacionesDe(por(sec))];
    expect(casos).toHaveLength(9);
    expect(hoja('750')).toEqual(['omision', '24', 'No informa 24: kiosco de la esquina.', '-']);
    expect(hoja('1200')).toEqual(['mal', '531', 'Mal informa 531 (visita sin dato con o sin movimiento).', '-']);
    expect(hoja('5150')).toEqual(['mal', '531', 'Mal informa 531 (visita sin dato con o sin movimiento).', '-']);
    expect(hoja('9800')).toEqual(['mal', '24', 'Mal informa 24: no hay kiosco ni cartel, es una casa.', '-']);
    expect(hoja('2150')).toEqual(['mal', '38', 'Mal informa 38, corresponde 55: hojas en el gabinete.', '-']);
    expect(hoja('1320')).toEqual(['omision', '39', 'No informa 39 (cable suelto junto al gabinete).', '-']);
    expect(hoja('6700')).toEqual(['omision', '40-45', 'No informa 40 (gabinete con bisagra rota). Se colocó etiqueta de aviso (45).', 'Fotos del antes y después de la corrección.']);
    expect(hoja('960')).toEqual(['omision', '28-45', 'No informa 28: puerta floja. Se colocó etiqueta de aviso (45).', 'A la izquierda, las 2 fotos del estado antes de la auditoría; a la derecha, la foto del estado final, una vez realizada la corrección.']);
    expect(hoja('17400')[2]).toBe('No informa 39: cable sale del gabinete vecino.');
    // Hasta tres, en un renglon: las de antes (en orden de letra) a la izquierda y la de despues a la derecha.
    expect(por('960').renglones.map((r) => r.map((c) => c.slice(-12)))).toEqual([['-Antes-A.jpg', '-Antes-B.jpg', '-Despues.jpg']]);
    // Mas de tres: las de antes arriba y las de despues abajo (como el 960 de la 132460: tres de antes y una de despues).
    const cuatro = casosDeFotos(['A', 'B', 'C'].map((l) => `Ruta 1 sec 2 cuenta 3 no inf 28-Antes-${l}.jpg`).concat('Ruta 1 sec 2 cuenta 3 no inf 28-Despues.jpg')).casos[0]!;
    expect(cuatro.renglones.map((r) => r.length)).toEqual([3, 1]);
    expect(observacionesDe(cuatro)).toBe('Arriba, las 3 fotos del estado antes de la auditoría; abajo, la foto del estado final, una vez realizada la corrección.');
    // Una foto que no dice el tipo de error: con otra del mismo medidor que si, va con esa; sola, no se puede poner.
    const sinTipo = casosDeFotos(['Ruta 1 sec 2 cuenta 3 no inf 40-Antes.jpg', 'Ruta 1 sec 2 cuenta 3 caja nueva con etiqueta-Despues.jpg', 'Ruta 1 sec 9 cuenta 4 foto borrosa.jpg']);
    expect(sinTipo.casos.map((c) => [c.secuencia, c.tipo, c.codigos, c.renglones[0]!.length])).toEqual([['2', 'omision', ['40'], 2]]);
    expect(sinTipo.sinDatos).toEqual(['Ruta 1 sec 9 cuenta 4 foto borrosa.jpg']);
    // Sin el catalogo, solo los numeros.
    expect(detalleDe(por('1320'))).toBe('No informa 39.');
  });

  test('las hojas de cada auditoria: las de su ruta, por tipo y como el Excel; lo que no cierra se avisa', () => {
    const { casos } = casosDeFotos([...RUTA, '140000/Ruta 140000 sec 10 cuenta 1 no inf 24.jpg']);
    const lista = auditorias([
      fila({ Ruta: 132000, Errores: 2, Ordenativo: 'no inf 24' }),
      fila({ Ruta: 132000, Errores: 2, Ordenativo: 'mal inf 531' }),
      fila({ Ruta: 132000, Errores: 2, Ordenativo: 'no inf 39' }),
      fila({ Ruta: 132000, Errores: 1, Ordenativo: 'mal inf 38' }),
      fila({ Ruta: 132000, Errores: 2, Ordenativo: 'no inf 40 - se coloca 45' }),
      fila({ LEGAJO: 2, 'APELLIDO Y NOMBRES': 'OTRO LECTOR', Ruta: 150000, Errores: 1, Ordenativo: 'no inf 39' }),
    ]);
    const { porAuditoria, avisos } = fotosDeAuditorias(lista, casos);
    const ana = lista.findIndex((a) => a.ruta === '132000');
    // Omisiones (24, 39 39, 40 y la de 28, que el Excel no tiene) y despues los mal informados (24 y 531 531, como la fila del 24, y 38).
    expect(porAuditoria.get(ana)!.map((c) => `${c.tipo} ${c.secuencia}`)).toEqual([
      'omision 750', 'omision 1320', 'omision 17400', 'omision 6700', 'omision 960', 'mal 9800', 'mal 1200', 'mal 5150', 'mal 2150',
    ]);
    // Los tipos (6 y 3 del Excel, 5 y 4 de las fotos) no se comparan.
    expect(avisos).toEqual([
      'Ruta 140000: hay fotos de 1 medidor pero la ruta no está en la solapa.',
      'Sin fotos (sus hojas de errores quedan para completar a mano): la ruta 150000 (Otro Lector).',]);
  });

  test('el Word con las hojas de las fotos: completas, con las fotos en el recuadro y sin hojas en blanco', async () => {
    const [a] = auditorias([fila({ Ruta: 132000, Errores: 3, Ordenativo: 'no inf 24' })]);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const im = { bytes: jpeg, ancho: 900, alto: 1200 };
    const hojas: HojaDeError[] = [
      { tipo: 'omision', secuencia: '960', cuenta: '888', medidor: '', ordenativos: '28-45', detalle: 'No informa 28: puerta floja. Se colocó etiqueta de aviso (45).', observaciones: 'Arriba, las 2 fotos...', renglones: [[im, im], [im]], multable: true, caso: [] },
      { tipo: 'mal', secuencia: '1200', cuenta: '222', medidor: '556677', ordenativos: '531', detalle: 'Mal informa 531.', observaciones: '-', renglones: [[im]], multable: true, caso: [] },
    ];
    const partes = partesAuditoria(a!, opciones, hojas);
    const doc = partes['word/document.xml']!;
    const t = textoDe(doc);
    expect(t).toContain('Nº Secuencia medidor960N° Cuenta888Tipo de errorOmisiónOrdenativo/s28-45DetalleNo informa 28: puerta floja. Se colocó etiqueta de aviso (45).');
    expect(t).toContain('N° Medidor556677');
    expect(t).toContain('Observaciones: Arriba, las 2 fotos...');
    // Dos hojas (las de las fotos), no las 3 del Excel; la hoja 1 sigue con el Excel.
    expect(t.match(/ERROR \d/g)).toEqual(['ERROR 1', 'ERROR 2']);
    expect(t).toContain('Error de omisión de ordenativos: 3');
    expect(doc.match(/<wp:inline /g)).toHaveLength(4);
    // Las de antes en un renglon y la de despues en otro: dos parrafos de fotos en la primera hoja.
    const primera = doc.slice(doc.indexOf('ERROR 1'), doc.indexOf('ERROR 2'));
    expect(primera.match(/<w:p>(?:(?!<\/w:p>).)*<wp:inline /g)).toHaveLength(2);
    const medidas = [...doc.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    expect(medidas.every(([cx, cy]) => cx <= 9800 * 635 && cy <= 7400 * 635 && Math.abs(cx / cy - 0.75) < 0.01)).toBe(true);
    expect(partes['word/_rels/document.xml.rels']).toContain('Id="rIdFoto1_3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/foto-1-3.jpeg"');
    const zip = await JSZip.loadAsync(await crearDocxAuditoria(JSZip, a!, opciones, hojas));
    expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(['word/media/foto-1-1.jpeg', 'word/media/foto-1-3.jpeg', 'word/media/foto-2-1.jpeg', 'word/media/logo.jpeg']));
    // Sin fotos, las hojas del Excel, en blanco (una por error).
    expect(hojasDelExcel(a!).map((h) => [h.secuencia, h.ordenativos, h.detalle])).toEqual([['', '24', ''], ['', '24', ''], ['', '24', '']]);
    // El Detalle, solo si el Excel dice algo mas que el tipo y los ordenativos (el usuario, 2026-12-24).
    const detalle = (Ordenativo: string): string => hojasDelExcel(armarAuditorias({ solapa: 'Auditorias 16-09 al 15-10', matriz: matriz([fila({ Errores: 1, Ordenativo })]) }).auditorias[0]!)[0]!.detalle;
    expect(['mal inf 24', 'mal informado 24', 'no inf 40 - 47', 'mal inf 31 va 32', 'Error de lectura'].map(detalle)).toEqual(['', '', '', '', '']);
    expect(['no inf 40 - se coloca 45', 'no inf 24 local de ropa', 'Error de lectura: 10 va 20'].map(detalle)).toEqual(['No informa 40, se coloca 45', 'No informa 24 local de ropa', 'Error de lectura: 10, va 20']);
  });
});


describe('auditorias: el Excel nuevo, con Tipo de error y Multable (el usuario, 2026-12-24)', () => {
  /** Como la solapa "Ene Int 27": una fila por codigo, con todos los datos en cada una, y el titulo arriba. */
  const COLUMNAS = ['LEGAJO', 'APELLIDO Y NOMBRES', 'DISTRIBUIDORA', 'Fecha realizada', 'Ruta', 'Muestra', 'Errores', 'Ordenativo', 'Tipo de error', 'Multable', 'Fecha Auditoria', 'Auditor'];
  const nueva = (o: Partial<Record<string, unknown>>): unknown[] => {
    const base: Record<string, unknown> = { LEGAJO: 99001, 'APELLIDO Y NOMBRES': 'PÉREZ ANA MARÍA', DISTRIBUIDORA: 990001, 'Fecha realizada': 46283, Ruta: 132000, Muestra: 200, 'Fecha Auditoria': 46293, Auditor: 'Martinez Jorge' };
    return [...COLUMNAS.map((c) => ({ ...base, ...o })[c] ?? null), '-'];
  };
  const gomez = { LEGAJO: 99002, 'APELLIDO Y NOMBRES': 'GOMEZ LUIS', Ruta: 140000, Muestra: 100 };
  const datos = armarAuditorias({
    solapa: 'Ene Int 27',
    matriz: [
      ['AUDITORIAS INTERNAS ENERO DEL 16-12 AL 15-01'],
      COLUMNAS,
      nueva({ Errores: 1, Ordenativo: 30, 'Tipo de error': 'Omisión', Multable: 'Si' }),
      nueva({ Errores: 1, Ordenativo: 33, 'Tipo de error': 'Omisión', Multable: 'No' }),
      nueva({ Errores: 1, Ordenativo: 45, 'Tipo de error': 'Omisión', Multable: 'Si' }),
      nueva({ Errores: 2, Ordenativo: 31, 'Tipo de error': 'Mal informado', Multable: 'Si' }),
      nueva({ ...gomez, Errores: 1, Ordenativo: 55, 'Tipo de error': 'Omisión', Multable: 'No' }),
      // Sin errores: Errores y Ordenativo vacios (a veces en varias filas).
      nueva({ LEGAJO: 99003, 'APELLIDO Y NOMBRES': 'OTRO LECTOR', Ruta: 150000, Muestra: 300 }),
      nueva({ LEGAJO: 99003, 'APELLIDO Y NOMBRES': 'OTRO LECTOR', Ruta: 150000, Muestra: 300 }),
    ],
  });
  const [ana, luis, otro] = datos.auditorias;
  const opciones = { periodo: 'ENERO', rango: '', maximo: 1 };

  test('se lee: el tipo de su columna, los no multables aparte y el % de los multables', () => {
    expect(solapasPorDefecto(['Nov int 26', 'Datos Internas', 'Ene Int 27', 'Noviembre C 26 '])[0]).toBe('Ene Int 27');
    expect(datos.periodo).toBe('ENERO');
    expect(datos.auditorias).toHaveLength(3);
    expect(ana).toMatchObject({ ruta: '132000', auditor: 'Martinez Jorge', total: 5, noMultables: 1, porcentaje: 4 / 200 });
    expect(ana!.errores.map((e) => [e.texto, e.tipo, e.ordenativos, e.multable])).toEqual([
      ['No informa 30', 'omision', '30', true],
      ['No informa 33', 'omision', '33', false],
      ['No informa 45', 'omision', '45', true],
      ['Mal informa 31', 'mal', '31', true],
    ]);
    expect(luis).toMatchObject({ total: 1, noMultables: 1, porcentaje: 0 });
    expect(otro).toMatchObject({ total: 0, noMultables: 0, errores: [] });
    expect([datos.errores, datos.noMultables]).toEqual([4, 2]);
    // Solo un no multable: EXCELENTE (el ejemplo de la ruta 132340).
    expect(resultadoDe(luis!, 1)).toBe('EXCELENTE');
    expect(resultadoDe(ana!, 1)).toBe('EXCEDIDO');
  });

  test('el Word: % y CANT de los multables, las dos cantidades aparte y NO MULTABLES en la banda de la tabla y en el detalle', () => {
    const t = textoDe(partesAuditoria(ana!, opciones)['word/document.xml']!);
    expect(t).toContain('2,00%4'); // % y CANT de la grilla: 4 multables de 200
    expect(t).toContain('Omisión de ordenativos · NO MULTABLES: 1133Buen día');
    expect(t).toContain('Error de omisión de ordenativos: 2');
    expect(t).toContain('Error de ordenativo mal informado: 2');
    expect(t).toContain('Errores multables: 4 (2,00%)');
    expect(t).toContain('Errores NO MULTABLES: 1 (0,50%): NO SON MULTABLES, no cuentan para el porcentaje ni el resultado');
    // Primero los multables (30 y 45, los dos 31) y al final el no multable, con su banda.
    expect(t.match(/ERROR \d/g)).toEqual(['ERROR 1', 'ERROR 2', 'ERROR 3', 'ERROR 4', 'ERROR 5']);
    expect(t).toContain('OMISIÓN DE ORDENATIVOS · NO MULTABLES (1)ERROR 5   Omisión · 1 de 1 · NO MULTABLE');
    expect(t).toContain('ERROR 4   Mal informado · 2 de 2N');

    const tl = textoDe(partesAuditoria(luis!, opciones)['word/document.xml']!);
    expect(tl).toContain('0,00%0');
    expect(tl).toContain('0Sin errores multables');
    expect(tl).toContain('Error de omisión de ordenativos: 0');
    expect(tl).toContain('Resultado EXCELENTE');
    expect(tl).toContain('ERROR 1   Omisión · 1 de 1 · NO MULTABLE');
    // Sin no multables, el Word de antes: sin los dos renglones de mas.
    const sin = armarAuditorias({ solapa: 'Ene Int 27', matriz: [COLUMNAS, nueva({ Errores: 1, Ordenativo: 24, 'Tipo de error': 'Omisión', Multable: 'Si' })] }).auditorias[0]!;
    expect(textoDe(partesAuditoria(sin, opciones)['word/document.xml']!)).not.toContain('MULTABLE');
  });

  test('la columna Caso: las filas del mismo medidor (40-45, se multa cada uno) son una hoja y una foto', () => {
    const conCaso = [...COLUMNAS, 'Caso'];
    const caso = (o: Partial<Record<string, unknown>>, c: string | null): unknown[] => [...nueva({ Ruta: 160000, ...o }).slice(0, COLUMNAS.length), c];
    const leer = (filas: unknown[][]) => armarAuditorias({ solapa: 'Ene Int 27', matriz: [conCaso, ...filas] }).auditorias[0]!;
    const a = leer([
      caso({ Errores: 1, Ordenativo: 30, 'Tipo de error': 'Omisión', Multable: 'Si' }, null),
      caso({ Errores: 1, Ordenativo: 40, 'Tipo de error': 'Omisión', Multable: 'Si' }, '40-45'),
      caso({ Errores: 1, Ordenativo: 45, 'Tipo de error': 'Omisión', Multable: 'Si' }, ' 40-45 '),
      caso({ Errores: 1, Ordenativo: 40, 'Tipo de error': 'Omisión', Multable: 'Si' }, 'B'),
      caso({ Errores: 1, Ordenativo: 47, 'Tipo de error': 'Omisión', Multable: 'No' }, 'b'),
    ]);
    // Cada fila sigue siendo su error: 5 errores, 4 multables.
    expect(a).toMatchObject({ total: 5, noMultables: 1, porcentaje: 4 / 200 });
    expect(medidoresDe(a).map((m) => m.map((e) => e.ordenativos))).toEqual([['30'], ['40', '45'], ['40', '47']]);
    const t = textoDe(partesAuditoria(a, opciones)['word/document.xml']!);
    expect(t).toContain('Error de omisión de ordenativos: 4');
    expect(t).toContain('140 (caso doble 40-45, mismo medidor)');
    expect(t).toContain('NO MULTABLES: 1147 (caso doble 40-47, mismo medidor)');
    expect(t.match(/ERROR(?:ES)? \d+(?: y \d+)*/g)).toEqual(['ERROR 1', 'ERRORES 2 y 3', 'ERRORES 4 y 5']);
    expect(t).toContain('ERRORES 2 y 3   Omisión · 2 y 3 de 5 · CASO DOBLE 40-45: se multa cada uno');
    expect(t).toContain('ERRORES 4 y 5   Omisión · 4 y 5 de 5 · CASO DOBLE 40-47: 47 NO MULTABLE');
    expect(t).toContain('Ordenativo/s40-45DetalleFoto:');
    // Con Errores 2 en las dos filas, dos medidores con los dos.
    const dos = leer([caso({ Errores: 2, Ordenativo: 40, 'Tipo de error': 'Omisión', Multable: 'Si' }, '40-45'), caso({ Errores: 2, Ordenativo: 45, 'Tipo de error': 'Omisión', Multable: 'Si' }, '40-45')]);
    expect(medidoresDe(dos).map((m) => m.map((e) => e.ordenativos))).toEqual([['40', '45'], ['40', '45']]);
    // Las fotos: una por medidor, sin aviso, y la del 40-45 sabe que es el caso.
    const { casos } = casosDeFotos(['Ruta 160000 sec 10 cuenta 1 no inf 40 informar 45.jpg', 'Ruta 160000 sec 20 cuenta 2 no inf 30.jpg', 'Ruta 160000 sec 30 cuenta 3 no inf 40-47.jpg']);
    const { porAuditoria, avisos } = fotosDeAuditorias([a], casos);
    expect(avisos).toEqual([]);
    expect(porAuditoria.get(0)!.map((c) => [c.secuencia, c.caso.map((e) => e.ordenativos).join('-'), c.multable])).toEqual([['20', '', true], ['10', '40-45', true], ['30', '40-47', true]]);
    // La cantidad de fotos no tiene por que ser la de errores (el usuario, 2026-12-24): 2 errores y 1 foto, sin aviso.
    const sin = leer([caso({ Errores: 1, Ordenativo: 40, 'Tipo de error': 'Omisión', Multable: 'Si' }, null), caso({ Errores: 1, Ordenativo: 45, 'Tipo de error': 'Omisión', Multable: 'Si' }, null)]);
    expect(fotosDeAuditorias([sin], casosDeFotos(['Ruta 160000 sec 10 cuenta 1 no inf 40 informar 45.jpg']).casos).avisos).toEqual([]);
  });

  test('las fotos: el medidor es multable o no segun la fila del Excel con su codigo', () => {
    const { casos } = casosDeFotos(['Ruta 132000 sec 20 cuenta 3 no inf 30.jpg', 'Ruta 132000 sec 10 cuenta 2 no inf 33 caja sucia.jpg', 'Ruta 140000 sec 5 cuenta 1 no inf 55.jpg']);
    const { porAuditoria } = fotosDeAuditorias(datos.auditorias, casos);
    expect(porAuditoria.get(0)!.map((c) => [c.codigos.join('-'), c.multable])).toEqual([['30', true], ['33', false]]);
    expect(porAuditoria.get(1)!.map((c) => c.multable)).toEqual([false]);
  });
});
