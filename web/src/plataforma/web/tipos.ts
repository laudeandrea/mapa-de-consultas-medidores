import type { Dataset } from '@visualizador/shared/motor/dataset';

/*
 * Lo publicado (npm run publicar): el manifiesto dice que version hay y en
 * cuantas partes esta cada paquete (principal, analisis, gestion, ordenativos,
 * ficha-NN). Tipos solos: los usan la pagina y el motor en segundo
 * plano (que no baja nada).
 */

export interface InfoPaquete {
  partes: number;
  /** Comprimido. */
  bytes: number;
  crudo: number;
  hash: string;
  /** La version de sus partes; si no esta, la del manifiesto. Un paquete que no cambio conserva las de antes. */
  version?: string;
  /** La coleccion de sus partes: `partes` si no dice, o `gestion` (solo supervisores: firestore.rules). */
  coleccion?: string;
}

export interface Manifiesto {
  version: string;
  publicado: string;
  /** El formato de los datos (shared/src/reglas/formato.ts); sin el campo, 1. */
  formato?: number;
  paquetes: Record<string, InfoPaquete>;
  /**
   * El historial cargado desde la pagina (historial-NNN): en cuantos paquetes
   * se reparte. No lo escribe la PC: lo suma la pagina al leer el manifiesto
   * (historial-indice.ts).
   */
  historial?: number;
}

export interface Paquete {
  tablas: Map<string, Dataset>;
  extra: unknown;
}
