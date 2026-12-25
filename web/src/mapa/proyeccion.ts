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
