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
  rutas: { ruta: number; ciclo: string; tipo: 'lectura' | 'recupero'; zona: string; t1: number; t2: number; marca: string; lat: number; lng: number; contorno?: string; desde?: string }[];
}

export type RutaAsignada = Asignacion['rutas'][number];

export interface MisRutas {
  mail: string;
  /** El de su entrada en permitidos; vacio: todavia no se lo cargaron. */
  legajo: string;
  /** Del dia mas viejo al mas nuevo. */
  dias: Asignacion[];
}

/** Cuantos dias planificados antes de hoy se ven. */
const DIAS_ATRAS = 3;

/**
 * Los dias que ve un lector (el usuario, 2026-12-25: "maximo de 2-3 dias anteriores, y el mismo dia o dia siguiente
 * como maximo"): los 3 planificados antes de hoy (un domingo o un feriado no tienen plan y no cuentan), hoy y el que sigue.
 */
export const diasALaVista = (dias: Asignacion[], hoy: string): Asignacion[] => [
  ...dias.filter((d) => d.dia < hoy).slice(-DIAS_ATRAS),
  ...dias.filter((d) => d.dia === hoy),
  ...dias.filter((d) => d.dia > hoy).slice(0, 1),
];

/** Los contornos [lat, lng, ...] de una ruta (van en JSON: Firestore no guarda listas de listas); vacio: no tiene o no se entiende. */
export function contornosDe(r: RutaAsignada): number[][] {
  try {
    const anillos: unknown = JSON.parse(r.contorno ?? '[]');
    return Array.isArray(anillos) ? anillos.filter((a): a is number[] => Array.isArray(a) && a.length >= 6 && a.length % 2 === 0 && a.every(Number.isFinite)) : [];
  } catch {
    return [];
  }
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
