import { ErrorDeDatos, fechaDe, formatoFecha, leerFilas, limpiarEntero, limpiarTexto, MESES, normalizar, nombreDeArchivo, solapaEnArchivo } from '../bolson/datos';

/*
 * Los datos de los informes de auditoria interna (el usuario, 2026-10-06):
 * del Excel de las auditorias internas de un periodo ("Auditorias_Internas_
 * Octubre.xlsx", solapa "Auditorias 16-09 al 15-10"), en formato de base de
 * datos, un informe por auditoria: un lector, una ruta y un dia leidos,
 * auditados un dia. Cada fila es un tipo de error de una auditoria:
 *
 *   LEGAJO | APELLIDO Y NOMBRES | DISTRIBUIDORA | Fecha realizada | Ruta | Muestra |
 *   Errores | Ordenativo | Fecha Auditoria | % | CANT
 *
 * (Errores: cuantas veces; Ordenativo: que, "no inf 40-47", "mal inf 31 va
 * 32"; % y CANT, los de toda la auditoria: se recalculan con la suma de
 * Errores y la Muestra). Si tiene una columna "Auditor" (o "Auditado por"),
 * de ahi sale quien audito cada ruta (el usuario, 2026-12-10: "el auditor que
 * audito cada ruta. ES IMPORTANTE"); si no, se escribe en la pestana.
 *
 * El formato nuevo (el usuario, 2026-12-24: "Acumulado control de Calidad hasta 2026 10-12", solapa "Ene Int 27"):
 * una fila por codigo, con todos los datos en cada fila (sin celdas combinadas), y dos columnas mas:
 *
 *   ... | Errores | Ordenativo (el codigo: 30) | Tipo de error (Omisión, Mal informado) | Multable (Si, No) |
 *   Fecha Auditoria | Auditor
 *
 * Una auditoria sin errores tiene Errores y Ordenativo vacios. Los no multables (Multable "No") van en el Word
 * marcados NO MULTABLE y no cuentan para el % ni el resultado (el Word de ejemplo del usuario, el de la ruta
 * 132340 del 04/12/2026: 0,00 %, EXCELENTE, y la hoja del 55 con "NO MULTABLE"). Sin la
 * columna Multable (el formato viejo), todos son multables.
 *
 * Los casos dobles (el usuario, 2026-12-24: "los que son en conjunto 40-45, que se multa cada uno"): una columna
 * "Caso" opcional; las filas de una auditoria con el mismo Caso ("40-45" en la del 40 y en la del 45) son el mismo
 * medidor. Cada fila sigue siendo su error (dos errores, dos multas); el Word las junta en una hoja (medidoresDe). Sin DOM ni librerias: recibe la solapa como matriz
 * (sheet_to_json con header: 1), como los informes de bolson (../bolson/datos.ts),
 * y usa sus reglas de fechas, textos y nombres de archivo.
 */

export const COLUMNAS_AUDITORIA = ['LEGAJO', 'APELLIDO Y NOMBRES', 'DISTRIBUIDORA', 'Fecha realizada', 'Ruta', 'Muestra', 'Errores', 'Ordenativo', 'Fecha Auditoria'];

/**
 * La columna del auditor, si el Excel la tiene (no es obligatoria: el acumulado del usuario no la tiene): "Auditor",
 * "Auditora", "Auditor/a", "Auditores", "Nombre del auditor", "Auditor interno", "Auditado por", "Auditó". No
 * "Fecha Auditoria" ni "Auditoria".
 */
export const esColumnaAuditor = (titulo: string): boolean => /^(nombre del )?auditor(a|es|\/a)?( interno| interna)?$|^auditad[oa] por$|^audito$/.test(normalizar(titulo));

/** Que clase de error es: siempre una de estas tres (el usuario, 2026-12-24); no hay "otro". */
export type TipoError = 'omision' | 'mal' | 'lectura';

/** Como se llama cada clase en el Word ("Tipo de error" del detalle) y en el resumen. */
export const TIPOS_ERROR: Record<TipoError, string> = {
  omision: 'Omisión',
  mal: 'Mal informado',
  lectura: 'Error de lectura',
};

/** Un renglon de errores de una auditoria (una fila del Excel). */
export interface FilaError {
  cantidad: number;
  /** Para leer: "No informa 40, se coloca 45". */
  texto: string;
  tipo: TipoError;
  /** Los codigos: "40-45", "31 (va 32)"; "-" si no tiene. */
  ordenativos: string;
  /** Columna Multable "No": va en el Word como NO MULTABLE y no cuenta para el % (sin la columna, todos son multables). */
  multable: boolean;
  /** La columna Caso, normalizada: las filas con el mismo son el mismo medidor; '' si esta vacia. */
  caso: string;
}

/** Una auditoria: un informe (un Word). */
export interface Auditoria {
  /** Legajo de la empresa. */
  legajoEmpresa: string;
  /** "Perez Ana" (del Excel, con mayuscula inicial). */
  nombre: string;
  /** Legajo de la distribuidora. */
  legajoDistribuidora: string;
  /** Fecha realizada: el dia que se leyo la ruta (dd/mm/aaaa). */
  fechaLectura: string;
  ruta: string;
  muestra: number;
  fechaAuditoria: string;
  /** Quien la audito, del Excel (la columna del auditor); '' si no lo dice (se escribe en la pestana). */
  auditor: string;
  errores: FilaError[];
  /** La suma de Errores (multables y no multables: cada uno es un medidor con foto). */
  total: number;
  /** Los de Multable "No". */
  noMultables: number;
  /** Los multables / muestra (0,0157 es 1,57 %): lo que se compara con el maximo. */
  porcentaje: number;
  /** "Perez_Ana_Auditoria_Interna_Ruta_132100_28-09-2026.docx". */
  archivo: string;
}

export interface DatosAuditorias {
  solapa: string;
  /** "OCTUBRE": el mes del periodo (del nombre de la solapa o del archivo). */
  periodo: string;
  /** "16-09 al 15-10" (del nombre de la solapa), o vacio. */
  rango: string;
  auditorias: Auditoria[];
  /** Errores multables de todas las auditorias. */
  errores: number;
  noMultables: number;
  lectores: number;
}

const dos = (s: string | number): string => String(s).padStart(2, '0');

/**
 * El periodo de un nombre de solapa o de archivo: "Auditorias 16-09 al 15-10"
 * da OCTUBRE (el mes en que termina) y "16-09 al 15-10"; "Auditorias_Internas_
 * Octubre" y "Oct int 26" (las solapas del acumulado del usuario, 2026-10-17) dan OCTUBRE y su periodo, del 16 del mes
 * anterior al 15 (el usuario, 2026-12-24: "si es periodo enero, entonces es del 16-12 al 15-01"). Sin nada de eso, vacios.
 */
export function periodoDe(nombre: string): { periodo: string; rango: string } {
  const r = /(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*al\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})/i.exec(nombre);
  if (r) {
    const mes = MESES[Number(r[4]) - 1];
    if (mes) return { periodo: mes.toUpperCase(), rango: `${dos(r[1]!)}-${dos(r[2]!)} al ${dos(r[3]!)}-${dos(r[4]!)}` };
  }
  for (const palabra of palabras(nombre)) {
    const i = mesDe(palabra);
    if (i >= 0) return { periodo: MESES[i]!.toUpperCase(), rango: `16-${dos(((i + 11) % 12) + 1)} al 15-${dos(i + 1)}` };
  }
  return { periodo: '', rango: '' };
}

/** Las palabras de un nombre de solapa o de archivo, normalizadas ("Oct int 26" -> oct, int, 26). */
const palabras = (nombre: string): string[] => normalizar(nombre.replace(/[_.-]+/g, ' ')).split(' ');

/** El mes (0 a 11) de una palabra entera o abreviada ("octubre", "oct", "sept", "set", "setiembre"); -1 si no es un mes. */
function mesDe(palabra: string): number {
  if (palabra.length < 3) return -1;
  if ('setiembre'.startsWith(palabra)) return 8;
  return MESES.findIndex((m) => normalizar(m).startsWith(palabra));
}

/**
 * Las solapas que se prueban de entrada, en orden; se queda la primera que tenga auditorias (el usuario, 2026-10-17:
 * "Si dice Oct int 26, que salga Periodo: Octubre", sin elegir la solapa a mano). Son las mensuales de auditorias
 * internas ("Oct int 26", "Ene Int", "Septiembre internas"; no las cruzadas ni los totales), la mas reciente primero
 * (por anio y mes; las que no dicen el anio, antes que las que lo dicen; el mismo mes, la de mas a la derecha), hasta
 * tres: el mes que recien empieza suele estar vacio ("Nov int 26" el 17/10). Sin ninguna asi, la primera que habla de
 * auditorias, o la primera.
 */
export function solapasPorDefecto(nombres: string[]): string[] {
  const mensuales = nombres
    .map((nombre, orden) => {
      const p = palabras(nombre);
      const anio = p.find((w) => /^(\d{2}|\d{4})$/.test(w));
      return {
        nombre,
        orden,
        mes: p.map(mesDe).find((i) => i >= 0) ?? -1,
        interna: p.some((w) => w === 'int' || w.startsWith('intern')),
        anio: anio ? Number(anio.length === 2 ? `20${anio}` : anio) : 0,
      };
    })
    .filter((s) => s.interna && s.mes >= 0)
    .sort((x, y) => y.anio - x.anio || y.mes - x.mes || y.orden - x.orden);
  if (mensuales.length) return mensuales.slice(0, 3).map((s) => s.nombre);
  const una = nombres.find((n) => normalizar(n).includes('audit')) ?? nombres[0];
  return una === undefined ? [] : [una];
}

/** Una solapa sin ninguna auditoria (un mes que recien empieza): de entrada se prueba la anterior (solapasPorDefecto). */
export class SolapaVacia extends ErrorDeDatos {}

/**
 * El encabezado de una tabla dinamica pegada debajo de los datos (Excel en castellano o en ingles; las solapas de
 * enero y febrero de 2026 del acumulado del usuario tienen una, con "Suma de Errores" por lector y "Total general"):
 * desde ahi es un resumen, no auditorias.
 */
const TABLA_DINAMICA = ['etiquetas de fila', 'row labels'];

/**
 * El nombre de una persona (lector, auditor): "PEREZ ANA" -> "Perez Ana" (cada palabra con mayuscula inicial; las
 * tildes quedan). No es nombrePropio de lib/formato.ts, que es para direcciones (deja "de", siglas y numeros).
 */
export function nombreDePersona(s: string): string {
  return s
    .toLocaleLowerCase('es')
    .split(/(\s+|-)/)
    .map((p) => p.charAt(0).toLocaleUpperCase('es') + p.slice(1))
    .join('');
}

/**
 * "PEREZ ANA MARIA" -> "PEREZ ANA": el apellido y el primer nombre, para el resumen de auditorias (el usuario, 2026-12-24). El
 * Excel no separa el apellido: "D' Angelo", "De la Cruz" y un segundo apellido terminado en -ez, -iaz o -uiz ("Lopez
 * Gomez Luis") van enteros.
 * shortcut: otro apellido doble ("Lopez Castro Luis") pierde el nombre; si aparece uno, separar las columnas en el Excel.
 */
export const apellidoYNombre = (completo: string): string =>
  /^(?:(?:d'|de|del|di|da|la|las|los|san|van|von) +)*\S+(?: +\S*(?:ez|[ií]az|uiz)(?= +\S))? +\S+/i.exec(completo)?.[0] ?? completo;

/** La clase de error de la columna "Tipo de error" ("Omisión", "Mal informado") o del texto de Ordenativo ("no inf 24", "mal inf 31"); null si no la dice. */
export function tipoDeError(original: unknown): TipoError | null {
  const s = normalizar(original);
  if (/^(omis|no\s*inf)/.test(s)) return 'omision';
  if (/^mal\s*inf/.test(s)) return 'mal';
  return /lectura|\blect\b/.test(s) ? 'lectura' : null;
}

/** El texto del Excel para leer: "no inf 40 - se coloca 45" -> "No informa 40, se coloca 45". */
export function textoDeError(original: string): string {
  const s = limpiarTexto(original)
    .replace(/^no\s*inf(?:orma|\.)?(?=\s|\d|$)/i, 'No informa')
    .replace(/^mal\s*inf(?:orma|ormado|\.)?(?=\s|\d|$)/i, 'Mal informa')
    .replace(/\s+-\s+/g, ', ')
    .replace(/\s+va\s+/gi, ', va ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Los codigos de ordenativo del texto: "40-45"; uno mal informado, "31 (va 32)"; "-" si no hay. */
export function ordenativosDe(original: string): string {
  const s = limpiarTexto(original);
  const codigos = (t: string): string[] => t.match(/\d+/g) ?? [];
  const va = /^(.*?)\bva\b(.*)$/i.exec(s);
  if (va && tipoDeError(s) === 'mal') {
    const antes = codigos(va[1]!);
    const despues = codigos(va[2]!);
    if (antes.length && despues.length) return `${antes.join('-')} (va ${despues.join('-')})`;
  }
  const todos = codigos(s);
  return todos.length ? todos.join('-') : '-';
}

/** Multable "No" (o "No multable"); "Si", vacia o sin la columna, multable. */
const esMultable = (v: unknown): boolean => !/^no\b/.test(normalizar(v));

/** Los multables de una auditoria: los que cuentan para el % y el resultado. */
export const multables = (a: Auditoria): number => a.total - a.noMultables;

/** El auditor de una celda: "PEREZ JUAN" -> "Perez Juan" (como los lectores); vacia, ''. */
function auditorDe(v: unknown): string {
  const s = limpiarTexto(v);
  return s === '-' ? '' : nombreDePersona(s);
}

/** Un numero entero (Errores, Muestra) o null. */
function entero(v: unknown): number | null {
  const s = limpiarEntero(v);
  return /^\d+$/.test(s) ? Number(s) : null;
}

/** El porcentaje como en el Word: "1,57%" (con dos decimales); el maximo, "1%" o "1,5%". */
export function porcentajeTexto(fraccion: number): string {
  return `${(fraccion * 100).toFixed(2).replace('.', ',')}%`;
}
export function maximoTexto(porciento: number): string {
  return `${String(Number(porciento.toFixed(2))).replace('.', ',')}%`;
}

/** Pasa el maximo permitido (en %, 1 es 1 %): se compara con dos decimales, como se muestra (1,00 % no lo pasa). */
export const excedido = (a: Auditoria, maximo: number): boolean => Math.round(a.porcentaje * 10000) / 100 > maximo;

/** El resultado del Word (el usuario, 2026-10-20): EXCELENTE sin ningun error, DENTRO DEL LÍMITE PERMITIDO hasta el maximo, EXCEDIDO si lo pasa. */
export type Resultado = 'EXCELENTE' | 'DENTRO DEL LÍMITE PERMITIDO' | 'EXCEDIDO';
export const resultadoDe = (a: Auditoria, maximo: number): Resultado => (excedido(a, maximo) ? 'EXCEDIDO' : multables(a) === 0 ? 'EXCELENTE' : 'DENTRO DEL LÍMITE PERMITIDO');

/** El orden de las clases en el Word (el usuario, 2026-10-20: "que agrupe por tipo de error"). */
export const ORDEN_TIPOS: TipoError[] = ['omision', 'mal', 'lectura'];

/** Los errores multables de cada clase, con su nombre del Word, en su orden; solo las que tiene (el resumen en PDF, ../resumen.ts). */
export function erroresPorTipo(a: Auditoria): [string, number][] {
  return ORDEN_TIPOS.map((t): [string, number] => [TIPOS_ERROR[t], a.errores.filter((e) => e.tipo === t && e.multable).reduce((s, e) => s + e.cantidad, 0)]).filter(([, n]) => n > 0);
}

/** Un error de a uno: una fila del Excel con Errores 2 son dos. n: su lugar entre los de la auditoria, como vienen en el Excel. */
export interface ErrorUno {
  n: number;
  tipo: TipoError;
  texto: string;
  ordenativos: string;
  multable: boolean;
}

/**
 * Los medidores con error, en el orden del Excel: cada error de a uno es un medidor, salvo los del mismo Caso, que son
 * uno con todos sus errores (el del lugar de su primera fila). Con Errores 2 en las filas de un caso, dos medidores
 * con los dos errores; si no tienen la misma cantidad, los ultimos medidores llevan los de las filas que alcancen.
 */
export function medidoresDe(a: Auditoria): ErrorUno[][] {
  let n = 0;
  const filas = a.errores.map((e) => Array.from({ length: e.cantidad }, (): ErrorUno => ({ n: n++, tipo: e.tipo, texto: e.texto, ordenativos: e.ordenativos, multable: e.multable })));
  const vistos = new Set<string>();
  return a.errores.flatMap((e, i) => {
    if (!e.caso) return filas[i]!.map((uno) => [uno]);
    if (vistos.has(e.caso)) return [];
    vistos.add(e.caso);
    const delCaso = filas.filter((_, k) => a.errores[k]!.caso === e.caso);
    return Array.from({ length: Math.max(...delCaso.map((f) => f.length)) }, (_, j) => delCaso.flatMap((f) => (f[j] ? [f[j]] : [])));
  });
}

/** Los codigos de las filas del mismo Caso de una auditoria (["40", "45"]), para aclararlo en la tabla; vacio si no es un caso de varias filas. */
export function codigosDelCaso(a: Auditoria, e: FilaError): string[] {
  const delCaso = e.caso ? a.errores.filter((x) => x.caso === e.caso) : [];
  return delCaso.length > 1 ? delCaso.map((x) => x.ordenativos) : [];
}

/**
 * Arma las auditorias de una solapa. archivo: el nombre del Excel (si la
 * solapa no dice el periodo, puede decirlo el archivo). fecha1904: el libro
 * cuenta los dias desde 1904.
 */
export function armarAuditorias({ matriz, solapa, archivo = '', fecha1904 = false }: { matriz: unknown[][]; solapa: string; archivo?: string; fecha1904?: boolean }): DatosAuditorias {
  if (!matriz.some((f) => f.some((v) => limpiarTexto(v) !== '-'))) throw new SolapaVacia(`La solapa "${solapa}" está vacía.`);
  const todas = leerFilas(matriz, COLUMNAS_AUDITORIA, solapa, { Auditor: esColumnaAuditor, Tipo: (t) => t === 'tipo de error', Multable: (t) => t === 'multable', Caso: (t) => t === 'caso' });
  const fin = todas.findIndex((f) => Object.values(f).some((v) => TABLA_DINAMICA.includes(normalizar(v))));
  const filas = fin < 0 ? todas : todas.slice(0, fin);
  const grupos = new Map<string, Auditoria & { orden: number; primera: number }>();
  const renglon = (cantidad: number, f: Record<string, unknown>, fila: string): FilaError => {
    let original = limpiarTexto(f['Ordenativo']);
    const tipo = tipoDeError(f['Tipo']) ?? tipoDeError(original);
    // Un codigo solo no dice si se omitio o se informo mal: se pide, no se adivina.
    if (!tipo) throw new ErrorDeDatos(`En la solapa "${solapa}", ${fila} (${original}) no dice el tipo de error: completá la columna "Tipo de error" con Omisión, Mal informado o Error de lectura.`);
    // Formato nuevo: el Ordenativo es solo el codigo y el tipo va aparte ("30" + "Omisión" -> "No informa 30").
    if (tipo !== 'lectura' && /^\d+(\s*[-/]\s*\d+)*$/.test(original)) original = `${tipo === 'omision' ? 'no inf' : 'mal inf'} ${original}`;
    const caso = limpiarTexto(f['Caso']);
    return { cantidad, texto: original === '-' ? '-' : textoDeError(original), tipo, ordenativos: ordenativosDe(original), multable: esMultable(f['Multable']), caso: caso === '-' ? '' : normalizar(caso) };
  };
  const sumar = (a: Auditoria, e: FilaError): void => {
    a.errores.push(e);
    a.total += e.cantidad;
    if (!e.multable) a.noMultables += e.cantidad;
  };
  // La auditoria de la fila anterior: las de abajo de un bloque son suyas (ver abajo).
  let ultima: (Auditoria & { orden: number; primera: number }) | null = null;
  filas.forEach((f, n) => {
    const nombreExcel = limpiarTexto(f['APELLIDO Y NOMBRES']);
    const legajoEmpresa = limpiarEntero(f['LEGAJO']);
    const original = limpiarTexto(f['Ordenativo']);
    if (nombreExcel === '-' && legajoEmpresa === '-') {
      // Celdas combinadas (el usuario, 2026-10-17: "la pág me da menos errores de los que en realidad son"): una
      // auditoria con varios tipos de error ocupa varias filas, y el legajo, el nombre, la ruta, la muestra y las fechas
      // estan solo en la primera. Una fila con Errores y Ordenativo pero sin lector es de la auditoria de arriba; sin
      // Ordenativo, es un renglon vacio o de totales.
      const cantidad = entero(f['Errores']);
      if (ultima && !ultima.auditor) ultima.auditor = auditorDe(f['Auditor']);
      if (ultima && original !== '-' && cantidad) sumar(ultima, renglon(cantidad, f, `una fila de ${ultima.nombre}`));
      return;
    }
    const fila = `la fila de ${nombreExcel !== '-' ? nombreExcel : `legajo ${legajoEmpresa}`}`;
    // Sin Errores ni Ordenativo: sin errores (el formato nuevo deja las dos vacias).
    const cantidad = entero(f['Errores']) ?? (original === '-' ? 0 : null);
    if (cantidad === null) throw new ErrorDeDatos(`En la solapa "${solapa}", ${fila} (${original}) no tiene un número en "Errores".`);
    const muestra = entero(f['Muestra']);
    if (!muestra) throw new ErrorDeDatos(`En la solapa "${solapa}", ${fila} no tiene la "Muestra" (la cantidad de lecturas auditadas).`);
    const lectura = fechaDe(f['Fecha realizada'], fecha1904);
    const auditada = fechaDe(f['Fecha Auditoria'], fecha1904);
    const ruta = limpiarEntero(f['Ruta']);
    const clave = [legajoEmpresa, nombreExcel, ruta, formatoFecha(lectura), formatoFecha(auditada)].join('|');
    let a = grupos.get(clave);
    if (!a) {
      a = {
        legajoEmpresa,
        nombre: nombreExcel === '-' ? '-' : nombreDePersona(nombreExcel),
        legajoDistribuidora: limpiarEntero(f['DISTRIBUIDORA']),
        fechaLectura: formatoFecha(lectura),
        ruta,
        muestra,
        fechaAuditoria: formatoFecha(auditada),
        auditor: '',
        errores: [],
        total: 0,
        noMultables: 0,
        porcentaje: 0,
        archivo: `${nombreDeArchivo(nombreExcel)}_Auditoria_Interna_Ruta_${solapaEnArchivo(ruta)}_${formatoFecha(auditada).replace(/\//g, '-')}`,
        orden: auditada?.orden ?? Number.MAX_SAFE_INTEGER,
        primera: n,
      };
      grupos.set(clave, a);
    }
    // El auditor: el de la primera fila que lo diga.
    if (!a.auditor) a.auditor = auditorDe(f['Auditor']);
    if (cantidad > 0) sumar(a, renglon(cantidad, f, fila));
    ultima = a;
  });
  if (!grupos.size) throw new SolapaVacia(`La solapa "${solapa}" no tiene auditorías (filas con el lector).`);

  // Por fecha de auditoria y, el mismo dia, como vienen en el Excel.
  const lista = [...grupos.values()].sort((x, y) => x.orden - y.orden || x.primera - y.primera);
  const usados = new Map<string, number>();
  const auditorias: Auditoria[] = lista.map(({ orden: _orden, primera: _primera, ...a }) => {
    const veces = (usados.get(a.archivo) ?? 0) + 1;
    usados.set(a.archivo, veces);
    return { ...a, porcentaje: multables(a) / a.muestra, archivo: `${a.archivo}${veces > 1 ? `_${veces}` : ''}.docx` };
  });
  const p = periodoDe(solapa);
  const deArchivo = periodoDe(archivo);
  return {
    solapa,
    periodo: p.periodo || deArchivo.periodo,
    rango: p.rango || deArchivo.rango,
    auditorias,
    errores: auditorias.reduce((s, a) => s + multables(a), 0),
    noMultables: auditorias.reduce((s, a) => s + a.noMultables, 0),
    lectores: new Set(auditorias.map((a) => `${a.legajoEmpresa}|${a.nombre}`)).size,
  };
}

/** El zip de todos: "Auditorias_Internas_Octubre.zip" (como el Excel del usuario). */
export const zipDeAuditorias = (periodo: string): string => `Auditorias_Internas_${nombreDeArchivo(periodo || 'periodo')}.zip`;
