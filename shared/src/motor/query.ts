import { fold, IntVec } from './dataset.js';
import type { Codigos, Column, Dataset } from './dataset.js';
import type { Filter, QuerySpec, ScopeSpec, TextOp } from '../contrato/tipos.js';

/** Conjunto de filas resultante de una consulta, en orden de aparicion en el CSV. */
export type Selection = Int32Array;

/** Cache chico de resultados, para que paginar o reordenar no recalcule todo. */
class Lru<T> {
  private map = new Map<string, T>();
  constructor(private readonly max: number) {}
  get(key: string): T | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }
  set(key: string, value: T): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }
}

/**
 * Construye una mascara sobre el diccionario de la columna: `mask[codigo] = 1`
 * cuando ese valor pasa el filtro. Evaluar el predicado cuesta una pasada por
 * los valores distintos, no por las filas.
 */
function textMask(col: Column, op: TextOp, value: string, caseSensitive: boolean): Uint8Array {
  if (op === 'regex') {
    let re: RegExp;
    try {
      re = new RegExp(value, caseSensitive ? '' : 'i');
    } catch (err) {
      throw new HttpError(400, `Expresión regular inválida: ${(err as Error).message}`);
    }
    const mask = new Uint8Array(col.dict.length);
    for (let i = 0; i < col.dict.length; i++) if (re.test(col.dict[i]!)) mask[i] = 1;
    return mask;
  }

  // Sin distinguir mayusculas se ignoran tambien los acentos: "paez" encuentra "PÁEZ".
  const dict = caseSensitive ? col.dict : col.lower();
  const needle = caseSensitive ? value : fold(value);
  const mask = new Uint8Array(dict.length);

  for (let i = 0; i < dict.length; i++) {
    const v = dict[i]!;
    let ok = false;
    switch (op) {
      case 'contains':
        ok = v.includes(needle);
        break;
      case 'equals':
        ok = v === needle;
        break;
      case 'starts':
        ok = v.startsWith(needle);
        break;
      case 'ends':
        ok = v.endsWith(needle);
        break;
    }
    if (ok) mask[i] = 1;
  }
  return mask;
}

interface SearchTerm {
  /** Columnas donde buscar: una sola si se escribio `columna:valor`, si no todas. */
  cols: Column[];
  /** Texto a buscar, ya en minusculas y sin acentos. */
  needle: string;
  /** El valor tiene que ser igual, no solo contenerlo. */
  exact?: boolean;
}

/** Columnas de identificadores que se buscan exactos si el numero coincide completo. */
const ID_COLUMNS = ['ruta', 'medidor', 'nro_cliente'];

/**
 * Identificadores que con `columna:valor` se buscan exactos si el valor esta
 * completo (medidor:10002305 da ese medidor, no los que contienen esas cifras).
 */
const EXACT_COLUMNS = [...ID_COLUMNS, 'cuenta', 'placa', 'id_ruta', 'pto_servicio', 'ordenativo'];

/** Nombre o etiqueta de columna reducido a letras y numeros: "Estado ruta" -> "estadoruta". */
export function colKey(name: string): string {
  return fold(name).replace(/[^a-z0-9]/g, '');
}

/**
 * Separa la busqueda global en terminos. Cada palabra tiene que aparecer en
 * alguna columna de la fila (todas las palabras, no cualquiera). Entre comillas
 * va una frase entera ("paso hondo") y `columna:valor` busca solo en esa
 * columna (ruta:124240, lector:"juan perez"); en un identificador (medidor,
 * ruta, cliente...) el valor completo busca ese solo. Un numero de 6 cifras o mas que
 * es exactamente una ruta, un medidor o un numero de cliente busca solo eso
 * (151670 da la ruta, no los clientes que contienen esas cifras); los numeros
 * mas cortos se buscan en todo, para no perder las alturas de las calles. El
 * numero de un medidor trae todos los que lo tienen (puede haber dos, de otro
 * tipo); la placa completa ("1000234-340"), ese solo.
 */
export function parseSearch(ds: Dataset, text: string): SearchTerm[] {
  const byKey = new Map<string, Column>();
  for (const col of ds.columns) {
    byKey.set(colKey(col.name), col);
    if (!byKey.has(colKey(col.label))) byKey.set(colKey(col.label), col);
  }

  const terms: SearchTerm[] = [];
  const re = /(?:([^\s:"]+):)?(?:"([^"]*)"?|(\S+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const prefix = m[1];
    const raw = m[2] ?? m[3] ?? '';
    const col = prefix ? byKey.get(colKey(prefix)) : undefined;
    if (col) {
      const needle = fold(raw.trim());
      if (needle === '') continue;
      const exact = EXACT_COLUMNS.includes(col.name) && col.lower().indexOf(needle) > 0;
      terms.push(exact ? { cols: [col], needle, exact: true } : { cols: [col], needle });
      continue;
    }
    // "ruta:" a medio escribir: todavia no hay nada que buscar.
    if (!prefix && raw.endsWith(':') && byKey.has(colKey(raw.slice(0, -1)))) continue;
    // Sin columna reconocida el token va entero, por ejemplo una hora como 13:55.
    const needle = fold((prefix ? `${prefix}:` : '') + raw).trim();
    if (needle === '') continue;
    // Una placa completa ("1000234-340"): ese medidor solo (el numero puede ser de varios).
    if (/^\d+-\d+$/.test(needle)) {
      const placa = ds.byName.get('placa');
      if (placa && placa.lower().indexOf(needle) > 0) {
        terms.push({ cols: [placa], needle, exact: true });
        continue;
      }
    }
    if (/^\d{6,}$/.test(needle)) {
      const exact = ID_COLUMNS.map((name) => ds.byName.get(name)).filter(
        (c): c is Column => !!c && c.lower().indexOf(needle) > 0,
      );
      if (exact.length) {
        terms.push({ cols: exact, needle, exact: true });
        continue;
      }
    }
    terms.push({ cols: ds.columns, needle });
  }
  return terms;
}

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

interface CompiledFilter {
  codes: Codigos;
  mask: Uint8Array;
}

/** Listas de valores guardadas en el motor, por nombre (filtro `lista`). */
export type Listas = Pick<ReadonlyMap<string, ReadonlySet<string>>, 'get'>;

/** "2026-09-22T13:55:20.000-03:00" o "2026-09-22" -> "2026-09-22"; otra cosa, ''. */
function diaDe(v: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '';
}

function compileFilter(ds: Dataset, f: Filter, listas: Listas = new Map()): CompiledFilter {
  const col = ds.byName.get(f.col);
  if (!col) throw new HttpError(400, `Columna desconocida: ${f.col}`);
  const n = col.dict.length;
  let mask: Uint8Array;

  switch (f.kind) {
    case 'in': {
      mask = new Uint8Array(n);
      const wanted = new Set(f.values);
      for (let i = 0; i < n; i++) if (wanted.has(col.dict[i]!)) mask[i] = 1;
      if (f.negate) for (let i = 0; i < n; i++) mask[i] = mask[i] ? 0 : 1;
      break;
    }
    case 'text': {
      if (f.value === '') {
        mask = new Uint8Array(n).fill(1);
        break;
      }
      mask = textMask(col, f.op, f.value, f.caseSensitive === true);
      if (f.negate) for (let i = 0; i < n; i++) mask[i] = mask[i] ? 0 : 1;
      break;
    }
    case 'range': {
      const nums = col.numbers();
      const min = f.min === null || f.min === undefined ? -Infinity : f.min;
      const max = f.max === null || f.max === undefined ? Infinity : f.max;
      mask = new Uint8Array(n);
      for (let i = 1; i < n; i++) {
        const v = nums[i]!;
        if (!Number.isNaN(v) && v >= min && v <= max) mask[i] = 1;
      }
      break;
    }
    case 'empty': {
      mask = new Uint8Array(n);
      if (f.only === 'empty') mask[0] = 1;
      else mask.fill(1, 1);
      break;
    }
    // Sobre los valores distintos, como los demas: una fecha con hora cuenta por su dia.
    case 'fecha': {
      const desde = f.desde ?? '';
      const hasta = f.hasta ?? '';
      mask = new Uint8Array(n);
      for (let i = 1; i < n; i++) {
        const d = diaDe(col.dict[i]!);
        if (d && (!desde || d >= desde) && (!hasta || d <= hasta)) mask[i] = 1;
      }
      break;
    }
    case 'lista': {
      const lista = listas.get(f.lista);
      if (!lista) throw new HttpError(409, 'La lista de medidores ya no está (se recargaron los datos): elegila de nuevo.');
      mask = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (lista.has(col.dict[i]!)) mask[i] = 1;
      break;
    }
    default:
      throw new HttpError(400, 'Tipo de filtro desconocido.');
  }

  return { codes: col.codes, mask };
}

/** Clave de cache de lo que define la seleccion (sin el orden). */
function selKey(spec: QuerySpec): { f: Filter[]; sc: QuerySpec['scope']; s: string } {
  return { f: spec.filters ?? [], sc: spec.scope ?? null, s: spec.search ?? '' };
}

/**
 * Grupos que tienen al menos una fila que cumple alguna condicion de `any` y
 * ninguna que cumpla alguna de `none`, como un conjunto de claves;
 * `keyOf(fila)` da la clave del grupo de cada fila.
 */
function compileScope(ds: Dataset, scope: ScopeSpec, listas: Listas): { keyOf: (r: number) => number | string; groups: Set<number | string> } {
  const cols = scope.by.map((name) => {
    const col = ds.byName.get(name);
    if (!col) throw new HttpError(400, `Columna desconocida: ${name}`);
    return col;
  });
  // Sin columnas cada fila es su propio grupo. Con pocas, la clave entra en un
  // numero; si no, se arma un texto.
  const span = cols.reduce((n, c) => n * c.dict.length, 1);
  const keyOf =
    cols.length === 0
      ? (r: number): number => r
      : span < 2 ** 52
      ? (r: number): number => {
          let k = 0;
          for (const c of cols) k = k * c.dict.length + c.codes[r]!;
          return k;
        }
      : (r: number): string => cols.map((c) => c.codes[r]).join(',');

  const matches = (conds: CompiledFilter[], r: number): boolean => {
    for (let i = 0; i < conds.length; i++) {
      const c = conds[i]!;
      if (c.mask[c.codes[r]!] === 1) return true;
    }
    return false;
  };
  const any = scope.any.map((f) => compileFilter(ds, f, listas));
  const none = (scope.none ?? []).map((f) => compileFilter(ds, f, listas));
  const groups = new Set<number | string>();
  for (let r = 0; r < ds.rowCount; r++) if (matches(any, r)) groups.add(keyOf(r));
  if (none.length) {
    for (let r = 0; r < ds.rowCount; r++) if (matches(none, r)) groups.delete(keyOf(r));
  }
  return { keyOf, groups };
}

/**
 * Envolvente convexa (cadena monotona de Andrew) de puntos [lat, lng, ...].
 * Devuelve el contorno en el mismo formato, en sentido antihorario.
 */
function convexHull(pts: number[]): number[] {
  const n = pts.length / 2;
  const idx = Array.from({ length: n }, (_, i) => i);
  // x = longitud, y = latitud; para la envolvente alcanza con eso.
  idx.sort((a, b) => pts[a * 2 + 1]! - pts[b * 2 + 1]! || pts[a * 2]! - pts[b * 2]!);
  const cross = (o: number, a: number, b: number): number =>
    (pts[a * 2 + 1]! - pts[o * 2 + 1]!) * (pts[b * 2]! - pts[o * 2]!) -
    (pts[a * 2]! - pts[o * 2]!) * (pts[b * 2 + 1]! - pts[o * 2 + 1]!);
  const lower: number[] = [];
  for (const i of idx) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, i) <= 0) lower.pop();
    lower.push(i);
  }
  const upper: number[] = [];
  for (let k = idx.length - 1; k >= 0; k--) {
    const i = idx[k]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, i) <= 0) upper.pop();
    upper.push(i);
  }
  const ring = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  const out: number[] = [];
  for (const i of ring) out.push(pts[i * 2]!, pts[i * 2 + 1]!);
  return out;
}

/**
 * Saca los puntos muy alejados del resto (lecturas con el GPS corrido), que
 * estirarian el contorno de la zona: se quedan los que estan a menos de tres
 * veces la distancia mediana al centro (y siempre los de los primeros 50 m).
 */
function dropOutliers(pts: number[]): number[] {
  const n = pts.length / 2;
  if (n < 8) return pts;
  const lats: number[] = [];
  const lngs: number[] = [];
  for (let i = 0; i < n; i++) {
    lats.push(pts[i * 2]!);
    lngs.push(pts[i * 2 + 1]!);
  }
  const median = (a: number[]): number => a.slice().sort((x, y) => x - y)[a.length >> 1]!;
  const cLat = median(lats);
  const cLng = median(lngs);
  const k = Math.cos((cLat * Math.PI) / 180);
  const dist = lats.map((la, i) => Math.hypot(la - cLat, (lngs[i]! - cLng) * k));
  const limit = Math.max(median(dist) * 3, 0.00045);
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (dist[i]! <= limit) out.push(lats[i]!, lngs[i]!);
  return out.length >= 6 ? out : pts;
}

/** Si el punto (lat, lng) cae dentro de alguno de los contornos [lat, lng, ...]. */
function insideRings(lat: number, lng: number, rings: number[][]): boolean {
  // Cada contorno por su lado (los de My Maps de una misma ruta pueden superponerse). Las zonas calculadas con huecos
  // (zonas_rutas) no se usan desde el 2026-11-17: el usuario prefirio las de My Maps.
  for (const ring of rings) {
    let inside = false;
    for (let a = 0, b = ring.length - 2; a < ring.length; b = a, a += 2) {
      const ya = ring[a]!;
      const yb = ring[b]!;
      if (ya > lat !== yb > lat && lng < ((ring[b + 1]! - ring[a + 1]!) * (lat - ya)) / (yb - ya) + ring[a + 1]!) {
        inside = !inside;
      }
    }
    if (inside) return true;
  }
  return false;
}

/** Perimetro aproximado en kilometros de un contorno [lat, lng, ...]. */
function perimeterKm(hull: number[]): number {
  const n = hull.length / 2;
  const k = Math.cos((hull[0]! * Math.PI) / 180);
  let km = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    km += Math.hypot(hull[j * 2]! - hull[i * 2]!, (hull[j * 2 + 1]! - hull[i * 2 + 1]!) * k) * 111.32;
  }
  return km;
}

/** Una columna del orden pedido: sus codigos por fila, la posicion de cada codigo, cuales van al final y el sentido. */
export interface ParteOrden {
  codes: Codigos;
  rank: Int32Array;
  blank: Uint8Array;
  dir: number;
}

/**
 * Las filas ordenadas por las columnas pedidas. Vacios (y lo que no es numero
 * en una columna numerica) van siempre al final, en los dos sentidos, como en
 * una planilla con las celdas en blanco; a igualdad en todas, por numero de
 * fila. Hasta el 2026-11-06 se comparaban las filas de a pares (con 535 mil,
 * unos 140 ms en la PC por cada orden nuevo); ahora se cuentan: una pasada por
 * columna, de la ultima a la primera, sin mover lo que empata (el mismo orden,
 * unas 10 veces mas rapido).
 */
export function ordenarFilas(filas: Selection, partes: ParteOrden[]): Selection {
  let actual = filas.slice();
  // El ultimo desempate es el numero de fila: se arranca de las filas en orden (la seleccion casi siempre ya viene asi).
  for (let i = 1; i < actual.length; i++) {
    if (actual[i]! < actual[i - 1]!) {
      actual.sort();
      break;
    }
  }
  let otra = new Int32Array(actual.length);
  for (let k = partes.length - 1; k >= 0; k--) {
    const { codes, rank, blank, dir } = partes[k]!;
    const n = rank.length;
    // El lugar de cada codigo: su posicion en el orden (al reves si es descendente) y los vacios, todos al final.
    const lugar = new Int32Array(n);
    for (let c = 0; c < n; c++) lugar[c] = blank[c] ? n : dir < 0 ? n - 1 - rank[c]! : rank[c]!;
    const desde = new Int32Array(n + 2);
    for (let i = 0; i < actual.length; i++) desde[lugar[codes[actual[i]!]!]! + 1]!++;
    for (let b = 1; b < desde.length; b++) desde[b]! += desde[b - 1]!;
    for (let i = 0; i < actual.length; i++) {
      const r = actual[i]!;
      otra[desde[lugar[codes[r]!]!]!++] = r;
    }
    [actual, otra] = [otra, actual];
  }
  return actual;
}

export class QueryEngine {
  private readonly selCache = new Lru<Selection>(8);
  private readonly sortCache = new Lru<Selection>(4);
  /** Por ruta con forma en el mapa: proporcion de sus medidores que caen adentro. */
  private insideCache: Map<string, number> | null = null;
  /** Listas de valores para el filtro `lista` (las arma el motor: los medidores con un ordenativo...). Solo las ultimas: la mas grande pesa unos 12 MB. */
  readonly listas = new Lru<Set<string>>(3);

  constructor(readonly ds: Dataset) {}

  /** Filas que pasan los filtros y la busqueda global. */
  filter(spec: QuerySpec): Selection {
    const key = JSON.stringify(selKey(spec));
    const hit = this.selCache.get(key);
    if (hit) return hit;

    const compiled = (spec.filters ?? []).map((f) => compileFilter(this.ds, f, this.listas));
    const scope = spec.scope ? compileScope(this.ds, spec.scope, this.listas) : null;

    // Busqueda global: cada termino tiene que coincidir en alguna columna.
    // Las columnas donde un termino no aparece nunca se descartan de entrada.
    const terms: CompiledFilter[][] = parseSearch(this.ds, spec.search ?? '').map((t) =>
      t.cols
        .map((col) => ({ codes: col.codes, mask: textMask(col, t.exact ? 'equals' : 'contains', t.needle, false) }))
        .filter((c) => c.mask.includes(1)),
    );

    const total = this.ds.rowCount;
    const out = new IntVec(Math.min(total, 1 << 16));
    // Un termino que no aparece en ninguna columna deja el resultado vacio.
    const impossible = terms.some((cols) => cols.length === 0);

    rows: for (let r = impossible ? total : 0; r < total; r++) {
      for (let i = 0; i < compiled.length; i++) {
        const c = compiled[i]!;
        if (c.mask[c.codes[r]!] === 0) continue rows;
      }
      if (scope && !scope.groups.has(scope.keyOf(r))) continue;
      terms: for (let t = 0; t < terms.length; t++) {
        const cols = terms[t]!;
        for (let i = 0; i < cols.length; i++) {
          const c = cols[i]!;
          if (c.mask[c.codes[r]!] === 1) continue terms;
        }
        continue rows;
      }
      out.push(r);
    }

    const sel = out.finish();
    this.selCache.set(key, sel);
    return sel;
  }

  /** Las filas que pasan los filtros (`filter`, con cache). */
  resolve(spec: QuerySpec): { rows: Selection } {
    return { rows: this.filter(spec) };
  }

  /** Igual que `resolve`, pero con el orden pedido aplicado. */
  resolveSorted(spec: QuerySpec): { rows: Selection } {
    const res = this.resolve(spec);
    const sorts = spec.sort ?? [];
    if (sorts.length === 0) return res;

    const key = JSON.stringify({ ...selKey(spec), o: sorts });
    const hit = this.sortCache.get(key);
    if (hit) return { rows: hit };

    const parts = sorts.map((s) => {
      const col = this.ds.byName.get(s.col);
      if (!col) throw new HttpError(400, `Columna desconocida: ${s.col}`);
      return { codes: col.codes, rank: col.rank(), blank: col.blanks(), dir: s.dir === 'desc' ? -1 : 1 };
    });
    const out = ordenarFilas(res.rows, parts);
    this.sortCache.set(key, out);
    return { rows: out };
  }

  /** Conteo de valores de una columna dentro del conjunto filtrado. */
  facets(
    sel: Selection,
    colName: string,
    opts: { q?: string; limit?: number; offset?: number; order?: 'count' | 'value'; includeEmpty?: boolean },
  ): { values: Array<{ value: string; count: number }>; distinct: number } {
    const col = this.ds.byName.get(colName);
    if (!col) throw new HttpError(400, `Columna desconocida: ${colName}`);

    const counts = new Int32Array(col.dict.length);
    const codes = col.codes;
    for (let i = 0; i < sel.length; i++) counts[codes[sel[i]!]!]!++;

    const q = fold((opts.q ?? '').trim());
    const lower = q === '' ? null : col.lower();
    const ids: number[] = [];
    const start = opts.includeEmpty ? 0 : 1;
    for (let i = start; i < counts.length; i++) {
      if (counts[i] === 0) continue;
      if (lower && !lower[i]!.includes(q)) continue;
      ids.push(i);
    }

    if (opts.order === 'value') {
      const rank = col.rank();
      ids.sort((a, b) => rank[a]! - rank[b]!);
    } else {
      const rank = col.rank();
      ids.sort((a, b) => counts[b]! - counts[a]! || rank[a]! - rank[b]!);
    }

    const offset = Math.max(0, opts.offset ?? 0);
    const limit = Math.max(0, Math.min(opts.limit ?? 200, 5000));
    const page = ids.slice(offset, offset + limit);
    return {
      distinct: ids.length,
      values: page.map((i) => ({ value: col.dict[i]!, count: counts[i]! })),
    };
  }

  /**
   * Una entrada por cada valor de `byName` (por ejemplo, una por ruta) con la
   * cantidad de filas y el valor mas frecuente de cada columna de `colNames`.
   * Un vacio solo aparece si el grupo no tiene ningun otro valor en esa columna.
   */
  groups(sel: Selection, byName: string, colNames: string[]): Array<{ key: string; count: number; values: string[] }> {
    const by = this.ds.byName.get(byName);
    if (!by) throw new HttpError(400, `Columna desconocida: ${byName}`);
    const cols = colNames.map((name) => {
      const col = this.ds.byName.get(name);
      if (!col) throw new HttpError(400, `Columna desconocida: ${name}`);
      return col;
    });

    const counts = new Int32Array(by.dict.length);
    // Conteo por (grupo, valor) con una clave numerica: grupo * tamanio + valor. Si las claves posibles son pocas (lo
    // habitual: rutas por ciclo, zona o localidad), en un arreglo, mucho mas rapido que un Map con medio millon de filas;
    // si no, en el Map. Los pares se recorren en el orden en que aparecio cada uno (el del Map): asi, en un empate, gana
    // el mismo valor que antes, el que aparecio primero.
    const sizes = cols.map((col) => col.dict.length);
    const codigos = cols.map((col) => col.codes);
    // Hasta 4 millones de claves entre todas las columnas (16 MB, un rato): la que no entra va con el Map.
    let lugar = 1 << 22;
    const tablas = sizes.map((size) => {
      const n = by.dict.length * size;
      if (n > lugar) return null;
      lugar -= n;
      return new Int32Array(n);
    });
    const orden = cols.map((): number[] => []);
    const pairs = cols.map(() => new Map<number, number>());
    for (let i = 0; i < sel.length; i++) {
      const r = sel[i]!;
      const g = by.codes[r]!;
      if (g === 0) continue; // filas sin valor para agrupar
      counts[g]!++;
      for (let c = 0; c < cols.length; c++) {
        const v = codigos[c]![r]!;
        if (v === 0) continue;
        const k = g * sizes[c]! + v;
        const t = tablas[c];
        if (t) {
          if (t[k]!++ === 0) orden[c]!.push(k);
        } else pairs[c]!.set(k, (pairs[c]!.get(k) ?? 0) + 1);
      }
    }

    const best = cols.map((col, c) => {
      const code = new Int32Array(by.dict.length);
      const hits = new Int32Array(by.dict.length);
      const size = col.dict.length;
      const elegir = (k: number, n: number): void => {
        const g = Math.floor(k / size);
        if (n > hits[g]!) {
          hits[g] = n;
          code[g] = k % size;
        }
      };
      const t = tablas[c];
      if (t) for (const k of orden[c]!) elegir(k, t[k]!);
      else for (const [k, n] of pairs[c]!) elegir(k, n);
      return code;
    });

    const rank = by.rank();
    const ids: number[] = [];
    for (let g = 1; g < counts.length; g++) if (counts[g]! > 0) ids.push(g);
    ids.sort((a, b) => rank[a]! - rank[b]!);
    return ids.map((g) => ({
      key: by.dict[g]!,
      count: counts[g]!,
      values: cols.map((col, c) => col.dict[best[c]![g]!]!),
    }));
  }

  /**
   * Para cada ruta con forma en el mapa de zonas, que parte de sus medidores
   * (de todo el archivo, con coordenadas) cae adentro. Se calcula una vez.
   */
  private insideShare(byName: string, latName: string, lngName: string): Map<string, number> {
    if (this.insideCache) return this.insideCache;
    const out = new Map<string, number>();
    const by = this.ds.byName.get(byName);
    const latCol = this.ds.byName.get(latName);
    const lngCol = this.ds.byName.get(lngName);
    if (!by || !latCol || !lngCol || this.ds.routeShapes.size === 0) return (this.insideCache = out);
    const latNums = latCol.numbers();
    const lngNums = lngCol.numbers();
    const shapes = by.dict.map((v) => this.ds.routeShapes.get(v));
    const hits = new Int32Array(by.dict.length);
    const totals = new Int32Array(by.dict.length);
    for (let r = 0; r < this.ds.rowCount; r++) {
      const g = by.codes[r]!;
      const rings = shapes[g];
      if (!rings) continue;
      const la = latNums[latCol.codes[r]!]!;
      const lo = lngNums[lngCol.codes[r]!]!;
      if (Number.isNaN(la) || Number.isNaN(lo) || (la === 0 && lo === 0)) continue;
      totals[g]!++;
      if (insideRings(la, lo, rings)) hits[g]!++;
    }
    for (let g = 1; g < by.dict.length; g++) if (totals[g]! > 0) out.set(by.dict[g]!, hits[g]! / totals[g]!);
    return (this.insideCache = out);
  }

  /**
   * Una zona por cada valor de `byName` (por ejemplo, por ruta) con el valor
   * mas frecuente de las columnas pedidas. La forma es la del mapa de zonas si
   * la ruta esta ahi; si no, el contorno de sus puntos sin los muy alejados
   * (con menos de tres puntos no hay contorno).
   */
  areas(
    sel: Selection,
    latName: string,
    lngName: string,
    byName: string,
    colNames: string[],
  ): Array<{ key: string; count: number; values: string[]; rings: number[][]; source: 'mapa' | 'lecturas'; inside: number | null }> {
    const by = this.ds.byName.get(byName);
    if (!by) throw new HttpError(400, `Columna desconocida: ${byName}`);
    const latCol = this.ds.byName.get(latName);
    const lngCol = this.ds.byName.get(lngName);
    if (!latCol || !lngCol) return [];
    const latNums = latCol.numbers();
    const lngNums = lngCol.numbers();

    // Las rutas con forma en el mapa de zonas no usan las coordenadas de sus medidores: solo se juntan las de las demas
    // (en el padron son unas pocas de dos mil; juntar las de todos los medidores era casi todo el tiempo de esta cuenta).
    const conForma = new Uint8Array(by.dict.length);
    if (byName === 'ruta' && this.ds.routeShapes.size) {
      for (let g = 1; g < by.dict.length; g++) if (this.ds.routeShapes.get(by.dict[g]!)?.length) conForma[g] = 1;
    }
    // Con un mapa de zonas, una ruta que no esta en el no se inventa uniendo sus medidores: son rutas de 1 a 4
    // medidores sueltos dentro de otras (la 131423 quedaba como un triangulo sobre las manzanas de dos rutas
    // vecinas; el usuario, 2026-11-17). Se ven solo sus medidores. Sin mapa de zonas (un CSV), si se arma.
    const sinInventar = byName === 'ruta' && this.ds.routeShapes.size > 0;
    const pts = new Map<number, number[]>();
    for (let i = 0; i < sel.length; i++) {
      const r = sel[i]!;
      const g = by.codes[r]!;
      if (g === 0 || conForma[g] || sinInventar) continue;
      const la = latNums[latCol.codes[r]!]!;
      const lo = lngNums[lngCol.codes[r]!]!;
      if (Number.isNaN(la) || Number.isNaN(lo) || (la === 0 && lo === 0)) continue;
      let list = pts.get(g);
      if (!list) pts.set(g, (list = []));
      list.push(la, lo);
    }

    const groups = this.groups(sel, byName, colNames);
    const info = new Map(groups.map((g) => [g.key, g]));
    const out: Array<{ key: string; count: number; values: string[]; rings: number[][]; source: 'mapa' | 'lecturas'; inside: number | null }> = [];

    // Las rutas del mapa de zonas van con su forma, tengan o no coordenadas.
    const shaped = new Set<string>();
    if (byName === 'ruta' && this.ds.routeShapes.size) {
      const share = this.insideShare(byName, latName, lngName);
      for (const g of groups) {
        const rings = this.ds.routeShapes.get(g.key);
        if (!rings?.length) continue;
        shaped.add(g.key);
        out.push({ key: g.key, count: g.count, values: g.values, rings, source: 'mapa', inside: share.get(g.key) ?? null });
      }
    }

    for (const [g, list] of pts) {
      if (shaped.has(by.dict[g]!)) continue;
      if (list.length < 6) continue;
      const kept = dropOutliers(list);
      const hull = convexHull(kept);
      if (hull.length < 6) continue;
      // Pocos medidores desparramados (menos de uno cada 250 m de contorno) no
      // forman una zona: quedarian astillas de kilometros. Se ven de cerca.
      if (perimeterKm(hull) / (kept.length / 2) > 0.25) continue;
      const key = by.dict[g]!;
      const gi = info.get(key);
      // Seis decimales alcanzan (unos 10 cm) y achican la respuesta.
      out.push({
        key,
        count: gi?.count ?? list.length / 2,
        values: gi?.values ?? [],
        rings: [hull.map((v) => Math.round(v * 1e6) / 1e6)],
        source: 'lecturas',
        inside: null,
      });
    }
    return out;
  }

  /** Grilla de densidad de puntos para el mapa. */
  density(
    sel: Selection,
    latName: string,
    lngName: string,
    grid: number,
    bbox: { minLat: number; maxLat: number; minLng: number; maxLng: number } | null,
  ): {
    bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number } | null;
    cells: number[];
    maxCount: number;
    points: number;
    missing: number;
  } {
    const latCol = this.ds.byName.get(latName);
    const lngCol = this.ds.byName.get(lngName);
    if (!latCol || !lngCol) return { bounds: null, cells: [], maxCount: 0, points: 0, missing: sel.length };

    const latNums = latCol.numbers();
    const lngNums = lngCol.numbers();
    const latCodes = latCol.codes;
    const lngCodes = lngCol.codes;

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    let missing = 0;

    if (bbox) {
      ({ minLat, maxLat, minLng, maxLng } = bbox);
    } else {
      for (let i = 0; i < sel.length; i++) {
        const r = sel[i]!;
        const la = latNums[latCodes[r]!]!;
        const lo = lngNums[lngCodes[r]!]!;
        if (Number.isNaN(la) || Number.isNaN(lo)) {
          missing++;
          continue;
        }
        if (la < minLat) minLat = la;
        if (la > maxLat) maxLat = la;
        if (lo < minLng) minLng = lo;
        if (lo > maxLng) maxLng = lo;
      }
      if (!Number.isFinite(minLat)) {
        return { bounds: null, cells: [], maxCount: 0, points: 0, missing };
      }
    }

    // Un poco de margen para que los puntos del borde no queden pegados.
    const padLat = (maxLat - minLat) * 0.02 || 0.001;
    const padLng = (maxLng - minLng) * 0.02 || 0.001;
    minLat -= padLat;
    maxLat += padLat;
    minLng -= padLng;
    maxLng += padLng;

    const g = Math.max(8, Math.min(grid | 0 || 240, 600));
    const counts = new Int32Array(g * g);
    const spanLat = maxLat - minLat || 1;
    const spanLng = maxLng - minLng || 1;
    let points = 0;
    missing = 0;

    for (let i = 0; i < sel.length; i++) {
      const r = sel[i]!;
      const la = latNums[latCodes[r]!]!;
      const lo = lngNums[lngCodes[r]!]!;
      if (Number.isNaN(la) || Number.isNaN(lo)) {
        missing++;
        continue;
      }
      if (la < minLat || la > maxLat || lo < minLng || lo > maxLng) continue;
      let x = Math.floor(((lo - minLng) / spanLng) * g);
      let y = Math.floor(((maxLat - la) / spanLat) * g);
      if (x < 0) x = 0;
      else if (x >= g) x = g - 1;
      if (y < 0) y = 0;
      else if (y >= g) y = g - 1;
      counts[y * g + x]!++;
      points++;
    }

    const cells: number[] = [];
    let maxCount = 0;
    for (let idx = 0; idx < counts.length; idx++) {
      const c = counts[idx]!;
      if (c === 0) continue;
      cells.push(idx % g, (idx / g) | 0, c);
      if (c > maxCount) maxCount = c;
    }

    return { bounds: { minLat, maxLat, minLng, maxLng }, cells, maxCount, points, missing };
  }

  /**
   * Puntos sueltos dentro de un rectangulo, como [lat, lng, fila, ...]. Si hay
   * mas de `limit`, corta y devuelve `points: null`: el mapa usa la densidad.
   */
  pointsIn(
    sel: Selection,
    latName: string,
    lngName: string,
    bbox: { minLat: number; maxLat: number; minLng: number; maxLng: number },
    limit: number,
    colorBy?: string,
    grupos?: Record<string, string>,
  ): { points: number[] | null; count: number; cats?: number[]; categories?: string[] } {
    const latCol = this.ds.byName.get(latName);
    const lngCol = this.ds.byName.get(lngName);
    if (!latCol || !lngCol) return { points: [], count: 0 };
    // Categoria de cada punto (por ejemplo, el estado de la ruta), numerada en
    // el orden en que aparece: el cliente la usa para elegir el color.
    const catCol = colorBy ? this.ds.byName.get(colorBy) : undefined;
    const cats: number[] = [];
    const catIndex = new Map<number | string, number>();
    const categories: string[] = [];
    // Con grupos, la categoria es la del grupo de cada valor (placa -> "Multable"), no el valor.
    const grupoDe = catCol && grupos ? catCol.dict.map((v) => grupos[v] ?? '') : null;

    const latNums = latCol.numbers();
    const lngNums = lngCol.numbers();
    const latCodes = latCol.codes;
    const lngCodes = lngCol.codes;
    const { minLat, maxLat, minLng, maxLng } = bbox;
    const points: number[] = [];
    let count = 0;

    for (let i = 0; i < sel.length; i++) {
      const r = sel[i]!;
      const la = latNums[latCodes[r]!]!;
      const lo = lngNums[lngCodes[r]!]!;
      // NaN no pasa ninguna comparacion, asi que las filas sin coordenadas quedan fuera.
      if (!(la >= minLat && la <= maxLat && lo >= minLng && lo <= maxLng)) continue;
      if (++count > limit) return { points: null, count };
      points.push(la, lo, r);
      if (catCol) {
        const code = catCol.codes[r]!;
        const clave = grupoDe ? grupoDe[code]! : code;
        let idx = catIndex.get(clave);
        if (idx === undefined) {
          idx = categories.length;
          catIndex.set(clave, idx);
          categories.push(grupoDe ? grupoDe[code]! : catCol.dict[code]!);
        }
        cats.push(idx);
      }
    }
    return catCol ? { points, count, cats, categories } : { points, count };
  }
}
