import { fold } from './dataset.js';
import type { Column, Dataset } from './dataset.js';
import { colKey } from './query.js';
import type { Suggestion } from '../contrato/tipos.js';

/*
 * Autocompletado del buscador. Toma lo que se esta escribiendo (la ultima
 * palabra, o las ultimas hasta tres si juntas forman un valor, como "en
 * curso") y busca en que columnas aparece, para proponer `columna:valor`. El
 * tipo se infiere del texto: un numero se busca en las columnas de numeros
 * (medidor, ruta, cliente...) y como altura en las direcciones; con letras, en
 * las de texto (lector, zona, localidad, direccion...). Con `columna:` ya
 * escrito, sugiere solo valores de esa columna.
 */

/** Columnas donde sugerir, en orden de preferencia (las que no esten en el archivo se saltean). */
const PREFERIDAS = [
  'medidor', 'placa', 'ruta', 'nro_cliente', 'cuenta', 'id_ruta', 'pto_servicio',
  'lector', 'zona', 'localidad', 'partido', 'direccion', 'calle', 'cliente',
  'ciclo', 'estado_ruta', 'estado', 'contratista', 'tipo_ruta', 'tipo_medidor', 'cod_zona',
  'tarifa', 'tipo_actividad', 'tipo_pedido', 'tipo_medidor_reporte',
];

const MAX_POR_COLUMNA = 4;
const MAX_FRASE = 3; // palabras que se prueban juntas

interface Token {
  start: number;
  end: number;
  /** Columna escrita con `columna:` (o `columna:` solo, a medio escribir). */
  col?: Column | undefined;
  raw: string;
  quoted: boolean;
}

interface Candidate {
  col: Column;
  priority: number;
  idx: number;
  rank: number;
  words: number;
  from: number;
  typed: string;
}

/** Que tan bien coincide `v` con lo tipeado: 0 igual, 1 empieza, 2 una palabra empieza, 3 contiene; -1 nada. */
function rankOf(v: string, n: string): number {
  let i = v.indexOf(n);
  if (i < 0) return -1;
  if (i === 0) return v.length === n.length ? 0 : 1;
  for (; i > 0; i = v.indexOf(n, i + 1)) {
    const c = v.charCodeAt(i - 1);
    if (!((c >= 48 && c <= 57) || (c >= 97 && c <= 122))) return 2;
  }
  return 3;
}

function tokenize(text: string, byKey: Map<string, Column>): Token[] {
  const out: Token[] = [];
  const re = /(?:([^\s:"]+):)?(?:"([^"]*)"?|(\S+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const prefix = m[1];
    const quoted = m[2] !== undefined;
    let raw = m[2] ?? m[3] ?? '';
    let col = prefix ? byKey.get(colKey(prefix)) : undefined;
    if (prefix && !col) raw = `${prefix}:${raw}`;
    // "lector:" solo: la columna esta elegida y todavia no hay valor.
    if (!col && !quoted && raw.endsWith(':') && byKey.has(colKey(raw.slice(0, -1)))) {
      col = byKey.get(colKey(raw.slice(0, -1)));
      raw = '';
    }
    out.push({ start: m.index, end: m.index + m[0].length, col, raw, quoted });
  }
  return out;
}

/** `columna:valor`, con comillas si el valor tiene espacios. */
function insertFor(col: Column, value: string): string {
  return /\s/.test(value) ? `${col.name}:"${value.replace(/"/g, '')}"` : `${col.name}:${value}`;
}

export function suggest(ds: Dataset, text: string, limit = 8): Suggestion[] {
  dsActual = ds;
  const byKey = new Map<string, Column>();
  for (const col of ds.columns) {
    byKey.set(colKey(col.name), col);
    if (!byKey.has(colKey(col.label))) byKey.set(colKey(col.label), col);
  }
  const toks = tokenize(text, byKey);
  const last = toks[toks.length - 1];
  // Nada que completar: vacio o recien se termino una palabra (salvo una frase entre comillas abierta).
  if (!last || last.end !== text.length) return [];

  const usable = ds.columns.filter((c) => c.kind !== 'geo');
  const preferred = PREFERIDAS.map((n) => ds.byName.get(n)).filter((c): c is Column => !!c && c.kind !== 'geo');
  // Un archivo cualquiera (sin las columnas conocidas): se sugiere de todas.
  const pool = preferred.length >= 3 ? preferred : usable;
  const priority = new Map(pool.map((c, i) => [c, i]));

  const found: Candidate[] = [];
  const scan = (col: Column, n: string, maxRank: number, words: number, from: number, typed: string): void => {
    const lower = col.lower();
    for (let i = 1; i < lower.length; i++) {
      const r = rankOf(lower[i]!, n);
      if (r >= 0 && r <= maxRank) found.push({ col, priority: priority.get(col) ?? 99, idx: i, rank: r, words, from, typed });
    }
  };

  if (last.col) {
    // Con la columna ya escrita: valores de esa columna (los mas frecuentes si todavia no hay nada).
    const col = last.col;
    const n = fold(last.raw.trim());
    if (n === '') {
      const counts = col.counts();
      const top = Array.from({ length: col.dict.length - 1 }, (_, k) => k + 1)
        .sort((a, b) => counts[b]! - counts[a]!)
        .slice(0, limit);
      return top.map((idx) => valueSuggestion(col, idx, last.start, ''));
    }
    scan(col, n, 3, 1, last.start, n);
  } else {
    // Las ultimas palabras sueltas (sin columna), de la mas larga a la mas corta.
    const tail: Token[] = [];
    for (let k = toks.length - 1; k >= 0 && tail.length < MAX_FRASE; k--) {
      const t = toks[k]!;
      if (t.col || (t.quoted && k !== toks.length - 1)) break;
      tail.unshift(t);
    }
    for (let w = tail.length; w >= 1; w--) {
      const parts = tail.slice(tail.length - w);
      const n = fold(parts.map((t) => t.raw).join(' ').trim());
      const digits = /^\d+$/.test(n);
      if (n.length < (digits ? 3 : 2)) continue;
      for (const col of pool) {
        const numeric = col.numericRatio >= 0.9;
        if (digits) {
          // Un numero: completo o el comienzo en las de numeros; como altura en las de texto.
          scan(col, n, numeric ? 1 : 2, w, parts[0]!.start, n);
        } else if (!numeric) {
          scan(col, n, w > 1 || n.length < 3 ? 2 : 3, w, parts[0]!.start, n);
        }
      }
    }
  }

  // Mejor coincidencia primero; a igualdad, la frase mas larga, la columna
  // preferida, el valor mas corto (el que menos falta completar) y el mas comun.
  // Los numeros de medidor y las placas, en orden de numero: el mas comun ahi es
  // el numero de dos medidores, que salia primero sin ser el buscado (2026-11-25).
  const counts = new Map<Column, Int32Array>();
  const countOf = (c: Candidate): number => {
    if (IDENTIFICADORES.has(c.col.name)) return 0;
    let arr = counts.get(c.col);
    if (!arr) counts.set(c.col, (arr = c.col.counts()));
    return arr[c.idx]!;
  };
  found.sort(
    (a, b) =>
      a.rank - b.rank ||
      b.words - a.words ||
      a.priority - b.priority ||
      a.col.dict[a.idx]!.length - b.col.dict[b.idx]!.length ||
      countOf(b) - countOf(a) ||
      (a.col.dict[a.idx]! < b.col.dict[b.idx]! ? -1 : 1),
  );

  // Sin repetir y sin que una sola columna ocupe toda la lista.
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  const perCol = new Map<Column, number>();
  const skipped: Candidate[] = [];
  // Una placa repite al medidor si su numero es de un solo medidor y ese medidor ya se sugiere: va si el numero es
  // de varios, o si se escribio la placa entera (con el guion, como en la etiqueta: el medidor no coincide y, sin
  // ella, no salia nada; 2026-11-19).
  const medidoresSugeridos = new Set(found.filter((c) => c.col.name === 'medidor').map((c) => c.col.dict[c.idx]!));
  const repetida = (c: Candidate): boolean => {
    if (c.col.name !== 'placa') return false;
    const numero = c.col.dict[c.idx]!.split('-')[0]!;
    return medidoresSugeridos.has(numero) && cuantasPlacas(ds, numero) <= 1;
  };
  for (const c of found) {
    if (out.length >= limit) break;
    const key = `${c.col.name}\u0000${c.idx}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (repetida(c)) continue;
    if ((perCol.get(c.col) ?? 0) >= MAX_POR_COLUMNA) {
      if (skipped.length < limit) skipped.push(c);
      continue;
    }
    perCol.set(c.col, (perCol.get(c.col) ?? 0) + 1);
    out.push(valueSuggestion(c.col, c.idx, c.from, c.typed));
  }
  for (const c of skipped) {
    if (out.length >= limit) break;
    out.push(valueSuggestion(c.col, c.idx, c.from, c.typed));
  }
  // Las de una misma columna, juntas (en el orden en que aparece cada columna): las que pasaron el tope por columna
  // iban al final y el buscador mostraba dos grupos "Medidor" con "Placa" en el medio (2026-11-25).
  const grupo = new Map<string, number>();
  for (const s of out) if (!grupo.has(s.col)) grupo.set(s.col, grupo.size);
  out.sort((a, b) => grupo.get(a.col)! - grupo.get(b.col)!);

  // "lec" -> la columna Lector, para buscar solo ahi.
  if (!last.col && !last.quoted && /^[a-z]{2,}$/i.test(last.raw)) {
    const n = fold(last.raw);
    const cols = pool.filter((c) => colKey(c.name).startsWith(n) || colKey(c.label).startsWith(n)).slice(0, 2);
    const at = out.findIndex((s) => s.kind === 'valor' && fold(s.value) !== s.typed);
    const colSug = cols.map<Suggestion>((col) => ({
      kind: 'columna', col: col.name, label: col.label, value: '', count: 0, insert: `${col.name}:`, from: last.start, typed: n,
    }));
    out.splice(at < 0 ? out.length : at, 0, ...colSug);
    out.length = Math.min(out.length, limit);
  }
  return out;
}

/** Cuantos medidores (placas) tiene cada numero, por archivo cargado. */
const placasPorNumero = new WeakMap<Dataset, Map<string, number>>();

function cuantasPlacas(ds: Dataset, numero: string): number {
  let m = placasPorNumero.get(ds);
  if (!m) {
    m = new Map();
    for (const v of ds.byName.get('placa')?.dict ?? []) {
      if (!v) continue;
      const n = v.split('-')[0]!;
      m.set(n, (m.get(n) ?? 0) + 1);
    }
    placasPorNumero.set(ds, m);
  }
  return m.get(numero) ?? 0;
}

/** Identificadores de un medidor: la sugerencia dice donde esta, para distinguir los que comparten numero. */
const IDENTIFICADORES = new Set(['medidor', 'placa', 'nro_cliente', 'cuenta']);

let dsActual: Dataset | null = null;

function valueSuggestion(col: Column, idx: number, from: number, typed: string): Suggestion {
  const value = col.dict[idx]!;
  const count = col.counts()[idx]!;
  const s: Suggestion = { kind: 'valor', col: col.name, label: col.label, value, count, insert: insertFor(col, value), from, typed };
  if (dsActual && IDENTIFICADORES.has(col.name) && count <= 6) s.detalle = dondeEsta(dsActual, col, idx, count);
  return s;
}

/** "LOBOS 9480, Espinal" o, si el valor es de varios medidores, "2 medidores: LOBOS 9480 (340) · BRAGADO 9082 (530)". */
function dondeEsta(ds: Dataset, col: Column, idx: number, count: number): string {
  const dir = ds.byName.get('direccion');
  const loc = ds.byName.get('localidad') ?? ds.byName.get('partido');
  const tipo = ds.byName.get('tipo_medidor');
  if (!dir) return '';
  const lugares: string[] = [];
  const codes = col.codes;
  for (let r = 0; r < codes.length && lugares.length < count; r++) {
    if (codes[r] !== idx) continue;
    const donde = [dir.value(r), count === 1 ? loc?.value(r) : ''].filter(Boolean).join(', ');
    lugares.push(count > 1 && tipo?.value(r) ? `${donde} (${tipo.value(r)})` : donde);
  }
  const unicos = [...new Set(lugares.filter(Boolean))];
  if (!unicos.length) return '';
  return count > 1 && col.name === 'medidor' ? `${count} medidores: ${unicos.join(' · ')}` : unicos.join(' · ');
}
