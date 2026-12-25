// analisis.ts
//
// Arma en medidores.db las tablas de analisis que muestra el visualizador, a
// partir de lo que ya esta en la base (las lecturas del reporte, los pedidos y
// las rutas de la API, los ordenativos). Se rearman enteras al importar un
// reporte o el catalogo de codigos, al correr el extractor y con --vistas:
//
//   lecturas_todas      una fila por lectura, del reporte y de la API sin repetir
//                       (la misma lectura en las dos fuentes cuenta una vez)
//   rutas_dia           foto de las rutas del portal en cada corrida (historial:
//                       se acumula, no se rearma)
//   dia_rutas           que rutas se trabajaron cada dia, quien, cuanto se leyo y
//                       como estaban en el portal
//   medidores_problema  medidores sin lectura en mas de una visita de los ultimos 6 meses
//
// Ya no se arman (el usuario borro las pestanas que las usaban: Cierres con I
// el 2026-12-20, "no nos sirve"; Multas, Errores, Jornadas, Rendimiento,
// Lectores, Consumos y Reincidentes el 2026-12-21: la pagina es de consulta de
// medidores, rutas, zonas, ciclos y geos): cierres_i, precontrol, lectores,
// lectores_dia, lectores_resumen, alertas_svp, consumos, lecturas_grupos,
// ritmo_dia y errores. Una base de antes las tiene: se borran al rearmar. Lo
// cargado a mano (revision_precontrol, revision_jornadas) y lo importado
// (errores_bolson, lecturistas) queda.
//
// El medidor se identifica por la placa completa ("1000234-340"): el mismo
// numero puede ser de dos medidores distintos, con otro sufijo.

import type { DatabaseSync } from 'node:sqlite';
import { diasDudososGuardados } from './ubicacion.ts';
import { empezarRearmado, terminarRearmado } from './rearmado.ts';
import { guardarHuella } from './huella.ts';

// Lo de las coordenadas esta en ubicacion.ts (lo usa tambien el padron); se exporta tambien desde aca, como antes.
export { DIA_DUDOSO, diasDudosos, esSalto, metros, pasoImposible, puntoDeVisita } from './ubicacion.ts';
export type { Punto } from './ubicacion.ts';

/** Las tablas que ya no se arman (arriba): las de una base de antes se borran al rearmar. */
const YA_NO_SE_ARMAN = ['cierres_i', 'precontrol', 'lectores', 'lectores_dia', 'lectores_resumen', 'alertas_svp', 'consumos', 'lecturas_grupos', 'ritmo_dia', 'errores'];

const existe = (db: DatabaseSync, nombre: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?").get(nombre);
const columnas = (db: DatabaseSync, tabla: string) => (db.prepare(`PRAGMA table_info(${tabla})`).all() as { name: string }[]).map((c) => c.name);

/**
 * Lo que se rearma cuando entran dias nuevos (rearmarDias, incremental.ts):
 * tablas con la columna dia (los dias nuevos) y con la columna placa (los
 * medidores visitados esos dias).
 */
export type SoloLoNuevo = { dias: string; placas: string };

/**
 * Rearma todo. Devuelve cuantas filas tiene cada tabla, o null si no hay lecturas.
 * Con `solo` (rearmarDias, incremental.ts), solo lo de los dias nuevos y sus
 * medidores: lo demas no cambia (cada tabla dice por que en su funcion).
 */
export function armarAnalisis(db: DatabaseSync, solo?: SoloLoNuevo): Record<string, number> | null {
  const hayReporte = existe(db, 'reporte_lecturas');
  const hayApi = existe(db, 'pedidos') && existe(db, 'rutas');
  if (!hayReporte && !hayApi) {
    // Nada que rearmar: si armarOrdenativos puso la marca, este rearmado termino igual.
    terminarRearmado(db);
    return null;
  }
  // La marca de rearmado en curso (rearmado.ts): si esto se corta, publicar no sube tablas mezcladas.
  empezarRearmado(db, 'analisis');
  db.exec('PRAGMA temp_store = MEMORY; PRAGMA cache_size = -262144;');
  const paso = (nombre: string, fn: () => void) => {
    const t = Date.now();
    db.exec('BEGIN');
    try {
      fn();
      db.exec('COMMIT');
      console.log(`  ${nombre}: ${Math.round((Date.now() - t) / 1000)} s`);
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(`${nombre}: ${(err as Error).message}`);
    }
  };
  if (hayApi) paso('rutas_dia', () => fotoRutas(db));
  // Los dias de cada reporte con las coordenadas mezcladas (ubicacion.ts): para lecturas_todas.
  const dudosos = hayReporte && columnas(db, 'reporte_lecturas').includes('archivo') ? diasDudososGuardados(db, solo?.dias) : new Set<string>();
  paso('lecturas_todas', () => lecturasTodas(db, hayReporte, hayApi, dudosos, solo?.dias));
  paso('dia_rutas', () => diaRutas(db, hayApi, solo?.dias));
  paso('medidores_problema', () => medidoresProblema(db, existe(db, 'ordenativos'), solo?.placas));
  for (const t of YA_NO_SE_ARMAN) db.exec(`DROP TABLE IF EXISTS ${t}`);
  const out: Record<string, number> = {};
  for (const t of ['lecturas_todas', 'dia_rutas', 'medidores_problema']) {
    if (existe(db, t)) out[t] = (db.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n;
  }
  // Lo que se uso para armarlas (huella.ts): si la proxima importacion lo encuentra igual, rearma solo lo nuevo.
  guardarHuella(db);
  // Termino entero: las tablas son todas de la misma tanda.
  terminarRearmado(db);
  return out;
}

/**
 * Cambio el nombre de algun codigo en el catalogo (las correcciones, la
 * planilla): lo pone en las tablas que lo copian, sin rearmar nada (el
 * usuario, 2026-10-10: el rearmado entero tarda una hora). Da lo mismo que
 * armarOrdenativos + armarAnalisis: ordenativos.descripcion y el motivo de
 * medidores_problema, con las mismas reglas con que se arman. Solo escribe las
 * filas que cambian; devuelve cuantas por tabla.
 */
export function refrescarNombres(db: DatabaseSync): Record<string, number> {
  const out: Record<string, number> = {};
  if (!existe(db, 'codigos_ordenativos')) return out;
  const cambios = (tabla: string, fn: () => void) => {
    const antes = (db.prepare('SELECT total_changes() AS n').get() as { n: number }).n;
    fn();
    out[tabla] = (out[tabla] ?? 0) + (db.prepare('SELECT total_changes() AS n').get() as { n: number }).n - antes;
  };
  db.exec('BEGIN');
  try {
    // Lo que pone armarOrdenativos: el catalogo por numero ("6" y "06" son el mismo).
    const nombre = new Map<string, string | null>();
    if (existe(db, 'ordenativos')) {
      db.exec(`DROP TABLE IF EXISTS temp.nombres_codigo;
        CREATE TEMP TABLE nombres_codigo (ordenativo TEXT PRIMARY KEY, d TEXT);
        INSERT INTO temp.nombres_codigo
          SELECT o.ordenativo, (SELECT COALESCE(c.descripcion, c.titulo) FROM codigos_ordenativos c
                                WHERE CAST(c.codigo AS INTEGER) = CAST(o.ordenativo AS INTEGER) LIMIT 1)
          FROM (SELECT DISTINCT ordenativo FROM ordenativos WHERE ordenativo IS NOT NULL) o;`);
      cambios('ordenativos', () =>
        db.exec(`UPDATE ordenativos SET descripcion = n.d FROM temp.nombres_codigo n
                 WHERE n.ordenativo = ordenativos.ordenativo AND ordenativos.descripcion IS NOT n.d`),
      );
      for (const r of db.prepare('SELECT ordenativo, d FROM temp.nombres_codigo').iterate() as Iterable<{ ordenativo: string; d: string | null }>) nombre.set(r.ordenativo, r.d);
      db.exec('DROP TABLE temp.nombres_codigo');
    }
    // Cada valor distinto de la columna, con su texto nuevo (solo los que cambian).
    const porValor = (tabla: string, col: string, dest: string, calc: (v: string) => string | null) => {
      if (!existe(db, tabla)) return;
      const poner = db.prepare(`UPDATE ${tabla} SET ${dest} = ? WHERE ${col} = ? AND ${dest} IS NOT ?`);
      const valores = db.prepare(`SELECT DISTINCT ${col} AS v FROM ${tabla} WHERE ${col} IS NOT NULL`).all() as { v: string }[];
      cambios(tabla, () => {
        for (const { v } of valores) {
          const nuevo = calc(v);
          poner.run(nuevo, v, nuevo);
        }
      });
    };
    // medidoresProblema: el motivo es el codigo principal y su nombre en ordenativos.
    porValor('medidores_problema', 'motivo', 'motivo', (m) => {
      const p = m.split(' ')[0]!;
      return `${p} ${nombre.get(p) || ''}`.trim();
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return out;
}

// ---------- rutas del portal, dia a dia ----------

/**
 * Guarda como estaba cada ruta del portal en la ultima corrida (un registro
 * por dia y ruta; varias corridas el mismo dia dejan la ultima). La tabla
 * rutas se pisa en cada corrida: esta no, asi queda el historial.
 */
export function fotoRutas(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rutas_dia (
      dia TEXT, id INTEGER, ruta TEXT, ciclo TEXT, tipo_ruta TEXT, zona TEXT, partido TEXT,
      lector TEXT, estado TEXT, total INTEGER, leidos INTEGER, fin_ciclo TEXT, terminada TEXT, corrida TEXT,
      PRIMARY KEY (dia, id)
    )`);
  db.exec(`
    INSERT INTO rutas_dia (dia, id, ruta, ciclo, tipo_ruta, zona, partido, lector, estado, total, leidos, fin_ciclo, terminada, corrida)
    SELECT date(corrida, '-3 hours'), id, external_id, read_cycle, route_type, zone_name, district, assigned_to, status,
           total_read_requests, finished_read_requests, cycle_end_date, finished_at, corrida
    FROM rutas WHERE corrida IS NOT NULL
    ON CONFLICT (dia, id) DO UPDATE SET
      lector = excluded.lector, estado = excluded.estado, total = excluded.total, leidos = excluded.leidos,
      terminada = excluded.terminada, corrida = excluded.corrida
  `);
}

// ---------- todas las lecturas ----------

/** Con `dias` (una tabla con la columna dia), solo las lecturas de esos dias: borra las que tenia y las vuelve a armar. */
function lecturasTodas(db: DatabaseSync, hayReporte: boolean, hayApi: boolean, dudosos: Set<string>, dias?: string): void {
  const valor = (t: string) =>
    ['kwh', 'kvarh', 'kwh2', 'kwh_punta'].filter((c) => columnas(db, t).includes(c)).map((c) => `l.${c}`).join(', ') || 'NULL';
  const coord = (c: string) => `CASE WHEN CAST(${c} AS REAL) BETWEEN -56 AND -21 OR CAST(${c} AS REAL) BETWEEN -74 AND -53 THEN CAST(${c} AS REAL) END`;
  if (dias) db.exec(`DELETE FROM lecturas_todas WHERE dia IN (SELECT dia FROM ${dias})`);
  else {
    db.exec('DROP TABLE IF EXISTS lecturas_todas');
    // modo: el "Modo Lectura" del reporte (I es imposibilidad de lectura, el usuario 2026-09-29; M y A
    // no se explicaron). La API no lo trae.
    db.exec(`CREATE TABLE lecturas_todas (
      placa TEXT, medidor TEXT, dia TEXT, hora TEXT, cuando TEXT, ruta TEXT, ciclo TEXT, zona TEXT, partido TEXT,
      direccion TEXT, lector TEXT, actividad TEXT, con_valor INTEGER, kwh REAL, latitud REAL, longitud REAL, tarifa TEXT, fuente TEXT,
      modo TEXT)`);
  }
  if (hayReporte) {
    const modo = columnas(db, 'reporte_lecturas').includes('modo_lectura') ? "NULLIF(TRIM(l.modo_lectura), '')" : 'NULL';
    // La misma lectura puede venir en dos filas (con otra coordenada): va una, la primera que se importo de un dia
    // sin las coordenadas mezcladas (el reporte de agosto 2026 las trae mezcladas y los diarios de esos dias, bien).
    db.exec('DROP TABLE IF EXISTS temp.dias_dudosos; CREATE TEMP TABLE dias_dudosos (archivo TEXT, dia TEXT, PRIMARY KEY (archivo, dia))');
    const dudoso = db.prepare('INSERT OR IGNORE INTO temp.dias_dudosos VALUES (?, ?)');
    for (const k of dudosos) {
      const i = k.lastIndexOf('|');
      dudoso.run(k.slice(0, i), k.slice(i + 1));
    }
    const primera = dudosos.size
      ? `SELECT COALESCE(MIN(CASE WHEN d.archivo IS NULL THEN r.rowid END), MIN(r.rowid))
         FROM reporte_lecturas r LEFT JOIN temp.dias_dudosos d ON d.archivo = r.archivo AND d.dia = r.fecha_lectura`
      : 'SELECT MIN(r.rowid) FROM reporte_lecturas r';
    db.exec(`
      INSERT INTO lecturas_todas
      SELECT l.placa, l.medidor, l.fecha_lectura, l.horario_lectura, l.fecha_hora, l.ruta, l.ciclo, l.zona, l.localidad,
             NULLIF(TRIM(COALESCE(l.calle, '') || ' ' || COALESCE(l.numero, '')), ''), TRIM(l.lector), l.tipo_actividad,
             CASE WHEN COALESCE(${valor('reporte_lecturas')}) IS NOT NULL THEN 1 ELSE 0 END,
             CAST(NULLIF(l.kwh, '') AS REAL), ${coord('l.latitud')}, ${coord('l.longitud')}, l.tarifa, 'reporte', ${modo}
      FROM reporte_lecturas l
      WHERE l.rowid IN (${primera}
                        WHERE r.fecha_hora IS NOT NULL ${dias ? `AND r.fecha_lectura IN (SELECT dia FROM ${dias})` : ''}
                        GROUP BY r.placa, r.fecha_lectura, r.horario_lectura, r.tipo_actividad)`);
    db.exec('DROP TABLE temp.dias_dudosos');
  }
  if (hayApi) {
    // Lecturas de la API que el reporte no tiene (mismo medidor y minuto).
    const noEnReporte = hayReporte
      ? `AND NOT EXISTS (SELECT 1 FROM reporte_lecturas x WHERE x.medidor = p.meter_number
                           AND substr(x.fecha_hora, 1, 16) = substr(p.read_at, 1, 16))`
      : '';
    db.exec(`
      INSERT INTO lecturas_todas
      SELECT p.meter_number || CASE WHEN p.meter_type IS NOT NULL AND p.meter_type <> '' THEN '-' || p.meter_type ELSE '' END,
             p.meter_number, substr(p.read_at, 1, 10), substr(p.read_at, 12, 8), p.read_at, p.route_external_id, p.read_cycle,
             r.zone_name, r.district, p.address, TRIM(p.assigned_to), COALESCE(p.request_type_label, 'lectura'),
             CASE WHEN p.status = 'finished' THEN 1 ELSE 0 END, NULL, p.read_latitude, p.read_longitude, NULL, 'portal', NULL
      FROM pedidos p LEFT JOIN rutas r ON r.id = p.routes_to_read_id
      WHERE p.read_at IS NOT NULL ${noEnReporte} ${dias ? `AND substr(p.read_at, 1, 10) IN (SELECT dia FROM ${dias})` : ''}`);
  }
  if (dias) return;
  db.exec(`
    CREATE INDEX lecturas_todas_lector ON lecturas_todas (lector, dia, hora);
    CREATE INDEX lecturas_todas_placa ON lecturas_todas (placa, dia, hora);
    CREATE INDEX lecturas_todas_ruta ON lecturas_todas (dia, ruta);`);
}

// ---------- dia a dia ----------

/** Con `dias`, solo los de esos dias (borra los que tenia y los vuelve a armar, en el mismo orden que entera). */
function diaRutas(db: DatabaseSync, hayApi: boolean, dias?: string): void {
  if (dias) db.exec(`DELETE FROM dia_rutas WHERE dia IN (SELECT dia FROM ${dias})`);
  else db.exec('DROP TABLE IF EXISTS dia_rutas');
  const deEsos = dias ? `AND dia IN (SELECT dia FROM ${dias})` : '';
  // Del portal: en curso el dia de la foto, o terminada el dia que se termino.
  const portal = hayApi
    ? `
      p AS (
        SELECT dia, ruta, group_concat(DISTINCT lector) AS asignada, max(ciclo) AS ciclo, max(zona) AS zona,
               max(partido) AS partido, sum(total) AS total, sum(leidos) AS leidos,
               CASE WHEN sum(estado <> 'finished') > 0 THEN 'En curso' ELSE 'Completado' END AS estado
        FROM (
          SELECT f.dia, f.id, f.ruta, f.lector, f.ciclo, f.zona, f.partido, f.total, f.leidos, f.estado
          FROM rutas_dia f WHERE f.estado <> 'finished'
          UNION
          SELECT substr(f.terminada, 1, 10), f.id, f.ruta, f.lector, f.ciclo, f.zona, f.partido, f.total, f.total, 'finished'
          FROM rutas_dia f WHERE f.terminada IS NOT NULL
        ) WHERE true ${deEsos} GROUP BY dia, ruta
      ),`
    : `p AS (SELECT NULL AS dia, NULL AS ruta, NULL AS asignada, NULL AS ciclo, NULL AS zona, NULL AS partido,
                    NULL AS total, NULL AS leidos, NULL AS estado WHERE 0),`;
  db.exec(`
    ${dias ? 'INSERT INTO dia_rutas' : 'CREATE TABLE dia_rutas AS'}
    WITH
      l AS (
        SELECT dia, ruta, max(ciclo) AS ciclo, max(zona) AS zona, max(partido) AS partido,
               replace(group_concat(DISTINCT lector), ',', ' · ') AS lectores,
               count(*) AS lecturas, count(*) - sum(con_valor) AS sin_lectura, count(DISTINCT placa) AS medidores,
               min(hora) AS primera, max(hora) AS ultima
        FROM lecturas_todas WHERE dia IS NOT NULL AND ruta IS NOT NULL ${deEsos} GROUP BY dia, ruta
      ),
      ${portal}
      u AS (
        SELECT COALESCE(l.dia, p.dia) AS dia, COALESCE(l.ruta, p.ruta) AS ruta,
               COALESCE(l.ciclo, p.ciclo) AS ciclo, COALESCE(l.zona, p.zona) AS zona, COALESCE(l.partido, p.partido) AS partido,
               replace(p.asignada, ',', ' · ') AS asignada_a, p.estado AS estado_portal, p.total AS total_ruta, p.leidos AS leidos_portal,
               l.lectores, l.lecturas, l.sin_lectura, l.medidores, l.primera, l.ultima
        FROM l FULL OUTER JOIN p ON p.dia = l.dia AND p.ruta = l.ruta
      )
    SELECT dia, ruta, ciclo, zona, partido, asignada_a, lectores, estado_portal, total_ruta, leidos_portal,
           COALESCE(lecturas, 0) AS lecturas, COALESCE(sin_lectura, 0) AS sin_lectura, medidores, primera, ultima,
           CASE WHEN primera IS NOT NULL AND ultima > primera
                THEN ROUND((julianday('2000-01-01 ' || ultima) - julianday('2000-01-01 ' || primera)) * 24, 1) END AS horas,
           CASE WHEN total_ruta > 0 THEN MIN(100, CAST(ROUND(100.0 * COALESCE(leidos_portal, 0) / total_ruta) AS INTEGER)) END AS avance
    FROM u WHERE dia IS NOT NULL AND ruta IS NOT NULL
    ORDER BY dia DESC, ruta`);
  if (dias) reordenar(db, 'dia_rutas', 'dia DESC, ruta');
}

/**
 * Deja las filas de una tabla en este orden (una tabla rearmada solo en
 * parte, con las filas nuevas al final, en el orden que tendria entera: la
 * pagina muestra algunas en el orden de la tabla). Solo para tablas chicas.
 */
function reordenar(db: DatabaseSync, tabla: string, orden: string): void {
  db.exec(`DROP TABLE IF EXISTS temp.reordenar;
    CREATE TEMP TABLE reordenar AS SELECT * FROM ${tabla} ORDER BY ${orden};
    DELETE FROM ${tabla};
    INSERT INTO ${tabla} SELECT * FROM temp.reordenar;
    DROP TABLE temp.reordenar;`);
}

// ---------- medidores sin lectura en mas de una visita ----------

/**
 * Que hacer segun el motivo (el codigo mas repetido): solo lo que dice la
 * seccion de ese codigo en la minuta. Si la minuta no dice que hacer, lo aclara.
 */
const SUGERENCIAS: Record<string, string> = {
  '02': 'Ejemplo: revisar la ubicación y corregir los datos del padrón',
  '10': 'Ejemplo: coordinar el acceso con el cliente',
  '23': 'Ejemplo: volver a pasar cuando se pueda llegar al medidor',
  '50': 'Ejemplo: volver a pasar en otra visita',
};
const SIN_SUGERENCIA = 'La minuta no dice qué hacer';

/**
 * Las reincidencias cuentan solo las visitas sin lectura de los ultimos
 * MESES_REINCIDENCIA meses (el usuario, 2026-12-08: "que las reincidencias
 * tengan en cuenta los ultimos 6 meses"), contados desde la visita mas nueva y
 * nunca despues de hoy: como la historia que va a la pagina
 * (MESES_EN_LA_PAGINA, publicar.ts), que tambien es de 6 meses.
 */
const MESES_REINCIDENCIA = 6;

/** El primer dia (AAAA-MM-DD) que cuenta para las reincidencias; '' sin visitas. */
function desdeReincidencia(db: DatabaseSync): string {
  const r = db
    // El mismo dia N meses antes; si ese mes es mas corto, su ultimo dia (date() sola pasa del 31/08 al 03/03).
    .prepare(
      `SELECT min(date(h, '-${MESES_REINCIDENCIA} months'), date(h, 'start of month', '-${MESES_REINCIDENCIA - 1} months', '-1 day')) AS desde
       FROM (SELECT min(max(dia), date('now', '-3 hours')) AS h FROM lecturas_todas WHERE dia IS NOT NULL)`,
    )
    .get() as { desde: string | null } | undefined;
  return r?.desde ?? '';
}

/**
 * Con `placas` (una tabla con la columna placa), solo esos medidores: borra los que tenia y los vuelve a armar.
 * Tambien los que ya estaban y tienen visitas que quedaron fuera de los ultimos meses (con dias nuevos, la
 * ventana avanza): asi queda igual que armandola entera.
 */
export function medidoresProblema(db: DatabaseSync, hayOrd: boolean, placasNuevas?: string): void {
  const desde = desdeReincidencia(db);
  let placas = placasNuevas;
  if (placasNuevas) {
    db.exec(`DROP TABLE IF EXISTS temp.problema_placas; CREATE TEMP TABLE problema_placas (placa TEXT PRIMARY KEY)`);
    db.exec(`INSERT OR IGNORE INTO temp.problema_placas SELECT placa FROM ${placasNuevas} WHERE placa IS NOT NULL`);
    db.prepare(
      `INSERT OR IGNORE INTO temp.problema_placas SELECT m.placa FROM medidores_problema m
       WHERE EXISTS (SELECT 1 FROM lecturas_todas l WHERE l.placa = m.placa AND l.con_valor = 0 AND l.dia < ?)`,
    ).run(desde);
    placas = 'temp.problema_placas';
  }
  if (placas) db.exec(`DELETE FROM medidores_problema WHERE placa IN (SELECT placa FROM ${placas})`);
  else {
    db.exec('DROP TABLE IF EXISTS medidores_problema');
    db.exec(`CREATE TABLE medidores_problema (
      placa TEXT, medidor TEXT, veces INTEGER, fechas TEXT, ordenativos TEXT, motivo TEXT, sugerencia TEXT,
      direccion TEXT, partido TEXT, ruta TEXT, ciclo TEXT, ultimo_lector TEXT, ultima_visita TEXT)`);
  }
  const insertar = db.prepare('INSERT INTO medidores_problema VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const codigosDe = hayOrd
    ? db.prepare(`SELECT ordenativo, descripcion FROM ordenativos WHERE placa = ? AND fecha_lectura = ? AND hora_lectura = ?`)
    : null;
  const grupos = db.prepare(`
    SELECT placa FROM lecturas_todas WHERE con_valor = 0 AND placa IS NOT NULL AND dia >= ? ${placas ? `AND placa IN (SELECT placa FROM ${placas})` : ''}
    GROUP BY placa HAVING count(DISTINCT dia || hora) >= 2`);
  const visitas = db.prepare(`
    SELECT placa, medidor, dia, hora, direccion, partido, ruta, ciclo, lector FROM lecturas_todas
    WHERE placa = ? AND con_valor = 0 AND dia >= ? ORDER BY dia, hora`);
  type Visita = { placa: string; medidor: string | null; dia: string; hora: string; direccion: string | null; partido: string | null; ruta: string | null; ciclo: string | null; lector: string | null };
  for (const g of grupos.all(desde) as { placa: string }[]) {
    const vs = visitas.all(g.placa, desde) as Visita[];
    const cuenta = new Map<string, number>();
    const nombres = new Map<string, string>();
    for (const v of vs) {
      for (const o of (codigosDe ? codigosDe.all(v.placa, v.dia, v.hora) : []) as { ordenativo: string; descripcion: string | null }[]) {
        cuenta.set(o.ordenativo, (cuenta.get(o.ordenativo) ?? 0) + 1);
        if (o.descripcion) nombres.set(o.ordenativo, o.descripcion);
      }
    }
    const orden = [...cuenta].sort((a, b) => b[1] - a[1] || Number(a[0]) - Number(b[0]));
    const principal = orden.find(([c]) => c !== '99' && c !== '06')?.[0] ?? orden[0]?.[0] ?? '';
    const sugerencia = principal ? SUGERENCIAS[principal] ?? SIN_SUGERENCIA : 'Sin ordenativos en el reporte';
    const ultima = vs[vs.length - 1]!;
    const fecha = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
    insertar.run(
      g.placa, ultima.medidor, vs.length, vs.map((v) => fecha(v.dia)).join(' · '),
      orden.map(([c, n]) => (n > 1 ? `${c} ×${n}` : c)).join(' · ') || null,
      principal ? `${principal} ${nombres.get(principal) ?? ''}`.trim() : null, sugerencia,
      ultima.direccion, ultima.partido, ultima.ruta, ultima.ciclo, ultima.lector, ultima.dia,
    );
  }
  // Entera sale por placa (el GROUP BY).
  if (placas) {
    reordenar(db, 'medidores_problema', 'placa');
    db.exec('DROP TABLE IF EXISTS temp.problema_placas');
  }
}

