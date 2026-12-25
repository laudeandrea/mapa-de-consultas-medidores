/*
 * Lo de la pestana Errores de bolson que no es pantalla: leer las solapas
 * del Excel (tambien para Auditorias internas), armar los informes, leer los
 * Excel de cada caso (la carpeta, un .zip o sueltos: historial.ts), el Word de
 * cada lector (con su grafico y las tablas de sus casos) y el nombre del zip. SheetJS y JSZip llegan
 * como parametros (las carga librerias.ts, recien cuando se usan).
 *
 * Es del navegador (el grafico se dibuja en un canvas).
 */

import { armarInformes, ErrorDeDatos, MESES, normalizar, zipConPeriodo } from './datos';
import type { Datos, Informe } from './datos';
import { historialDeCaso, leerHistorial, tablasDelCaso } from './historial';
import type { Historial, Pintadas, TablasDeCaso } from './historial';
import { crearDocx } from './docx';
import type { OpcionesBolson } from './docx';
import { dibujarGrafico, tamanoDelGrafico } from './grafico';
import type { JSZip, SheetJS } from '../librerias';

const ANUAL_POR_DEFECTO = 'acumulado 2026';
/** Pixeles por punto del grafico: nitido impreso (unos 290 por pulgada). */
const ESCALA_GRAFICO = 4;
/** Las solapas de un mes: el nombre entero ("Octubre", "Setiembre"), no las viejas "oct" ni "TOct". */
const ES_MES = new Set([...MESES.map(normalizar), 'setiembre']);

/**
 * Por defecto: la semana, la ultima solapa con nombre de mes (el usuario
 * agrega una por mes al final: "Octubre", despues "Noviembre"; si no hay, la
 * ultima); semanas: esa y las anteriores de mes, por si la ultima todavia esta
 * vacia (leerLaSemana). La anual, "acumulado 2026" (si no, el ultimo
 * "acumulado AAAA", o la primera).
 */
export function solapasPorDefecto(nombres: string[]): { semana: string; semanas: string[]; anual: string } {
  const meses = nombres.filter((s) => ES_MES.has(normalizar(s))).reverse();
  const semanas = meses.length ? meses : nombres.slice(-1);
  const anual = nombres.find((s) => normalizar(s) === ANUAL_POR_DEFECTO) ?? [...nombres].reverse().find((s) => /^acumulado\s*\d{4}$/i.test(s.trim())) ?? nombres[0] ?? '';
  return { semana: semanas[0] ?? '', semanas, anual };
}

/** Lee la primera de las semanas (las de solapasPorDefecto) que tiene casos (hasta 3): asi una solapa del mes que recien empieza, vacia, no molesta. */
export function leerLaSemana(XLSX: SheetJS, bytes: Uint8Array, semanas: string[], solapaAnual: string): Datos {
  const probar = semanas.slice(0, 3);
  for (const [i, s] of probar.entries()) {
    try {
      return leerInformes(XLSX, bytes, s, solapaAnual);
    } catch (e) {
      if (!(e instanceof ErrorDeDatos) || i === probar.length - 1) throw e;
    }
  }
  return leerInformes(XLSX, bytes, semanas[0] ?? '', solapaAnual);
}

/** Los nombres de las solapas (lee solo eso: es rapido aun con un Excel grande). */
export function leerSolapas(XLSX: SheetJS, bytes: Uint8Array): string[] {
  const nombres = XLSX.read(bytes, { type: 'array', bookSheets: true }).SheetNames ?? [];
  if (!nombres.length) throw new ErrorDeDatos('El Excel no tiene solapas.');
  return nombres;
}

/** Lee las dos solapas elegidas (no el libro entero) y arma los informes (datos.ts). */
export function leerInformes(XLSX: SheetJS, bytes: Uint8Array, solapaSemana: string, solapaAnual: string): Datos {
  const libro = XLSX.read(bytes, { type: 'array', sheets: [solapaSemana, solapaAnual], dense: true, cellHTML: false, cellFormula: false, cellText: false });
  const matriz = (n: string): unknown[][] => {
    const hoja = libro.Sheets[n];
    if (!hoja) throw new ErrorDeDatos(`No se encontró la solapa "${n}" en el Excel.`);
    return XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: null, blankrows: false });
  };
  return armarInformes({
    semana: matriz(solapaSemana),
    anual: matriz(solapaAnual),
    solapaSemana,
    solapaAnual,
    fecha1904: Boolean(libro.Workbook?.WBProps?.date1904),
  });
}

/** El grafico de los errores por mes de un lector, como PNG. */
async function graficoPng(meses: string[], valores: number[]): Promise<Uint8Array> {
  const { ancho, alto } = tamanoDelGrafico(ESCALA_GRAFICO);
  const lienzo = document.createElement('canvas');
  lienzo.width = ancho;
  lienzo.height = alto;
  const ctx = lienzo.getContext('2d');
  if (!ctx) throw new Error('no se pudo dibujar el gráfico');
  dibujarGrafico(ctx, meses, valores, ESCALA_GRAFICO);
  const blob = await new Promise<Blob>((listo, falla) => lienzo.toBlob((b) => (b ? listo(b) : falla(new Error('no se pudo dibujar el gráfico'))), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

/** El Word de un lector (Uint8Array), con su grafico. */
export async function armarWord(JSZip: JSZip, datos: Datos, informe: Informe, opciones: OpcionesBolson = {}): Promise<Uint8Array> {
  return crearDocx(JSZip, datos, informe, await graficoPng(datos.meses, informe.acumulado ?? []), opciones);
}

/** Las tablas de cada caso de un lector (null si no esta su Excel). */
export function tablasDelInforme(historiales: Historial[], informe: Informe, marcar: boolean): (TablasDeCaso | null)[] {
  return informe.casos.map((c) => {
    const h = historialDeCaso(historiales, c);
    return h ? tablasDelCaso(h, c, informe.legajo, { marcar }) : null;
  });
}

/**
 * Un archivo de los Excel de los casos: de la carpeta, de un .zip o elegido
 * suelto. Los bytes se leen al usarlo.
 */
export interface ArchivoDeCaso {
  nombre: string;
  bytes: () => Promise<Uint8Array>;
}

/** Un Excel (no el temporal que deja Excel abierto, "~$..."). */
const ES_EXCEL = /(^|\/)(?!~\$)[^/]*\.(xlsx|xlsm|xls)$/i;
/** Los Excel de un caso pesan unos 15 KB: los de mas de 3 MB (el Acumulado, si esta en la carpeta) ni se abren. */
const MAXIMO_BYTES = 3 * 1024 * 1024;

/** Los Excel de lo elegido: los archivos sueltos o de la carpeta, y lo de adentro de cada .zip (con sus subcarpetas). */
export async function archivosDeCasos(JSZip: JSZip, elegidos: File[]): Promise<ArchivoDeCaso[]> {
  const archivos: ArchivoDeCaso[] = [];
  for (const f of elegidos) {
    const camino = f.webkitRelativePath || f.name;
    if (/\.zip$/i.test(f.name)) {
      const zip = await JSZip.loadAsync(f);
      for (const e of Object.values(zip.files)) {
        if (!e.dir && ES_EXCEL.test(e.name) && !e.name.startsWith('__MACOSX/')) archivos.push({ nombre: `${f.name}/${e.name}`, bytes: () => e.async('uint8array') });
      }
    } else if (ES_EXCEL.test(camino) && f.size <= MAXIMO_BYTES) {
      archivos.push({ nombre: camino, bytes: async () => new Uint8Array(await f.arrayBuffer()) });
    }
  }
  return archivos;
}

/** Una celda de SheetJS leida con cellStyles: su relleno, si tiene. */
type CeldaConEstilo = { s?: { patternType?: string; fgColor?: { rgb?: string } } } | null | undefined;

/** Si una celda esta pintada: con relleno y que no sea blanco. */
function pintada(c: CeldaConEstilo): boolean {
  const s = c?.s;
  if (!s?.patternType || s.patternType === 'none') return false;
  const rgb = (s.fgColor?.rgb ?? '').toUpperCase().slice(-6);
  return rgb !== 'FFFFFF';
}

/**
 * Las celdas pintadas de una hoja (leida con dense y cellStyles), alineadas con sheet_to_json con header: 1 y
 * blankrows: true: un renglon por renglon del rango de la hoja, desde su primera columna.
 */
export function celdasPintadas(XLSX: SheetJS, hoja: unknown): Pintadas {
  const h = hoja as { '!ref'?: string; '!data'?: (CeldaConEstilo[] | undefined)[] };
  if (!h['!ref'] || !h['!data']) return [];
  const { s, e } = XLSX.utils.decode_range(h['!ref']);
  const out: Pintadas = [];
  for (let r = s.r; r <= e.r; r++) {
    const fila = h['!data'][r];
    const cols: number[] = [];
    if (fila) for (let c = s.c; c <= e.c; c++) if (pintada(fila[c])) cols.push(c - s.c);
    out.push(cols.length ? cols : undefined);
  }
  return out;
}

/**
 * Lee los Excel de los casos: los que tienen la hoja Lecturas (con Fecha
 * Lectura y Cuenta); los demas (el Acumulado, el de la distribuidora, otros) se saltean.
 * alAvanzar: cuantos van de cuantos.
 */
export async function leerHistoriales(XLSX: SheetJS, archivos: ArchivoDeCaso[], alAvanzar?: (hechos: number, total: number) => Promise<void> | void): Promise<Historial[]> {
  const historiales: Historial[] = [];
  for (const [n, a] of archivos.entries()) {
    if (alAvanzar && n % 5 === 0) await alAvanzar(n, archivos.length);
    const bytes = await a.bytes();
    if (bytes.length > MAXIMO_BYTES) continue;
    let nombres: string[];
    try {
      nombres = XLSX.read(bytes, { type: 'array', bookSheets: true }).SheetNames ?? [];
    } catch {
      continue;
    }
    const lecturas = nombres.find((s) => normalizar(s) === 'lecturas');
    if (!lecturas) continue;
    const ordenativos = nombres.find((s) => normalizar(s) === 'ordenativos');
    const opciones = { type: 'array', sheets: ordenativos ? [lecturas, ordenativos] : [lecturas], dense: true, cellHTML: false, cellFormula: false, cellText: false };
    const libro = XLSX.read(bytes, opciones);
    // Aparte, con los estilos: las celdas pintadas a mano se copian en amarillo en el Word (historial.ts). Aparte
    // porque con cellStyles SheetJS da las fechas de Excel como Date en vez de numero.
    const conEstilos = XLSX.read(bytes, { ...opciones, cellStyles: true });
    // Con los renglones vacios, asi cada renglon de la matriz es el mismo de celdasPintadas.
    const matriz = (s: string | undefined): unknown[][] | null => (s && libro.Sheets[s] ? XLSX.utils.sheet_to_json(libro.Sheets[s], { header: 1, raw: true, defval: null, blankrows: true }) : null);
    const pintadas = (s: string | undefined): Pintadas => (s && conEstilos.Sheets[s] ? celdasPintadas(XLSX, conEstilos.Sheets[s]) : []);
    const h = leerHistorial(a.nombre.split('/').pop() ?? a.nombre, matriz(lecturas) ?? [], matriz(ordenativos), Boolean(libro.Workbook?.WBProps?.date1904), {
      lecturas: pintadas(lecturas),
      ordenativos: pintadas(ordenativos),
    });
    if (h) historiales.push(h);
  }
  return historiales;
}

/** "Elaborado por" se recuerda en este navegador (la pagina y la pestana son del mismo sitio: la misma clave). */
const CLAVE_ELABORADO = 'visualizador.informes.elaborado';

export function elaboradoGuardado(): string {
  try {
    return localStorage.getItem(CLAVE_ELABORADO) ?? '';
  } catch {
    return '';
  }
}

export function guardarElaborado(texto: string): void {
  try {
    if (texto.trim()) localStorage.setItem(CLAVE_ELABORADO, texto.trim());
    else localStorage.removeItem(CLAVE_ELABORADO);
  } catch {
    /* sin almacenamiento: no se recuerda */
  }
}

/** "Errores_Bolson_05-10 al 15-10.zip" (sin las fechas, "informes_Octubre.zip"). */
export const nombreDelZip = (solapa: string, periodo = ''): string => zipConPeriodo(solapa, periodo);
