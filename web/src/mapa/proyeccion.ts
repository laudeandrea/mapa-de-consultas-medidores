import type { MapResponse } from '@visualizador/shared/contrato';

/*
 * La proyeccion del mapa (Web Mercator, mosaicos de 256 px) y los fondos:
 * mosaicos de Esri, que no piden clave de acceso. Es lo unico que sale a
 * internet: solo viajan las coordenadas del mosaico, nunca datos del archivo.
 * Con "Sin fondo" no se pide nada.
 */

export type Bbox = NonNullable<MapResponse['bounds']>;
export type TipoDeMapa = 'mapa' | 'satelite';

export interface CapaDeMosaicos {
  url: (z: number, x: number, y: number) => string;
  maxZ: number;
}

export const TILE = 256;
export const MIN_Z = 3;
export const MAX_Z = 20;

const esri =
  (servicio: string) =>
  (z: number, x: number, y: number): string =>
    `https://server.arcgisonline.com/ArcGIS/rest/services/${servicio}/MapServer/tile/${z}/${y}/${x}`;

/**
 * "Mapa" usa World_Topo_Map: de cerca es el mas parecido a Google (manzanas
 * gris claro, calles blancas, parques verdes, alturas de las calles).
 * "Satelite" lleva encima calles y nombres, como el satelite de Google.
 */
export const TIPOS: Record<TipoDeMapa, { base: CapaDeMosaicos; etiquetas: CapaDeMosaicos[]; creditos: string }> = {
  mapa: {
    base: { url: esri('World_Topo_Map'), maxZ: 19 },
    etiquetas: [],
    creditos: 'Datos del mapa © Esri, HERE, Garmin, OpenStreetMap',
  },
  satelite: {
    base: { url: esri('World_Imagery'), maxZ: 19 },
    etiquetas: [
      { url: esri('Reference/World_Transportation'), maxZ: 19 },
      { url: esri('Reference/World_Boundaries_and_Places'), maxZ: 19 },
    ],
    creditos: 'Imágenes © Esri, Maxar, Earthstar Geographics',
  },
};

export const tamanoDelMundo = (z: number): number => TILE * 2 ** z;

export function proyectar(lat: number, lng: number, z: number): { x: number; y: number } {
  const s = tamanoDelMundo(z);
  const la = Math.max(-85.0511, Math.min(85.0511, lat)) * (Math.PI / 180);
  return {
    x: ((lng + 180) / 360) * s,
    y: ((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * s,
  };
}

export function desproyectar(x: number, y: number, z: number): { lat: number; lng: number } {
  const s = tamanoDelMundo(z);
  const n = Math.PI - (2 * Math.PI * y) / s;
  return { lat: (180 / Math.PI) * Math.atan(Math.sinh(n)), lng: (x / s) * 360 - 180 };
}

/** Un punto en pixeles del mundo (proyectar). */
interface Punto {
  x: number;
  y: number;
}
export interface Rectangulo {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export const rectangulo = (ps: Punto[]): Rectangulo => {
  const [xs, ys] = [ps.map((p) => p.x), ps.map((p) => p.y)];
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
};

/** El centro y la escala (pixeles por unidad del mundo a zoom 0) para que esos puntos entren con margen, sin acercarse mas que el zoom 17. */
export function encuadre(ps: Punto[], ancho: number, alto: number): { cx: number; cy: number; escala: number } {
  const { x0, y0, x1, y1 } = rectangulo(ps);
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, escala: Math.min((ancho * 0.84) / (x1 - x0), (alto * 0.84) / (y1 - y0), 2 ** 17) };
}

/**
 * El centro del rotulo (de h de alto y el ancho que pide cada una, w) de cada forma, en pixeles: adentro si entra; si no, pegado arriba, abajo o al costado,
 * sin pisar otro rotulo ni, si se puede, otra forma. null: no hay lugar. Las primeras eligen primero.
 */
export function ubicarRotulos(formas: Array<Rectangulo & { w: number }>, ancho: number, alto: number, h: number): Array<Punto | null> {
  const caja = (p: Punto, w: number): Rectangulo => ({ x0: p.x - w / 2, y0: p.y - h / 2, x1: p.x + w / 2, y1: p.y + h / 2 });
  const estaLibre = (c: Rectangulo, de: Rectangulo[]): boolean => {
    return c.x0 >= 0 && c.y0 >= 0 && c.x1 <= ancho && c.y1 <= alto && !de.some((q) => c.x0 < q.x1 && c.x1 > q.x0 && c.y0 < q.y1 && c.y1 > q.y0);
  };
  const puestos: Rectangulo[] = [];
  return formas.map((f) => {
    const { w } = f;
    const libre = (p: Punto, de: Rectangulo[]): boolean => estaLibre(caja(p, w), de);
    const [x, y] = [(f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2];
    const centro = { x, y };
    const alLado = [{ x, y: f.y0 - h / 2 }, { x, y: f.y1 + h / 2 }, { x: f.x1 + w / 2, y }, { x: f.x0 - w / 2, y }];
    if (f.x1 - f.x0 >= w && f.y1 - f.y0 >= h) alLado.unshift(centro);
    const otras = formas.filter((o) => o !== f);
    const p = alLado.find((l) => libre(l, puestos) && (l === centro || libre(l, otras))) ?? [centro, ...alLado].find((l) => libre(l, puestos)) ?? null;
    if (p) puestos.push(caja(p, w));
    return p;
  });
}

/** Metros por pixel a esa latitud y ese zoom. */
export const metrosPorPixel = (lat: number, z: number): number => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / tamanoDelMundo(z);

export function unirBbox(a: Bbox | null, b: Bbox | null): Bbox | null {
  if (!a) return b;
  if (!b) return a;
  return { minLat: Math.min(a.minLat, b.minLat), maxLat: Math.max(a.maxLat, b.maxLat), minLng: Math.min(a.minLng, b.minLng), maxLng: Math.max(a.maxLng, b.maxLng) };
}

/** `#rrggbb` a `rgba()` con transparencia; `tono` < 0 oscurece, > 0 aclara. */
export function rgba(hex: string, alfa: number, tono = 0): string {
  const ch = (i: number): number => {
    const v = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(tono < 0 ? v * (1 + tono) : v + (255 - v) * tono);
  };
  return `rgba(${ch(1)},${ch(3)},${ch(5)},${alfa})`;
}
