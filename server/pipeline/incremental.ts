// incremental.ts
//
// Rearmar solo lo de los dias nuevos (el usuario, 2026-12-01: "no seria mas
// facil que arme solo lo nuevo? Si lo anterior no cambia"). Al importar un
// reporte diario, el rearmado entero tardaba hora y media con un año de
// reportes: recorria las seis millones de visitas para agregar las de un dia.
//
// Lo de un dia no cambia con los dias siguientes: sus visitas, sus
// ordenativos y sus rutas del dia. Lo de cada medidor (su ubicacion, si quedo
// sin lectura en mas de una visita) solo cambia para los medidores visitados
// esos dias; la ubicacion de un medidor debil sale de sus vecinos de ruta, asi
// que se vuelven a ubicar las rutas enteras de esos medidores.
//
// Da lo mismo que el rearmado entero si nada mas cambio desde el ultimo
// rearmado (la huella, huella.ts); si cambio, o falta alguna tabla, o el
// importador tuvo que corregir filas viejas, se rearma entero. Para forzarlo:
// npm run actualizar -- <archivo> --rearmar-todo (o npm run extraer -- --vistas).

import type { DatabaseSync } from 'node:sqlite';
import { armarAnalisis } from './analisis.ts';
import { huellaGuardada } from './huella.ts';
import { armarOrdenativos } from './ordenativos.ts';
import { actualizarPadron } from './padron.ts';
import { rearmadoCortado } from './rearmado.ts';

const existe = (db: DatabaseSync, nombre: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nombre);
const columnas = (db: DatabaseSync, tabla: string) => (db.prepare(`PRAGMA table_info(${tabla})`).all() as { name: string }[]).map((c) => c.name);

/** Las tablas que se rearman en parte (con las columnas que se les agregan despues de crearlas). */
const ARMADAS: Record<string, string[]> = {
  ordenativos: ['fecha_lectura'],
  padron: ['ubicacion_como'],
  lecturas_todas: ['dia'],
  dia_rutas: ['dia'],
  medidores_problema: ['placa'],
};

/**
 * Por que no se puede rearmar solo lo nuevo (null: se puede). `huellaAntes`:
 * la huella de antes de importar (huellaEntradas, huella.ts), que tiene que
 * ser la del ultimo rearmado.
 */
export function porQueRearmarTodo(db: DatabaseSync, huellaAntes: string, dias: Set<string>): string | null {
  if (!dias.size) return 'los reportes no traen fechas de lectura';
  if (rearmadoCortado(db)) return 'el rearmado anterior quedo cortado';
  for (const [t, cols] of Object.entries(ARMADAS)) {
    if (!existe(db, t)) return `falta la tabla ${t}`;
    const hay = columnas(db, t);
    if (cols.some((c) => !hay.includes(c))) return `la tabla ${t} es de una version anterior`;
  }
  const guardada = huellaGuardada(db);
  if (!guardada) return 'es la primera vez (el rearmado entero deja anotado lo que uso)';
  if (guardada !== huellaAntes) return 'algo cambio desde el ultimo rearmado (las zonas, un cambio de ruta, el portal, un reporte importado sin rearmar o el programa)';
  return null;
}

/**
 * Rearma solo lo de los dias `dias` (AAAA-MM-DD) y sus medidores: los
 * ordenativos, el padron y los analisis. Lo llama la importacion de un reporte
 * (importar-reporte.ts) despues de guardar sus filas, si porQueRearmarTodo da
 * null. Devuelve cuantos medidores tocaron esos dias y cuantos son nuevos en el padron.
 */
export function rearmarDias(db: DatabaseSync, dias: Set<string>, ahora: string): { medidores: number; nuevos: number } {
  db.exec('PRAGMA temp_store = MEMORY; PRAGMA cache_size = -262144;');
  db.exec('DROP TABLE IF EXISTS temp.dias_nuevos; CREATE TEMP TABLE dias_nuevos (dia TEXT PRIMARY KEY)');
  const dia = db.prepare('INSERT OR IGNORE INTO temp.dias_nuevos VALUES (?)');
  for (const d of dias) dia.run(d);
  // Para encontrar rapido los ordenativos de esos dias (los reportes diarios no traen otra forma de buscarlos).
  if (existe(db, 'reporte_ordenativos')) db.exec('CREATE INDEX IF NOT EXISTS reporte_ordenativos_fecha_lectura ON reporte_ordenativos (fecha_lectura)');

  // Los medidores de esos dias: los que tienen lecturas u ordenativos esos dias (los de ahora y los que ya estaban
  // armados, por si una fila cambio de medidor) y los que tienen un cambio de ruta hecho a mano (cambian de ruta).
  const deDias = (tabla: string, columna: string) => (existe(db, tabla) ? `UNION SELECT placa FROM ${tabla} WHERE ${columna} IN (SELECT dia FROM temp.dias_nuevos)` : '');
  db.exec(`DROP TABLE IF EXISTS temp.placas_nuevas;
    CREATE TEMP TABLE placas_nuevas (placa TEXT PRIMARY KEY);
    INSERT OR IGNORE INTO temp.placas_nuevas
      SELECT placa FROM reporte_lecturas WHERE fecha_lectura IN (SELECT dia FROM temp.dias_nuevos)
      ${deDias('reporte_ordenativos', 'fecha_lectura')}
      ${deDias('lecturas_todas', 'dia')}
      ${deDias('ordenativos', 'fecha_lectura')}
      ${existe(db, 'cambios_ruta') ? 'UNION SELECT placa FROM cambios_ruta' : ''};
    DELETE FROM temp.placas_nuevas WHERE placa IS NULL OR placa = '';`);
  if (existe(db, 'pedidos')) {
    db.exec(`INSERT OR IGNORE INTO temp.placas_nuevas
      SELECT meter_number || CASE WHEN COALESCE(meter_type, '') <> '' THEN '-' || meter_type ELSE '' END FROM pedidos
      WHERE read_at IS NOT NULL AND substr(read_at, 1, 10) IN (SELECT dia FROM temp.dias_nuevos)`);
  }
  const medidores = (db.prepare('SELECT count(*) AS n FROM temp.placas_nuevas').get() as { n: number }).n;

  const t = (nombre: string, fn: () => void) => {
    const t0 = Date.now();
    fn();
    console.log(`  ${nombre}: ${Math.round((Date.now() - t0) / 1000)} s`);
  };
  t('ordenativos de esos dias', () => armarOrdenativos(db, 'temp.dias_nuevos'));

  let nuevos = 0;
  t('padron de esos medidores y sus rutas', () => {
    nuevos = actualizarPadron(db, ahora, { placas: 'temp.placas_nuevas', dias: 'temp.dias_nuevos' });
  });
  armarAnalisis(db, { dias: 'temp.dias_nuevos', placas: 'temp.placas_nuevas' });
  db.exec('DROP TABLE temp.placas_nuevas; DROP TABLE temp.dias_nuevos;');
  return { medidores, nuevos };
}
