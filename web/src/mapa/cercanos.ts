import type { Meta, QuerySpec } from '@visualizador/shared/contrato';
import { pedir } from '../api/api';

/*
 * Los medidores de alrededor de un punto, del mas cercano al mas lejano, con
 * la consulta que se pase (la vista y los filtros del Mapa). Lo usan "Cerca
 * mio" (con la ubicacion del celular) y el punto pegado en el buscador. La
 * cuenta se hace aca, con los datos que ya estan en el navegador (o en la PC):
 * el punto no sale a ningun lado.
 */

/** Se busca primero a 500 m y, si hay pocos (menos de MINIMO), a 1,5 km. */
export const RADIOS = [500, 1500];
const MINIMO = 10;
/** Tope de filas por pedido (a 1,5 km en el centro de una ciudad alcanza de sobra). */
const LIMITE = 2000;

export interface Cercano {
  rowId: number;
  values: string[];
  metros: number;
}

/** Distancia en metros entre dos puntos (alcanza con la aproximacion plana a esta escala). */
export function metros(la1: number, lo1: number, la2: number, lo2: number): number {
  const k = Math.cos(((la1 + la2) / 2) * (Math.PI / 180));
  return Math.hypot(la2 - la1, (lo2 - lo1) * k) * 111_320;
}

/** "< 10 m", "120 m", "1,5 km". */
export const distancia = (m: number): string => (m < 10 ? '< 10 m' : m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);

/** Los medidores a menos de `radio` metros de (lat, lng), con la consulta `spec`. */
export async function medidoresCerca(spec: QuerySpec, meta: Meta, lat: number, lng: number, radio: number): Promise<Cercano[]> {
  const dLat = radio / 111_320;
  const dLng = radio / (111_320 * Math.cos((lat * Math.PI) / 180));
  const res = await pedir('rows', {
    ...spec,
    filters: [...(spec.filters ?? []), { col: meta.lat, kind: 'range', min: lat - dLat, max: lat + dLat }, { col: meta.lng, kind: 'range', min: lng - dLng, max: lng + dLng }],
    sort: [],
    offset: 0,
    limit: LIMITE,
  });
  const iLat = meta.columns.find((c) => c.name === meta.lat)?.index ?? -1;
  const iLng = meta.columns.find((c) => c.name === meta.lng)?.index ?? -1;
  const out: Cercano[] = [];
  res.rows.forEach((values, i) => {
    const la = Number(values[iLat]);
    const lo = Number(values[iLng]);
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return;
    const m = metros(lat, lng, la, lo);
    if (m <= radio) out.push({ rowId: res.rowIds[i]!, values, metros: m });
  });
  return out.sort((a, b) => a.metros - b.metros);
}

/** A 500 m y, si hay pocos, a 1,5 km: la lista y hasta donde se busco. */
export async function cercanosEscalonados(spec: QuerySpec, meta: Meta, lat: number, lng: number): Promise<{ lista: Cercano[]; radio: number }> {
  let lista: Cercano[] = [];
  let radio = RADIOS[0]!;
  for (radio of RADIOS) {
    lista = await medidoresCerca(spec, meta, lat, lng, radio);
    if (lista.length >= MINIMO) break;
  }
  return { lista, radio };
}
