/*
 * Formato de numeros y textos, igual que en la version anterior (src/client/dom.ts):
 * miles con punto y la busqueda sin tildes ni mayusculas.
 */

const NUM = new Intl.NumberFormat('es-AR');

/** 1679 -> "1.679". */
export const fmt = (n: number): string => NUM.format(n);

/**
 * Minusculas y sin acentos, con el mismo largo que el original. Es la misma
 * regla que usa el motor para buscar, asi el resaltado coincide.
 */
export function fold(valor: string): string {
  // De a una letra con acento (las de U+00C0 a U+024F), no armando el texto letra por letra: en el celular, buscar en
  // los textos largos de la minuta en cada tecla trababa (2026-11-04).
  return valor.toLowerCase().replace(CON_ACENTO, sinAcento);
}
const CON_ACENTO = /[À-ɏ]/g;
const sinAcento = (letra: string): string => letra.normalize('NFD').charAt(0);

/**
 * Dos nombres del mismo lugar, sin mirar mayusculas, acentos ni espacios de mas ("OMBU" y "Ombú"): la zona de
 * la distribuidora que se llama como el partido no se repite en las fichas (el usuario, 2026-10-07: sin datos repetidos).
 */
export function mismoLugar(a: string, b: string): boolean {
  const x = fold(a).replace(/\s+/g, ' ').trim();
  return x !== '' && x === fold(b).replace(/\s+/g, ' ').trim();
}

/** "Villa Garza, Las Garzas"; el partido no se repite si se llama como la localidad ("Ombú", no "Ombú, Ombú"). */
export function lugarDe(localidad: string, partido: string): string {
  return [localidad, mismoLugar(localidad, partido) ? '' : partido].filter(Boolean).join(', ');
}

/** Tramos de `texto` resaltados (los que coinciden con alguno de los terminos buscados). */
export function tramosResaltados(texto: string, terminos: string[]): Array<{ t: string; marca: boolean }> {
  const ts = terminos.map(fold).filter((t) => t !== '');
  const heno = fold(texto);
  // Si al pasar a minusculas cambio el largo, las posiciones ya no coinciden.
  if (ts.length === 0 || heno.length !== texto.length) return [{ t: texto, marca: false }];
  const marcado = new Uint8Array(texto.length);
  let alguno = false;
  for (const t of ts) {
    for (let desde = heno.indexOf(t); desde >= 0; desde = heno.indexOf(t, desde + t.length)) {
      marcado.fill(1, desde, desde + t.length);
      alguno = true;
    }
  }
  if (!alguno) return [{ t: texto, marca: false }];
  const out: Array<{ t: string; marca: boolean }> = [];
  let inicio = 0;
  for (let i = 1; i <= texto.length; i++) {
    if (i < texto.length && marcado[i] === marcado[inicio]) continue;
    out.push({ t: texto.slice(inicio, i), marca: marcado[inicio] === 1 });
    inicio = i;
  }
  return out;
}

/** Espera `ms` desde el ultimo llamado antes de hacer `fn`. */
export function conPausa<A extends unknown[]>(fn: (...args: A) => void, ms: number): (...args: A) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (...args: A) => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

/** "2026-09-23" -> "martes 23/09". */
export function diaSemana(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return d;
  const dia = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return `${dia.toLocaleDateString('es-AR', { weekday: 'long' })} ${m[3]}/${m[2]}`;
}

/** Palabras que van en minuscula dentro de un nombre ("11 de Setiembre"); la "y", solo entre dos nombres (si no, es una inicial). */
const CONECTORES = new Set(['de', 'del', 'y', 'al', 'en']);
/** Articulos: en minuscula solo despues de "de" o "del" ("Paso de los Andes", pero "Gral. Las Heras"). */
const ARTICULOS = new Set(['la', 'las', 'los', 'el', 'lo']);
/** Titulos abreviados sin vocales que si van como palabra ("Dr", "Gdor"); las otras siglas sin vocales ("PB", "MZ") quedan. */
const ABREVIATURAS = new Set(['dr', 'gdor', 'sgto', 'sr', 'dn', 'pbro', 'bv', 'bvd', 'cnl', 'crl', 'cdte', 'cmte', 'tnte', 'mtro', 'gob', 'sgt']);
const ROMANO = /^(?=[IVX])X{0,3}(IX|IV|V?I{0,3})$/;

/**
 * Una direccion o un nombre de calle que viene en mayusculas, para leer (el
 * usuario, 2026-10-15): "SAN MARTIN 102" -> "San Martin 102", "11 DE
 * SETIEMBRE" -> "11 de Setiembre", "GRAL. LAS HERAS" -> "Gral. Las Heras",
 * "GENOVA y VERDI J" -> "Genova y Verdi J". Solo cambia las palabras en
 * mayusculas: lo que ya tiene minusculas ("Ombú"), los numeros, los romanos
 * ("PIO XII"), las iniciales, las siglas sin vocales ("PB", "MZ"), lo que
 * lleva "/" ("S/N") y los codigos entre parentesis ("(LAF)") quedan como
 * vienen. Es solo para mostrar: la busqueda, los filtros y las descargas usan
 * el texto original. Se probo con una muestra de direcciones reales.
 */
export function nombrePropio(texto: string): string {
  if (!texto || !/\p{Lu}{2}/u.test(texto)) return texto;
  // Las palabras quedan en las posiciones pares (en las impares, los espacios).
  const partes = texto.split(/(\s+)/);
  let anterior = '';
  for (let i = 0; i < partes.length; i += 2) {
    const palabra = partes[i]!;
    const limpia = palabra.replace(/^[("'«]+|[)"'».,;:*]+$/g, '');
    const minus = limpia.toLowerCase();
    const previa = anterior;
    anterior = minus;
    if (!palabra || /\p{Ll}/u.test(palabra) || !/\p{Lu}/u.test(limpia)) continue;
    if (/[0-9/]/.test(limpia) || ROMANO.test(limpia)) continue;
    if (limpia.length >= 2 && !/[AEIOUÁÉÍÓÚÜ]/.test(limpia) && !ABREVIATURAS.has(minus) && !palabra.endsWith('.')) continue;
    const nombreDespues = /\p{L}{2}/u.test(partes[i + 2] ?? '');
    if (i > 0 && ((CONECTORES.has(minus) && (minus !== 'y' || nombreDespues)) || (ARTICULOS.has(minus) && (previa === 'de' || previa === 'del')))) {
      partes[i] = palabra.toLowerCase();
      continue;
    }
    // Cada parte de "PERON-ALVEAR" u "O'HIGGINS" con su mayuscula.
    partes[i] = palabra.toLowerCase().replace(/(^|[-'(«"])(\p{L})/gu, (_m, sep: string, letra: string) => sep + letra.toUpperCase());
  }
  // Los codigos de localidad entre parentesis, en mayusculas: "Las Flores(LAF)".
  return partes.join('').replace(/\((\p{L}{2,4})\)/gu, (_m, c: string) => `(${c.toUpperCase()})`);
}
