import type { OrdLectura } from '@visualizador/shared/contrato';
import { taparContactos } from '@visualizador/shared/reglas/contactos';
import { diaCorto } from '@visualizador/shared/reglas/fechas';
import { preferencias } from '../mapa/preferencias';
import { proyectar, TILE, TIPOS } from '../mapa/proyeccion';
import { COLORES_MAPA, FUENTES, TEMAS } from '../tema/tokens';

/*
 * La imagen de un medidor para pasarle a un lector (el usuario, 2026-11-25:
 * "los lectores me piden datos de los medidores: los ultimos ordenativos y la
 * geo"). Un PNG con el numero, la direccion, la ruta y la secuencia, un mapa
 * con el alfiler, las coordenadas y las ultimas lecturas con ordenativos.
 * Sin quien hizo cada lectura (eso es de gestion: un lector no lo ve) y con
 * los textos de los ordenativos sin telefonos, mails ni DNI (taparContactos:
 * en la PC los textos no vienen tapados). La arman el admin y los
 * supervisores; siempre en colores claros, aunque la pagina este en oscuro.
 * Sin pie (quien la genero, de que pagina, la fecha de los datos): el usuario
 * lo saco, el lector no lo necesita.
 *
 * Se arma en dos pasos: `componer` anota lo que va (en puntos, con los textos
 * ya partidos en renglones) y calcula el alto; `armarImagenMedidor` lo pasa a un lienzo
 * del doble de pixeles (se lee bien en WhatsApp). El mapa: mosaicos de Esri
 * (los mismos del mapa; dejan dibujarse en un lienzo) del zoom 17 al doble, asi
 * los nombres de las calles se leen y entran unas cuadras alrededor; con "Sin
 * fondo" o sin conexion, sin mapa.
 */

/** Cuantas lecturas con ordenativos lleva (el usuario, 2026-11-25: las ultimas 4, como en su ejemplo). */
export const LECTURAS_EN_LA_IMAGEN = 4;

export interface DatosImagen {
  medidor: string;
  placa: string;
  /** "Los Alelies 9225" (ya en mayusculas y minusculas). */
  direccion: string;
  /** "Villa Garza, Las Garzas". */
  lugar: string;
  entreCalles: string;
  ruta: string;
  secuencia: string;
  ciclo: string;
  colorCiclo: string;
  coordenada: { lat: number; lng: number } | null;
  /** Las ultimas LECTURAS_EN_LA_IMAGEN, de la mas nueva a la mas vieja. */
  lecturas: OrdLectura[];
  /** Que decir si no tiene lecturas con ordenativos. */
  sinOrdenativos: string;
}

/** Las lecturas que van en la imagen: las ultimas, sin quien las hizo y sin contactos en los textos. */
export function lecturasParaLaImagen(lecturas: OrdLectura[]): OrdLectura[] {
  return lecturas.slice(0, LECTURAS_EN_LA_IMAGEN).map((l) => ({
    fecha: l.fecha,
    hora: l.hora,
    lector: '',
    actividad: l.actividad,
    items: l.items.map((it) => ({ ordenativo: it.ordenativo, descripcion: taparContactos(it.descripcion), detalle: taparContactos(it.detalle) })),
  }));
}

/** "Medidor_10002306-340.png". */
export const nombreDeLaImagen = (d: Pick<DatosImagen, 'medidor' | 'placa'>): string => `Medidor_${(d.placa || d.medidor).replace(/[^\w-]/g, '')}.png`;

/** El texto que acompana la imagen al compartirla: que medidor es y el link a Google Maps (se toca y abre el camino). */
export function textoParaCompartir(d: Pick<DatosImagen, 'medidor' | 'direccion' | 'lugar' | 'coordenada'>): string {
  const donde = [d.direccion, d.lugar].filter(Boolean).join(', ');
  const c = d.coordenada;
  return [`Medidor ${d.medidor}${donde ? ` · ${donde}` : ''}`, c ? `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}` : ''].filter(Boolean).join('\n');
}

/** Un pedazo de texto con su color (para partir en renglones un texto de dos colores). */
export interface Tramo {
  t: string;
  color: string;
}

/**
 * Parte tramos de texto en renglones de hasta `ancho` (medido con `medir`), por palabras; una palabra mas larga que
 * el renglon va sola en el suyo. Cada renglon: sus tramos (palabras seguidas del mismo color, juntas).
 */
export function partirEnRenglones(tramos: Tramo[], ancho: number, medir: (s: string) => number): Tramo[][] {
  const palabras = tramos.flatMap((tr) => tr.t.split(/\s+/).filter(Boolean).map((p) => ({ t: p, color: tr.color })));
  const renglones: Tramo[][] = [];
  let actual: Tramo[] = [];
  let texto = '';
  for (const p of palabras) {
    const prueba = texto ? `${texto} ${p.t}` : p.t;
    if (texto && medir(prueba) > ancho) {
      renglones.push(actual);
      actual = [];
      texto = '';
    }
    const ultimo = actual[actual.length - 1];
    if (ultimo && ultimo.color === p.color) ultimo.t += ` ${p.t}`;
    else actual.push({ t: actual.length ? ` ${p.t}` : p.t, color: p.color });
    texto = texto ? `${texto} ${p.t}` : p.t;
  }
  if (actual.length) renglones.push(actual);
  return renglones;
}

// ---- El dibujo ----

const C = TEMAS.claro;
const ANCHO = 600;
const MARGEN = 24;
const MAPA_ALTO = 270;
const ESCALA = 2;
const Z_MAPA = 17;
const letra = (tam: number, peso = 400, mono = false): string => `${peso} ${tam}px ${mono ? FUENTES.mono : FUENTES.sans}`;

type Trazo =
  | { t: 'texto'; x: number; y: number; s: string; letra: string; color: string; alinear?: CanvasTextAlign }
  | { t: 'rect'; x: number; y: number; w: number; h: number; relleno?: string; borde?: string; radio?: number }
  | { t: 'linea'; x1: number; y1: number; x2: number; y2: number; color: string }
  | { t: 'mapa'; x: number; y: number; w: number; h: number };

/** Lo que va en la imagen, en puntos, y su alto. `medir` mide un texto con una letra. */
function componer(d: DatosImagen, medir: (s: string, letra: string) => number): { trazos: Trazo[]; alto: number } {
  const tr: Trazo[] = [];
  const ancho = ANCHO - MARGEN * 2;
  let y = 0;
  /** Un texto partido en renglones; devuelve el y de abajo. */
  const parrafo = (tramos: Tramo[], x: number, w: number, l: string, interlinea: number): void => {
    for (const renglon of partirEnRenglones(tramos, w, (s) => medir(s, l))) {
      y += interlinea;
      let cx = x;
      for (const t of renglon) {
        tr.push({ t: 'texto', x: cx, y, s: t.t, letra: l, color: t.color });
        cx += medir(t.t, l);
      }
    }
  };

  // La cabeza: el numero, la direccion y la placa, en la franja celeste de la ficha.
  const cabeza: Trazo = { t: 'rect', x: 0, y: 0, w: ANCHO, h: 0, relleno: C.bg };
  tr.push(cabeza);
  y = 18;
  tr.push({ t: 'texto', x: MARGEN, y: y + 12, s: 'MEDIDOR', letra: letra(12, 600), color: C.ap });
  y += 14;
  tr.push({ t: 'texto', x: MARGEN, y: y + 30, s: d.medidor, letra: letra(30, 700, true), color: C.tx });
  y += 36;
  if (d.direccion) parrafo([{ t: d.direccion, color: C.tx }], MARGEN, ancho, letra(19, 600), 24);
  if (d.lugar) parrafo([{ t: d.lugar, color: C.tx2 }], MARGEN, ancho, letra(16), 21);
  if (d.placa && d.placa !== d.medidor) parrafo([{ t: `Placa ${d.placa}`, color: C.ap }], MARGEN, ancho, letra(14), 20);
  y += 16;
  cabeza.h = y;
  tr.push({ t: 'linea', x1: 0, y1: y, x2: ANCHO, y2: y, color: C.bd });

  // Ruta, secuencia, ciclo y entre calles, como los "Datos principales" de la ficha.
  y += 8;
  const rotulo = 120;
  const fila = (nombre: string, valor: () => void): void => {
    tr.push({ t: 'texto', x: MARGEN, y: y + 22, s: nombre, letra: letra(15), color: C.ap });
    valor();
    y += 10;
    tr.push({ t: 'linea', x1: MARGEN, y1: y, x2: ANCHO - MARGEN, y2: y, color: C.bd });
  };
  if (d.ruta) {
    fila('Ruta', () => {
      const ruta = `${d.ruta}${d.secuencia ? `  ·  Sec. ${d.secuencia}` : ''}`;
      tr.push({ t: 'texto', x: MARGEN + rotulo, y: y + 22, s: ruta, letra: letra(16, 600), color: C.tx });
      y += 22;
    });
  }
  if (d.ciclo) {
    fila('Ciclo', () => {
      const l = letra(14, 700, true);
      const w = medir(d.ciclo, l) + 30;
      tr.push({ t: 'rect', x: MARGEN + rotulo, y: y + 6, w, h: 22, relleno: '#ffffff', borde: C.bd2, radio: 3 });
      tr.push({ t: 'rect', x: MARGEN + rotulo + 7, y: y + 12, w: 10, h: 10, relleno: d.colorCiclo, radio: 2 });
      tr.push({ t: 'texto', x: MARGEN + rotulo + 22, y: y + 22, s: d.ciclo, letra: l, color: C.tx });
      y += 28;
    });
  }
  if (d.entreCalles) {
    fila('Entre calles', () => {
      const y0 = y;
      y += 1;
      parrafo([{ t: d.entreCalles, color: C.tx }], MARGEN + rotulo, ancho - rotulo, letra(16), 21);
      y = Math.max(y, y0 + 22);
    });
  }

  // El mapa y las coordenadas, listas para pegar en Google Maps.
  if (d.coordenada) {
    y += 14;
    tr.push({ t: 'mapa', x: MARGEN, y, w: ancho, h: MAPA_ALTO });
    y += MAPA_ALTO + 8;
    tr.push({ t: 'texto', x: MARGEN, y: y + 20, s: 'Coordenadas', letra: letra(15), color: C.ap });
    tr.push({ t: 'texto', x: MARGEN + rotulo, y: y + 20, s: `${d.coordenada.lat}, ${d.coordenada.lng}`, letra: letra(17, 700, true), color: C.tx });
    y += 30;
  }

  // Las ultimas lecturas con ordenativos.
  y += 14;
  tr.push({ t: 'texto', x: MARGEN, y: y + 14, s: 'ÚLTIMOS ORDENATIVOS', letra: letra(14, 700), color: C.ac });
  y += 22;
  if (!d.lecturas.length) {
    parrafo([{ t: d.sinOrdenativos, color: C.ap }], MARGEN, ancho, letra(15), 22);
  }
  for (const l of d.lecturas) {
    y += 10;
    tr.push({ t: 'linea', x1: MARGEN, y1: y, x2: ANCHO - MARGEN, y2: y, color: C.bd });
    y += 4;
    const cuando = `${diaCorto(l.fecha)} ${l.hora.slice(0, 5)}`.trim();
    const lf = letra(16, 700);
    tr.push({ t: 'texto', x: MARGEN, y: y + 20, s: cuando, letra: lf, color: C.tx });
    if (l.actividad && l.actividad.toLowerCase() !== 'lectura') {
      const la = letra(13, 600);
      const x = MARGEN + medir(cuando, lf) + 12;
      tr.push({ t: 'rect', x, y: y + 5, w: medir(l.actividad, la) + 14, h: 20, borde: C.bd2, radio: 3 });
      tr.push({ t: 'texto', x: x + 7, y: y + 20, s: l.actividad, letra: la, color: C.tx2 });
    }
    y += 26;
    for (const it of l.items) {
      const lc = letra(14, 700, true);
      const wc = Math.max(32, medir(it.ordenativo, lc) + 12);
      tr.push({ t: 'rect', x: MARGEN, y: y + 4, w: wc, h: 22, relleno: C.s3, borde: C.bd2, radio: 2 });
      tr.push({ t: 'texto', x: MARGEN + wc / 2, y: y + 20, s: it.ordenativo, letra: lc, color: C.tx, alinear: 'center' });
      const y0 = y;
      y -= 1;
      const tramos: Tramo[] = [{ t: it.descripcion, color: C.tx }];
      if (it.detalle) tramos.push({ t: `${it.descripcion ? '· ' : ''}${it.detalle}`, color: C.tx2 });
      parrafo(tramos, MARGEN + wc + 10, ancho - wc - 10, letra(15), 22);
      y = Math.max(y, y0 + 26) + 4;
    }
  }

  // Sin pie (el usuario, 2026-11-25: quien la genero y de que pagina es "informacion que no necesitan saber").
  y += 22;
  return { trazos: tr, alto: Math.ceil(y) };
}

/** Un mosaico de Esri que se puede dibujar en un lienzo (con CORS), o null si no llega. */
function mosaico(url: string): Promise<HTMLImageElement | null> {
  return new Promise((listo) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const corte = setTimeout(() => listo(null), 8000);
    img.onload = () => {
      clearTimeout(corte);
      listo(img);
    };
    img.onerror = () => {
      clearTimeout(corte);
      listo(null);
    };
    img.src = url;
  });
}

/** El mapa alrededor del punto, en pixeles del lienzo (ya con la escala), o null si no hay fondo. */
async function lienzoDelMapa(lat: number, lng: number, w: number, h: number): Promise<HTMLCanvasElement | null> {
  if (preferencias().sinFondo) return null;
  const capa = TIPOS.mapa.base;
  const z = Math.min(Z_MAPA, capa.maxZ);
  const c = proyectar(lat, lng, z);
  // `w` y `h` en puntos: cada mosaico ocupa TILE puntos (TILE * ESCALA pixeles: al doble, con las calles legibles).
  const tx0 = Math.floor((c.x - w / 2) / TILE);
  const tx1 = Math.floor((c.x + w / 2) / TILE);
  const ty0 = Math.floor((c.y - h / 2) / TILE);
  const ty1 = Math.floor((c.y + h / 2) / TILE);
  const pedidos: Promise<{ img: HTMLImageElement | null; tx: number; ty: number }>[] = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) pedidos.push(mosaico(capa.url(z, tx, ty)).then((img) => ({ img, tx, ty })));
  const mosaicos = await Promise.all(pedidos);
  if (!mosaicos.some((m) => m.img)) return null;
  const lienzo = Object.assign(document.createElement('canvas'), { width: Math.round(w * ESCALA), height: Math.round(h * ESCALA) });
  const ctx = lienzo.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#e5e3df';
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
  ctx.imageSmoothingQuality = 'high';
  for (const m of mosaicos) {
    if (!m.img) continue;
    ctx.drawImage(m.img, (m.tx * TILE - c.x + w / 2) * ESCALA, (m.ty * TILE - c.y + h / 2) * ESCALA, TILE * ESCALA, TILE * ESCALA);
  }
  return lienzo;
}

/** El alfiler rojo del mapa, con la punta en (x, y). */
function alfiler(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  const r = 12;
  const cy = y - 30;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 9, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10, 127, 176, 0.25)';
  ctx.fill();
  ctx.strokeStyle = COLORES_MAPA.acento;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(x - 4, cy + r * 1.3, x - r, cy + r * 0.6, x - r, cy);
  ctx.arc(x, cy, r, Math.PI, 0);
  ctx.bezierCurveTo(x + r, cy + r * 0.6, x + 4, cy + r * 1.3, x, y);
  ctx.closePath();
  ctx.fillStyle = COLORES_MAPA.mal;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, cy, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fill();
  ctx.restore();
}

function rectangulo(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radio: number): void {
  ctx.beginPath();
  if (radio > 0 && typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, radio);
  else ctx.rect(x, y, w, h);
}

/** La imagen del medidor, en PNG. */
export async function armarImagenMedidor(d: DatosImagen): Promise<Blob> {
  const medidas = document.createElement('canvas').getContext('2d');
  if (!medidas) throw new Error('Este navegador no puede armar imágenes.');
  const medir = (s: string, l: string): number => {
    medidas.font = l;
    return medidas.measureText(s).width;
  };
  const { trazos, alto } = componer(d, medir);
  const hueco = trazos.find((t): t is Extract<Trazo, { t: 'mapa' }> => t.t === 'mapa');
  const mapa = hueco && d.coordenada ? await lienzoDelMapa(d.coordenada.lat, d.coordenada.lng, hueco.w, hueco.h) : null;
  const lienzo = Object.assign(document.createElement('canvas'), { width: ANCHO * ESCALA, height: alto * ESCALA });
  const ctx = lienzo.getContext('2d');
  if (!ctx) throw new Error('Este navegador no puede armar imágenes.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
  ctx.scale(ESCALA, ESCALA);
  ctx.textBaseline = 'alphabetic';
  for (const t of trazos) {
    if (t.t === 'rect') {
      rectangulo(ctx, t.x, t.y, t.w, t.h, t.radio ?? 0);
      if (t.relleno) {
        ctx.fillStyle = t.relleno;
        ctx.fill();
      }
      if (t.borde) {
        ctx.strokeStyle = t.borde;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    } else if (t.t === 'linea') {
      ctx.strokeStyle = t.color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(t.x1, t.y1);
      ctx.lineTo(t.x2, t.y2);
      ctx.stroke();
    } else if (t.t === 'texto') {
      ctx.font = t.letra;
      ctx.fillStyle = t.color;
      ctx.textAlign = t.alinear ?? 'left';
      ctx.fillText(t.s, t.x, t.y);
    } else {
      ctx.save();
      rectangulo(ctx, t.x, t.y, t.w, t.h, 4);
      ctx.clip();
      if (mapa) {
        ctx.drawImage(mapa, t.x, t.y, t.w, t.h);
        // De quien es el mapa, chico en la esquina (como en el mapa chico de la ficha): Esri lo pide.
        ctx.font = letra(9.5);
        const credito = TIPOS.mapa.creditos;
        const w = ctx.measureText(credito).width + 10;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.fillRect(t.x + t.w - w, t.y + t.h - 15, w, 15);
        ctx.fillStyle = '#444444';
        ctx.textAlign = 'left';
        ctx.fillText(credito, t.x + t.w - w + 5, t.y + t.h - 4);
      } else {
        ctx.fillStyle = '#e5e3df';
        ctx.fillRect(t.x, t.y, t.w, t.h);
        ctx.font = letra(13);
        ctx.fillStyle = C.ap;
        ctx.textAlign = 'center';
        ctx.fillText('Sin el fondo del mapa', t.x + t.w / 2, t.y + t.h - 16);
      }
      ctx.restore();
      rectangulo(ctx, t.x, t.y, t.w, t.h, 4);
      ctx.strokeStyle = C.bd2;
      ctx.lineWidth = 1;
      ctx.stroke();
      alfiler(ctx, t.x + t.w / 2, t.y + t.h / 2);
    }
  }
  return new Promise((ok, mal) => lienzo.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo armar la imagen.'))), 'image/png'));
}
