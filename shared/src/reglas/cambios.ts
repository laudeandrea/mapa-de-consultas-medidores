import type { CambioRuta, CambioRutaRequest } from '../contrato/tipos.js';

/*
 * Los cambios de ruta o de secuencia hechos a mano (el usuario, 2026-11-16:
 * "cambiar rutas manualmente, o cambiar medidores y que los poligonos de los
 * mapas se actualicen en base a esos cambios... algunos medidores estan mal
 * secuenciados o seccionados en la ruta por parte de la distribuidora"). Los hace un
 * admin desde la ficha del medidor: en la PC (npm start) van a medidores.db
 * (tabla cambios_ruta); en la pagina web, a Firestore (coleccion
 * cambios_ruta), y npm run publicar los trae a la base. El rearmado del padron
 * los aplica (ganan sobre el portal y el reporte) y la forma de cada ruta se
 * rehace con ellos (server/pipeline/zonas-rutas.ts). Deshacer uno lo deja
 * guardado (deshecho), asi se sabe y llega a los dos lados.
 *
 * Aca, lo que comparten la PC, la pagina y el pipeline: como se valida un
 * cambio, la tabla y el SQL que lo aplica al padron.
 */

/** Una ruta: el numero del portal (6 cifras hoy; de 4 a 8 por las dudas). */
export const ES_RUTA = /^\d{4,8}$/;
/** La secuencia mas grande que se acepta (hay de 5 cifras). */
export const SECUENCIA_MAX = 9_999_999;
/** Largo maximo de la nota. */
export const NOTA_MAX = 300;

/** Un cambio pedido, controlado y en limpio; tira un Error con el motivo si no sirve. */
export function validarCambioRuta(req: Partial<CambioRutaRequest>): CambioRutaRequest {
  const placa = String(req.placa ?? '').trim();
  if (!placa || placa.length > 40) throw new Error('Falta la placa del medidor.');
  const deshacer = req.deshacer === true;
  const ruta = String(req.ruta ?? '').trim();
  // Para deshacer no hace falta la ruta: se vuelve a la de antes.
  if (!deshacer && !ES_RUTA.test(ruta)) throw new Error('La ruta es un número de 4 a 8 cifras.');
  const sec = req.secuencia === null || req.secuencia === undefined || String(req.secuencia).trim() === '' ? null : Number(req.secuencia);
  if (sec !== null && (!Number.isInteger(sec) || sec < 0 || sec > SECUENCIA_MAX)) throw new Error('La secuencia es un número entero (o vacía, para dejar la que tiene).');
  const nota = String(req.nota ?? '').trim().slice(0, NOTA_MAX);
  const antes = req.secuenciaAntes === null || req.secuenciaAntes === undefined || String(req.secuenciaAntes).trim() === '' ? null : Number(req.secuenciaAntes);
  return {
    placa,
    ruta,
    secuencia: sec,
    nota,
    rutaAntes: String(req.rutaAntes ?? '').trim().slice(0, 12),
    secuenciaAntes: antes !== null && Number.isFinite(antes) ? antes : null,
    deshacer,
  };
}

/** Un cambio guardado (de la base o de Firestore) con lo que falte en su lugar; null si no sirve. */
export function cambioDe(x: Partial<Record<keyof CambioRuta, unknown>>): CambioRuta | null {
  try {
    const v = validarCambioRuta({
      placa: String(x.placa ?? ''),
      ruta: String(x.ruta ?? ''),
      secuencia: x.secuencia === null || x.secuencia === undefined ? null : Number(x.secuencia),
      nota: String(x.nota ?? ''),
      rutaAntes: String(x.rutaAntes ?? ''),
      secuenciaAntes: x.secuenciaAntes === null || x.secuenciaAntes === undefined ? null : Number(x.secuenciaAntes),
    });
    return {
      placa: v.placa,
      ruta: v.ruta,
      secuencia: v.secuencia,
      nota: v.nota ?? '',
      usuario: String(x.usuario ?? ''),
      cuando: String(x.cuando ?? ''),
      rutaAntes: v.rutaAntes ?? '',
      secuenciaAntes: v.secuenciaAntes ?? null,
      deshecho: x.deshecho === true || x.deshecho === 1 || x.deshecho === '1',
    };
  } catch {
    return null;
  }
}

/** La tabla de medidores.db (nunca se borra: es lo que hizo una persona). */
export const TABLA_CAMBIOS_RUTA = `CREATE TABLE IF NOT EXISTS cambios_ruta (
  placa            TEXT PRIMARY KEY,
  ruta             TEXT NOT NULL,
  secuencia        REAL,
  nota             TEXT,
  usuario          TEXT,
  cuando           TEXT,
  ruta_antes       TEXT,
  secuencia_antes  REAL,
  deshecho         INTEGER NOT NULL DEFAULT 0
)`;

/** SQL: lo mas comun en esa columna entre los otros medidores de una ruta (sin ninguno, lo que tiene). */
const deLaRuta = (col: 'ciclo' | 'zona', ruta: string): string =>
  `COALESCE((SELECT p2.${col} FROM padron p2 WHERE p2.ruta = ${ruta} AND p2.placa <> c.placa AND p2.${col} IS NOT NULL
                      GROUP BY p2.${col} ORDER BY count(*) DESC LIMIT 1), padron.${col})`;

/**
 * Aplica al padron los cambios vigentes: la ruta y la secuencia (si se
 * cambio), y el ciclo y la zona que tiene esa ruta (lo mas comun entre sus
 * otros medidores). `cambio_a_mano` dice que se cambio, cuando y la nota (lo
 * ve npm run medidor). Los deshechos que siguen puestos vuelven a lo de antes:
 * la ruta y la secuencia guardadas, y el ciclo y la zona de esa ruta.
 */
export const APLICAR_CAMBIOS_RUTA = `
  UPDATE padron SET
    ruta = c.ruta,
    secuencia = COALESCE(c.secuencia, padron.secuencia),
    ciclo = ${deLaRuta('ciclo', 'c.ruta')},
    zona = ${deLaRuta('zona', 'c.ruta')},
    cambio_a_mano = 'Ruta ' || c.ruta || CASE WHEN c.secuencia IS NOT NULL THEN ', secuencia ' || CAST(CAST(c.secuencia AS INTEGER) AS TEXT) ELSE '' END ||
                    ' (antes ruta ' || COALESCE(c.ruta_antes, '?') || CASE WHEN c.secuencia_antes IS NOT NULL THEN ', secuencia ' || CAST(CAST(c.secuencia_antes AS INTEGER) AS TEXT) ELSE '' END ||
                    '), ' || COALESCE(substr(c.cuando, 1, 10), '') || COALESCE(' por ' || NULLIF(c.usuario, ''), '') || COALESCE(': ' || NULLIF(c.nota, ''), '')
  FROM cambios_ruta c
  WHERE c.placa = padron.placa AND c.deshecho = 0;
  UPDATE padron SET
    ruta = COALESCE(NULLIF(c.ruta_antes, ''), padron.ruta),
    secuencia = COALESCE(c.secuencia_antes, padron.secuencia),
    ciclo = ${deLaRuta('ciclo', 'c.ruta_antes')},
    zona = ${deLaRuta('zona', 'c.ruta_antes')},
    cambio_a_mano = NULL
  FROM cambios_ruta c
  WHERE c.placa = padron.placa AND c.deshecho = 1 AND padron.cambio_a_mano IS NOT NULL;`;
