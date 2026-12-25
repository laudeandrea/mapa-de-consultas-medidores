/*
 * Las rutas de un lector (pestana Mis rutas) tal como se leyeron la ultima
 * vez, para verlas sin senal. Solo en este navegador; se borran con los datos
 * bajados (borrarCache, plataforma/web/datos.ts).
 */

/** Lo de un lector un dia (asignaciones/{legajo}/dias/{dia}): lo escribe la pagina de gestion, otro proyecto. */
export interface Asignacion {
  dia: string;
  sale: boolean;
  /** Quien la confirmo y cuando; null: todavia es probable. */
  confirmada: { por: string; cuando: string } | null;
  actualizado: string;
  rutas: { ruta: number; ciclo: string; tipo: 'lectura' | 'recupero'; zona: string; t1: number; t2: number; marca: string; lat: number; lng: number }[];
}

export interface MisRutas {
  mail: string;
  /** El de su entrada en permitidos; vacio: todavia no se lo cargaron. */
  legajo: string;
  /** Del dia mas viejo al mas nuevo. */
  dias: Asignacion[];
}

const CLAVE = 'visualizador.mis-rutas';

/** Las de la ultima vez, si son de esta cuenta. */
export function rutasGuardadas(mail: string): MisRutas | undefined {
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as MisRutas | null;
    return g?.mail === mail && Array.isArray(g.dias) ? g : undefined;
  } catch {
    return undefined;
  }
}

export function guardarRutas(r: MisRutas): void {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(r));
  } catch {
    /* sin almacenamiento: sin senal no se van a ver */
  }
}

export function borrarRutas(): void {
  try {
    localStorage.removeItem(CLAVE);
  } catch {
    /* nada que borrar */
  }
}
