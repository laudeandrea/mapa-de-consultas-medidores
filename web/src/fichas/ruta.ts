import type { Meta } from '@visualizador/shared/contrato';
import { pedir } from '../api/api';

/*
 * Los medidores de una ruta en el orden de lectura (la secuencia), tal como
 * los pide la ficha de la ruta. La ficha de un medidor usa la misma consulta
 * (la misma clave de react-query) para su medidor anterior y siguiente: si la
 * ruta ya se abrio, no se vuelve a pedir.
 */

/** Orden en que se listan los medidores de una ruta: el de lectura, si existe. */
const ORDEN_RUTA = ['orden', 'direccion'];

/** La consulta de react-query con los medidores de la ruta, en el orden de lectura. */
export function consultaRuta(meta: Meta, ruta: string) {
  const sort = ORDEN_RUTA.filter((n) => meta.columns.some((c) => c.name === n)).map((n) => ({ col: n, dir: 'asc' as const }));
  return {
    queryKey: ['ficha-ruta', ruta],
    queryFn: () => pedir('rows', { filters: [{ col: 'ruta', kind: 'in', values: [ruta] }], sort, offset: 0, limit: 5000 }),
  };
}

/**
 * Lo escrito en el buscador de la ruta, si pide una secuencia: "sec 7800",
 * "secuencia 7800", "s7800" o "#7800" (el usuario, 2026-11-16: las
 * solicitudes llegan por ruta y secuencia). Un numero solo ("7800") busca
 * tambien en el numero de medidor y la direccion: ver coincideSecuencia.
 */
export function secuenciaPedida(texto: string): string | null {
  const m = /^\s*(?:sec(?:uencia)?\.?|s\.?|#)\s*(\d{1,7})\s*$/i.exec(texto);
  return m ? String(Number(m[1])) : null;
}

/** La secuencia de un medidor, como numero sin ceros ni decimales de mas ("7800.0" -> "7800"); vacia si no tiene. */
export function secuenciaDe(orden: string): string {
  const t = orden.trim();
  if (!t) return '';
  const n = Number(t);
  return Number.isFinite(n) ? String(n) : t;
}

/** Un medidor de la ruta para sugerir la secuencia: su secuencia y donde esta (null si no tiene ubicacion). */
export interface PuntoDeRuta {
  placa: string;
  orden: number;
  lat: number | null;
  lng: number | null;
}

/** Lo que sugiere secuenciaSugerida: el numero y entre que secuencias queda (null en una punta de la ruta). */
export interface Sugerencia {
  secuencia: number;
  entre: [number, number] | null;
  /** Entre las dos no queda un numero libre: queda igual a la de antes (la distribuidora la renumera). */
  sinLugar: boolean;
}

/**
 * La secuencia para meter un medidor en una ruta (un cambio a mano, el
 * usuario 2026-11-16): entre los dos medidores seguidos de la ruta que menos
 * alargan el recorrido al pasar por el (los mas cercanos, del mismo lado de
 * la calle si esta: las rutas se toman por mano derecha, con los medidores a
 * la derecha). Al principio o al final de la ruta, si es mas corto. Sin el
 * medidor mismo (si ya era de la ruta) ni los que no tienen ubicacion.
 */
export function secuenciaSugerida(ruta: PuntoDeRuta[], donde: { lat: number; lng: number }, placa: string): Sugerencia | null {
  const pts = ruta
    .filter((p) => p.placa !== placa && p.lat !== null && p.lng !== null && Number.isFinite(p.orden) && p.orden > 0)
    .sort((a, b) => a.orden - b.orden);
  if (!pts.length) return null;
  const kx = 111320 * Math.cos((donde.lat * Math.PI) / 180);
  const m = (a: { lat: number | null; lng: number | null }, b: { lat: number | null; lng: number | null }): number => Math.hypot((a.lat! - b.lat!) * 110574, (a.lng! - b.lng!) * kx);
  const primero = pts[0]!;
  const ultimo = pts[pts.length - 1]!;
  let mejor: { costo: number; k: number } = { costo: m(donde, primero), k: -1 };
  const alFinal = m(ultimo, donde);
  if (alFinal < mejor.costo) mejor = { costo: alFinal, k: pts.length - 1 };
  for (let k = 0; k + 1 < pts.length; k++) {
    const costo = m(pts[k]!, donde) + m(donde, pts[k + 1]!) - m(pts[k]!, pts[k + 1]!);
    if (costo < mejor.costo) mejor = { costo, k };
  }
  if (mejor.k < 0) return { secuencia: Math.max(0, primero.orden - 1), entre: null, sinLugar: false };
  if (mejor.k === pts.length - 1) return { secuencia: ultimo.orden + 10, entre: null, sinLugar: false };
  const a = pts[mejor.k]!.orden;
  const b = pts[mejor.k + 1]!.orden;
  const medio = Math.round((a + b) / 2);
  return medio > a && medio < b ? { secuencia: medio, entre: [a, b], sinLugar: false } : { secuencia: a, entre: [a, b], sinLugar: true };
}
