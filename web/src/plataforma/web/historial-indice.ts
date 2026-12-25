import { CARGAS_HISTORIAL, cargasDe, esHistorial, juntarCargas } from '@visualizador/shared/motor/historial';
import type { CargaHistorial } from '@visualizador/shared/motor/historial';
import { leer, leerConHora } from './firestore';
import type { InfoPaquete, Manifiesto } from './tipos';

/*
 * El indice del historial cargado desde la pagina (datos/historial en
 * Firestore; lo escriben Cargar reportes y npm run publicar): que paquetes
 * historial-NNN hay y en cuantos fragmentos se repartieron. Lo leen todos los
 * permitidos. Los reportes cargados (que archivo y quien) van aparte, en
 * CARGAS_HISTORIAL, que lee solo el admin (el usuario, 2026-12-17: antes iban
 * aca y los veian tambien los lectores). Aparte de historial.ts para que
 * datos.ts lo lea sin importar la subida.
 */

export type { CargaHistorial };

export const INDICE_HISTORIAL = 'datos/historial';

export interface IndiceHistorial {
  /** En cuantos paquetes se reparte (como las fichas: paqueteFicha). */
  fragmentos: number;
  paquetes: Record<string, InfoPaquete>;
  /** Las cargas que quedaron en el indice de antes del 2026-12-17 (se pasan a CARGAS_HISTORIAL al escribirlo). */
  cargasViejas: CargaHistorial[];
  /** Cuando se escribio por ultima vez (Firestore): la subida lo reescribe solo si nadie lo cambio desde entonces. */
  hora: string;
}

/** El indice, o null si nunca se cargo nada. */
export async function leerIndiceHistorial(): Promise<IndiceHistorial | null> {
  const leido = await leerConHora(INDICE_HISTORIAL);
  if (!leido) return null;
  const d = leido.datos;
  return {
    fragmentos: Number(d['fragmentos']) || 0,
    paquetes: (d['paquetes'] as Record<string, InfoPaquete> | null) ?? {},
    cargasViejas: cargasDe(d['cargas']),
    hora: leido.hora,
  };
}

/** Los reportes anotados en CARGAS_HISTORIAL (solo el admin puede leerlo). */
export async function cargasAnotadas(): Promise<CargaHistorial[]> {
  return cargasDe((await leer(CARGAS_HISTORIAL))?.['cargas']);
}

/** Los reportes cargados desde la pagina, el mas nuevo primero: los anotados y los que quedaron en el indice de antes. */
export async function leerCargas(): Promise<CargaHistorial[]> {
  const [anotadas, idx] = await Promise.all([cargasAnotadas(), leerIndiceHistorial()]);
  return juntarCargas(anotadas, idx?.cargasViejas ?? []);
}

/** El manifiesto con los paquetes del historial cargado desde la pagina (se bajan y se guardan como los demas). */
export function conHistorial(man: Manifiesto, idx: IndiceHistorial | null): Manifiesto {
  if (!idx || !idx.fragmentos) return man;
  const paquetes = { ...man.paquetes };
  for (const [n, p] of Object.entries(idx.paquetes)) if (esHistorial(n)) paquetes[n] = p;
  return { ...man, paquetes, historial: idx.fragmentos };
}
