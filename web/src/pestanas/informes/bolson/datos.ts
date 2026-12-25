/*
 * Los datos de los informes de errores de bolson (la pestana Errores de
 * bolson, la version web de generar_informe_semanal.py): de las filas de dos solapas del Excel (la de
 * la semana o el mes y la del acumulado anual) arma un informe por lector,
 * con los valores ya limpios para mostrar.
 *
 * Sin DOM ni librerias: recibe cada solapa como una matriz de valores (la
 * primera fila con los nombres de las columnas en algun renglon de arriba),
 * como la da SheetJS con sheet_to_json(hoja, { header: 1, raw: true }). Asi
 * se prueba aparte (web/test/informes-bolson.test.ts). Las reglas de fechas,
 * textos y nombres de archivo las usan tambien los de auditoria interna.
 */

export const COLUMNAS_SEMANA = [
  'cuenta', 'Ruta', 'lector', 'Nombre', 'convenio', 'tipomulta', 'detallemulta', 'fechapenal', 'fechaerror',
  'estadoerr', 'ordenaterr', 'fechapost', 'estadopost', 'tipomedi', 'observac', 'ciclo', 'direccion', 'partido', 'placa',
];
export const COLUMNAS_ANUAL = ['lector', 'periodo'];

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/** Un error que se muestra al usuario tal cual (falta una columna, una solapa vacia...). */
export class ErrorDeDatos extends Error {}

/** Una fecha del Excel: dia, mes y anio, y el numero de serie de Excel (con la hora, si la tenia) para ordenar. */
export interface Fecha {
  y: number;
  m: number;
  d: number;
  orden: number;
}

/** Una fila de una solapa: columna -> valor crudo. */
export type FilaExcel = Record<string, unknown>;

/** Un caso de la semana, con los valores ya limpios para mostrar. */
export interface Caso {
  fechaPenal: string;
  fechaError: string;
  cuenta: string;
  ruta: string;
  ciclo: string;
  tipoMulta: string;
  detalleMulta: string;
  estadoErr: string;
  ordenatErr: string;
  fechaPost: string;
  estadoPost: string;
  medidor: string;
  observacion: string;
  direccion: string;
  partido: string;
  placa: string;
}

/** El informe de un lector. */
export interface Informe {
  nombre: string;
  legajo: string;
  convenio: string;
  /** "21/09/2026 al 25/09/2026" o la fecha sola. */
  penalizaciones: string;
  anio: number;
  casos: Caso[];
  /** Los tipomulta distintos de sus casos, en orden (la nota "Tipos de multa" debajo de la tabla). */
  tipos: string[];
  /** Errores por mes de la solapa anual, de enero al ultimo mes con datos, y su total; null si no tiene legajo (no se sabe cuales son suyos). */
  acumulado: number[] | null;
  total: number | null;
  /** "Perez_Ana_Errores_Bolson.docx". */
  archivo: string;
}

export interface Datos {
  solapa: string;
  anio: number;
  meses: string[];
  /** De toda la solapa. */
  penalizaciones: string;
  /** Las fechas del nombre de los Word, "05-10 al 15-10" (periodoParaNombre). */
  periodoNombre: string;
  /** El dia en que se arman (la fecha de emision), dd/mm/aaaa. */
  emision: string;
  casos: number;
  informes: Informe[];
  /** Lo que falta en los acumulados: las filas de la solapa anual que no se contaron y los lectores sin legajo (la pantalla lo dice). */
  avisos: string[];
}

/** Para comparar nombres de columnas y meses: sin tildes, en minusculas y con un solo espacio. */
export function normalizar(v: unknown): string {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Un numero como texto, sin notacion cientifica ni decimales de mas (23293 y no 23293.0000001). */
export function numeroATexto(n: number): string {
  if (!Number.isFinite(n)) return '-';
  if (Number.isInteger(n)) return n.toFixed(0);
  return String(Number(n.toFixed(10)));
}

/**
 * Texto limpio (clean del script): sin _x000D_, sin saltos de linea (ni el
 * "\n" escrito como texto), con un solo espacio; vacio o solo guiones y
 * espacios ("-   -") es "-".
 */
export function limpiarTexto(v: unknown): string {
  if (v === null || v === undefined) return '-';
  if (typeof v === 'number') return numeroATexto(v);
  if (v instanceof Date) return formatoFecha(fechaDe(v));
  const s = String(v)
    .replace(/_x000D_/gi, ' ')
    .replace(/\\n/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return /^[-\s_]*$/.test(s) ? '-' : s;
}

/** Cuenta y ruta: enteros, sin decimales ni notacion cientifica (8061234567 y no 8.06E+09). */
export function limpiarEntero(v: unknown): string {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v).toFixed(0) : '-';
  const s = limpiarTexto(v);
  if (/^-?\d+([.,]0*)?$/.test(s)) return s.replace(/[.,]0*$/, '');
  if (/^-?\d+(\.\d+)?e\+?\d+$/i.test(s)) return Math.round(Number(s)).toFixed(0);
  return s;
}

const DIA_MS = 86400000;
/** Dias entre el 30/12/1899 (el cero de las fechas de Excel) y el 1/1/1970. */
const EXCEL_1970 = 25569;

function fechaValida(y: number, m: number, d: number): Fecha | null {
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return null;
  const f = new Date(Date.UTC(y, m - 1, d));
  if (f.getUTCMonth() !== m - 1) return null;
  return { y, m, d, orden: f.getTime() / DIA_MS + EXCEL_1970 };
}

function desdeSerial(serial: number): Fecha | null {
  if (!(serial >= 1 && serial <= 2958465)) return null;
  const f = new Date(Math.round((serial - EXCEL_1970) * DIA_MS));
  const r = fechaValida(f.getUTCFullYear(), f.getUTCMonth() + 1, f.getUTCDate());
  return r && { ...r, orden: serial };
}

/**
 * Una fecha del Excel: fecha de Excel (numero de serie, con o sin hora), texto
 * como "26/8/2026", "26-08-26" o "2026-08-26", o un Date. Devuelve null si
 * esta vacia o no es una fecha. fecha1904: el libro cuenta los dias desde 1904
 * (los de Mac viejos).
 */
export function fechaDe(v: unknown, fecha1904 = false): Fecha | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return desdeSerial(fecha1904 ? v + 1462 : v);
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return fechaValida(v.getFullYear(), v.getMonth() + 1, v.getDate());
  }
  const s = limpiarTexto(v);
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:[ T].*)?$/.exec(s);
  if (m) {
    const y = Number(m[3]);
    return fechaValida(y < 100 ? 2000 + y : y, Number(m[2]), Number(m[1]));
  }
  m = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:[ T].*)?$/.exec(s);
  if (m) return fechaValida(Number(m[1]), Number(m[2]), Number(m[3]));
  if (/^\d+(\.\d+)?$/.test(s)) return desdeSerial(Number(s) + (fecha1904 ? 1462 : 0));
  return null;
}

const dos = (n: number): string => String(n).padStart(2, '0');

/** dd/mm/aaaa, o "-" si no hay fecha. */
export function formatoFecha(f: { y: number; m: number; d: number } | null): string {
  return f ? `${dos(f.d)}/${dos(f.m)}/${f.y}` : '-';
}

/** "21/09/2026 al 25/09/2026", la fecha sola si es una, o "-". */
export function rangoDeFechas(fechas: (Fecha | null)[]): string {
  const validas = fechas.filter((f): f is Fecha => !!f);
  const [primera] = validas;
  if (!primera) return '-';
  const dia = (f: Fecha): number => f.y * 10000 + f.m * 100 + f.d;
  let min = primera;
  let max = primera;
  for (const f of validas) {
    if (dia(f) < dia(min)) min = f;
    if (dia(f) > dia(max)) max = f;
  }
  return dia(min) === dia(max) ? formatoFecha(min) : `${formatoFecha(min)} al ${formatoFecha(max)}`;
}

/** El mes (0 a 11) de la columna periodo: "Octubre", "oct", "Setiembre", "Octubre 2026", "10/2026", "2026-10", una fecha o el numero de mes; null si no dice un mes. */
export function mesDePeriodo(v: unknown, fecha1904 = false): number | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getMonth();
  const s = typeof v === 'number' ? numeroATexto(v) : normalizar(v);
  const palabra = s.split(/[\s/-]/)[0] ?? '';
  if (palabra.length >= 3) {
    const i = MESES.findIndex((mes) => normalizar(mes).startsWith(palabra.slice(0, 3)));
    if (i >= 0) return i;
    if (palabra.startsWith('set')) return 8;
  }
  const n = Number((/^(\d{1,2})(?:[/-]\d{4})?$/.exec(s) ?? /^\d{4}[/-](\d{1,2})$/.exec(s))?.[1]);
  if (n >= 1 && n <= 12) return n - 1;
  // Un numero suelto ("13", el anio solo) no es una fecha: Excel lo lee como un dia de 1900 o 1905.
  const f = fechaDe(v, fecha1904);
  return f && f.y >= 2000 ? f.m - 1 : null;
}

/**
 * El nombre de un lector en el nombre del archivo: sin tildes pero con la ñ
 * (el usuario, 2026-12-17: "que todos los informes usen la ñ, como viñas, que
 * esta saliendo como vinas"), cada palabra con mayuscula inicial y cada tramo
 * de lo que no es letra o numero, un guion bajo ("PEREZ ANA" -> "Perez_Ana",
 * "MUÑOZ JOSÉ" -> "Muñoz_Jose").
 */
export function nombreDeArchivo(s: string): string {
  const limpio = String(s)
    .normalize('NFKD')
    // NFKD separa la ñ en n + tilde (U+0303): se vuelve a juntar antes de sacar las tildes.
    .replace(/([nN])\u0303/g, (_, n: string) => (n === 'n' ? 'ñ' : 'Ñ'))
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9ñÑ]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .split('_')
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join('_');
  return limpio || 'Sin_Nombre';
}

/** El final del nombre del Word, como el informe de ejemplo del usuario: "Apellido_Nombre_Errores_Bolson" (y las fechas: archivoConPeriodo). */
export const SUFIJO_ARCHIVO = '_Errores_Bolson';

/**
 * Las fechas del nombre de los Word (el usuario, 2026-11-04: "las fechas en el
 * nombre de salida", de la columna fechapenal): de la primera a la ultima
 * fechapenal de toda la solapa, "05-10 al 15-10" (como sus archivos
 * "Apellido_Nombre_Errores_Bolson_05-10 al 15-10.docx"); una sola, "05-10"; sin
 * fechas, "".
 */
export function periodoParaNombre(fechas: (Fecha | null)[]): string {
  const dias = fechas.filter((f): f is Fecha => !!f).sort((a, b) => a.y * 10000 + a.m * 100 + a.d - (b.y * 10000 + b.m * 100 + b.d));
  const [primera] = dias;
  const ultima = dias[dias.length - 1];
  if (!primera || !ultima) return '';
  const dm = (f: Fecha): string => `${dos(f.d)}-${dos(f.m)}`;
  return dm(primera) === dm(ultima) ? dm(primera) : `${dm(primera)} al ${dm(ultima)}`;
}

/** El periodo en un nombre de archivo: sin lo que Windows no admite ni espacios de mas. */
const periodoEnArchivo = (periodo: string): string => periodo.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();

/** "Perez_Ana_Errores_Bolson.docx" + "05-10 al 15-10" -> "Perez_Ana_Errores_Bolson_05-10 al 15-10.docx" (sin periodo, igual). */
export function archivoConPeriodo(archivo: string, periodo: string): string {
  const p = periodoEnArchivo(periodo);
  return p ? archivo.replace(/\.docx$/i, `_${p}.docx`) : archivo;
}

/** El zip: "Errores_Bolson_05-10 al 15-10.zip"; sin periodo, "informes_<solapa>.zip". */
export function zipConPeriodo(solapa: string, periodo: string): string {
  const p = periodoEnArchivo(periodo);
  return p ? `Errores_Bolson_${p}.zip` : `informes_${solapaEnArchivo(solapa)}.zip`;
}

/** La solapa en el nombre de un archivo: tal cual (como el script), sin lo que Windows no admite. */
export function solapaEnArchivo(s: string): string {
  return String(s).replace(/[\\/:*?"<>|]+/g, '_').trim() || 'informes';
}

/**
 * Busca en los primeros renglones el de los nombres de las columnas (el que
 * tiene mas de las pedidas) y devuelve su fila y donde esta cada columna, o un
 * ErrorDeDatos que dice cuales faltan.
 */
function encontrarColumnas(matriz: unknown[][], requeridas: string[], solapa: string): { fila: number; indices: Map<string, number> } {
  const buscadas = requeridas.map(normalizar);
  let mejor = { fila: -1, indices: new Map<string, number>() };
  for (let r = 0; r < Math.min(matriz.length, 30); r++) {
    const fila = matriz[r] ?? [];
    const indices = new Map<string, number>();
    fila.forEach((v, i) => {
      const n = normalizar(v);
      if (n && buscadas.includes(n) && !indices.has(n)) indices.set(n, i);
    });
    if (indices.size > mejor.indices.size) mejor = { fila: r, indices };
    if (indices.size === buscadas.length) break;
  }
  const faltan = requeridas.filter((c) => !mejor.indices.has(normalizar(c)));
  if (faltan.length) {
    const lista = faltan.map((c) => `"${c}"`).join(', ');
    throw new ErrorDeDatos(faltan.length === 1 ? `En la solapa "${solapa}" falta la columna ${lista}.` : `En la solapa "${solapa}" faltan las columnas ${lista}.`);
  }
  return mejor;
}

/**
 * Las filas de una solapa como objetos { cuenta, Ruta, ... } (los valores
 * crudos), sin las que no tienen cuenta. La cuenta descarta filas tambien en
 * la solapa anual, si la tiene, aunque ahi no se pida. opcionales: columnas
 * que se leen si estan (la primera cuyo titulo, normalizado, cumple la
 * prueba); si no estan, su valor es null.
 */
export function leerFilas(matriz: unknown[][], requeridas: string[], solapa: string, opcionales: Record<string, (titulo: string) => boolean> = {}): FilaExcel[] {
  const { fila, indices } = encontrarColumnas(matriz, requeridas, solapa);
  const titulos = (matriz[fila] ?? []).map(normalizar);
  const iCuenta = titulos.indexOf('cuenta');
  const deOpcionales = Object.entries(opcionales).map(([c, es]): [string, number] => [c, titulos.findIndex((t) => t !== '' && es(t))]);
  const filas: FilaExcel[] = [];
  for (let r = fila + 1; r < matriz.length; r++) {
    const valores = matriz[r];
    if (!valores) continue;
    if (iCuenta >= 0 && limpiarTexto(valores[iCuenta]) === '-') continue;
    const o: FilaExcel = {};
    for (const c of requeridas) o[c] = valores[indices.get(normalizar(c)) ?? -1] ?? null;
    for (const [c, i] of deOpcionales) o[c] = valores[i] ?? null;
    filas.push(o);
  }
  return filas;
}

const porNombre = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

/** Un caso de la semana, listo para la tabla del informe, y su fechapenal (para ordenar). */
function caso(f: FilaExcel, fecha1904: boolean): { caso: Caso; penal: Fecha | null } {
  const penal = fechaDe(f['fechapenal'], fecha1904);
  return {
    caso: {
      fechaPenal: formatoFecha(penal),
      fechaError: formatoFecha(fechaDe(f['fechaerror'], fecha1904)),
      cuenta: limpiarEntero(f['cuenta']),
      ruta: limpiarEntero(f['Ruta']),
      ciclo: limpiarTexto(f['ciclo']),
      tipoMulta: limpiarTexto(f['tipomulta']),
      detalleMulta: limpiarTexto(f['detallemulta']),
      estadoErr: limpiarTexto(f['estadoerr']),
      ordenatErr: limpiarTexto(f['ordenaterr']),
      fechaPost: formatoFecha(fechaDe(f['fechapost'], fecha1904)),
      estadoPost: limpiarTexto(f['estadopost']),
      medidor: limpiarTexto(f['tipomedi']),
      observacion: limpiarTexto(f['observac']),
      direccion: limpiarTexto(f['direccion']),
      partido: limpiarTexto(f['partido']),
      placa: limpiarTexto(f['placa']),
    },
    penal,
  };
}

/**
 * Arma los informes, uno por Nombre (ordenados por nombre; sus casos, por
 * fechapenal). semana y anual: las matrices de las dos solapas; solapaSemana
 * y solapaAnual: sus nombres (para los mensajes y el informe); hoy: la fecha
 * de emision.
 */
export function armarInformes({
  semana,
  anual,
  solapaSemana,
  solapaAnual,
  fecha1904 = false,
  hoy = new Date(),
}: {
  semana: unknown[][];
  anual: unknown[][];
  solapaSemana: string;
  solapaAnual: string;
  fecha1904?: boolean;
  hoy?: Date;
}): Datos {
  const filasSemana = leerFilas(semana, COLUMNAS_SEMANA, solapaSemana);
  const filasAnual = leerFilas(anual, COLUMNAS_ANUAL, solapaAnual);
  if (!filasSemana.length) throw new ErrorDeDatos(`La solapa "${solapaSemana}" no tiene filas con cuenta.`);

  // El acumulado: filas de la solapa anual por legajo y mes, de enero al ultimo mes con datos (de cualquier lector).
  const porLegajo = new Map<string, number[]>();
  const sinMes: string[] = [];
  let sinLector = 0;
  let ultimoMes = -1;
  for (const f of filasAnual) {
    const mes = mesDePeriodo(f['periodo'], fecha1904);
    if (mes === null) {
      sinMes.push(limpiarTexto(f['periodo']));
      continue;
    }
    ultimoMes = Math.max(ultimoMes, mes);
    const legajo = limpiarEntero(f['lector']);
    if (legajo === '-') {
      sinLector++;
      continue;
    }
    const cuenta = porLegajo.get(legajo) ?? new Array<number>(12).fill(0);
    cuenta[mes] = (cuenta[mes] ?? 0) + 1;
    porLegajo.set(legajo, cuenta);
  }

  const fechasPenal = filasSemana.map((f) => fechaDe(f['fechapenal'], fecha1904));
  const anios = fechasPenal.filter((f): f is Fecha => !!f).map((f) => f.y);
  const anio = anios.length ? Math.max(...anios) : Number(/\d{4}/.exec(solapaAnual)?.[0] ?? hoy.getFullYear());
  // Sin periodos reconocibles en la solapa anual: hasta el mes de la ultima penalizacion de la semana.
  if (ultimoMes < 0) ultimoMes = fechasPenal.filter((f): f is Fecha => !!f).reduce((m, f) => Math.max(m, f.m - 1), 0);
  const meses = MESES.slice(0, ultimoMes + 1);

  const grupos = new Map<string, FilaExcel[]>();
  for (const f of filasSemana) {
    const nombre = limpiarTexto(f['Nombre']);
    const clave = nombre === '-' ? 'SIN NOMBRE' : nombre;
    const grupo = grupos.get(clave);
    if (grupo) grupo.push(f);
    else grupos.set(clave, [f]);
  }

  const usados = new Set<string>();
  const informes = [...grupos.entries()]
    .sort(([a], [b]) => porNombre.compare(a, b))
    .map(([nombre, filas]): Informe => {
      const casos = filas
        .map((f, i) => ({ ...caso(f, fecha1904), i }))
        .sort((x, y) => (x.penal?.orden ?? Infinity) - (y.penal?.orden ?? Infinity) || x.i - y.i);
      const legajo = filas.map((f) => limpiarEntero(f['lector'])).find((l) => l !== '-') ?? '-';
      const convenio = filas.map((f) => limpiarTexto(f['convenio'])).find((c) => c !== '-') ?? '-';
      const acumulado = legajo === '-' ? null : (porLegajo.get(legajo) ?? new Array<number>(12).fill(0)).slice(0, meses.length);
      // Dos nombres que quedan iguales sin tildes no se pisan en el zip.
      const base = `${nombreDeArchivo(nombre)}${SUFIJO_ARCHIVO}`;
      let archivo = base;
      for (let n = 2; usados.has(archivo.toLowerCase()); n++) archivo = `${base}_${n}`;
      usados.add(archivo.toLowerCase());
      // El anio del acumulado: el de su ultima penalizacion (como el script), o el de la solapa.
      const suyos = casos.map((c) => c.penal?.y).filter((y): y is number => !!y);
      return {
        nombre,
        legajo,
        convenio,
        penalizaciones: rangoDeFechas(casos.map((c) => c.penal)),
        anio: suyos.length ? Math.max(...suyos) : anio,
        casos: casos.map((c) => c.caso),
        tipos: [...new Set(casos.map((c) => c.caso.tipoMulta).filter((t) => t !== '-'))],
        acumulado,
        total: acumulado && acumulado.reduce((a, b) => a + b, 0),
        archivo: `${archivo}.docx`,
      };
    });

  const noContadas = (n: number, porque: string): string => `En la solapa «${solapaAnual}» hay ${n === 1 ? '1 fila que no se contó' : `${n} filas que no se contaron`}, porque ${porque}.`;
  const ejemplos = [...new Set(sinMes)].slice(0, 3).map((p) => (p === '-' ? 'vacío' : `«${p}»`));
  const sinLegajo = informes.filter((i) => i.legajo === '-').map((i) => i.nombre);
  const avisos = [
    ...(sinMes.length ? [noContadas(sinMes.length, `no se entiende su mes (${ejemplos.join(', ')})`)] : []),
    ...(sinLector ? [noContadas(sinLector, `no ${sinLector === 1 ? 'tiene' : 'tienen'} lector`)] : []),
    ...(sinLegajo.length ? [`Sin legajo en la solapa «${solapaSemana}»: ${sinLegajo.join(', ')}. En su Word, el acumulado del año va con un guion.`] : []),
  ];

  return {
    solapa: solapaSemana,
    anio,
    meses,
    penalizaciones: rangoDeFechas(fechasPenal),
    periodoNombre: periodoParaNombre(fechasPenal),
    emision: formatoFecha({ y: hoy.getFullYear(), m: hoy.getMonth() + 1, d: hoy.getDate() }),
    casos: filasSemana.length,
    informes,
    avisos,
  };
}
