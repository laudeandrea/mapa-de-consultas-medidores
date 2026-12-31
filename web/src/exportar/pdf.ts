import { literal, medir, recortar, textoUnicode } from '../lib/pdf-texto';

/*
 * PDF de una tabla, armado a mano (sin dependencias): A4 apaisada, con
 * titulo, una linea de detalle (filtros, fecha), el encabezado repetido en
 * cada pagina y "Pagina N de M" al pie. Usa las fuentes que trae cualquier
 * lector de PDF (Helvetica y Helvetica-Bold, con la codificacion WinAnsi: los
 * acentos, la ene y los signos del castellano entran; lib/pdf-texto.ts, el
 * mismo de los resumenes de los informes). El texto largo de una celda se
 * parte en renglones; lo que no entra en 6 renglones termina en "…".
 * Lo prueba web/test/pdf-tabla.test.ts.
 */

export interface ColumnaPdf {
  titulo: string;
  /** Ancho relativo (los px de la pantalla): se reparte el ancho de la pagina en proporcion. */
  ancho: number;
  /** A la derecha (numeros). */
  num?: boolean;
}

export interface TablaPdf {
  titulo: string;
  /** Una o mas lineas bajo el titulo (filtros, totales, fecha). */
  detalle: string[];
  columnas: ColumnaPdf[];
  filas: string[][];
  /** La ultima fila es el total: va en negrita, con fondo. */
  conTotal?: boolean;
  /** Quien lo bajo y cuando: va al pie de cada pagina. */
  marca?: string;
}

const ANCHO = 842;
const ALTO = 595;
const MARGEN = 28;
const LETRA = 7.5;
const RENGLON = 9.5;
const PAD_X = 3;
const PAD_Y = 3;
const MAX_RENGLONES = 6;

/** Parte un texto en renglones de hasta `ancho` puntos (por palabras; una palabra muy larga, por letras). */
function partir(texto: string, ancho: number, tam: number, max: number, negrita = false): string[] {
  const renglones: string[] = [];
  for (const parrafo of texto.replace(/\r/g, '').split('\n')) {
    let actual = '';
    for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
      const prueba = actual ? `${actual} ${palabra}` : palabra;
      if (medir(prueba, tam, negrita) <= ancho) {
        actual = prueba;
        continue;
      }
      if (actual) renglones.push(actual);
      actual = palabra;
      // Una palabra que sola no entra se corta por letras.
      while (medir(actual, tam, negrita) > ancho) {
        const chars = [...actual];
        let n = chars.length;
        while (n > 1 && medir(chars.slice(0, n).join(''), tam, negrita) > ancho) n--;
        renglones.push(chars.slice(0, n).join(''));
        actual = chars.slice(n).join('');
      }
    }
    if (actual || !renglones.length) renglones.push(actual);
  }
  if (renglones.length > max) {
    const cortados = renglones.slice(0, max);
    cortados[max - 1] = recortar(`${cortados[max - 1]} ${renglones[max]}`, ancho, tam, negrita);
    return cortados;
  }
  return renglones;
}

const n2 = (x: number): string => (Math.round(x * 100) / 100).toString();

/** Arma el PDF y lo devuelve como bytes. */
export function armarPdf(t: TablaPdf): Uint8Array {
  const util = ANCHO - 2 * MARGEN;
  const suma = t.columnas.reduce((s, c) => s + Math.max(20, c.ancho), 0) || 1;
  const anchos = t.columnas.map((c) => (Math.max(20, c.ancho) / suma) * util);
  // Cada columna al menos tan ancha como la palabra mas larga de su titulo (en
  // letra chica): lo que falta se saca de las anchas, en proporcion.
  const minimos = t.columnas.map((c) => Math.max(...c.titulo.toUpperCase().split(/\s+/).map((p) => medir(p, 6, true))) + 2 * PAD_X + 1);
  const falta = anchos.reduce((s, w, i) => s + Math.max(0, minimos[i]! - w), 0);
  if (falta > 0) {
    const sobra = anchos.reduce((s, w, i) => s + Math.max(0, w - minimos[i]!), 0);
    anchos.forEach((w, i) => {
      anchos[i] = w < minimos[i]! ? minimos[i]! : w - ((w - minimos[i]!) / (sobra || 1)) * falta;
    });
  }
  const xs: number[] = [];
  anchos.reduce((x, w, i) => ((xs[i] = x), x + w), MARGEN);

  const paginas: string[] = [];
  let ops: string[] = [];
  let y = 0;

  const rect = (x: number, yy: number, w: number, h: number, gris: number): void => {
    ops.push(`${n2(gris)} g ${n2(x)} ${n2(yy)} ${n2(w)} ${n2(h)} re f`);
  };
  const linea = (x1: number, y1: number, x2: number, y2: number, gris: number, grosor = 0.4): void => {
    ops.push(`${n2(gris)} G ${n2(grosor)} w ${n2(x1)} ${n2(y1)} m ${n2(x2)} ${n2(y2)} l S`);
  };
  const texto = (s: string, x: number, yy: number, tam: number, negrita = false, gris = 0): void => {
    if (!s) return;
    ops.push(`BT /${negrita ? 'F2' : 'F1'} ${n2(tam)} Tf ${n2(gris)} g ${n2(x)} ${n2(yy)} Td ${literal(s)} Tj ET`);
  };

  // El encabezado de la tabla: se parte por palabras (hasta 3 renglones) y, si
  // una palabra no entra en la columna, se achica la letra en vez de cortarla.
  const cabecera = t.columnas.map((c, i) => {
    const titulo = c.titulo.toUpperCase();
    const util = anchos[i]! - 2 * PAD_X;
    const larga = Math.max(...titulo.split(/\s+/).map((p) => medir(p, 1, true)));
    const tam = Math.max(5, Math.min(LETRA - 0.5, larga > 0 ? (util / larga) * 0.97 : LETRA));
    return { tam, renglones: partir(titulo, util, tam, 3, true) };
  });
  const altoCabecera = Math.max(1, ...cabecera.map((c) => c.renglones.length)) * RENGLON + 2 * PAD_Y;

  const empezarPagina = (primera: boolean): void => {
    ops = [];
    y = ALTO - MARGEN;
    if (primera) {
      texto(recortar(t.titulo, util, 13, true), MARGEN, y - 13, 13, true);
      y -= 20;
      for (const d of t.detalle) {
        for (const r of partir(d, util, 8, 3)) {
          texto(r, MARGEN, y - 8, 8, false, 0.35);
          y -= 10.5;
        }
      }
      y -= 6;
    }
    rect(MARGEN, y - altoCabecera, util, altoCabecera, 0.9);
    cabecera.forEach(({ tam, renglones }, i) => {
      renglones.forEach((r, k) => {
        const w = medir(r, tam, true);
        const x = t.columnas[i]!.num ? xs[i]! + anchos[i]! - PAD_X - w : xs[i]! + PAD_X;
        texto(r, x, y - PAD_Y - (k + 1) * RENGLON + 2.2, tam, true, 0.15);
      });
    });
    y -= altoCabecera;
    linea(MARGEN, y, MARGEN + util, y, 0.55, 0.6);
  };
  const cerrarPagina = (): void => {
    paginas.push(ops.join('\n'));
  };

  empezarPagina(true);
  t.filas.forEach((fila, n) => {
    const celdas = t.columnas.map((_, i) => partir(fila[i] ?? '', anchos[i]! - 2 * PAD_X, LETRA, MAX_RENGLONES));
    const alto = Math.max(1, ...celdas.map((r) => r.length)) * RENGLON + 2 * PAD_Y;
    if (y - alto < MARGEN + 16) {
      cerrarPagina();
      empezarPagina(false);
    }
    const total = !!t.conTotal && n === t.filas.length - 1;
    if (total) {
      rect(MARGEN, y - alto, util, alto, 0.9);
      linea(MARGEN, y, MARGEN + util, y, 0.55, 0.6);
    } else if (n % 2) rect(MARGEN, y - alto, util, alto, 0.965);
    celdas.forEach((renglones, i) => {
      renglones.forEach((r, k) => {
        const w = medir(r, LETRA, total);
        const x = t.columnas[i]!.num ? xs[i]! + anchos[i]! - PAD_X - w : xs[i]! + PAD_X;
        texto(r, x, y - PAD_Y - (k + 1) * RENGLON + 2.2, LETRA, total);
      });
    });
    y -= alto;
    linea(MARGEN, y, MARGEN + util, y, 0.85);
  });
  if (!t.filas.length) texto('No hay filas con estos filtros.', MARGEN + PAD_X, y - 14, 8, false, 0.35);
  cerrarPagina();

  // Pie de cada pagina: el titulo y "Pagina N de M".
  const total = paginas.length;
  const contenidos = paginas.map((p, i) => {
    const pie = `Página ${i + 1} de ${total}`;
    const extra: string[] = [];
    ops = extra;
    texto(recortar(t.titulo, util / 2, 7), MARGEN, MARGEN - 12, 7, false, 0.45);
    texto(pie, ANCHO - MARGEN - medir(pie, 7), MARGEN - 12, 7, false, 0.45);
    if (t.marca) texto(recortar(t.marca, util, 6.5), MARGEN, MARGEN - 21, 6.5, false, 0.45);
    return `${p}\n${extra.join('\n')}`;
  });

  // Los objetos del archivo: 1 catalogo, 2 paginas, 3 y 4 fuentes, 5 datos; despues cada pagina y su contenido.
  const objetos: string[] = [];
  const kids = contenidos.map((_, i) => `${6 + i * 2} 0 R`).join(' ');
  objetos.push('<< /Type /Catalog /Pages 2 0 R >>');
  objetos.push(`<< /Type /Pages /Kids [${kids}] /Count ${total} >>`);
  objetos.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objetos.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  // El titulo en UTF-16: las propiedades del documento no van en WinAnsi.
  objetos.push(`<< /Title ${textoUnicode(t.titulo)} /Producer (Mapa de consultas) >>`);
  for (let i = 0; i < total; i++) {
    objetos.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ANCHO} ${ALTO}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`,
    );
    const c = contenidos[i]!;
    objetos.push(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
  }

  // Todo lo escrito es ASCII (los textos van con lo demas en octal: literal): cada caracter es un byte.
  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets: number[] = [];
  objetos.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) pdf += `${String(o).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}
