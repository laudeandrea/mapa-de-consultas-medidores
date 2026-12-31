/*
 * Un PDF armado a mano, como los .docx (docx.ts): sin librerias, en el
 * navegador. Lo usan los resumenes de los informes (resumen.ts), el archivo
 * que se pasa al grupo de calidad (el usuario, 2026-11-10: "tiene que ser un
 * archivo ... quiza convenga que sea PDF").
 *
 * Alcanza con poco: hojas A4, texto con las dos letras que trae todo lector de
 * PDF (Helvetica y Helvetica-Bold, en WinAnsi: tildes, ñ, ¿, °, •, –),
 * rectangulos, lineas y fotos JPEG (el logo). Se mide el texto con los anchos
 * de Helvetica (los mismos que Arial, medidos con Arial en Edge) para alinear,
 * cortar con "…" y partir en renglones. Las medidas van en puntos (1/72 de
 * pulgada) desde la esquina de arriba a la izquierda, como en la pantalla; el
 * PDF cuenta desde abajo y aca se da vuelta. Las letras y sus anchos estan en
 * lib/pdf-texto.ts (los comparte con el PDF de las tablas). Sin DOM: se prueba
 * aparte (web/test/resumen.test.ts).
 */

import { literal, medir, recortar, textoUnicode } from '../../lib/pdf-texto';

export { medir, recortar, winAnsi } from '../../lib/pdf-texto';

export const TIPO_PDF = 'application/pdf';

/** A4 en puntos. */
export const A4 = { ancho: 595.28, alto: 841.89 } as const;

/** Un color como en los Word: "1F3A5F". */
export type Color = string;

export interface Letra {
  tam?: number;
  negrita?: boolean;
  color?: Color;
}

/** El texto en renglones que entren en el ancho (partiendo entre palabras; una palabra muy larga, cortada). */
export function partir(s: string, ancho: number, tam: number, negrita = false): string[] {
  const renglones: string[] = [];
  let actual = '';
  for (const palabra of String(s).split(/\s+/).filter(Boolean)) {
    const junto = actual ? `${actual} ${palabra}` : palabra;
    if (medir(junto, tam, negrita) <= ancho) actual = junto;
    else {
      if (actual) renglones.push(actual);
      actual = medir(palabra, tam, negrita) <= ancho ? palabra : recortar(palabra, ancho, tam, negrita);
    }
  }
  if (actual) renglones.push(actual);
  return renglones.length ? renglones : [''];
}

/** Un numero para el PDF: con hasta dos decimales y sin ceros de mas. */
const n = (v: number): string => String(Math.round(v * 100) / 100);

/** "1F3A5F" -> "0.122 0.227 0.373". */
function rgb(c: Color): string {
  const h = c.replace('#', '');
  return [0, 2, 4].map((i) => n(parseInt(h.slice(i, i + 2), 16) / 255)).join(' ');
}

/** Bytes a una cadena "binaria" (un caracter por byte), de a pedazos. */
function binario(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return s;
}

/** El ancho, el alto y los colores de un JPEG (de su marcador SOF); null si no es un JPEG. */
export function medidasJpeg(b: Uint8Array): { ancho: number; alto: number; componentes: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1]!;
    if (m === 0xff) {
      i++;
      continue;
    }
    const largo = (b[i + 2]! << 8) | b[i + 3]!;
    // SOF0 a SOF15, menos DHT (C4), JPG (C8) y DAC (CC).
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { alto: (b[i + 5]! << 8) | b[i + 6]!, ancho: (b[i + 7]! << 8) | b[i + 8]!, componentes: b[i + 9]! };
    }
    i += 2 + largo;
  }
  return null;
}

interface Imagen {
  bytes: Uint8Array;
  ancho: number;
  alto: number;
  componentes: number;
}

/** Como se alinea un texto respecto de su x. */
export type Alinear = 'izquierda' | 'centro' | 'derecha';

/**
 * Donde se dibuja un resumen: hojas, texto, rectangulos, lineas y el logo, en
 * puntos desde arriba a la izquierda. La cumplen el PDF (Pdf) y la imagen
 * (Lienzo, en imagen.ts): el resumen se dibuja una vez y sale igual en los dos.
 */
export interface Superficie {
  readonly ancho: number;
  readonly alto: number;
  readonly paginas: number;
  pagina(): void;
  irA(i: number): void;
  texto(x: number, y: number, s: string, letra?: Letra & { alinear?: Alinear }): void;
  rect(x: number, y: number, w: number, h: number, estilo: { relleno?: Color; borde?: Color; grosor?: number }): void;
  linea(x1: number, y1: number, x2: number, y2: number, color?: Color, grosor?: number): void;
  jpeg(bytes: Uint8Array, x: number, y: number, w: number, h: number): void;
}

/** El documento: se dibuja en la hoja actual (pagina() agrega una) y bytes() lo arma. */
export class Pdf implements Superficie {
  readonly ancho: number;
  readonly alto: number;
  private readonly hojas: string[][] = [];
  private actual = -1;
  private readonly imagenes: Imagen[] = [];
  private readonly titulo: string;
  private readonly cuando: Date;

  constructor({ titulo, ancho = A4.ancho, alto = A4.alto, cuando = new Date() }: { titulo: string; ancho?: number; alto?: number; cuando?: Date }) {
    this.titulo = titulo;
    this.ancho = ancho;
    this.alto = alto;
    this.cuando = cuando;
  }

  /** Cuantas hojas tiene. */
  get paginas(): number {
    return this.hojas.length;
  }

  /** Agrega una hoja y dibuja en ella. */
  pagina(): void {
    this.hojas.push([]);
    this.actual = this.hojas.length - 1;
  }

  /** Dibuja en una hoja ya hecha (0 es la primera): para el pie con "Página 1 de 3". */
  irA(i: number): void {
    if (i < 0 || i >= this.hojas.length) throw new Error(`no hay hoja ${i + 1}`);
    this.actual = i;
  }

  private op(s: string): void {
    if (this.actual < 0) this.pagina();
    this.hojas[this.actual]!.push(s);
  }

  /** Texto con su linea de base en y. alinear: desde x a la derecha, centrado en x o terminando en x. */
  texto(x: number, y: number, s: string, { tam = 10, negrita = false, color = '000000', alinear = 'izquierda' }: Letra & { alinear?: Alinear } = {}): void {
    if (!s) return;
    const w = medir(s, tam, negrita);
    const x0 = alinear === 'centro' ? x - w / 2 : alinear === 'derecha' ? x - w : x;
    this.op(`BT ${rgb(color)} rg /${negrita ? 'F2' : 'F1'} ${n(tam)} Tf 1 0 0 1 ${n(x0)} ${n(this.alto - y)} Tm ${literal(s)} Tj ET`);
  }

  /** Un rectangulo (x, y: la esquina de arriba a la izquierda), relleno y/o con borde. */
  rect(x: number, y: number, w: number, h: number, { relleno, borde, grosor = 0.5 }: { relleno?: Color; borde?: Color; grosor?: number }): void {
    if (!relleno && !borde) return;
    const partes = [`${n(x)} ${n(this.alto - y - h)} ${n(w)} ${n(h)} re`];
    if (relleno) partes.unshift(`${rgb(relleno)} rg`);
    if (borde) partes.unshift(`${rgb(borde)} RG ${n(grosor)} w`);
    this.op(`${partes.join(' ')} ${relleno && borde ? 'B' : relleno ? 'f' : 'S'}`);
  }

  linea(x1: number, y1: number, x2: number, y2: number, color: Color = '000000', grosor = 0.5): void {
    this.op(`${rgb(color)} RG ${n(grosor)} w ${n(x1)} ${n(this.alto - y1)} m ${n(x2)} ${n(this.alto - y2)} l S`);
  }

  /** Una foto JPEG en el rectangulo (x, y arriba a la izquierda). La misma foto se guarda una vez. */
  jpeg(bytes: Uint8Array, x: number, y: number, w: number, h: number): void {
    let i = this.imagenes.findIndex((im) => im.bytes === bytes);
    if (i < 0) {
      const m = medidasJpeg(bytes);
      if (!m) throw new Error('la imagen no es un JPEG');
      this.imagenes.push({ bytes, ...m });
      i = this.imagenes.length - 1;
    }
    this.op(`q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(this.alto - y - h)} cm /Im${i + 1} Do Q`);
  }

  /** El PDF. */
  bytes(): Uint8Array {
    if (!this.hojas.length) this.pagina();
    const objetos: string[] = [];
    const agregar = (s: string): number => objetos.push(s);
    const catalogo = agregar('');
    const raiz = agregar('');
    const f1 = agregar('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = agregar('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const imagenes = this.imagenes.map((im) => {
      const espacio = im.componentes === 1 ? '/DeviceGray' : im.componentes === 4 ? '/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]' : '/DeviceRGB';
      return agregar(`<< /Type /XObject /Subtype /Image /Width ${im.ancho} /Height ${im.alto} /ColorSpace ${espacio} /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n${binario(im.bytes)}\nendstream`);
    });
    const xobjetos = imagenes.length ? ` /XObject << ${imagenes.map((o, i) => `/Im${i + 1} ${o} 0 R`).join(' ')} >>` : '';
    const recursos = `<< /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>${xobjetos} >>`;
    const paginas = this.hojas.map((ops) => {
      const contenido = ops.join('\n');
      const c = agregar(`<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`);
      return agregar(`<< /Type /Page /Parent ${raiz} 0 R /MediaBox [0 0 ${n(this.ancho)} ${n(this.alto)}] /Resources ${recursos} /Contents ${c} 0 R >>`);
    });
    objetos[catalogo - 1] = `<< /Type /Catalog /Pages ${raiz} 0 R >>`;
    objetos[raiz - 1] = `<< /Type /Pages /Kids [${paginas.map((p) => `${p} 0 R`).join(' ')}] /Count ${paginas.length} >>`;
    const d = this.cuando;
    const dos = (v: number): string => String(v).padStart(2, '0');
    const huso = -d.getTimezoneOffset();
    const fecha = `D:${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}${huso >= 0 ? '+' : '-'}${dos(Math.floor(Math.abs(huso) / 60))}'${dos(Math.abs(huso) % 60)}'`;
    const info = agregar(`<< /Title ${textoUnicode(this.titulo)} /Author ${textoUnicode('Empresa contratista')} /Creator (Visualizador) /CreationDate (${fecha}) >>`);

    // El archivo: encabezado (con bytes altos, para que se lo trate como binario), objetos, la tabla xref y el final.
    let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
    const lugares: number[] = [];
    objetos.forEach((o, i) => {
      lugares.push(pdf.length);
      pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    });
    const xref = pdf.length;
    pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${lugares.map((l) => `${String(l).padStart(10, '0')} 00000 n \n`).join('')}`;
    pdf += `trailer\n<< /Size ${objetos.length + 1} /Root ${catalogo} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const out = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i++) out[i] = pdf.charCodeAt(i);
    return out;
  }
}
