import { useEffect, useMemo, useReducer } from 'react';
import type { QuerySpec } from '@visualizador/shared/contrato';
import { esCancelado, pedir } from '../../api/api';
import { avisar } from '../../estado/avisos';

/*
 * Las filas de la Lista, de a paginas de 250 (como la version anterior): se
 * piden las que se van viendo al desplazarse, y una consulta nueva (otros
 * filtros, otro orden) empieza de cero y cancela lo que estaba en camino.
 */

export const PAGINA = 250;

interface Pagina {
  rows: string[][];
  ids: number[];
}

export class Filas {
  /** Cuantas filas deja la consulta (null hasta que llega la primera pagina). */
  total: number | null = null;
  private readonly paginas = new Map<number, Pagina>();
  private readonly pedidas = new Set<number>();
  private readonly control = new AbortController();

  constructor(
    readonly spec: QuerySpec,
    private readonly cambio: () => void,
  ) {}

  /** La fila `i` del resultado, si ya llego su pagina. */
  fila(i: number): { valores: string[]; id: number } | null {
    const p = this.paginas.get(Math.floor(i / PAGINA));
    const valores = p?.rows[i % PAGINA];
    return valores ? { valores, id: p!.ids[i % PAGINA] ?? -1 } : null;
  }

  /** Pide las paginas que cubren las filas de `desde` a `hasta` (sin incluir). */
  asegurar(desde: number, hasta: number): void {
    const primera = Math.floor(desde / PAGINA);
    const ultima = Math.floor(Math.max(desde, hasta - 1) / PAGINA);
    for (let p = primera; p <= ultima; p++) void this.pedirPagina(p);
  }

  private async pedirPagina(p: number): Promise<void> {
    if (this.paginas.has(p) || this.pedidas.has(p) || this.control.signal.aborted) return;
    this.pedidas.add(p);
    try {
      const res = await pedir('rows', { ...this.spec, offset: p * PAGINA, limit: PAGINA }, this.control.signal);
      if (this.control.signal.aborted) return;
      this.paginas.set(p, { rows: res.rows, ids: res.rowIds });
      this.total = res.total;
      this.cambio();
    } catch (err) {
      if (!esCancelado(err) && !this.control.signal.aborted) avisar((err as Error).message, true);
    } finally {
      this.pedidas.delete(p);
    }
  }

  cerrar(): void {
    this.control.abort();
  }
}

/** Las filas de una consulta: una nueva cada vez que cambia la consulta (y la anterior se cancela). */
export function useFilas(spec: QuerySpec): Filas {
  const [, repintar] = useReducer((n: number) => n + 1, 0);
  const clave = JSON.stringify(spec);
  // La clave es la consulta entera: con los mismos filtros y el mismo orden, las mismas filas.
  const filas = useMemo(() => new Filas(spec, repintar), [clave]);
  useEffect(() => {
    filas.asegurar(0, 1);
    return () => filas.cerrar();
  }, [filas]);
  return filas;
}
