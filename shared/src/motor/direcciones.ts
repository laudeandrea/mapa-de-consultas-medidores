import type { Column, Dataset } from './dataset.js';
import type { DireccionParecida, DireccionesResponse } from '../contrato/tipos.js';

/*
 * Busqueda aproximada por direccion: "rivadavia 1200" encuentra RIVADAVIA 1190,
 * RIVADAVIA 1215... (en la calle la numeracion no siempre coincide) y tolera
 * errores de tipeo en el nombre ("rivadabia"). Se trabaja sobre los valores
 * distintos de la columna `direccion` (no fila por fila), como el resto del
 * motor: cada valor se parte una sola vez en calle y altura.
 *
 * La calle coincide si cada palabra escrita es el comienzo de una palabra de
 * la calle o se le parece (una letra de diferencia; dos en palabras largas).
 * Las palabras de relleno ("av", "gral", "de"...) no cuentan. Con altura, se
 * quedan las de la misma calle a menos de RANGO numeros, de la mas cercana a
 * la mas lejana; si ninguna esta tan cerca, las mas cercanas que haya.
 */

/** Numeros de diferencia que cuentan como "cerca" (la cuadra y las de al lado). */
export const RANGO = 200;
/** Cuantos valores devuelve, como mucho, para "Ver todas" (el filtro de la Lista). */
const MAX_VALORES = 500;

const RELLENO = new Set([
  'av', 'avda', 'avenida', 'calle', 'pje', 'pasaje', 'gral', 'general', 'dr', 'doctor', 'ing', 'cnel', 'coronel',
  'pte', 'pres', 'presidente', 'tte', 'teniente', 'cap', 'capitan', 'sta', 'de', 'del', 'la', 'el', 'los', 'las', 'y', 'e',
]);

/** Minusculas, sin acentos ni signos, en palabras. */
function palabras(s: string): string[] {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

interface Partida {
  calle: string[];
  altura: number | null;
}

/** "ARIETA IGNACIO DR 93286" -> calle [arieta, ignacio], altura 93286; "11 DE SETIEMBRE 9458" -> [11, setiembre], 9458. */
function partir(valor: string): Partida {
  const ps = palabras(valor);
  // La altura es el ultimo numero que no es la primera palabra (hay calles con numero: "11 de Setiembre").
  let k = -1;
  for (let i = ps.length - 1; i > 0; i--) {
    if (/^\d{1,5}$/.test(ps[i]!)) {
      k = i;
      break;
    }
  }
  const calle = (k > 0 ? ps.slice(0, k) : ps).filter((p) => !RELLENO.has(p));
  return { calle, altura: k > 0 ? Number(ps[k]) : null };
}

/** Distancia de edicion, cortando apenas pasa de `max`. */
function distancia(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let min = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < min) min = v;
    }
    if (min > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

/** Que tan bien se parece una palabra escrita a una de la calle: 0 igual o comienzo, 1-2 errores; -1 nada. */
function parecido(q: string, w: string): number {
  if (w.startsWith(q)) return 0;
  if (q.length < 4) return -1;
  const max = q.length >= 7 ? 2 : 1;
  // Tambien contra el comienzo de la palabra del mismo largo ("rivad" contra "rivadavia").
  const d = Math.min(distancia(q, w, max), w.length > q.length ? distancia(q, w.slice(0, q.length), max) : max + 1);
  return d <= max ? d : -1;
}

interface Indice {
  /** Cada valor de la columna partido en calle y altura. */
  partidas: Partida[];
  /** Cada palabra de calle distinta y los valores que la tienen: se compara lo escrito contra unas miles de palabras, no contra cada direccion. */
  palabras: Map<string, number[]>;
}

/** El indice de una columna, una sola vez por archivo cargado. */
const indices = new WeakMap<Column, Indice>();

function indiceDe(col: Column): Indice {
  let x = indices.get(col);
  if (!x) {
    const partidas = col.dict.map((v) => partir(v));
    const palabras = new Map<string, number[]>();
    partidas.forEach((p, i) => {
      if (i === 0) return;
      for (const w of new Set(p.calle)) {
        const l = palabras.get(w);
        if (l) l.push(i);
        else palabras.set(w, [i]);
      }
    });
    x = { partidas, palabras };
    indices.set(col, x);
  }
  return x;
}

/** Lo escrito como calle y altura: las ultimas palabras (sin `columna:`), con un numero al final o no. */
export function leerDireccion(texto: string): { calle: string[]; altura: number | null; desde: number } | null {
  const tokens: Array<{ t: string; i: number }> = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto)) !== null) tokens.push({ t: m[0], i: m.index });
  // Solo las ultimas palabras sueltas: lo anterior a un `columna:` es otra cosa.
  let desde = tokens.length;
  while (desde > 0 && !tokens[desde - 1]!.t.includes(':') && tokens.length - desde < 6) desde--;
  const usadas = tokens.slice(desde);
  if (!usadas.length) return null;
  let altura: number | null = null;
  const ultima = usadas[usadas.length - 1]!.t;
  if (/^\d{1,5}$/.test(ultima) && usadas.length > 1) {
    altura = Number(ultima);
    usadas.pop();
  }
  const calle = palabras(usadas.map((u) => u.t).join(' ')).filter((p) => !RELLENO.has(p));
  // Hace falta algo de calle con letras (un numero solo es un medidor o una ruta).
  if (!calle.some((p) => /[a-z]/.test(p) && p.length >= 3)) return null;
  return { calle, altura, desde: usadas[0]!.i };
}

/** Las direcciones parecidas a lo escrito, de la mas cercana a la mas lejana. */
export function direccionesParecidas(ds: Dataset, texto: string, limite = 10): Omit<DireccionesResponse, 'tookMs'> {
  const vacio = { items: [], valores: [], total: 0, desde: 0, altura: null };
  const col = ds.byName.get('direccion') ?? ds.byName.get('calle');
  const q = leerDireccion(texto);
  if (!col || !q) return vacio;
  const { partidas: ps, palabras: indice } = indiceDe(col);
  const counts = col.counts();

  // Candidatas: cada palabra escrita se parece a alguna palabra de la calle
  // (el menor error de cada una se suma). Se cruzan los valores de todas.
  let errores: Map<number, number> | null = null;
  for (const w of q.calle) {
    const deEsta = new Map<number, number>();
    for (const [c, valores] of indice) {
      const d = parecido(w, c);
      if (d < 0) continue;
      for (const i of valores) {
        const antes = deEsta.get(i);
        if (antes === undefined || d < antes) deEsta.set(i, d);
      }
    }
    if (errores === null) errores = deEsta;
    else {
      const junto = new Map<number, number>();
      for (const [i, e] of errores) {
        const d = deEsta.get(i);
        if (d !== undefined) junto.set(i, e + d);
      }
      errores = junto;
    }
    if (!errores.size) break;
  }
  const cand: Array<{ i: number; error: number; dif: number }> = [];
  for (const [i, error] of errores ?? []) {
    if (!counts[i]) continue;
    const p = ps[i]!;
    const dif = q.altura !== null && p.altura !== null ? Math.abs(p.altura - q.altura) : q.altura !== null ? 1e9 : 0;
    cand.push({ i, error, dif });
  }
  if (!cand.length) return { ...vacio, desde: q.desde, altura: q.altura };

  // Con la calle mejor escrita primero; con altura, solo cerca (o las mas cercanas que haya).
  let minError = Infinity;
  for (const c of cand) if (c.error < minError) minError = c.error;
  let elegidas = cand.filter((c) => c.error === minError);
  if (q.altura !== null) {
    const cerca = elegidas.filter((c) => c.dif <= RANGO);
    elegidas = cerca.length ? cerca : elegidas.filter((c) => c.dif < 1e9).sort((a, b) => a.dif - b.dif).slice(0, limite);
    elegidas.sort((a, b) => a.dif - b.dif || (ps[a.i]!.altura ?? 0) - (ps[b.i]!.altura ?? 0));
  } else {
    elegidas.sort((a, b) => counts[b.i]! - counts[a.i]!);
  }

  // Donde queda cada una (la localidad de sus filas), solo para las que se muestran.
  const top = elegidas.slice(0, limite);
  const loc = ds.byName.get('localidad') ?? ds.byName.get('partido');
  const lugares = new Map<number, Set<string>>(top.map((c) => [c.i, new Set<string>()]));
  if (loc) {
    const codes = col.codes;
    for (let r = 0; r < codes.length; r++) {
      const s = lugares.get(codes[r]!);
      if (s && s.size < 3) {
        const v = loc.value(r);
        if (v) s.add(v);
      }
    }
  }
  const items: DireccionParecida[] = top.map((c) => ({
    direccion: col.dict[c.i]!,
    localidad: [...(lugares.get(c.i) ?? [])].join(', '),
    medidores: counts[c.i]!,
    diferencia: q.altura !== null && c.dif < 1e9 ? c.dif : null,
  }));
  const valores = elegidas.slice(0, MAX_VALORES).map((c) => col.dict[c.i]!);
  return { items, valores, total: elegidas.reduce((s, c) => s + counts[c.i]!, 0), desde: q.desde, altura: q.altura };
}
