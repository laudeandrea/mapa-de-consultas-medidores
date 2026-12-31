/*
 * El formato de lo publicado (2026-11-21, el consejo de revision): un numero
 * que sube cada vez que `npm run publicar` empieza a escribir algo que una
 * pagina mas vieja no sabe leer (un formato de paquete nuevo, otro reparto de
 * las fichas, otra division de los paquetes de gestion...).
 *
 *   - `publicar` lo escribe en `datos/manifiesto` (`formato`) y antes de subir
 *     lee el de la pagina publicada (config-web.json, lo escribe el armado de
 *     la pagina): si la pagina es mas vieja, no sube nada y pide
 *     `npm run web:desplegar` primero.
 *   - La pagina compara el del manifiesto con el suyo: si los datos son de un
 *     formato mas nuevo, pide recargar (en vez de romperse con un error raro).
 *
 * 1 = todo lo de hasta hoy: paquetes VMP1-VMP4, fichas de 32 o 128, los
 * paquetes de gestion en su coleccion, gestion-a-pedido y el historial cargado
 * desde la pagina. Una pagina o un manifiesto sin el campo es del formato 1.
 *
 * Al subirlo: desplegar la pagina, despues publicar (publicar lo controla).
 */
export const FORMATO_DATOS = 1;

/**
 * Cuantos meses de historia van a la pagina web (el usuario, 2026-11-21: "con
 * los ultimos 6 meses estamos bien... para no cargar tanto la pagina", y en la
 * PC todo desde el inicio): el historial de cada medidor (las fichas), sus
 * ordenativos, la cuenta de ordenativos por dia y las tablas de gestion que
 * son por dia. Contados desde la lectura mas nueva, asi corren solos mes a
 * mes con cada publicacion. medidores.db no se toca.
 */
export const MESES_EN_LA_PAGINA = 6;

/**
 * Los reincidentes que ve un lector: los de los ultimos 4 meses, contados
 * desde hoy (el usuario, 2026-12-28). El admin y los supervisores, los de 6
 * (MESES_REINCIDENCIA en server/pipeline/analisis.ts).
 */
export const MESES_REINCIDENTES_LECTOR = 4;

/** El formato de un manifiesto o de una pagina (sin el campo: 1, el de antes de que existiera). */
export function formatoDe(x: { formato?: unknown } | null | undefined): number {
  const f = x?.formato;
  return typeof f === 'number' && Number.isInteger(f) && f > 0 ? f : 1;
}

/** Si una pagina del formato `pagina` puede leer datos del formato `datos`. */
export function paginaLee(pagina: number, datos: number): boolean {
  return pagina >= datos;
}
