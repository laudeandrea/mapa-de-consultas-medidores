import { codigosPara, Column, Dataset, describe } from './dataset.js';
import type { Codigos, Descripcion } from './dataset.js';
import { COLUMNAS_IDENTIFICADOR, esColumnaDeLugar, taparContactos } from '../reglas/contactos.js';
import { mesesAntes } from '../reglas/fechas.js';
import { MESES_REINCIDENTES_LECTOR } from '../reglas/formato.js';

/*
 * Paquete: varias tablas en memoria (Dataset) en un solo bloque de bytes, para
 * publicarlas en Firebase (server/pipeline/publicar.ts) y volver a armarlas en la
 * pagina web sin leer la base. Se guardan como estan en memoria, por columna:
 * el diccionario de valores distintos y un codigo por fila, asi ocupan poco y
 * se arman rapido. Comprimir (gzip) lo hace quien lo sube.
 *
 * Columnas derivadas: el numero y el tipo de medidor son las dos partes de la
 * placa ("1000234-340"). Si eso vale en todas las filas, no se guardan: se
 * vuelven a armar desde la placa al abrir el paquete (1,2 MB menos que bajar
 * en la vista principal). Un paquete con columnas derivadas es "VMP2".
 *
 * Filas reordenadas: la vista principal viene ordenada por placa, pero guardada
 * en el orden de las rutas (ruta y orden de lectura) comprime casi a la mitad
 * (6,8 MB -> 3,8 MB): los medidores vecinos comparten calle, coordenadas
 * parecidas, fecha y ruta. Se guarda asi, con el diccionario de la placa en
 * orden alfabetico, y al abrirlo se vuelve al orden por placa (el de la PC)
 * con solo recorrer los codigos de la placa. Solo si en la tabla original la
 * placa es unica y ya estaba ordenada; si no, se guarda como antes. Un paquete
 * con filas reordenadas es "VMP3".
 *
 * Columnas compactas ("VMP4", el usuario pidio achicar lo que se baja,
 * 2026-10-06; la vista principal paso de 6,7 MB a unos 4 MB): cada columna
 * se guarda de la forma que menos ocupa comprimida (publicar.ts lo mide con
 * gzip; sin eso, la mas chica sin comprimir), entre
 *   - texto: el diccionario de siempre (valores separados por \0);
 *   - prefijos: cada valor del diccionario dice cuanto comparte con el
 *     anterior y lo que sigue (la placa, en orden alfabetico, comprime a la
 *     mitad);
 *   - partes: cada valor partido en lo de antes de su ultimo numero, el
 *     numero (como diferencia con el del valor anterior) y lo de despues (las
 *     direcciones: "SAN MARTIN 1234"), o en su primer numero (la placa,
 *     "12345678-340": el numero del medidor y el tipo; 2026-11-20, se lee
 *     igual);
 *   - numeros: sin diccionario, un numero por fila como diferencia con el de
 *     la fila anterior (las coordenadas y el orden de lectura, en el orden de
 *     las rutas, cambian poco de un medidor al siguiente). Solo si al abrirlo
 *     se vuelve a armar el mismo diccionario (en el orden en que aparecen).
 * Los codigos de 4 bytes van como diferencia en varint (zigzag). Al abrir, la
 * tabla queda igual que con los formatos de antes: los mismos valores, el
 * mismo diccionario y los mismos codigos. La pagina lee todos los formatos;
 * publicar arma siempre "VMP4", asi que hay que desplegar la pagina antes de
 * publicar con una version nueva del formato.
 *
 * Formato (todo en little-endian):
 *   "VMP1" a "VMP4"             4 bytes
 *   largo del encabezado        u32
 *   encabezado                  JSON en UTF-8 (tablas, columnas y lo extra)
 *   por tabla y columna:
 *     diccionario               los valores en UTF-8 separados por \0 (o como
 *                               dice la columna: prefijos o partes)
 *     codigos                   1, 2 o 4 bytes por fila, segun el tamano del
 *                               diccionario; los de 4 van como diferencia con
 *                               el anterior (en una columna de valores unicos
 *                               son todos 1, y se comprimen casi a nada): en
 *                               "VMP4", en varint
 *     (o, en una columna de numeros, solo los numeros de cada fila en varint)
 */

const MAGIA = 'VMP1';
const MAGIA_DERIVADAS = 'VMP2';
const MAGIA_REORDENADA = 'VMP3';
const MAGIA_COMPACTA = 'VMP4';
const SEP = '\u0000';

/** De que parte de otra columna sale una derivada: lo de antes o lo de despues del ultimo guion. */
interface Derivada {
  de: string;
  parte: 'antes' | 'despues';
}

interface ColumnaEnc {
  name: string;
  dictBytes: number;
  ancho: 1 | 2 | 4;
  /** Sin diccionario ni codigos: se arma desde otra columna. */
  derivada?: Derivada;
  /** Si es numerica, su minimo y su maximo (calculado al publicar: abrir el paquete no relee cada valor). */
  desc?: Descripcion;
  /** VMP4: como va el diccionario si no es texto: prefijos (cuantos valores) o partes (cuantos valores y el largo de cada parte). */
  dict?: { prefijos: number } | { partes: [valores: number, bases: number, codBases: number, numeros: number, finales: number, codFinales: number] };
  /** VMP4: cuantos bytes ocupan los codigos de 4 bytes, en varint. */
  codBytes?: number;
  /** VMP4: sin diccionario ni codigos: un numero por fila (con estos decimales), en varint; cuantos bytes ocupan. */
  numeros?: { decimales: number; bytes: number };
}

/** Las columnas que se pueden rearmar desde otra (el numero y el tipo, desde la placa). */
const DERIVABLES: Array<[string, Derivada]> = [
  ['medidor', { de: 'placa', parte: 'antes' }],
  ['tipo_medidor', { de: 'placa', parte: 'despues' }],
];

function partir(v: string, parte: Derivada['parte']): string {
  const i = v.lastIndexOf('-');
  if (i < 0) return parte === 'antes' ? v : '';
  return parte === 'antes' ? v.slice(0, i) : v.slice(i + 1);
}

/** Las derivables de una tabla que coinciden fila por fila con su origen (si una sola no coincide, se guarda entera). */
function derivadasDe(ds: Dataset): Map<string, Derivada> {
  const out = new Map<string, Derivada>();
  for (const [nombre, d] of DERIVABLES) {
    const col = ds.byName.get(nombre);
    const origen = ds.byName.get(d.de);
    if (!col || !origen) continue;
    const partes = origen.dict.map((v) => partir(v, d.parte));
    let igual = true;
    for (let r = 0; r < ds.rowCount && igual; r++) igual = partes[origen.codes[r]!] === col.dict[col.codes[r]!];
    if (igual) out.set(nombre, d);
  }
  return out;
}

interface TablaEnc {
  nombre: string;
  path: string;
  delimiter: string;
  filas: number;
  fileSize: number;
  loadMs: number;
  loadedAt: string;
  warnings: string[];
  columnas: ColumnaEnc[];
  /** Zonas de ruta del mapa (routeShapes), si se pidio incluirlas: como [lat, lng, ...] (hasta el 2026-11-16). */
  zonas?: Record<string, number[][]>;
  /**
   * Las mismas zonas, compactas (desde el 2026-11-16, con las formas calculadas de zonas_rutas, de mas vertices): cada
   * contorno en enteros de 1e-5 grados (un metro), el primer punto entero y los demas como la diferencia con el
   * anterior (zonasEnDiferencias). Con la forma de cada ruta armada con sus medidores pesaban 850 KB comprimidos asi y
   * 390 KB en diferencias. La pagina de antes no las lee: para ella va tambien `zonas`, con las de My Maps (Dataset
   * routeShapesMapa, unos 100 KB), y dibuja lo de siempre hasta que se actualiza. Cuando nadie use la de antes, se
   * puede sacar `zonas`.
   */
  zonasD?: Record<string, number[][]>;
  /** Filas guardadas en otro orden: al abrir se vuelven a ordenar por esta columna (su diccionario va ordenado). */
  reordenada?: string;
}

/** Lineas [lat, lng, ...] en enteros de 1e-5 grados (un metro), cada punto como diferencia con el anterior (el primero, entero). */
export function enDiferencias(lineas: number[][]): number[][] {
  return lineas.map((a) => {
    const d: number[] = [];
    let la = 0;
    let lo = 0;
    for (let i = 0; i + 1 < a.length; i += 2) {
      const x = Math.round(a[i]! * 1e5);
      const y = Math.round(a[i + 1]! * 1e5);
      d.push(x - la, y - lo);
      la = x;
      lo = y;
    }
    return d;
  });
}

/** Vuelve de enDiferencias a [lat, lng, ...] (con 5 decimales). */
export function deDiferencias(lineas: number[][]): number[][] {
  return lineas.map((d) => {
    const a: number[] = new Array<number>(d.length);
    let la = 0;
    let lo = 0;
    for (let i = 0; i + 1 < d.length; i += 2) {
      la += d[i]!;
      lo += d[i + 1]!;
      a[i] = la / 1e5;
      a[i + 1] = lo / 1e5;
    }
    return a;
  });
}

/** Las zonas en enDiferencias, por ruta (ordenadas: el paquete sale igual byte por byte). */
export function zonasEnDiferencias(zonas: Map<string, number[][]>): Record<string, number[][]> {
  const out: Record<string, number[][]> = {};
  for (const [ruta, anillos] of [...zonas].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) out[ruta] = enDiferencias(anillos);
  return out;
}

/** Vuelve de zonasEnDiferencias a [lat, lng, ...] (con 5 decimales). */
export function zonasDeDiferencias(zonas: Record<string, number[][]>): Map<string, number[][]> {
  return new Map(Object.entries(zonas).map(([ruta, d]) => [ruta, deDiferencias(d)]));
}

interface Encabezado {
  tablas: TablaEnc[];
  extra: unknown;
}

export interface TablaAEmpaquetar {
  nombre: string;
  ds: Dataset;
  /** Incluir las zonas de ruta del mapa (solo la vista principal las usa). */
  zonas?: boolean;
  /**
   * Guardar las filas ordenadas por `por` (comprime mejor) y volver al orden
   * de `clave` al abrir. Solo se aplica si `clave` es unica y las filas ya
   * estan ordenadas por ella.
   */
  reordenar?: { por: string[]; clave: string };
}

/** Compara dos valores: como numeros si los dos lo son, si no como texto. */
function comparar(a: string, b: string): number {
  const x = a === '' ? NaN : Number(a);
  const y = b === '' ? NaN : Number(b);
  if (!Number.isNaN(x) && !Number.isNaN(y)) return x - y;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** El orden en que se guardan las filas (fila guardada i = fila original perm[i]), o null si no se puede volver. */
function planReorden(ds: Dataset, r: NonNullable<TablaAEmpaquetar['reordenar']>): Int32Array | null {
  const clave = ds.byName.get(r.clave);
  const por = r.por.map((n) => ds.byName.get(n));
  if (!clave || por.some((c) => !c) || ds.rowCount < 2) return null;
  // Al abrir se ordena por la clave: tiene que ser unica y ser el orden de ahora.
  for (let i = 1; i < ds.rowCount; i++) if (!(clave.value(i - 1) < clave.value(i))) return null;
  const idx = Array.from({ length: ds.rowCount }, (_, i) => i);
  idx.sort((a, b) => {
    for (const c of por) {
      const d = comparar(c!.value(a), c!.value(b));
      if (d) return d;
    }
    return a - b;
  });
  return Int32Array.from(idx);
}

/**
 * Los codigos de una columna en el orden guardado, con el diccionario en el
 * orden en que aparecen (o alfabetico, para la clave). El vacio sigue en 0.
 */
function recodificar(col: Column, perm: Int32Array, alfabetico: boolean): { dict: string[]; codes: Int32Array } {
  const n = perm.length;
  const codes = new Int32Array(n);
  const nuevo = new Int32Array(col.dict.length).fill(-1);
  nuevo[0] = 0;
  const dict = [''];
  if (alfabetico) {
    const usados = new Set<number>();
    for (let i = 0; i < n; i++) usados.add(col.codes[perm[i]!]!);
    usados.delete(0);
    const orden = [...usados].sort((a, b) => (col.dict[a]! < col.dict[b]! ? -1 : col.dict[a]! > col.dict[b]! ? 1 : 0));
    for (const k of orden) {
      nuevo[k] = dict.length;
      dict.push(col.dict[k]!);
    }
  }
  for (let i = 0; i < n; i++) {
    const viejo = col.codes[perm[i]!]!;
    if (nuevo[viejo]! < 0) {
      nuevo[viejo] = dict.length;
      dict.push(col.dict[viejo]!);
    }
    codes[i] = nuevo[viejo]!;
  }
  return { dict, codes };
}

/** Al abrir: el orden original (el de la clave, que tiene el diccionario ordenado): fila original k = fila guardada orden[k]. */
function ordenOriginal(clave: Codigos, distintos: number): Int32Array {
  const donde = new Int32Array(distintos).fill(-1);
  for (let i = 0; i < clave.length; i++) donde[clave[i]!] = i;
  const orden = new Int32Array(clave.length);
  let k = 0;
  for (let c = 0; c < distintos; c++) if (donde[c]! >= 0) orden[k++] = donde[c]!;
  if (k !== clave.length) throw new Error('El paquete publicado tiene la clave de orden repetida.');
  return orden;
}

const anchoDe = (distintos: number): 1 | 2 | 4 => (distintos <= 256 ? 1 : distintos <= 65536 ? 2 : 4);

// ---------------------------------------------------------------- VMP4: varint y las formas compactas

/** Un entero (seguro) con signo, en zigzag: 0, -1, 1, -2... -> 0, 1, 2, 3... */
const zigzag = (v: number): number => (v >= 0 ? v * 2 : -v * 2 - 1);
const desdeZigzag = (u: number): number => (u % 2 ? -(u + 1) / 2 : u / 2);

/** Bytes que se van agregando, para escribir varints. */
class Bytes {
  private b = new Uint8Array(1024);
  largo = 0;
  /** Un entero sin signo (seguro) en varint: 7 bits por byte. */
  varint(u: number): void {
    if (this.largo + 8 > this.b.length) {
      const mas = new Uint8Array(this.b.length * 2);
      mas.set(this.b);
      this.b = mas;
    }
    while (u >= 128) {
      this.b[this.largo++] = (u % 128) + 128;
      u = Math.floor(u / 128);
    }
    this.b[this.largo++] = u;
  }
  bytes(): Uint8Array {
    return this.b.slice(0, this.largo);
  }
}

/** Lee varints de unos bytes, desde una posicion. */
class Varints {
  private readonly b: Uint8Array;
  pos: number;
  constructor(b: Uint8Array, pos: number) {
    this.b = b;
    this.pos = pos;
  }
  sig(): number {
    let r = 0;
    let m = 1;
    let x: number;
    do {
      x = this.b[this.pos++]!;
      r += (x & 127) * m;
      m *= 128;
    } while (x >= 128);
    return r;
  }
}

/** Lo que se usa de TextEncoder y TextDecoder (asi el tipo existe en el navegador y en Node). */
type Codificador = { encode(texto: string): Uint8Array };
type Decodificador = { decode(bytes: Uint8Array): string };

/** Un valor sin el \0 (romperia el separador; no deberia haber ninguno). */
const sinSep = (v: string): string => (v.includes(SEP) ? v.split(SEP).join('') : v);

/** Los codigos: 1 o 2 bytes por fila; los de 4, en VMP4, como diferencia con el anterior en varint. */
function codigosVmp4(codes: Codigos, ancho: 1 | 2 | 4): Uint8Array {
  if (ancho !== 4) return codigos(codes, ancho);
  const b = new Bytes();
  let prev = 0;
  for (let i = 0; i < codes.length; i++) {
    b.varint(zigzag(codes[i]! - prev));
    prev = codes[i]!;
  }
  return b.bytes();
}

/** El diccionario con prefijos: cuanto comparte cada valor con el anterior (hasta 255, un byte cada uno) y, separado por \0, lo que sigue. */
function dictPrefijos(enc: Codificador, valores: string[]): Uint8Array {
  const comun = new Uint8Array(valores.length);
  const restos: string[] = [];
  let ant = '';
  valores.forEach((bruto, i) => {
    const v = sinSep(bruto);
    let p = 0;
    while (p < 255 && p < v.length && p < ant.length && v.charCodeAt(p) === ant.charCodeAt(p)) p++;
    // Sin partir un caracter de dos unidades (un emoji): el resto empieza en uno entero.
    if (p > 0 && p < v.length && v.charCodeAt(p) >= 0xdc00 && v.charCodeAt(p) <= 0xdfff) p--;
    comun[i] = p;
    restos.push(v.slice(p));
    ant = v;
  });
  const resto = enc.encode(restos.join(SEP));
  const out = new Uint8Array(comun.length + resto.length);
  out.set(comun, 0);
  out.set(resto, comun.length);
  return out;
}

/** Un valor partido en lo de antes de su ultimo numero, el numero (sin ceros adelante) y lo de despues; sin numero, todo es "antes". */
function partir3(v: string): [string, number | null, string] {
  const m = /^([\s\S]*?)(\d+)(\D*)$/.exec(v);
  if (!m || (m[2]!.length > 1 && m[2]![0] === '0') || m[2]!.length > 15) return [v, null, ''];
  return [m[1]!, Number(m[2]), m[3]!];
}

/**
 * Como partir3, pero en el primer numero: "12345678-340" queda "", 12345678 y
 * "-340". Es la placa: en orden alfabetico, el numero del medidor cambia poco
 * de una a la siguiente y los finales (el tipo) se repiten; partida en el
 * ultimo numero, lo de antes ("12345678-") era distinto en cada una. Se lee
 * igual que partir3 (base, numero y final pegados): la pagina no cambia.
 */
function partirPrimero(v: string): [string, number | null, string] {
  const m = /^(\D*)(\d+)([\s\S]*)$/.exec(v);
  if (!m || (m[2]!.length > 1 && m[2]![0] === '0') || m[2]!.length > 15) return [v, null, ''];
  return [m[1]!, Number(m[2]), m[3]!];
}

/** El diccionario por partes: las bases y los finales distintos, el codigo de cada uno por valor y el numero como diferencia con el anterior. */
function dictPartes(enc: Codificador, valores: string[], partir: (v: string) => [string, number | null, string] = partir3): { bytes: Uint8Array; largos: [number, number, number, number, number, number] } {
  const bases = new Map<string, number>();
  const finales = new Map<string, number>();
  const codBases = new Bytes();
  const numeros = new Bytes();
  const codFinales = new Bytes();
  let prev = 0;
  const codigoDe = (m: Map<string, number>, v: string): number => {
    let c = m.get(v);
    if (c === undefined) m.set(v, (c = m.size));
    return c;
  };
  for (const bruto of valores) {
    const [base, n, fin] = partir(sinSep(bruto));
    codBases.varint(codigoDe(bases, base));
    if (n === null) numeros.varint(0);
    else {
      numeros.varint(zigzag(n - prev) + 1);
      prev = n;
    }
    codFinales.varint(codigoDe(finales, fin));
  }
  const piezas = [enc.encode([...bases.keys()].join(SEP)), codBases.bytes(), numeros.bytes(), enc.encode([...finales.keys()].join(SEP)), codFinales.bytes()];
  const bytes = new Uint8Array(piezas.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of piezas) {
    bytes.set(p, pos);
    pos += p.length;
  }
  return { bytes, largos: [valores.length, piezas[0]!.length, piezas[1]!.length, piezas[2]!.length, piezas[3]!.length, piezas[4]!.length] };
}

/**
 * Los numeros de cada fila (sin diccionario), si se puede: cada valor es un
 * numero escrito como lo escribe JS (sin ceros de mas: "-34.65123", "12"),
 * con hasta 6 decimales, y el diccionario esta en el orden en que aparecen
 * los valores (asi, al abrir, se vuelve a armar igual). Cada fila: 0 si esta
 * vacia; si no, la diferencia con el ultimo numero (en unidades del ultimo
 * decimal), en zigzag y mas 1.
 */
function filasNumeros(valores: string[], codes: Codigos): { bytes: Uint8Array; decimales: number } | null {
  if (valores[0] !== '') return null;
  let decimales = 0;
  for (let k = 1; k < valores.length; k++) {
    const v = valores[k]!;
    if (!/^-?\d+(\.\d+)?$/.test(v) || String(Number(v)) !== v) return null;
    decimales = Math.max(decimales, v.length - (v.indexOf('.') + 1 || v.length));
    if (decimales > 6) return null;
  }
  const escala = 10 ** decimales;
  const enteros = new Float64Array(valores.length);
  for (let k = 1; k < valores.length; k++) {
    const n = Math.round(Number(valores[k]) * escala);
    // Hasta 2^50: la diferencia entre dos, en zigzag, sigue siendo un entero exacto.
    if (!Number.isInteger(n) || Math.abs(n) >= 2 ** 50 || String(decimales ? n / escala : n) !== valores[k]) return null;
    enteros[k] = n;
  }
  // El diccionario, en el orden en que aparecen los valores en las filas (y todos usados).
  let mayor = 0;
  for (let r = 0; r < codes.length; r++) {
    const c = codes[r]!;
    if (c > mayor + 1) return null;
    if (c > mayor) mayor = c;
  }
  if (mayor !== valores.length - 1) return null;
  const b = new Bytes();
  let prev = 0;
  for (let r = 0; r < codes.length; r++) {
    const c = codes[r]!;
    if (!c) b.varint(0);
    else {
      b.varint(zigzag(enteros[c]! - prev) + 1);
      prev = enteros[c]!;
    }
  }
  return { bytes: b.bytes(), decimales };
}

/** Lo que mide cuanto ocupa una forma (publicar.ts: gzip); sin esto, el largo sin comprimir. */
export type Medir = (bytes: Uint8Array) => number;

/** Una columna en VMP4: la forma que menos ocupa (los bytes a guardar y lo que va en el encabezado). */
function columnaCompacta(enc: Codificador, valores: string[], codes: Codigos, medir: Medir): { partes: Uint8Array[]; col: Pick<ColumnaEnc, 'dictBytes' | 'ancho' | 'dict' | 'codBytes' | 'numeros'> } {
  const ancho = anchoDe(valores.length);
  const cods = codigosVmp4(codes, ancho);
  const texto = enc.encode(valores.map(sinSep).join(SEP));
  type Opcion = { tam: number; partes: Uint8Array[]; col: Pick<ColumnaEnc, 'dictBytes' | 'ancho' | 'dict' | 'codBytes' | 'numeros'> };
  const conCods = ancho === 4 ? { codBytes: cods.length } : {};
  const opciones: Opcion[] = [{ tam: medir(texto), partes: [texto, cods], col: { dictBytes: texto.length, ancho, ...conCods } }];
  // Con pocos valores distintos el diccionario es chico y los codigos de un byte: no hace falta probar mas.
  if (valores.length > 256) {
    const pre = dictPrefijos(enc, valores);
    opciones.push({ tam: medir(pre), partes: [pre, cods], col: { dictBytes: pre.length, ancho, dict: { prefijos: valores.length }, ...conCods } });
    const conNumero = valores.reduce((n, v) => n + (partir3(v)[1] === null ? 0 : 1), 0);
    if (conNumero * 2 >= valores.length) {
      // Partido en el ultimo numero (las direcciones: la altura) y en el primero (la placa: el numero del medidor).
      for (const partir of [partir3, partirPrimero]) {
        const p = dictPartes(enc, valores, partir);
        opciones.push({ tam: medir(p.bytes), partes: [p.bytes, cods], col: { dictBytes: p.bytes.length, ancho, dict: { partes: p.largos }, ...conCods } });
      }
    }
    const num = filasNumeros(valores, codes);
    // Los numeros reemplazan diccionario y codigos: se comparan con los dos.
    if (num) {
      const tamCods = medir(cods);
      for (const o of opciones) o.tam += tamCods;
      opciones.push({ tam: medir(num.bytes), partes: [num.bytes], col: { dictBytes: 0, ancho: 1, numeros: { decimales: num.decimales, bytes: num.bytes.length } } });
    }
  }
  return opciones.reduce((a, b) => (b.tam < a.tam ? b : a));
}

/** Arma el paquete (sin comprimir). medir: cuanto ocupa cada forma de guardar una columna (publicar.ts: comprimida con gzip). */
export function empaquetar(tablas: TablaAEmpaquetar[], extra: unknown = null, { medir = (b: Uint8Array): number => b.length }: { medir?: Medir } = {}): Uint8Array {
  const enc = new TextEncoder();
  const partes: Uint8Array[] = [];
  const encabezado: Encabezado = { tablas: [], extra };
  for (const t of tablas) {
    const { ds } = t;
    const columnas: ColumnaEnc[] = [];
    const derivadas = derivadasDe(ds);
    const perm = t.reordenar ? planReorden(ds, t.reordenar) : null;
    for (const c of ds.columns) {
      const d = derivadas.get(c.name);
      const desc: Descripcion = { numericRatio: c.numericRatio, min: c.min, max: c.max };
      if (d) {
        columnas.push({ name: c.name, dictBytes: 0, ancho: 1, derivada: d, desc });
        continue;
      }
      const { dict: valores, codes } = perm ? recodificar(c, perm, c.name === t.reordenar!.clave) : c;
      const elegida = columnaCompacta(enc, valores, codes, medir);
      partes.push(...elegida.partes);
      columnas.push({ name: c.name, ...elegida.col, desc });
    }
    // Sin cuanto tardo, cuando se leyo ni cuanto pesa la base: con los mismos
    // datos, el paquete es identico byte por byte (y publicar no lo vuelve a
    // subir). El tamano de medidores.db cambiaba con cualquier cosa (2026-11-28:
    // cargar el manual de procedimiento hizo subir los 110 MB de todo).
    encabezado.tablas.push({
      nombre: t.nombre,
      path: ds.path,
      delimiter: ds.delimiter,
      filas: ds.rowCount,
      fileSize: 0,
      loadMs: 0,
      loadedAt: new Date(0).toISOString(),
      warnings: ds.warnings,
      columnas,
      // Las de My Maps en el formato de antes, para la pagina de antes; la nueva lee zonasD.
      ...(t.zonas && ds.routeShapesMapa?.size ? { zonas: Object.fromEntries([...ds.routeShapesMapa].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) } : {}),
      ...(t.zonas ? { zonasD: zonasEnDiferencias(ds.routeShapes) } : {}),
      ...(perm ? { reordenada: t.reordenar!.clave } : {}),
    });
  }
  const cabeza = enc.encode(JSON.stringify(encabezado));
  const total = 8 + cabeza.length + partes.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  out.set(enc.encode(MAGIA_COMPACTA), 0);
  new DataView(out.buffer).setUint32(4, cabeza.length, true);
  out.set(cabeza, 8);
  let pos = 8 + cabeza.length;
  for (const p of partes) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

function codigos(codes: Codigos, ancho: 1 | 2 | 4): Uint8Array {
  if (ancho === 1) return Uint8Array.from(codes);
  if (ancho === 2) return new Uint8Array(Uint16Array.from(codes).buffer);
  const delta = new Int32Array(codes.length);
  let prev = 0;
  for (let i = 0; i < codes.length; i++) {
    delta[i] = codes[i]! - prev;
    prev = codes[i]!;
  }
  return new Uint8Array(delta.buffer);
}

/** Una columna derivada: un valor por cada valor distinto del origen (codigo del origen -> codigo de la derivada). */
function derivar(origen: string[], parte: Derivada['parte']): { dict: string[]; codes: Int32Array } {
  const dict = [''];
  const indice = new Map<string, number>([['', 0]]);
  const codes = new Int32Array(origen.length);
  origen.forEach((v, k) => {
    const p = partir(v, parte);
    let code = indice.get(p);
    if (code === undefined) {
      code = dict.length;
      indice.set(p, code);
      dict.push(p);
    }
    codes[k] = code;
  });
  return { dict, codes };
}

/**
 * Lo mismo, cuando el origen esta en orden alfabetico (la placa de un paquete
 * reordenado): los numeros iguales quedan juntos y en orden, asi que alcanza
 * con compararlos con el anterior (sin un indice de 230 mil entradas). Si
 * alguno no viene en orden, null: se hace con derivar().
 */
function derivarOrdenado(origen: string[]): { dict: string[]; codes: Int32Array } | null {
  const dict = [''];
  const codes = new Int32Array(origen.length);
  let anterior = '';
  for (let k = 1; k < origen.length; k++) {
    const p = partir(origen[k]!, 'antes');
    if (p !== anterior) {
      if (p < anterior) return null;
      dict.push(p);
      anterior = p;
    }
    codes[k] = p === '' ? 0 : dict.length - 1;
  }
  return { dict, codes };
}

/** El diccionario de una columna de VMP4 guardado con prefijos o por partes. */
function leerDict(dec: Decodificador, bytes: Uint8Array, forma: NonNullable<ColumnaEnc['dict']>): string[] {
  if ('prefijos' in forma) {
    const n = forma.prefijos;
    const comun = bytes.subarray(0, n);
    const restos = dec.decode(bytes.subarray(n)).split(SEP);
    const dict = new Array<string>(n);
    let ant = '';
    for (let i = 0; i < n; i++) {
      ant = ant.slice(0, comun[i]!) + restos[i]!;
      dict[i] = ant;
    }
    return dict;
  }
  const [n, lBases, lCodBases, lNumeros, lFinales] = forma.partes;
  let pos = 0;
  const bases = dec.decode(bytes.subarray(pos, (pos += lBases))).split(SEP);
  const codBases = new Varints(bytes, pos);
  const numeros = new Varints(bytes, (pos += lCodBases));
  const finales = dec.decode(bytes.subarray((pos += lNumeros), (pos += lFinales))).split(SEP);
  const codFinales = new Varints(bytes, pos);
  const dict = new Array<string>(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const base = bases[codBases.sig()]!;
    const t = numeros.sig();
    const fin = finales[codFinales.sig()]!;
    if (t) prev += desdeZigzag(t - 1);
    dict[i] = t ? `${base}${prev}${fin}` : base;
  }
  return dict;
}

/** Una columna de numeros de VMP4: el diccionario (en el orden en que aparecen) y el codigo de cada fila. */
function leerNumeros(bytes: Uint8Array, filas: number, decimales: number): { dict: string[]; codes: Int32Array } {
  const escala = 10 ** decimales;
  const lector = new Varints(bytes, 0);
  const dict = [''];
  const codes = new Int32Array(filas);
  // El codigo de cada numero ya visto: una tabla de dispersion propia en arreglos tipados (con un Map eran 1,6
  // millones de consultas al abrir el paquete principal, la parte mas lenta; 2026-11-06). 0: lugar libre.
  let lugares = 1 << 12;
  let claves = new Float64Array(lugares);
  let valores = new Int32Array(lugares);
  const ubicar = (k: number): number => {
    const mascara = lugares - 1;
    let h = Math.imul((k | 0) ^ ((k / 4294967296) | 0), 0x9e3779b1) & mascara;
    while (valores[h] !== 0 && claves[h] !== k) h = (h + 1) & mascara;
    return h;
  };
  let prev = 0;
  for (let r = 0; r < filas; r++) {
    const t = lector.sig();
    if (!t) continue;
    prev += desdeZigzag(t - 1);
    let h = ubicar(prev);
    let c = valores[h]!;
    if (c === 0) {
      c = dict.length;
      dict.push(String(decimales ? prev / escala : prev));
      claves[h] = prev;
      valores[h] = c;
      // Con la mitad ocupada, el doble de lugares (y cada numero en su nuevo lugar).
      if (c * 2 > lugares) {
        const viejasClaves = claves;
        const viejosValores = valores;
        lugares *= 2;
        claves = new Float64Array(lugares);
        valores = new Int32Array(lugares);
        for (let i = 0; i < viejosValores.length; i++) {
          if (viejosValores[i] === 0) continue;
          h = ubicar(viejasClaves[i]!);
          claves[h] = viejasClaves[i]!;
          valores[h] = viejosValores[i]!;
        }
      }
    }
    codes[r] = c;
  }
  return { dict, codes };
}

/** Vuelve a armar las tablas de un paquete (ya descomprimido). */
export function desempaquetar(recibidos: Uint8Array): { tablas: Map<string, Dataset>; extra: unknown } {
  // Un Uint8Array comun sobre los mismos bytes (sin copiarlos): un Buffer de Node (gunzipSync, en publicar.ts)
  // hace slice sin copiar, y los codigos de 2 y 4 bytes se leen de `.buffer` entero, que con un Buffer es mas
  // grande que el pedazo (codigos equivocados, o un error si no es multiplo de 2 o de 4; 2026-11-20).
  const bytes = recibidos.constructor === Uint8Array ? recibidos : new Uint8Array(recibidos.buffer, recibidos.byteOffset, recibidos.byteLength);
  const dec = new TextDecoder();
  const magia = dec.decode(bytes.subarray(0, 4));
  if (magia !== MAGIA && magia !== MAGIA_DERIVADAS && magia !== MAGIA_REORDENADA && magia !== MAGIA_COMPACTA) throw new Error('El paquete publicado no tiene el formato esperado.');
  const compacta = magia === MAGIA_COMPACTA;
  const largo = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
  const encabezado = JSON.parse(dec.decode(bytes.subarray(8, 8 + largo))) as Encabezado;
  let pos = 8 + largo;
  const tablas = new Map<string, Dataset>();
  for (const t of encabezado.tablas) {
    const cols: Column[] = [];
    const leidas: Array<{ dict: string[]; codes: Codigos } | null> = [];
    t.columnas.forEach((c, i) => {
      leidas[i] = null;
      if (c.derivada) return; // se arma despues, cuando ya esta su origen
      if (c.numeros) {
        leidas[i] = leerNumeros(bytes.subarray(pos, pos + c.numeros.bytes), t.filas, c.numeros.decimales);
        pos += c.numeros.bytes;
        return;
      }
      const crudoDict = bytes.subarray(pos, pos + c.dictBytes);
      const dict = c.dict ? leerDict(dec, crudoDict, c.dict) : dec.decode(crudoDict).split(SEP);
      pos += c.dictBytes;
      if (compacta && c.ancho === 4) {
        const lector = new Varints(bytes, pos);
        const codes = new Int32Array(t.filas);
        let prev = 0;
        for (let k = 0; k < t.filas; k++) codes[k] = prev += desdeZigzag(lector.sig());
        pos += c.codBytes ?? 0;
        leidas[i] = { dict, codes };
        return;
      }
      const n = t.filas * c.ancho;
      // Copia: los codigos de 2 y 4 bytes tienen que quedar alineados. Los de 1 y 2 bytes quedan asi (antes se
      // pasaban a 4: mas memoria y una copia mas al arrancar; 2026-11-06).
      const crudo = bytes.slice(pos, pos + n);
      pos += n;
      let codes: Codigos;
      if (c.ancho === 1) codes = crudo;
      else if (c.ancho === 2) codes = new Uint16Array(crudo.buffer);
      else {
        const acumulados = new Int32Array(crudo.buffer);
        for (let k = 1; k < acumulados.length; k++) acumulados[k] = acumulados[k]! + acumulados[k - 1]!;
        codes = acumulados;
      }
      leidas[i] = { dict, codes };
    });
    // Filas guardadas en otro orden: de vuelta al de la clave (el de la PC).
    if (t.reordenada) {
      const k = t.columnas.findIndex((c) => c.name === t.reordenada);
      const clave = leidas[k];
      if (!clave) throw new Error(`El paquete publicado no tiene ${t.reordenada}, que da el orden de las filas.`);
      const orden = ordenOriginal(clave.codes, clave.dict.length);
      for (const l of leidas) {
        if (!l) continue;
        const guardados = l.codes;
        const codes = codigosPara(l.dict.length, guardados.length);
        for (let r = 0; r < codes.length; r++) codes[r] = guardados[orden[r]!]!;
        l.codes = codes;
      }
    }
    leidas.forEach((l, i) => {
      if (!l) return;
      const col = new Column(t.columnas[i]!.name, i, l.dict, l.codes);
      describe(col, t.columnas[i]!.desc);
      // Un diccionario por partes quedo con cada valor pegado: se rearma al preparar la busqueda (Column.aplanar).
      const forma = t.columnas[i]!.dict;
      if (forma && 'partes' in forma) col.aplanar = true;
      cols[i] = col;
    });
    // Las derivadas, desde su origen: un valor por cada valor distinto del origen.
    t.columnas.forEach((c, i) => {
      if (!c.derivada) return;
      const origen = cols.find((x) => x?.name === c.derivada!.de);
      if (!origen) throw new Error(`El paquete publicado no tiene ${c.derivada.de}, de donde sale ${c.name}.`);
      const deOrigen = (t.reordenada === c.derivada.de && c.derivada.parte === 'antes' ? derivarOrdenado(origen.dict) : null) ?? derivar(origen.dict, c.derivada.parte);
      const codes = codigosPara(deOrigen.dict.length, t.filas);
      for (let r = 0; r < t.filas; r++) codes[r] = deOrigen.codes[origen.codes[r]!]!;
      const col = new Column(c.name, i, deOrigen.dict, codes);
      describe(col, c.desc);
      cols[i] = col;
    });
    const ds = new Dataset(t.path, t.delimiter, cols, t.filas, t.fileSize, t.loadMs, new Date(t.loadedAt), t.warnings);
    if (t.zonasD) ds.routeShapes = zonasDeDiferencias(t.zonasD);
    else if (t.zonas) ds.routeShapes = new Map(Object.entries(t.zonas));
    tablas.set(t.nombre, ds);
  }
  return { tablas, extra: encabezado.extra };
}

/**
 * Lo que necesita la ficha de un medidor en la pagina web (sus ordenativos y
 * su historial de lecturas) se publica repartido en FRAGMENTOS_FICHA paquetes
 * chicos por placa: abrir una ficha baja uno solo, en lugar de los ordenativos
 * y las lecturas enteros (12 MB). Hasta el 2026-10-30 eran 32 ("ficha-07",
 * hasta 880 KB la de un supervisor); desde ese dia, 128 ("ficha-007", unos 220
 * KB; el usuario: "que consuma la menor cantidad de MB posible"). La pagina
 * lee los dos: cuantos son lo dice lo publicado (fragmentosDe).
 */
export const FRAGMENTOS_FICHA = 128;

/** El reparto de antes (ficha-00 a ficha-31): con el, los nombres van con dos cifras, como siempre. */
const FRAGMENTOS_ANTES = 32;

/** El nombre del paquete de ficha numero `i` de un reparto en `n` ("ficha-07" con 32; "ficha-007" con mas). */
export const nombreFicha = (i: number, n: number = FRAGMENTOS_FICHA): string => `ficha-${String(i).padStart(n > FRAGMENTOS_ANTES ? 3 : 2, '0')}`;

/** Cuantos paquetes de ficha tiene una publicacion, por los nombres de sus paquetes (0: ninguno). */
export function fragmentosDe(nombres: Iterable<string>): number {
  let n = 0;
  for (const x of nombres) if (/^ficha-\d+$/.test(x)) n++;
  return n;
}

/**
 * El paquete de la ficha de una placa en un reparto en `n` (FNV-1a de la
 * placa: publicar.ts y la pagina tienen que dar lo mismo; la pagina usa el `n`
 * de lo publicado).
 */
export function paqueteFicha(placa: string, n: number = FRAGMENTOS_FICHA): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < placa.length; i++) {
    h ^= placa.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return nombreFicha(h % n, n);
}

/**
 * La ficha de una placa con sus ordenativos (solo supervisores): el mismo
 * reparto que paqueteFicha, en la coleccion de gestion ("gestion-ficha-007").
 * La de paqueteFicha queda para todos, con el historial sin los ordenativos.
 */
export const paqueteFichaGestion = (placa: string, n: number = FRAGMENTOS_FICHA): string => `gestion-${paqueteFicha(placa, n)}`;

/*
 * Roles de la pagina web (npm run usuario): un supervisor ve todo; un lector
 * consulta el catalogo de codigos de ordenativos (que es cada uno), sus rutas
 * asignadas y el Mapa (el usuario, 2026-12-28: rutas, ciclos, zonas y la
 * ubicacion de cada medidor; firestore.rules, leeLaParte), sin nada de gestion
 * ni el historial de cada medidor: quien hizo cada visita, como se cerro ni los
 * ordenativos que se cargaron (el usuario, 2026-10-06: "podria perjudicar al
 * criterio"). Lo de gestion
 * se publica aparte, en paquetes que van a la coleccion COLECCION_GESTION de
 * Firestore, y firestore.rules solo deja leerla a los supervisores: un lector
 * no lo baja ni aunque lo pida a mano.
 */

/**
 * Las tablas de analisis que ve todo el que entra (en el paquete `analisis`, con el catalogo de codigos); las demas
 * van en `gestion`. Solo TABLA_REINCIDENTES: medidores_problema dice ademas el motivo y los ordenativos.
 */
export const TABLA_REINCIDENTES = 'reincidentes';
export const TABLAS_PARA_TODOS: string[] = [TABLA_REINCIDENTES];

/**
 * Los reincidentes de los lectores, al dia: lo publicado trae las fechas (AAAA-MM-DD) desde 4 meses antes de publicar;
 * de esas quedan las de los ultimos 4 meses contados desde `hoy`, y los medidores que siguen teniendo mas de una.
 */
export function reincidentesAl(ds: Dataset, hoy: string): Dataset {
  const desde = mesesAntes(hoy, MESES_REINCIDENTES_LECTOR);
  const filas: string[][] = [];
  for (let r = 0; r < ds.rowCount; r++) {
    const fechas = ds.column('fechas').value(r).split(' · ').filter((d) => d >= desde);
    if (fechas.length < 2) continue;
    const valor: Record<string, string> = { placa: ds.column('placa').value(r), veces: String(fechas.length), fechas: fechas.join(' · ') };
    filas.push(ds.columns.map((c) => valor[c.name] ?? ''));
  }
  return tablaDesdeFilas(ds, filas);
}

/**
 * Los paquetes que solo ven los supervisores (en la coleccion COLECCION_GESTION), ademas de las fichas de gestion.
 * `recorridos` no se publica desde el 2026-12-24: queda para borrarlo del navegador de un lector que lo tenga guardado.
 */
export const PAQUETES_DE_GESTION = ['gestion', 'recorridos', 'ordenativos'];

/** Todos los paquetes de gestion: los de PAQUETES_DE_GESTION y las fichas con ordenativos (de los dos repartos). */
export const TODOS_LOS_DE_GESTION = [
  ...PAQUETES_DE_GESTION,
  ...[FRAGMENTOS_ANTES, FRAGMENTOS_FICHA].flatMap((n) => Array.from({ length: n }, (_, i) => `gestion-${nombreFicha(i, n)}`)),
];

/** El paquete solo lo ven los supervisores (va a la coleccion de gestion). */
export const esPaqueteDeGestion = (nombre: string): boolean => TODOS_LOS_DE_GESTION.includes(nombre);

/** La coleccion de Firestore de las partes de esos paquetes. */
export const COLECCION_GESTION = 'gestion';

/** La misma tabla sin algunas columnas (lo que no se publica: datos personales). */
export function sinColumnas(ds: Dataset, quitar: string[]): Dataset {
  const fuera = new Set(quitar);
  const cols = ds.columns
    .filter((c) => !fuera.has(c.name))
    .map((c, i) => {
      const col = new Column(c.name, i, c.dict, c.codes);
      describe(col);
      return col;
    });
  const out = new Dataset(ds.path, ds.delimiter, cols, ds.rowCount, ds.fileSize, ds.loadMs, ds.loadedAt, ds.warnings);
  out.routeShapes = ds.routeShapes;
  out.routeShapesMapa = ds.routeShapesMapa;
  return out;
}

/**
 * La misma tabla con los mails y telefonos de sus textos tapados
 * (reglas/contactos.ts), para publicarla; placa y medidor no se tocan. Se cambia el diccionario de cada
 * columna (los valores distintos, no fila por fila); dos valores que quedan
 * iguales se juntan en uno. `tapados`: cuantos valores distintos cambio en
 * cada columna (npm run publicar lo muestra).
 */
export function sinContactos(ds: Dataset): { ds: Dataset; tapados: Record<string, number> } {
  const tapados: Record<string, number> = {};
  const cols = ds.columns.map((c, i) => {
    const opciones = { nombres: !esColumnaDeLugar(c.name) };
    const nuevos = COLUMNAS_IDENTIFICADOR.includes(c.name) ? c.dict : c.dict.map((v) => taparContactos(v, opciones));
    const cambiados = nuevos.reduce((n, v, j) => (v === c.dict[j] ? n : n + 1), 0);
    let dict = c.dict;
    let codes = c.codes;
    if (cambiados) {
      tapados[c.name] = cambiados;
      dict = [];
      const indice = new Map<string, number>();
      const nuevoCodigo = nuevos.map((v) => {
        let code = indice.get(v);
        if (code === undefined) {
          code = dict.length;
          indice.set(v, code);
          dict.push(v);
        }
        return code;
      });
      codes = c.codes.map((k) => nuevoCodigo[k] ?? 0);
    }
    const col = new Column(c.name, i, dict, codes);
    describe(col);
    return col;
  });
  const out = new Dataset(ds.path, ds.delimiter, cols, ds.rowCount, ds.fileSize, ds.loadMs, ds.loadedAt, ds.warnings);
  out.routeShapes = ds.routeShapes;
  out.routeShapesMapa = ds.routeShapesMapa;
  return { ds: out, tapados };
}

/** Una tabla chica armada desde sus filas (las de revision a mano, con la revision puesta). */
/**
 * La tabla con filas agregadas al final (en la pagina web, las visitas cargadas desde la pagina): las que ya tiene no
 * se rearman, solo crece el diccionario de cada columna con los valores nuevos. Cada fila trae los valores en el
 * orden de las columnas de la tabla.
 */
export function tablaConFilas(base: Dataset, filas: string[][]): Dataset {
  if (!filas.length) return base;
  const n = base.rowCount + filas.length;
  const cols = base.columns.map((c, i) => {
    const dict = c.dict.slice();
    const indice = new Map<string, number>();
    dict.forEach((v, k) => {
      if (!indice.has(v)) indice.set(v, k);
    });
    const codes = new Int32Array(n);
    codes.set(c.codes);
    filas.forEach((f, r) => {
      const v = f[i] ?? '';
      let code = indice.get(v);
      if (code === undefined) {
        code = dict.length;
        indice.set(v, code);
        dict.push(v);
      }
      codes[base.rowCount + r] = code;
    });
    const col = new Column(c.name, i, dict, codes);
    col.aplanar = c.aplanar;
    describe(col);
    return col;
  });
  const out = new Dataset(base.path, base.delimiter, cols, n, base.fileSize, base.loadMs, base.loadedAt, base.warnings);
  out.routeShapes = base.routeShapes;
  return out;
}

/**
 * La tabla con otros valores en una columna, en algunas filas (fila -> valor nuevo); las demas columnas quedan las
 * mismas. Para la fecha de lectura del padron con las visitas cargadas desde la pagina (fuente-web.ts).
 */
export function tablaConValores(base: Dataset, nombre: string, valores: Map<number, string>): Dataset {
  const vieja = base.byName.get(nombre);
  if (!vieja || !valores.size) return base;
  const dict = vieja.dict.slice();
  const indice = new Map<string, number>();
  dict.forEach((v, k) => {
    if (!indice.has(v)) indice.set(v, k);
  });
  const codes = Int32Array.from(vieja.codes);
  for (const [r, v] of valores) {
    let code = indice.get(v);
    if (code === undefined) {
      code = dict.length;
      indice.set(v, code);
      dict.push(v);
    }
    codes[r] = code;
  }
  const nueva = new Column(vieja.name, vieja.index, dict, codes);
  nueva.aplanar = vieja.aplanar;
  describe(nueva);
  const cols = base.columns.map((c) => (c === vieja ? nueva : c));
  const out = new Dataset(base.path, base.delimiter, cols, base.rowCount, base.fileSize, base.loadMs, base.loadedAt, base.warnings);
  out.routeShapes = base.routeShapes;
  return out;
}

export function tablaDesdeFilas(base: Dataset, filas: string[][]): Dataset {
  const cols = base.columns.map((c, i) => {
    const dict = [''];
    const indice = new Map<string, number>([['', 0]]);
    const codes = new Int32Array(filas.length);
    filas.forEach((f, r) => {
      const v = f[i] ?? '';
      let code = indice.get(v);
      if (code === undefined) {
        code = dict.length;
        indice.set(v, code);
        dict.push(v);
      }
      codes[r] = code;
    });
    const col = new Column(c.name, i, dict, codes);
    describe(col);
    return col;
  });
  const out = new Dataset(base.path, base.delimiter, cols, filas.length, base.fileSize, base.loadMs, base.loadedAt, base.warnings);
  out.routeShapes = base.routeShapes;
  return out;
}
