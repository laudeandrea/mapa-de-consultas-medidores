// padron.ts
//
// El padron de medidores (tabla `padron` de medidores.db): una fila por
// medidor, sin duplicados, que nunca se borra. Lo alimentan dos fuentes:
//
//   - los pedidos de la API del portal (server/pipeline/extraer-medidores.ts), que
//     son lo mas actual: sus datos ganan sobre los del reporte;
//   - las lecturas del reporte mensual en Excel (server/pipeline/importar-reporte.ts),
//     que traen medidores de ciclos ya cerrados y datos que la API no da
//     (cuenta, tarifa, piso, departamento, entre calles...). Solo completan lo
//     que falta: nunca pisan un dato que ya esta.
//
// Cada medidor se identifica por su placa completa, numero y tipo
// ("1000234-340"): el mismo numero puede ser de dos medidores distintos, de
// otro tipo y en otra direccion. En la API la placa es numero y tipo de
// medidor; en el reporte viene tal cual (coinciden siempre).
//
// Reglas comunes: un medidor nuevo se agrega; un dato vacio no borra el
// guardado; la coordenada sale de todas sus visitas, triangulada (ver
// ubicacion.ts: el grupo de visitas que coinciden, dentro de su ruta); un
// medidor que deja de aparecer queda con sus datos.

import type { DatabaseSync } from 'node:sqlite';
import { APLICAR_CAMBIOS_RUTA, TABLA_CAMBIOS_RUTA } from '@visualizador/shared/reglas/cambios';
import { COLUMNAS_UBICACION, ubicarPadron } from './ubicacion.ts';
import { armarZonasRutas } from './zonas-rutas.ts';

/** Columnas del padron despues de la placa, en orden. Las nuevas se agregan solas a una base de antes. */
const COLUMNAS = [
  'medidor', // el numero, sin el tipo
  // Del pedido mas reciente de la API (o del reporte, si la API no lo tiene).
  'tipo_medidor', 'direccion', 'localidad', 'partido', 'cliente', 'nro_cliente', 'ubicacion_medidor',
  'ruta', 'secuencia', 'ciclo', 'zona', 'cod_zona', 'contratista', 'sonda', 'dispositivo',
  // Ubicacion: triangulada con todas sus visitas (ubicacion.ts).
  'latitud', 'longitud',
  'fecha_coordenada', // la visita mas reciente de las que coinciden
  'ultima_lectura', // fecha de la ultima lectura guardada (de las dos fuentes)
  'lecturas', // cuantas lecturas distintas tiene guardadas (de las dos fuentes)
  'primera_vez', // cuando entro al padron
  'ultima_vez', // ultima corrida del extractor en que aparecio en el portal
  // Solo del reporte mensual.
  'tipo_medidor_reporte', 'cuenta', 'pto_servicio', 'tarifa',
  'calle', 'numero', 'piso', 'dpto', 'entre_calle_1', 'entre_calle_2',
  'fuente', // 'portal', 'reporte' o 'portal y reporte'
  // La secuencia que tenia si la de ahora salio del "Nuevo Recorrido" de su ultima lectura (rutaMasNueva).
  'secuencia_antes',
  // Un cambio de ruta o secuencia hecho a mano (tabla cambios_ruta, aplicarCambiosRuta): que se cambio, cuando y la nota.
  'cambio_a_mano',
  // Como se triangulo la ubicacion (ubicacion.ts): cuantas visitas, cuantas coinciden, cuantas se descartaron.
  ...COLUMNAS_UBICACION,
];

/** Datos que da la API; del reporte solo completan lo vacio. */
const DATOS_API = [
  'medidor', 'tipo_medidor', 'direccion', 'localidad', 'partido', 'cliente', 'nro_cliente', 'ubicacion_medidor',
  'ruta', 'secuencia', 'ciclo', 'zona', 'cod_zona', 'contratista', 'sonda', 'dispositivo',
];

const existe = (db: DatabaseSync, nombre: string) => !!db.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').get(nombre);

/**
 * Crea la tabla (o le agrega las columnas que le falten). Antes de las vistas
 * que la usan. Un padron de antes, por numero de medidor, se guarda aparte
 * (padron_viejo) y se rearma desde las fuentes por placa en actualizarPadron.
 */
export function crearPadron(db: DatabaseSync): void {
  if (existe(db, 'padron')) {
    const clave = (db.prepare('PRAGMA table_info(padron)').all() as { name: string; pk: number }[]).find((c) => c.pk === 1)?.name;
    if (clave !== 'placa') {
      db.exec('DROP TABLE IF EXISTS padron_viejo; ALTER TABLE padron RENAME TO padron_viejo');
    }
  }
  db.exec(`CREATE TABLE IF NOT EXISTS padron (placa TEXT PRIMARY KEY, ${COLUMNAS.join(', ')})`);
  const hay = new Set((db.prepare('PRAGMA table_info(padron)').all() as { name: string }[]).map((c) => c.name));
  for (const c of COLUMNAS) if (!hay.has(c)) db.exec(`ALTER TABLE padron ADD COLUMN ${c}`);
  db.exec('CREATE INDEX IF NOT EXISTS padron_medidor ON padron (medidor)');
  crearVistaConsulta(db);
}

/**
 * Lo que muestra el Mapa (el visualizador y la pagina web): el padron entero,
 * todas las rutas y todos los medidores, con lo que sirve para consultar
 * (donde esta, de que ruta y ciclo, cuando se leyo por ultima vez). Sin lo del
 * dia del portal (estado del pedido, lector asignado): la pagina es de
 * consulta (el usuario, 2026-10-02). Sin datos personales (cliente). Ordenada
 * por placa, como la pide el paquete de la pagina para guardarla en el orden
 * de las rutas. La coordenada va con 5 decimales (un metro): pesa 2 MB menos
 * en el celular. vista_medidores (lo del portal) sigue en la base.
 */
function crearVistaConsulta(db: DatabaseSync): void {
  db.exec(`
    DROP VIEW IF EXISTS vista_consulta;
    CREATE VIEW vista_consulta AS
    SELECT placa, medidor, tipo_medidor, direccion,
           CASE WHEN entre_calle_1 IS NOT NULL AND entre_calle_2 IS NOT NULL THEN entre_calle_1 || ' y ' || entre_calle_2
                ELSE COALESCE(entre_calle_1, entre_calle_2) END AS entre_calles,
           localidad, partido, zona, ruta, secuencia AS orden, ciclo,
           CASE WHEN ultima_lectura LIKE '%Z' THEN date(ultima_lectura, '-3 hours') ELSE substr(ultima_lectura, 1, 10) END AS fecha_lectura,
           round(latitud, 5) AS latitud, round(longitud, 5) AS longitud
    FROM padron
    ORDER BY placa;
  `);
}

/** SQL, dentro de un upsert: la coordenada nueva es de una lectura igual o mas reciente. */
const NUEVA_COORD = `excluded.latitud IS NOT NULL
             AND (padron.fecha_coordenada IS NULL OR excluded.fecha_coordenada >= padron.fecha_coordenada)`;

const COORD_SET = `
        latitud = CASE WHEN ${NUEVA_COORD} THEN excluded.latitud ELSE padron.latitud END,
        longitud = CASE WHEN ${NUEVA_COORD} THEN excluded.longitud ELSE padron.longitud END,
        fecha_coordenada = CASE WHEN ${NUEVA_COORD} THEN excluded.fecha_coordenada ELSE padron.fecha_coordenada END`;

/** SQL: la placa de un pedido de la API ("1000234" y "340" -> "1000234-340"). */
export const PLACA_API = (t: string): string => `${t}.meter_number || CASE WHEN COALESCE(${t}.meter_type, '') <> '' THEN '-' || ${t}.meter_type ELSE '' END`;

/**
 * Pasa al padron todo lo que hay en las dos fuentes. Primero el reporte y
 * despues la API, asi en un dato que esta en las dos queda el de la API.
 * Devuelve cuantos medidores nuevos entraron.
 *
 * Con `soloLos` (una tabla con la columna placa: los medidores visitados en
 * los dias nuevos, rearmarDias en incremental.ts) solo pasa los de esa
 * tabla y vuelve a ubicar los de sus rutas (la de antes y la de ahora: la
 * ubicacion de un medidor debil sale de sus vecinos de ruta). Los demas
 * quedarian igual: sus visitas no cambiaron. `dias`: la tabla de esos dias,
 * para los dias dudosos (diasDudososGuardados).
 */
export function actualizarPadron(db: DatabaseSync, ahora: string, soloLos?: { placas: string; dias: string }): number {
  crearPadron(db);
  const cuantos = () => (db.prepare('SELECT count(*) AS n FROM padron').get() as { n: number }).n;
  const viejo = existe(db, 'padron_viejo');
  const antes = viejo ? (db.prepare('SELECT count(*) AS n FROM padron_viejo').get() as { n: number }).n : cuantos();
  const hayReporte = existe(db, 'reporte_lecturas');
  const hayApi = existe(db, 'medidores') && existe(db, 'pedidos');
  const placas = soloLos?.placas;
  db.exec('BEGIN');
  try {
    // Las rutas de esos medidores antes de pasarlos (si alguno cambio de ruta, la de antes tambien se vuelve a ubicar).
    const rutas = new Set<string>();
    const rutasDe = () => {
      // Como las agrupa afinarConVecinos (ubicacion.ts).
      for (const r of db.prepare(`SELECT DISTINCT CAST(ruta AS TEXT) AS ruta FROM padron WHERE placa IN (SELECT placa FROM ${placas})`).all() as { ruta: string | null }[]) {
        rutas.add((r.ruta ?? '').trim());
      }
    };
    if (placas) rutasDe();
    if (hayReporte) desdeReporte(db, ahora, placas);
    if (hayApi) desdeApi(db, ahora, placas);
    if (hayReporte) rutaMasNueva(db, hayApi, placas);
    // Los cambios hechos a mano ganan sobre el portal y el reporte (antes de ubicar y de armar las formas).
    const aMano = aplicarCambiosRuta(db);
    if (aMano) console.log(`  Cambios de ruta o secuencia hechos a mano: ${aMano}.`);
    totales(db, hayApi, hayReporte, placas);
    if (placas) rutasDe();
    const ubicados = ubicarPadron(db, soloLos ? { rutas, placas: soloLos.placas, dias: soloLos.dias } : undefined);
    const resumen = Object.entries(ubicados).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n.toLocaleString('es-AR')}`);
    if (resumen.length) console.log(`  Ubicacion de los medidores (triangulada): ${resumen.join(' · ')}.`);
    // La forma de cada ruta, con sus medidores como quedaron (zonas-rutas.ts).
    const formas = armarZonasRutas(db);
    console.log(`  Formas de las rutas: ${formas.rutas} rutas, ${formas.vertices.toLocaleString('es-AR')} vertices, en ${(formas.ms / 1000).toFixed(1)} s.`);
    if (viejo) {
      // Del padron de antes (por numero) se conserva cuando entro cada medidor.
      db.exec(`
        UPDATE padron SET primera_vez = v.primera_vez FROM padron_viejo v
        WHERE v.medidor = padron.medidor AND v.primera_vez < padron.primera_vez;
        DROP TABLE padron_viejo;`);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return cuantos() - antes;
}

/**
 * Los cambios de ruta o secuencia hechos a mano (tabla cambios_ruta, que
 * nunca se borra; el usuario, 2026-11-16, ver shared/src/reglas/cambios.ts):
 * los vigentes ganan sobre el portal y el reporte. Devuelve cuantos vigentes
 * hay. Lo llaman actualizarPadron y npm run poligonos (zonas-rutas.ts).
 */
export function aplicarCambiosRuta(db: DatabaseSync): number {
  db.exec(TABLA_CAMBIOS_RUTA);
  const hay = new Set((db.prepare('PRAGMA table_info(padron)').all() as { name: string }[]).map((c) => c.name));
  if (!hay.size) return 0;
  if (!hay.has('cambio_a_mano')) db.exec('ALTER TABLE padron ADD COLUMN cambio_a_mano');
  db.exec(APLICAR_CAMBIOS_RUTA);
  return (db.prepare('SELECT count(*) AS n FROM cambios_ruta WHERE deshecho = 0').get() as { n: number }).n;
}

/** Solo los medidores de la tabla `placas` (una expresion de placa), o todos. */
const soloDe = (placas: string | undefined, expr: string) => (placas ? `AND ${expr} IN (SELECT placa FROM ${placas})` : '');

/** Del pedido mas reciente de cada medidor en la API: sus datos ganan. */
function desdeApi(db: DatabaseSync, ahora: string, placas?: string): void {
  db.prepare(`
    WITH coord AS (
      SELECT placa, read_latitude, read_longitude, read_at FROM (
        SELECT ${PLACA_API('p')} AS placa, read_latitude, read_longitude, read_at,
               ROW_NUMBER() OVER (PARTITION BY p.meter_number, p.meter_type ORDER BY read_at DESC, id DESC) AS n
        FROM pedidos p WHERE read_latitude IS NOT NULL AND read_longitude IS NOT NULL ${soloDe(placas, PLACA_API('p'))}
      ) WHERE n = 1
    )
    INSERT INTO padron (placa, ${DATOS_API.join(', ')}, latitud, longitud, fecha_coordenada,
                        primera_vez, ultima_vez)
    SELECT ${PLACA_API('m')}, m.meter_number, m.meter_type, m.address, COALESCE(m.city, m.ruta_city), m.district,
           m.client_name, m.client_number, m.meter_location, m.route_external_id, m.read_sequence,
           m.read_cycle, m.zone_name, m.zone_code, m.contractor, m.probe_identifier, m.device_identifier,
           c.read_latitude, c.read_longitude, c.read_at,
           COALESCE(m.corrida, ?1), COALESCE(m.ultima_corrida_medidor, ?1)
    FROM medidores m
    LEFT JOIN coord c ON c.placa = ${PLACA_API('m')}
    WHERE true ${soloDe(placas, PLACA_API('m'))}
    ON CONFLICT (placa) DO UPDATE SET
      ${DATOS_API.map((d) => `${d} = COALESCE(excluded.${d}, padron.${d})`).join(',\n      ')},
      ${COORD_SET},
      primera_vez = MIN(excluded.primera_vez, COALESCE(padron.primera_vez, excluded.primera_vez)),
      ultima_vez = MAX(excluded.ultima_vez, COALESCE(padron.ultima_vez, excluded.ultima_vez))
  `).run(ahora);
}

/**
 * SQL: el "Nuevo Recorrido" de una lectura del reporte, si es una secuencia
 * (un numero mayor que cero). Algun reporte lo trae corrido de columna, con el
 * ciclo ("CB13"): eso no es una secuencia y se ignora.
 */
const NUEVO_RECORRIDO = (col: string) =>
  `CASE WHEN TRIM(COALESCE(${col}, '')) <> '' AND TRIM(${col}) NOT GLOB '*[^0-9]*' AND CAST(TRIM(${col}) AS INTEGER) > 0
        THEN CAST(TRIM(${col}) AS REAL) END`;

/**
 * La ruta y la secuencia (con el ciclo y la zona) de la lectura mas nueva: la
 * API gana porque solia ser lo mas actual, pero desde los reportes diarios (el
 * usuario, 2026-11-10) el reporte puede ser mas nuevo que la ultima corrida
 * del extractor. Si la ultima lectura del reporte es posterior a la ultima vez
 * que el medidor aparecio en el portal y trae otra ruta u otra secuencia,
 * quedan las del reporte (el 10/11: 69 medidores que cambiaron de ruta despues
 * del 15/10; el 16/11, 16.763 con la misma ruta y otra secuencia, que antes no
 * se tomaban). Un medidor que no esta en el portal toma la ruta de su ultima
 * lectura del reporte (antes quedaba la primera que se importo: el reporte
 * solo completa lo vacio).
 *
 * **Nuevo Recorrido** (el usuario, 2026-11-16: "tener en cuenta el campo Nuevo
 * recorrido y actualice las secuencias"): es la secuencia que la distribuidora le da al
 * medidor desde el ciclo siguiente. Medido el 16/11 con los reportes del
 * 16/12/2025 al 07/11/2026: de las lecturas con un Nuevo Recorrido distinto
 * del Recorrido, en la lectura siguiente del medidor el Recorrido ya era el
 * nuevo en el 95 % de los que no tenian secuencia (Recorrido 0) y en el 93 % de
 * los que la cambiaban; la ruta casi nunca cambia (84 de 15.476). Asi que si la
 * ultima lectura trae uno, esa es la secuencia del medidor (la de la proxima
 * visita), y la que tenia queda en `secuencia_antes`. Si en la lectura
 * siguiente la distribuidora no lo aplico, esa lectura (mas nueva) vuelve a mandar.
 */
function rutaMasNueva(db: DatabaseSync, hayApi: boolean, placas?: string): void {
  // Una base de antes (o la de una prueba) puede no tener la columna.
  const conNuevo = (db.prepare('PRAGMA table_info(reporte_lecturas)').all() as { name: string }[]).some((c) => c.name === 'nuevo_recorrido');
  db.exec(`
    WITH u AS (
      SELECT placa, ruta, recorrido, nuevo, ciclo, zona, fecha_hora FROM (
        SELECT placa, NULLIF(TRIM(ruta), '') AS ruta, CAST(NULLIF(TRIM(recorrido), '') AS REAL) AS recorrido,
               ${conNuevo ? NUEVO_RECORRIDO('nuevo_recorrido') : 'NULL'} AS nuevo, NULLIF(TRIM(ciclo), '') AS ciclo,
               NULLIF(TRIM(zona), '') AS zona, fecha_hora,
               ROW_NUMBER() OVER (PARTITION BY placa ORDER BY fecha_hora DESC, rowid DESC) AS n
        FROM reporte_lecturas
        WHERE placa IS NOT NULL AND placa <> '' AND fecha_hora IS NOT NULL AND NULLIF(TRIM(ruta), '') IS NOT NULL ${soloDe(placas, 'placa')}
      ) WHERE n = 1
    ),
    a AS (
      ${hayApi
        ? `SELECT ${PLACA_API('m')} AS placa, max(julianday(COALESCE(m.ultima_corrida_medidor, m.corrida))) AS visto
           FROM medidores m GROUP BY 1`
        : 'SELECT NULL AS placa, NULL AS visto WHERE 0'}
    ),
    n AS (
      SELECT u.placa, u.ruta, u.ciclo, u.zona, COALESCE(u.nuevo, u.recorrido) AS secuencia,
             CASE WHEN u.nuevo IS NOT NULL AND u.nuevo IS NOT u.recorrido THEN u.recorrido END AS antes
      FROM u LEFT JOIN a ON a.placa = u.placa
      WHERE a.visto IS NULL OR julianday(u.fecha_hora) > a.visto
    )
    UPDATE padron SET ruta = n.ruta, secuencia = COALESCE(n.secuencia, padron.secuencia), secuencia_antes = n.antes,
                      ciclo = COALESCE(n.ciclo, padron.ciclo), zona = COALESCE(n.zona, padron.zona)
    FROM n
    WHERE n.placa = padron.placa
      AND (padron.ruta IS NOT n.ruta OR (n.secuencia IS NOT NULL AND padron.secuencia IS NOT n.secuencia)
           OR padron.secuencia_antes IS NOT n.antes)`);
}

/** Texto del reporte: vacio pasa a NULL, para que no tape nada. */
const t = (col: string) => `NULLIF(TRIM(u.${col}), '')`;

/**
 * De la lectura mas reciente de cada medidor en el reporte. Los datos que da
 * la API solo se completan si faltan; los propios del reporte van del mas
 * reciente. La "localidad" del reporte es el partido (Las Garzas, Ombu...).
 */
function desdeReporte(db: DatabaseSync, ahora: string, placas?: string): void {
  const propios = {
    tipo_medidor_reporte: t('tipo_medidor'),
    cuenta: t('cuenta'),
    pto_servicio: t('pto_servicio'),
    tarifa: t('tarifa'),
    calle: t('calle'),
    numero: t('numero'),
    piso: t('piso'),
    dpto: t('dpto'),
    entre_calle_1: t('entre_calle_1'),
    entre_calle_2: t('entre_calle_2'),
  };
  const comunes = {
    medidor: t('medidor'),
    // El tipo de la API es el sufijo de la placa ("1000234-340" -> "340").
    tipo_medidor: `NULLIF(substr(u.placa, instr(u.placa, '-') + 1), u.placa)`,
    direccion: `NULLIF(TRIM(COALESCE(u.calle, '') || ' ' || COALESCE(u.numero, '')), '')`,
    partido: t('localidad'),
    cliente: t('cliente'),
    ruta: t('ruta'),
    secuencia: `CAST(${t('recorrido')} AS REAL)`,
    ciclo: t('ciclo'),
    zona: t('zona'),
    contratista: t('contratista'),
  };
  const cols = [...Object.keys(propios), ...Object.keys(comunes)];
  const exprs = [...Object.values(propios), ...Object.values(comunes)];
  db.prepare(`
    WITH u AS (
      SELECT * FROM (
        SELECT r.*, ROW_NUMBER() OVER (PARTITION BY placa ORDER BY fecha_hora DESC, rowid DESC) AS n
        FROM reporte_lecturas r WHERE placa IS NOT NULL AND placa <> '' ${soloDe(placas, 'placa')}
      ) WHERE n = 1
    ),
    coord AS (
      SELECT placa, lat, lng, fecha_hora FROM (
        SELECT placa, CAST(latitud AS REAL) AS lat, CAST(longitud AS REAL) AS lng, fecha_hora,
               ROW_NUMBER() OVER (PARTITION BY placa ORDER BY fecha_hora DESC, rowid) AS n
        FROM reporte_lecturas
        WHERE CAST(latitud AS REAL) BETWEEN -56 AND -21 AND CAST(longitud AS REAL) BETWEEN -74 AND -53 ${soloDe(placas, 'placa')}
      ) WHERE n = 1
    )
    INSERT INTO padron (placa, ${cols.join(', ')}, latitud, longitud, fecha_coordenada, primera_vez)
    SELECT u.placa, ${exprs.join(', ')}, c.lat, c.lng, c.fecha_hora, ?1
    FROM u LEFT JOIN coord c ON c.placa = u.placa
    WHERE true
    ON CONFLICT (placa) DO UPDATE SET
      ${Object.keys(propios).map((d) => `${d} = COALESCE(excluded.${d}, padron.${d})`).join(',\n      ')},
      ${Object.keys(comunes).map((d) => `${d} = COALESCE(padron.${d}, excluded.${d})`).join(',\n      ')},
      ${COORD_SET}
  `).run(ahora);
}

/**
 * Cuantas lecturas tiene cada medidor, la ultima y de que fuente viene. Una
 * misma lectura puede estar en las dos fuentes (la API y el reporte): se
 * cuenta una vez por medidor y minuto.
 */
function totales(db: DatabaseSync, hayApi: boolean, hayReporte: boolean, placas?: string): void {
  const partes: string[] = [];
  if (hayApi) partes.push(`SELECT ${PLACA_API('p')} AS placa, read_at AS cuando FROM pedidos p WHERE read_at IS NOT NULL ${soloDe(placas, PLACA_API('p'))}`);
  if (hayReporte) partes.push(`SELECT placa, fecha_hora AS cuando FROM reporte_lecturas WHERE fecha_hora IS NOT NULL ${soloDe(placas, 'placa')}`);
  if (!partes.length) return;
  db.exec(`
    DROP TABLE IF EXISTS temp.padron_lecturas;
    CREATE TEMP TABLE padron_lecturas AS
      SELECT placa, COUNT(*) AS n, MAX(cuando) AS ultima FROM (
        SELECT placa, substr(cuando, 1, 16) AS minuto, MAX(cuando) AS cuando
        FROM (${partes.join(' UNION ALL ')}) GROUP BY placa, minuto
      ) GROUP BY placa;
    UPDATE padron SET lecturas = l.n, ultima_lectura = l.ultima
      FROM temp.padron_lecturas l WHERE l.placa = padron.placa;
    UPDATE padron SET lecturas = 0 WHERE lecturas IS NULL;
    DROP TABLE temp.padron_lecturas;
  `);
  // De que fuente viene cada medidor.
  db.exec(`
    DROP TABLE IF EXISTS temp.padron_fuentes;
    CREATE TEMP TABLE padron_fuentes (placa TEXT PRIMARY KEY, api INTEGER, reporte INTEGER);
    ${hayApi ? `INSERT INTO temp.padron_fuentes (placa, api, reporte) SELECT DISTINCT ${PLACA_API('p')}, 1, 0 FROM pedidos p WHERE true
                ON CONFLICT (placa) DO UPDATE SET api = 1;` : ''}
    ${hayReporte ? `INSERT INTO temp.padron_fuentes (placa, api, reporte) SELECT DISTINCT placa, 0, 1 FROM reporte_lecturas WHERE placa IS NOT NULL
                    ON CONFLICT (placa) DO UPDATE SET reporte = 1;` : ''}
    UPDATE padron SET fuente = CASE
      WHEN f.api AND f.reporte THEN 'portal y reporte' WHEN f.api THEN 'portal' ELSE 'reporte' END
      FROM temp.padron_fuentes f WHERE f.placa = padron.placa;
    DROP TABLE temp.padron_fuentes;
  `);
}
