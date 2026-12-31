/*
 * El historial de cada caso de los informes de errores de bolson: el Excel
 * "Reporte de lecturas por Cuenta" (o "por Medidor-Tipo") que el usuario baja
 * del portal por cada caso (el usuario, 2026-11-04: "la otra carpeta donde
 * estan todos los excel con los analisis de cada caso separado por N° de
 * cuenta"), con la hoja Lecturas (las lecturas del medidor) y la hoja
 * Ordenativos. En 3. Detalle y 4. Observaciones del Word iban sus capturas;
 * ahora van como tablas, como en sus capturas:
 *
 *   - Detalle: las columnas que el dejaba a la vista (de Lector a KWH, sin
 *     Codigo, TPL, Piso, entre calles...; KWH2, KVARH e ICM si tienen algo) y
 *     el Consumo (la resta con la lectura anterior, como el lo agregaba; si el
 *     Excel ya trae su columna Consumo, va esa), por fecha de lectura.
 *   - Observaciones: la hoja Ordenativos entera, por fecha de lectura.
 *   - En amarillo (se puede apagar), y siempre en negrita: si el Excel del
 *     caso trae celdas pintadas, solo esas en Detalle y, en Observaciones, la
 *     fila entera de cada una (tambien sus celdas vacias). Si no, la lectura
 *     del error: la del dia de la fecha error (si hay varias, la del legajo
 *     del lector): su lector y su fecha en negrita y, en un error de lectura,
 *     el consumo (o el KWH) en rojo; en amarillo, una sola celda (el consumo
 *     en un error de lectura; si no, la fecha) y, en Observaciones, el codigo
 *     de cada ordenativo de esa lectura (su renglon, en negrita).
 *
 * Cada caso se encuentra por su cuenta (o su placa) en la hoja Lecturas, no
 * por el nombre del archivo. Sin DOM ni librerias: recibe cada hoja como una
 * matriz (sheet_to_json con header: 1 y raw: true), asi se prueba aparte
 * (web/test/informes-bolson.test.ts).
 */

import { fechaDe, formatoFecha, limpiarEntero, normalizar, numeroATexto } from './datos';
import type { Caso } from './datos';

/** Una celda de las tablas del Word. */
export interface CeldaHistorial {
  texto: string;
  amarillo?: boolean;
  negrita?: boolean;
  rojo?: boolean;
  /** A la derecha (los numeros, como en Excel). */
  derecha?: boolean;
}

export interface TablaHistorial {
  titulos: { texto: string; rojo?: boolean }[];
  filas: CeldaHistorial[][];
}

/** Lo que va en 3. Detalle y 4. Observaciones de un caso. */
export interface TablasDeCaso {
  detalle: TablaHistorial;
  /** null: el Excel no trae la hoja Ordenativos (o no tiene filas). */
  observaciones: TablaHistorial | null;
  /** Se encontro la lectura del error (si no, sale sin amarillo y se avisa). */
  marcada: boolean;
  /** El Excel de donde salio (para los avisos). */
  archivo: string;
}

/** Una hoja leida: sus titulos, sus filas (valores crudos) y las celdas pintadas en el Excel (por fila, sus columnas). */
interface Hoja {
  titulos: string[];
  filas: unknown[][];
  pintadas: Map<unknown[], Set<number>>;
}

/**
 * Las columnas pintadas de cada renglon de una hoja, alineadas con su matriz (el mismo renglon, la misma columna;
 * generar.ts, celdasPintadas). Sin el dato, ninguna.
 */
export type Pintadas = (readonly number[] | undefined)[];

/** El Excel de un caso, leido. */
export interface Historial {
  archivo: string;
  cuentas: Set<string>;
  placas: Set<string>;
  lecturas: Hoja;
  ordenativos: Hoja | null;
  /** La lectura mas nueva (numero de serie de Excel), para quedarse con el Excel mas reciente si hay dos de la misma cuenta. */
  ultima: number;
  fecha1904: boolean;
}

/** Las columnas de Lecturas que van siempre, en el orden del Excel (las que el usuario dejaba a la vista). */
const SIEMPRE = ['Lector', 'N° Legajo', 'Tipo Actividad', 'Fecha Lectura', 'Número Medidor', 'Cuenta', 'Cliente', 'Calle', 'Número', 'Ciclo', 'Recorrido', 'Ruta', 'Zona', 'Tarifa', 'Modo Lectura', 'Consulta Lect. Ant.', 'KWH'];
/** Las que van si alguna lectura tiene algo (medidores de reactiva, doble tarifa...). */
const SI_TIENEN = ['KWH2', 'KVARH', 'ICM', 'Consumo'];
const N = {
  fecha: normalizar('Fecha Lectura'),
  cuenta: normalizar('Cuenta'),
  medidor: normalizar('Número Medidor'),
  legajo: normalizar('N° Legajo'),
  lector: normalizar('Lector'),
  kwh: normalizar('KWH'),
  consumo: normalizar('Consumo'),
  placa: normalizar('N° Placa'),
  ordenativo: normalizar('Ordenativo'),
};
const SIEMPRE_N = SIEMPRE.map(normalizar);
const SI_TIENEN_N = SI_TIENEN.map(normalizar);

/** Un dia y una hora del Excel como numero de serie (con la hora): "06-05-2026 12:16:08", "6/5/2026 12:16" o una fecha de Excel. */
export function instante(v: unknown, fecha1904 = false): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v + (fecha1904 ? 1462 : 0) : null;
  const s = String(v ?? '').trim();
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (m) {
    const dia = fechaDe(`${m[1]}/${m[2]}/${m[3]}`);
    if (!dia) return null;
    return dia.orden + (Number(m[4] ?? 0) * 3600 + Number(m[5] ?? 0) * 60 + Number(m[6] ?? 0)) / 86400;
  }
  return fechaDe(s, fecha1904)?.orden ?? null;
}

const dos = (n: number): string => String(n).padStart(2, '0');

/** Una fecha de Excel (numero) como la escribe el portal: "06-05-2026 12:16:08". */
function fechaHora(serie: number): string {
  const ms = Math.round((serie - 25569) * 86400000);
  const f = new Date(ms);
  return `${dos(f.getUTCDate())}-${dos(f.getUTCMonth() + 1)}-${f.getUTCFullYear()} ${dos(f.getUTCHours())}:${dos(f.getUTCMinutes())}:${dos(f.getUTCSeconds())}`;
}

/** El dia (dd/mm/aaaa) de un numero de serie. */
const diaDe = (serie: number): string => formatoFecha(fechaDe(Math.floor(serie)));

/** Lo que se muestra de una celda: el texto tal cual (sin espacios de mas) o el numero sin decimales de mas; una fecha de Excel en la columna de la fecha, como la del portal. */
function mostrar(v: unknown, esFecha: boolean, fecha1904: boolean): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return esFecha && v > 1000 ? fechaHora(v + (fecha1904 ? 1462 : 0)) : numeroATexto(v);
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : String(v);
  return String(v).replace(/_x000D_/gi, ' ').replace(/\s+/g, ' ').trim();
}

const vacia = (v: unknown): boolean => mostrar(v, false, false) === '';
const esNumero = (s: string): boolean => /^-?\d+([.,]\d+)?$/.test(s);

/** El renglon de los titulos (en los primeros 10 con algo; los vacios no cuentan) que tiene todas estas columnas; -1 si no esta. */
function renglonDeTitulos(matriz: unknown[][], buscadas: string[]): number {
  for (let r = 0, vistos = 0; r < matriz.length && vistos < 10; r++) {
    const fila = matriz[r] ?? [];
    if (!fila.some((v) => !vacia(v))) continue;
    vistos++;
    const nombres = fila.map(normalizar);
    if (buscadas.every((b) => nombres.includes(b))) return r;
  }
  return -1;
}

function hoja(matriz: unknown[][] | null, buscadas: string[], pintadas: Pintadas = []): Hoja | null {
  if (!matriz) return null;
  const r = renglonDeTitulos(matriz, buscadas);
  if (r < 0) return null;
  const titulos = (matriz[r] ?? []).map((t) => mostrar(t, false, false));
  const filas: unknown[][] = [];
  const pintadasDe = new Map<unknown[], Set<number>>();
  for (let k = r + 1; k < matriz.length; k++) {
    const f = matriz[k];
    if (!Array.isArray(f) || !f.some((v) => !vacia(v))) continue;
    filas.push(f);
    // Solo las celdas con algo escrito (una celda vacia pintada no marca nada: en Detalle no se ve; en Observaciones,
    // la fila de una celda pintada con algo va entera en amarillo, con sus vacias).
    const cols = (pintadas[k] ?? []).filter((c) => !vacia(f[c]));
    if (cols.length) pintadasDe.set(f, new Set(cols));
  }
  // Una hoja con mas de la mitad de los renglones pintados es el formato del Excel (renglones alternados, por
  // ejemplo), no lo que marco el usuario: no se copia.
  if (filas.length > 2 && pintadasDe.size > filas.length / 2) pintadasDe.clear();
  return { titulos, filas, pintadas: pintadasDe };
}

/**
 * Lee el Excel de un caso: la hoja Lecturas (con Fecha Lectura y Cuenta) y la
 * de Ordenativos (si esta). null si no es uno (no tiene la hoja Lecturas con
 * esas columnas, o no tiene lecturas). `pintadas`: las celdas pintadas de cada
 * hoja (generar.ts), para copiarlas en amarillo en el Word.
 */
export function leerHistorial(
  archivo: string,
  lecturas: unknown[][],
  ordenativos: unknown[][] | null,
  fecha1904 = false,
  pintadas: { lecturas?: Pintadas; ordenativos?: Pintadas } = {},
): Historial | null {
  const l = hoja(lecturas, [N.fecha, N.cuenta], pintadas.lecturas);
  if (!l || !l.filas.length) return null;
  const col = (n: string): number => l.titulos.findIndex((t) => normalizar(t) === n);
  const [iCuenta, iMedidor, iFecha] = [col(N.cuenta), col(N.medidor), col(N.fecha)];
  const cuentas = new Set(l.filas.map((f) => limpiarEntero(f[iCuenta])).filter((c) => c !== '-'));
  const placas = new Set(iMedidor < 0 ? [] : l.filas.map((f) => mostrar(f[iMedidor], false, false)).filter(Boolean));
  const ultima = Math.max(0, ...l.filas.map((f) => instante(f[iFecha], fecha1904) ?? 0));
  const o = hoja(ordenativos, [N.fecha, N.ordenativo], pintadas.ordenativos);
  return { archivo, cuentas, placas, lecturas: l, ordenativos: o && o.filas.length ? o : null, ultima, fecha1904 };
}

/**
 * El Excel de un caso: el que tiene su cuenta en las lecturas (si no, su
 * placa); si hay varios (el mismo bajado dos veces, o de semanas distintas en
 * un .zip), el de la lectura mas nueva y, a la par, el de mas lecturas.
 */
export function historialDeCaso(historiales: Historial[], caso: Pick<Caso, 'cuenta' | 'placa'>): Historial | null {
  const porCuenta = historiales.filter((h) => caso.cuenta !== '-' && h.cuentas.has(caso.cuenta));
  const candidatos = porCuenta.length ? porCuenta : historiales.filter((h) => caso.placa !== '-' && h.placas.has(caso.placa));
  return candidatos.reduce<Historial | null>((mejor, h) => (!mejor || h.ultima > mejor.ultima || (h.ultima === mejor.ultima && h.lecturas.filas.length > mejor.lecturas.filas.length) ? h : mejor), null);
}

/** Error de lectura (en amarillo y rojo el consumo), no de observacion. */
const esDeLectura = (tipoMulta: string): boolean => /lectura/.test(normalizar(tipoMulta)) && !/observ/.test(normalizar(tipoMulta));

/** Ordena por fecha de lectura (las sin fecha al final), sin cambiar el orden de las del mismo momento. */
function porFecha(filas: unknown[][], iFecha: number, fecha1904: boolean): { fila: unknown[]; cuando: number | null }[] {
  return filas
    .map((fila, i) => ({ fila, cuando: instante(fila[iFecha], fecha1904), i }))
    .sort((a, b) => (a.cuando ?? Infinity) - (b.cuando ?? Infinity) || a.i - b.i);
}

/**
 * Las tablas de un caso: el Detalle (las lecturas) y las Observaciones (los
 * ordenativos), con la lectura del error marcada si marcar.
 */
export function tablasDelCaso(h: Historial, caso: Pick<Caso, 'fechaError' | 'tipoMulta'>, legajo: string, { marcar = true }: { marcar?: boolean } = {}): TablasDeCaso {
  const { titulos } = h.lecturas;
  const normal = titulos.map(normalizar);
  const iFecha = normal.indexOf(N.fecha);
  const lecturas = porFecha(h.lecturas.filas, iFecha, h.fecha1904);

  // Las columnas: las de siempre y las que tienen algo, en el orden del Excel; el Consumo, calculado si no esta.
  const tieneAlgo = (i: number): boolean => lecturas.some(({ fila }) => !vacia(fila[i]));
  const columnas: { titulo: string; i: number }[] = [];
  normal.forEach((n, i) => {
    if (SIEMPRE_N.includes(n) || (SI_TIENEN_N.includes(n) && tieneAlgo(i))) columnas.push({ titulo: titulos[i] ?? '', i });
  });
  const iKwh = normal.indexOf(N.kwh);
  const calcularConsumo = !columnas.some((c) => normalizar(c.titulo) === N.consumo) && iKwh >= 0;
  // El consumo: lo leido menos la lectura anterior con numero (la primera, en blanco).
  const consumos: string[] = [];
  let anterior: number | null = null;
  for (const { fila } of lecturas) {
    const s = mostrar(fila[iKwh], false, h.fecha1904).replace(',', '.');
    const kwh = esNumero(s) ? Number(s) : null;
    consumos.push(kwh !== null && anterior !== null ? numeroATexto(kwh - anterior) : '');
    if (kwh !== null) anterior = kwh;
  }
  const CONSUMO = -1;
  if (calcularConsumo) {
    const despuesDe = columnas.findIndex((c) => c.i === iKwh);
    columnas.splice(despuesDe + 1, 0, { titulo: 'Consumo', i: CONSUMO });
  }

  // La lectura del error: la del dia de la fecha error; si hay varias, las del legajo del lector.
  const iLegajo = normal.indexOf(N.legajo);
  const delDia = lecturas.map((l, n) => ({ ...l, n })).filter((l) => l.cuando !== null && diaDe(l.cuando) === caso.fechaError);
  const delLector = delDia.filter((l) => limpiarEntero(l.fila[iLegajo]) === legajo);
  const delError = new Set((delLector.length ? delLector : delDia).map((l) => l.n));
  const momentos = [...delError].map((n) => lecturas[n]?.cuando ?? -1);
  const deLectura = esDeLectura(caso.tipoMulta);
  const iValor = columnas.findIndex((c) => normalizar(c.titulo) === N.consumo);
  const valor = iValor >= 0 ? iValor : columnas.findIndex((c) => c.i === iKwh);
  const destacadas = new Set([N.lector, N.fecha]);
  /*
   * El amarillo (el usuario, 2026-12-01: "que no pinten todas las celdas amarillas sino una sola, o que repliquen
   * SOLO LAS CELDAS PINTADAS del archivo original"): si el Excel del caso trae celdas pintadas, esas y nada mas; si
   * no, una sola celda de la lectura del error (el consumo en un error de lectura; si no, la fecha) y, en
   * Observaciones, solo el codigo de cada ordenativo de esa lectura. Lo amarillo va en negrita (el usuario,
   * 2026-12-14: "que se marquen en negrita las celdas pintadas de amarillo").
   */
  const copiar = marcar && (h.lecturas.pintadas.size > 0 || (h.ordenativos?.pintadas.size ?? 0) > 0);
  // Si ese dia hubo varias, la ultima.
  const unaLectura = Math.max(-1, ...delError);
  const iFechaCol = columnas.findIndex((c) => c.i === iFecha);
  const amarilla = deLectura && valor >= 0 ? valor : iFechaCol;

  const detalle: TablaHistorial = {
    titulos: columnas.map((c) => ({ texto: c.titulo, rojo: normalizar(c.titulo) === N.consumo })),
    filas: lecturas.map(({ fila }, n) => {
      const delErr = marcar && !copiar && delError.has(n);
      const pintadas = copiar ? h.lecturas.pintadas.get(fila) : undefined;
      return columnas.map((c, k): CeldaHistorial => {
        const texto = c.i === CONSUMO ? (consumos[n] ?? '') : mostrar(fila[c.i], c.i === iFecha, h.fecha1904);
        const consumo = normalizar(c.titulo) === N.consumo;
        const celda: CeldaHistorial = { texto, derecha: esNumero(texto) };
        if (consumo) Object.assign(celda, { rojo: true, negrita: true });
        if (pintadas?.has(c.i)) Object.assign(celda, { amarillo: true, negrita: true });
        if (delErr && (destacadas.has(normalizar(c.titulo)) || (deLectura && k === valor))) Object.assign(celda, { negrita: true, ...(k === valor ? { rojo: true } : {}) });
        if (delErr && n === unaLectura && k === amarilla) Object.assign(celda, { amarillo: true, negrita: true });
        return celda;
      });
    }),
  };

  let observaciones: TablaHistorial | null = null;
  if (h.ordenativos) {
    const o = h.ordenativos;
    const iO = o.titulos.map(normalizar).indexOf(N.fecha);
    const iCodigo = o.titulos.map(normalizar).indexOf(N.ordenativo);
    const visibles = o.titulos.map((t, i) => ({ t, i })).filter(({ t }) => t !== '');
    observaciones = {
      titulos: visibles.map(({ t }) => ({ texto: t })),
      filas: porFecha(o.filas, iO, h.fecha1904).map(({ fila, cuando }) => {
        // Los ordenativos de la lectura del error: los del mismo momento (al segundo).
        const delErr = marcar && !copiar && cuando !== null && momentos.some((m) => Math.abs(m - cuando) < 1 / 86400);
        // Una fila con alguna celda pintada en el Excel va entera en amarillo, tambien sus celdas vacias (el usuario,
        // 2026-12-14: "que se marque toda la fila en amarillo, no solo donde hay texto").
        const pintada = copiar && o.pintadas.has(fila);
        return visibles.map(({ i }): CeldaHistorial => {
          // El codigo con sus dos cifras, como en la minuta ("06", no 6), si el Excel lo guardo como numero.
          const crudo = mostrar(fila[i], i === iO, h.fecha1904);
          const texto = i === iCodigo && /^\d$/.test(crudo) ? `0${crudo}` : crudo;
          const amarillo = pintada || (delErr && i === iCodigo);
          return { texto, derecha: esNumero(texto), ...(delErr || amarillo ? { negrita: true } : {}), ...(amarillo ? { amarillo: true } : {}) };
        });
      }),
    };
  }
  return { detalle, observaciones, marcada: copiar || delError.size > 0, archivo: h.archivo };
}

/** Los avisos de un lector: los casos sin su Excel y en los que no se encontro la lectura del error. */
export function avisosDeCasos(nombre: string, casos: Pick<Caso, 'cuenta' | 'fechaError'>[], tablas: (TablasDeCaso | null)[], marcar: boolean): string[] {
  return casos.flatMap((c, i) => {
    const t = tablas[i];
    if (!t) return [`${nombre}, caso ${i + 1} (cuenta ${c.cuenta}): no está su Excel; Detalle y Observaciones quedan en blanco para pegar.`];
    if (marcar && !t.marcada) return [`${nombre}, caso ${i + 1} (cuenta ${c.cuenta}): en ${t.archivo} no hay una lectura del ${c.fechaError} (la fecha error): sale sin amarillo.`];
    return [];
  });
}
