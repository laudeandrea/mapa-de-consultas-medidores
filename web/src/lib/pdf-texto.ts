/*
 * El texto de los PDF armados a mano (los resumenes de los informes,
 * pestanas/informes/pdf.ts, y el PDF de una tabla, exportar/pdf.ts): las dos
 * letras que trae todo lector de PDF (Helvetica y Helvetica-Bold) en WinAnsi
 * (las tildes, la enie y los signos del castellano entran; lo demas pierde la
 * tilde o pasa a "?"), sus anchos para medir y cortar con puntos suspensivos,
 * y como se escribe un texto adentro del PDF. Antes cada PDF tenia su copia (la de las tablas media la
 * negrita como la normal un 8 % mas ancha). Sin DOM: lo prueban
 * web/test/resumen.test.ts y web/test/pdf-tabla.test.ts.
 */

/** Los anchos (en milesimas del tamano) de los bytes 32 a 255 de WinAnsi: Helvetica. */
const NORMAL = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 0,
  556, 0, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0,
  0, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 0, 500, 667,
  278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 552,
  400, 584, 333, 333, 333, 556, 537, 333, 333, 333, 365, 556, 834, 834, 834, 611,
  667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
  722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
  556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500,
];
/** Lo mismo para Helvetica-Bold. */
const NEGRITA = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 0,
  556, 0, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0,
  0, 278, 278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 0, 500, 667,
  278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 552,
  400, 584, 333, 333, 333, 556, 556, 333, 333, 333, 365, 556, 834, 834, 834, 611,
  722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
  722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
  556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278,
  611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556,
];

/** Los caracteres de WinAnsi que no son los de Latin-1 (los bytes 0x80 a 0x9F). */
const ALTOS = new Map<number, number>([
  [0x20ac, 0x80], [0x201a, 0x82], [0x192, 0x83], [0x201e, 0x84], [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87], [0x2c6, 0x88],
  [0x2030, 0x89], [0x160, 0x8a], [0x2039, 0x8b], [0x152, 0x8c], [0x17d, 0x8e], [0x2018, 0x91], [0x2019, 0x92], [0x201c, 0x93],
  [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97], [0x2dc, 0x98], [0x2122, 0x99], [0x161, 0x9a], [0x203a, 0x9b],
  [0x153, 0x9c], [0x17e, 0x9e], [0x178, 0x9f],
]);

/** Un caracter en WinAnsi; si no esta, sin su tilde ("ő" -> "o") o "?". */
function byteDe(c: string): number {
  const u = c.codePointAt(0) ?? 63;
  if ((u >= 32 && u < 127) || (u >= 0xa0 && u <= 0xff)) return u;
  if (u === 9 || u === 10 || u === 13) return 32;
  const alto = ALTOS.get(u);
  if (alto) return alto;
  const base = c.normalize('NFD').replace(/[̀-ͯ]/g, '');
  const b = base.codePointAt(0) ?? 63;
  return base !== c && b >= 32 && b < 127 ? b : 63;
}

/** El texto en bytes de WinAnsi. */
export const winAnsi = (s: string): number[] => Array.from(String(s), byteDe);

/** Lo que ocupa un texto, en puntos. */
export function medir(s: string, tam: number, negrita = false): number {
  const anchos = negrita ? NEGRITA : NORMAL;
  return (winAnsi(s).reduce((t, b) => t + (anchos[b - 32] ?? 556), 0) * tam) / 1000;
}

/** El texto cortado con "…" para que entre en el ancho (entero si entra). */
export function recortar(s: string, ancho: number, tam: number, negrita = false): string {
  if (medir(s, tam, negrita) <= ancho) return s;
  const letras = Array.from(s);
  while (letras.length && medir(`${letras.join('').trimEnd()}…`, tam, negrita) > ancho) letras.pop();
  return letras.length ? `${letras.join('').trimEnd()}…` : '';
}

/** Un texto entre parentesis para el PDF, en WinAnsi (lo que no es ASCII, en octal). */
export function literal(s: string): string {
  let out = '(';
  for (const b of winAnsi(s)) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += `\\${String.fromCharCode(b)}`;
    else if (b < 32 || b > 126) out += `\\${b.toString(8).padStart(3, '0')}`;
    else out += String.fromCharCode(b);
  }
  return `${out})`;
}

/** Un texto de las propiedades del documento (Title...): UTF-16 con BOM, en hexadecimal. */
export function textoUnicode(s: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  return `<${hex}>`;
}
