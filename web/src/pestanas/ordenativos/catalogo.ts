import { create } from 'zustand';
import type { CodigoOrdenativo, CodigosResponse } from '@visualizador/shared/contrato';
import { pedir } from '../../api/api';

/*
 * El catalogo de codigos de ordenativos (la planilla, la minuta y los
 * criterios agregados): se pide una sola vez y lo usan la pestana
 * Ordenativos y las fichas (cada codigo con que es). Tocar un codigo en una
 * ficha lo deja elegido para la pestana Ordenativos.
 */

let catalogo: Promise<CodigosResponse> | null = null;
let porCodigo = new Map<string, CodigoOrdenativo>();

/** Cambia cuando llega el catalogo (para que los nombres de los codigos aparezcan). */
export const useCatalogo = create<{ listo: boolean }>()(() => ({ listo: false }));

/** "6" -> "06": los codigos van con dos cifras, como en la minuta. */
export const normalCodigo = (codigo: string): string => (/^\d+$/.test(codigo) ? String(Number(codigo)).padStart(2, '0') : codigo);

/** El catalogo: se pide una sola vez. */
export function cargarCodigos(): Promise<CodigosResponse> {
  catalogo ??= pedir('codigos', {})
    .then((res) => {
      porCodigo = new Map(res.codigos.map((c) => [c.codigo, c]));
      useCatalogo.setState({ listo: true });
      return res;
    })
    .catch((err: unknown) => {
      catalogo = null;
      throw err;
    });
  return catalogo;
}

/**
 * "531" -> "Visita sin dato con o sin movimiento" ('' si no esta en el catalogo o todavia no llego). Uno que ya no se usa
 * (una campaña terminada) lo dice: "Supermercado (ya no vigente)" (el usuario, 2026-10-14).
 */
export function nombreCodigo(codigo: string): string {
  const c = porCodigo.get(normalCodigo(codigo));
  if (!c) return '';
  const nombre = c.descripcion || c.titulo;
  return c.noVigente ? `${nombre || 'Sin nombre'} (ya no vigente)` : nombre;
}

/** "23 Lugar en obra · 99 Texto libre": cada codigo con que es (si el catalogo ya llego). */
export const conNombres = (codigos: string): string =>
  codigos
    .split(' · ')
    .filter(Boolean)
    .map((c) => [c, nombreCodigo(c)].filter(Boolean).join(' '))
    .join(' · ');

/** El codigo elegido desde otro lado (una ficha): la pestana Ordenativos lo abre al mostrarse. */
export const useCodigoElegido = create<{ codigo: string; abrirAlMostrar: boolean; n: number }>()(() => ({ codigo: '', abrirAlMostrar: false, n: 0 }));

export function elegirCodigo(codigo: string): void {
  useCodigoElegido.setState((s) => ({ codigo: normalCodigo(codigo), abrirAlMostrar: true, n: s.n + 1 }));
}
