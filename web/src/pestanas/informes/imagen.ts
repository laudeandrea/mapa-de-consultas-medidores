import { A4 } from './pdf';
import type { Alinear, Color, Letra, Superficie } from './pdf';

/*
 * El resumen en imagen (el usuario, 2026-11-20: "que el resumen permita
 * descargarlo en formato imagen además de en formato .pdf"), para pasarlo por
 * un grupo de WhatsApp sin abrir un PDF. Es el mismo dibujo que el PDF
 * (resumen.ts dibuja en una Superficie): Lienzo anota lo que se dibuja en cada
 * hoja (sin DOM: web/test/resumen.test.ts lo compara con el PDF) y hojaPng
 * pinta una hoja en un PNG. Una imagen por hoja: una sola, con varias hojas,
 * quedaba tan larga que WhatsApp la achicaba hasta no poder leerla.
 *
 * Las letras: Arial (la Helvetica del PDF, con los mismos anchos), o la que
 * tenga el equipo; el texto ya viene cortado y partido con esos anchos
 * (pdf.ts), y al centro o a la derecha se alinea con la letra de verdad.
 */

/** Lo que se dibujo, en puntos desde arriba a la izquierda (como en pdf.ts). */
export type Trazo =
  | { t: 'texto'; x: number; y: number; s: string; tam: number; negrita: boolean; color: Color; alinear: Alinear }
  | { t: 'rect'; x: number; y: number; w: number; h: number; relleno?: Color; borde?: Color; grosor: number }
  | { t: 'linea'; x1: number; y1: number; x2: number; y2: number; color: Color; grosor: number }
  | { t: 'jpeg'; bytes: Uint8Array; x: number; y: number; w: number; h: number };

/** Las hojas de un resumen, como las dibujaria el PDF, para pintarlas en imagenes. */
export class Lienzo implements Superficie {
  readonly ancho: number;
  readonly alto: number;
  readonly hojas: Trazo[][] = [];
  private actual = -1;

  constructor({ ancho = A4.ancho, alto = A4.alto }: { ancho?: number; alto?: number } = {}) {
    this.ancho = ancho;
    this.alto = alto;
  }

  get paginas(): number {
    return this.hojas.length;
  }

  pagina(): void {
    this.hojas.push([]);
    this.actual = this.hojas.length - 1;
  }

  irA(i: number): void {
    if (i < 0 || i >= this.hojas.length) throw new Error(`no hay hoja ${i + 1}`);
    this.actual = i;
  }

  private anotar(t: Trazo): void {
    if (this.actual < 0) this.pagina();
    this.hojas[this.actual]!.push(t);
  }

  texto(x: number, y: number, s: string, { tam = 10, negrita = false, color = '000000', alinear = 'izquierda' }: Letra & { alinear?: Alinear } = {}): void {
    if (!s) return;
    this.anotar({ t: 'texto', x, y, s, tam, negrita, color, alinear });
  }

  rect(x: number, y: number, w: number, h: number, { relleno, borde, grosor = 0.5 }: { relleno?: Color; borde?: Color; grosor?: number }): void {
    if (!relleno && !borde) return;
    this.anotar({ t: 'rect', x, y, w, h, ...(relleno ? { relleno } : {}), ...(borde ? { borde } : {}), grosor });
  }

  linea(x1: number, y1: number, x2: number, y2: number, color: Color = '000000', grosor = 0.5): void {
    this.anotar({ t: 'linea', x1, y1, x2, y2, color, grosor });
  }

  jpeg(bytes: Uint8Array, x: number, y: number, w: number, h: number): void {
    this.anotar({ t: 'jpeg', bytes, x, y, w, h });
  }
}

/** Pixeles por punto: una A4 queda de 1191 x 1684, que se lee bien en un celular. */
export const ESCALA = 2;

const LETRA = 'Arial, Helvetica, "Liberation Sans", Arimo, sans-serif';
const css = (c: Color): string => `#${c.replace('#', '')}`;

type Contexto = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Una hoja del lienzo en PNG, con el fondo blanco. */
export async function hojaPng(l: Lienzo, i: number, escala = ESCALA): Promise<Blob> {
  const hoja = l.hojas[i];
  if (!hoja) throw new Error(`no hay hoja ${i + 1}`);
  const w = Math.round(l.ancho * escala);
  const h = Math.round(l.alto * escala);
  const lienzo: OffscreenCanvas | HTMLCanvasElement =
    typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = lienzo.getContext('2d') as Contexto | null;
  if (!ctx) throw new Error('Este navegador no puede armar imágenes.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.scale(escala, escala);
  ctx.textBaseline = 'alphabetic';
  for (const t of hoja) {
    if (t.t === 'rect') {
      if (t.relleno) {
        ctx.fillStyle = css(t.relleno);
        ctx.fillRect(t.x, t.y, t.w, t.h);
      }
      if (t.borde) {
        ctx.strokeStyle = css(t.borde);
        ctx.lineWidth = t.grosor;
        ctx.strokeRect(t.x, t.y, t.w, t.h);
      }
    } else if (t.t === 'linea') {
      ctx.strokeStyle = css(t.color);
      ctx.lineWidth = t.grosor;
      ctx.beginPath();
      ctx.moveTo(t.x1, t.y1);
      ctx.lineTo(t.x2, t.y2);
      ctx.stroke();
    } else if (t.t === 'texto') {
      ctx.font = `${t.negrita ? 'bold ' : ''}${t.tam}px ${LETRA}`;
      ctx.fillStyle = css(t.color);
      ctx.textAlign = t.alinear === 'centro' ? 'center' : t.alinear === 'derecha' ? 'right' : 'left';
      ctx.fillText(t.s, t.x, t.y);
    } else {
      const foto = await createImageBitmap(new Blob([t.bytes as BlobPart], { type: 'image/jpeg' }));
      ctx.drawImage(foto, t.x, t.y, t.w, t.h);
      foto.close();
    }
  }
  if (lienzo instanceof HTMLCanvasElement)
    return new Promise((ok, mal) => lienzo.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo armar la imagen.'))), 'image/png'));
  return lienzo.convertToBlob({ type: 'image/png' });
}

/**
 * "Resumen_X.pdf" -> "Resumen_X.png"; con varias hojas, "Resumen_X_hoja1.png", "Resumen_X_hoja2.png"... Un nombre
 * que termina en "_" (para poner la fecha a mano al final) sigue terminando asi: "Resumen_X_hoja1_.png".
 */
export function nombresDeImagenes(pdf: string, hojas: number): string[] {
  const base = pdf.replace(/\.pdf$/i, '');
  if (hojas <= 1) return [`${base}.png`];
  return Array.from({ length: hojas }, (_, i) => (base.endsWith('_') ? `${base}hoja${i + 1}_.png` : `${base}_hoja${i + 1}.png`));
}
