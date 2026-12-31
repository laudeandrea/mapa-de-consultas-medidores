import { statSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { readCsv } from './csv.js';
import { abrir, cerrarEscritura, esSqlite, existe } from './sqlite.js';
import { TABLAS } from '@visualizador/shared/motor/analisis';
import { armarCodigos, DIBUJO_EXPLICATIVO } from '@visualizador/shared/motor/codigos';
import type { FilaCodigo } from '@visualizador/shared/motor/codigos';
import { Builder, Dataset } from '@visualizador/shared/motor/dataset';
import type { Fuente } from '@visualizador/shared/motor/motor';
import { TABLA as TABLA_ORDENATIVOS } from '@visualizador/shared/motor/ordenativos';
import { TABLA_REINCIDENTES } from '@visualizador/shared/motor/paquete';
import { HttpError } from '@visualizador/shared/motor/query';
import type {
  CambioRuta,
  CambioRutaRequest,
  CambioRutaResponse,
  CodigosResponse,
  FotoCodigo,
  LecturaMedidor,
} from '@visualizador/shared/contrato';
import { APLICAR_CAMBIOS_RUTA, cambioDe, TABLA_CAMBIOS_RUTA, validarCambioRuta } from '@visualizador/shared/reglas/cambios';

/*
 * Los datos del servidor de la PC: medidores.db (o un CSV) leidos del disco.
 * Es la Fuente del motor (@visualizador/shared, motor/motor.ts) para npm
 * start, y lo usa tambien server/pipeline/publicar.ts para armar lo que se sube a
 * Firebase. Es lo unico que escribe en la base: un cambio de ruta o secuencia
 * hecho a mano (guardarCambioRuta).
 */

/** Carga un archivo: una base SQLite (.db, .sqlite) o un CSV. */
export async function cargarDataset(path: string, table?: string, onProgress?: (rows: number) => void): Promise<Dataset> {
  return esSqlite(path) ? cargarSqlite(path, table, onProgress) : cargarCsv(path, onProgress);
}

async function cargarCsv(path: string, onProgress?: (rows: number) => void): Promise<Dataset> {
  const t0 = Date.now();
  const fileSize = statSync(path).size;
  const b = new Builder(onProgress);
  let first = true;
  const { delimiter } = await readCsv(path, (row) => {
    if (first) {
      first = false;
      b.setHeader(row.map((h) => h.replace(/^\uFEFF/, '')));
      return;
    }
    b.addRow(row);
  });
  const { cols, rowCount, warnings } = b.finish();
  return new Dataset(path, delimiter, cols, rowCount, fileSize, Date.now() - t0, new Date(), warnings);
}

/**
 * Carga una tabla o vista de una base SQLite, por ejemplo la `medidores.db`
 * que arma server/pipeline/extraer-medidores.ts. Sin `table` usa `vista_consulta`
 * (el padron entero, lo que muestra el Mapa) o `vista_medidores` (lo del portal,
 * en una base de antes) si existe, y si no la unica tabla de la base. Con `sql`, el resultado de esa
 * consulta con esos `valores` (para lo que se publica en la pagina web y los ordenativos de un medidor).
 */
export async function cargarSqlite(path: string, table?: string, onProgress?: (rows: number) => void, sql?: string, valores: string[] = []): Promise<Dataset> {
  const t0 = Date.now();
  const fileSize = statSync(path).size;
  const db = await abrir(path);
  // Las vistas ordenan y agrupan cientos de miles de pedidos: en memoria y con
  // mas cache que el de fabrica (2 MB) se leen bastante mas rapido.
  db.exec('PRAGMA temp_store = MEMORY; PRAGMA cache_size = -262144;');
  try {
    const source = table ?? pickTable(db);
    if (!sql && !existe(db, source)) throw new Error(`La base no tiene una tabla o vista llamada "${source}".`);
    const stmt = db.prepare(sql ?? `SELECT * FROM "${source.replace(/"/g, '""')}"`);
    const b = new Builder(onProgress);
    b.setHeader(stmt.columns().map((c) => c.name));
    stmt.setReturnArrays(true);
    for (const row of stmt.iterate(...valores) as Iterable<unknown[]>) {
      b.addRow(row.map((v) => (v === null || v === undefined ? '' : String(v))));
    }
    const { cols, rowCount, warnings } = b.finish();
    const ds = new Dataset(`${path}#${source}`, ';', cols, rowCount, fileSize, Date.now() - t0, new Date(), warnings);
    const formas = readRouteShapes(db);
    ds.routeShapes = formas.todas;
    ds.routeShapesMapa = formas.mapa;
    return ds;
  } finally {
    db.close();
  }
}

/**
 * La forma de cada ruta: la del mapa de My Maps (tabla zonas, npm run zonas).
 * Las armadas con los medidores (tabla zonas_rutas, server/pipeline/zonas-rutas.ts)
 * se siguen armando pero no se muestran: el usuario, 2026-11-17, "volve el mapa
 * como antes porque ahora es horrible". Para volver a usarlas: CON_ZONAS_CALCULADAS.
 */
const CON_ZONAS_CALCULADAS = false;

function readRouteShapes(db: DatabaseSync): { todas: Map<string, number[][]>; mapa: Map<string, number[][]> } {
  const hay = (t: string): boolean => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const leer = (sql: string, juntar: boolean, shapes: Map<string, number[][]>): void => {
    for (const r of db.prepare(sql).all() as Array<{ ruta: string; poligonos: string }>) {
      try {
        const rings = (JSON.parse(r.poligonos) as number[][]).filter((g) => g.length >= 6);
        // Una ruta puede tener mas de un poligono en el mapa de My Maps: se juntan.
        shapes.set(r.ruta, juntar ? [...(shapes.get(r.ruta) ?? []), ...rings] : rings);
      } catch {
        /* poligono ilegible: la ruta se dibuja con sus lecturas */
      }
    }
  };
  const mapa = new Map<string, number[][]>();
  if (hay('zonas')) leer("SELECT ruta, poligonos FROM zonas WHERE tipo = 'ruta' AND ruta IS NOT NULL", true, mapa);
  const todas = new Map(mapa);
  if (CON_ZONAS_CALCULADAS && hay('zonas_rutas')) leer('SELECT ruta, poligonos FROM zonas_rutas', false, todas);
  return { todas, mapa };
}

/** Vista preferida de la base de medidores, o la unica tabla que haya. */
function pickTable(db: DatabaseSync): string {
  const names = (
    db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'").all() as Array<{
      name: string;
    }>
  ).map((r) => r.name);
  if (names.includes('vista_consulta')) return 'vista_consulta';
  if (names.includes('vista_medidores')) return 'vista_medidores';
  if (names.length === 1) return names[0]!;
  throw new Error(`La base tiene varias tablas; indica cual con --tabla: ${names.join(', ')}`);
}

/** Las tablas de analisis que tiene la base. */
export async function tablasDisponibles(path: string): Promise<string[]> {
  const db = await abrir(path);
  try {
    return TABLAS.filter((t) => existe(db, t));
  } finally {
    db.close();
  }
}

/** Si la base tiene los ordenativos del reporte mensual (se importo algun reporte). */
export async function hayOrdenativos(path: string): Promise<boolean> {
  const db = await abrir(path);
  try {
    return existe(db, TABLA_ORDENATIVOS);
  } finally {
    db.close();
  }
}

/** El catalogo de codigos de ordenativos (npm run codigos), o null si la base no lo tiene. */
export async function leerCodigos(path: string): Promise<CodigosResponse | null> {
  const db = await abrir(path);
  try {
    if (!existe(db, 'codigos_ordenativos')) return null;
    const veces = new Map<string, number>();
    if (existe(db, 'ordenativos')) {
      const filas = db
        .prepare("SELECT printf('%02d', CAST(ordenativo AS INTEGER)) AS codigo, count(*) AS n FROM ordenativos GROUP BY 1")
        .all() as Array<{ codigo: string; n: number }>;
      for (const r of filas) veces.set(r.codigo, Number(r.n));
    }
    // Una base de antes no tiene la columna de los agregados (ni la de los que ya no se usan).
    const columnas = new Set((db.prepare('PRAGMA table_info(codigos_ordenativos)').all() as Array<{ name: string }>).map((c) => c.name));
    const conAgregados = columnas.has('agregado');
    // El manual de procedimiento (npm run codigos -- --manual), si se cargo.
    const conManual = existe(db, 'manual_codigos');
    const filas = db
      .prepare(
        `SELECT codigo, descripcion, titulo, texto, fuente, ${conAgregados ? 'agregado' : 'NULL AS agregado'}, ${columnas.has('no_vigente') ? 'no_vigente' : 'NULL AS no_vigente'},
                ${conManual ? '(SELECT m.texto FROM manual_codigos m WHERE m.codigo = c.codigo)' : 'NULL'} AS manual
         FROM codigos_ordenativos c`,
      )
      .all() as unknown as FilaCodigo[];
    const meta = (clave: string): string =>
      existe(db, 'meta') ? ((db.prepare('SELECT value FROM meta WHERE key = ?').get(clave) as { value?: string } | undefined)?.value ?? '') : '';
    // Cuantas fotos de ejemplo de la minuta tiene cada codigo (las fotos, aparte: fotosDeCodigo).
    const fotos = new Map<string, number>();
    // Y cuantas son dibujos explicativos del manual (van entre las fotos de su codigo, en la pestana Ordenativos).
    const dibujos = new Map<string, number>();
    if (existe(db, TABLA_FOTOS)) {
      for (const r of db.prepare(`SELECT codigo, count(*) AS n FROM ${TABLA_FOTOS} GROUP BY codigo`).all() as Array<{ codigo: string; n: number }>) fotos.set(r.codigo, Number(r.n));
      const conGrupo = (db.prepare(`PRAGMA table_info(${TABLA_FOTOS})`).all() as Array<{ name: string }>).some((c) => c.name === 'grupo');
      if (conGrupo) {
        for (const r of db.prepare(`SELECT codigo, count(*) AS n FROM ${TABLA_FOTOS} WHERE grupo = ? GROUP BY codigo`).all(DIBUJO_EXPLICATIVO) as Array<{ codigo: string; n: number }>) {
          dibujos.set(r.codigo, Number(r.n));
        }
      }
    }
    const manual = conManual && meta('manual_nombre') ? { nombre: meta('manual_nombre'), glosarioJson: meta('manual_glosario'), fecha: meta('manual_fecha') } : null;
    return armarCodigos(filas, veces, meta('minuta_criterios'), meta('criterios_agregados'), fotos, manual, dibujos);
  } finally {
    db.close();
  }
}

/** Las fotos de ejemplo de cada codigo, sacadas de la minuta y de las auditorias internas (npm run codigos). */
export const TABLA_FOTOS = 'fotos_codigos';

/**
 * Las fotos de ejemplo de un codigo, en el orden de la minuta y despues las de las auditorias
 * (su orden empieza en 1001; vacio si la base no las tiene),
 * con su grupo y su epigrafe si los tienen (una base de antes del 2026-10-07 no trae esas columnas).
 */
export async function fotosDeCodigo(path: string, codigo: string): Promise<FotoCodigo[]> {
  const db = await abrir(path);
  try {
    if (!existe(db, TABLA_FOTOS)) return [];
    const columnas = new Set((db.prepare(`PRAGMA table_info(${TABLA_FOTOS})`).all() as Array<{ name: string }>).map((c) => c.name));
    const textos = columnas.has('epigrafe') ? 'grupo, epigrafe' : "'' AS grupo, '' AS epigrafe";
    const filas = db.prepare(`SELECT tipo, ancho, alto, datos, ${textos} FROM ${TABLA_FOTOS} WHERE codigo = ? ORDER BY orden`).all(codigo) as Array<{
      tipo: string;
      ancho: number;
      alto: number;
      datos: Uint8Array;
      grupo: string | null;
      epigrafe: string | null;
    }>;
    return filas.map((f) => ({
      tipo: f.tipo,
      ancho: Number(f.ancho),
      alto: Number(f.alto),
      datos: Buffer.from(f.datos).toString('base64'),
      ...(f.grupo ? { grupo: f.grupo } : {}),
      ...(f.epigrafe ? { epigrafe: f.epigrafe } : {}),
    }));
  } finally {
    db.close();
  }
}

/** El dia de la visita mas nueva con lector ('' si no hay ninguna); null si la base no tiene las lecturas armadas (lecturas_todas). */
export async function ultimaVisita(path: string): Promise<string | null> {
  const db = await abrir(path);
  try {
    if (!existe(db, 'lecturas_todas')) return null;
    return (db.prepare("SELECT max(dia) AS dia FROM lecturas_todas WHERE lector <> ''").get() as { dia: string | null }).dia ?? '';
  } finally {
    db.close();
  }
}

/**
 * La consulta del historial de las fichas que se publica: las visitas con
 * lector desde un dia (?1), cada una con sus codigos de ordenativos. Son la
 * mitad de la base: recorre las dos tablas de corrido (NOT INDEXED) y las junta
 * en memoria; buscar los codigos de cada visita por el indice, con la base
 * recien abierta, tardaba mas de 7 minutos en lugar de 1. Por medidor, cada
 * ficha pesa entre 10 y 18 % menos que por lector.
 */
export function consultaHistorial(db: DatabaseSync, donde = 'TRUE'): string {
  const conOrdenativos = existe(db, 'ordenativos');
  return `SELECT l.lector, l.dia, l.hora, l.placa, l.con_valor, l.actividad, ${modoDe(db)} AS modo, ${conOrdenativos ? 'o.ordenativos' : 'NULL AS ordenativos'}
          FROM lecturas_todas l NOT INDEXED
          ${conOrdenativos ? `LEFT JOIN (SELECT placa, fecha_lectura, hora_lectura, group_concat(ordenativo, ' · ' ORDER BY rowid) AS ordenativos
                     FROM ordenativos NOT INDEXED WHERE fecha_lectura >= ?1 GROUP BY placa, fecha_lectura, hora_lectura) o
            ON o.placa = l.placa AND o.fecha_lectura = l.dia AND o.hora_lectura = l.hora` : ''}
          WHERE l.lector <> '' AND l.dia >= ?1 AND ${donde} ORDER BY l.placa, l.dia, l.hora, l.actividad`;
}

/** El historial de las fichas que se publica: las visitas con lector desde ese dia. */
export async function cargarHistorial(path: string, desde: string): Promise<Dataset> {
  const db = await abrir(path);
  let sql: string;
  try {
    sql = consultaHistorial(db);
  } finally {
    db.close();
  }
  return cargarSqlite(path, 'historial', undefined, sql, [desde]);
}

/**
 * Los reincidentes que ven los lectores (TABLA_REINCIDENTES): los medidores con mas de una visita sin lectura desde ese
 * dia y las fechas (AAAA-MM-DD) de esas visitas, nada mas. Salen de medidores_problema (que cuenta mas meses): asi se
 * buscan solo esos medidores y un lector no ve ninguno que un supervisor no vea.
 */
export async function cargarReincidentes(path: string, desde: string): Promise<Dataset> {
  const sql = `SELECT placa, count(*) AS veces, group_concat(dia, ' · ' ORDER BY dia) AS fechas
    FROM (SELECT DISTINCT placa, dia, hora FROM lecturas_todas
          WHERE placa IN (SELECT placa FROM medidores_problema) AND con_valor = 0 AND dia >= ?)
    GROUP BY placa HAVING count(*) > 1 ORDER BY placa`;
  return cargarSqlite(path, TABLA_REINCIDENTES, undefined, sql, [desde]);
}

/** De esas visitas (las cargadas desde la pagina), las que la base todavia no tiene, por la misma clave que claveVisita. */
export async function visitasQueFaltan<V extends { placa: string; dia: string; hora: string; actividad: string }>(path: string, visitas: V[]): Promise<V[]> {
  const db = await abrir(path);
  try {
    const esta = db.prepare(
      "SELECT 1 FROM lecturas_todas WHERE placa = ? AND dia = ? AND ifnull(hora, '') = ? AND ifnull(actividad, '') = ? AND lector <> '' LIMIT 1",
    );
    return visitas.filter((v) => !esta.get(v.placa, v.dia, v.hora, v.actividad));
  } finally {
    db.close();
  }
}

/** El modo de lectura de cada visita (I: cerrada con imposibilidad de lectura); una base de antes no lo tiene. */
const modoDe = (db: DatabaseSync): string =>
  db.prepare("SELECT 1 FROM pragma_table_info('lecturas_todas') WHERE name = 'modo'").get() ? 'l.modo' : 'NULL';

/** Las visitas a un medidor (por placa), de la mas nueva a la mas vieja, hasta 100. */
export async function lecturasDe(path: string, placa: string): Promise<LecturaMedidor[]> {
  const db = await abrir(path);
  try {
    if (!existe(db, 'lecturas_todas')) return [];
    const hayOrd = existe(db, 'ordenativos');
    const filas = db
      .prepare(
        `SELECT l.dia, l.hora, l.lector, l.con_valor, l.actividad, ${modoDe(db)} AS modo,
                ${hayOrd ? `(SELECT group_concat(o.ordenativo, ' · ') FROM ordenativos o
                             WHERE o.placa = l.placa AND o.fecha_lectura = l.dia AND o.hora_lectura = l.hora)` : 'NULL'} AS ordenativos
         FROM lecturas_todas l WHERE l.placa = ? ORDER BY l.dia DESC, l.hora DESC LIMIT 100`,
      )
      .all(placa) as Array<Record<string, string | number | null>>;
    return filas.map((f) => ({
      dia: String(f['dia'] ?? ''),
      hora: String(f['hora'] ?? ''),
      lector: String(f['lector'] ?? ''),
      conValor: f['con_valor'] === 1,
      actividad: String(f['actividad'] ?? ''),
      ordenativos: String(f['ordenativos'] ?? ''),
      modo: String(f['modo'] ?? ''),
    }));
  } finally {
    db.close();
  }
}

/** Una fila de cambios_ruta como CambioRuta. */
function cambioDeFila(f: Record<string, unknown>): CambioRuta | null {
  return cambioDe({
    placa: f['placa'],
    ruta: f['ruta'],
    secuencia: f['secuencia'],
    nota: f['nota'],
    usuario: f['usuario'],
    cuando: f['cuando'],
    rutaAntes: f['ruta_antes'],
    secuenciaAntes: f['secuencia_antes'],
    deshecho: f['deshecho'],
  });
}

/** Si el padron ya tiene el cambio puesto (o, deshecho, ya no lo tiene). */
function aplicadoEn(db: DatabaseSync, c: CambioRuta | null): boolean {
  if (!c || !db.prepare("SELECT 1 FROM pragma_table_info('padron') WHERE name = 'cambio_a_mano'").get()) return false;
  const p = db.prepare('SELECT CAST(ruta AS TEXT) AS ruta, secuencia, cambio_a_mano FROM padron WHERE placa = ?').get(c.placa) as
    | { ruta: string | null; secuencia: number | null; cambio_a_mano: string | null }
    | undefined;
  if (!p) return false;
  if (c.deshecho) return p.cambio_a_mano === null;
  return p.ruta === c.ruta && (c.secuencia === null || Number(p.secuencia) === c.secuencia) && p.cambio_a_mano !== null;
}

/** El cambio de ruta o secuencia hecho a mano de un medidor (tabla cambios_ruta), si tiene. */
export async function cambioRutaDe(path: string, placa: string): Promise<CambioRutaResponse> {
  const db = await abrir(path);
  try {
    if (!existe(db, 'cambios_ruta')) return { cambio: null, aplicado: false };
    const f = db.prepare('SELECT * FROM cambios_ruta WHERE placa = ?').get(placa) as Record<string, unknown> | undefined;
    const cambio = f ? cambioDeFila(f) : null;
    return { cambio, aplicado: aplicadoEn(db, cambio) };
  } finally {
    db.close();
  }
}

/**
 * Guarda (o deshace) un cambio de ruta o secuencia hecho a mano y lo pone en
 * el padron en el momento (APLICAR_CAMBIOS_RUTA): en la PC se ve al Recargar.
 * Las formas de las rutas se rehacen en el proximo rearmado (o con npm run
 * poligonos). Lo unico que escribe en la base desde el visualizador. `cuando` y `usuario`: los de un cambio que viene de
 * la pagina web (npm run publicar); si no, ahora y "PC".
 */
export async function guardarCambioRuta(path: string, req: CambioRutaRequest, de?: { cuando: string; usuario: string }): Promise<CambioRutaResponse> {
  let v: CambioRutaRequest;
  try {
    v = validarCambioRuta(req);
  } catch (err) {
    throw new HttpError(400, (err as Error).message);
  }
  const db = await abrir(path, false);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    if (!existe(db, 'padron')) throw new HttpError(404, 'La base no tiene el padrón de medidores.');
    const p = db.prepare('SELECT CAST(ruta AS TEXT) AS ruta, secuencia FROM padron WHERE placa = ?').get(v.placa) as { ruta: string | null; secuencia: number | null } | undefined;
    if (!p) throw new HttpError(404, `El medidor ${v.placa} no está en el padrón.`);
    db.exec(TABLA_CAMBIOS_RUTA);
    if (!db.prepare("SELECT 1 FROM pragma_table_info('padron') WHERE name = 'cambio_a_mano'").get()) db.exec('ALTER TABLE padron ADD COLUMN cambio_a_mano');
    const cuando = de?.cuando ?? new Date().toISOString();
    const usuario = de?.usuario ?? 'PC';
    const antes = db.prepare('SELECT * FROM cambios_ruta WHERE placa = ?').get(v.placa) as Record<string, unknown> | undefined;
    db.exec('BEGIN');
    try {
      if (v.deshacer) {
        if (!antes) throw new HttpError(404, 'Ese medidor no tiene un cambio hecho a mano.');
        db.prepare('UPDATE cambios_ruta SET deshecho = 1, cuando = ?, usuario = ? WHERE placa = ?').run(cuando, usuario, v.placa);
      } else {
        // Lo de antes: lo que decia el padron sin el cambio (si ya tenia uno, lo de antes de ese).
        const rutaAntes = antes && Number(antes['deshecho']) === 0 ? String(antes['ruta_antes'] ?? '') : (v.rutaAntes || String(p.ruta ?? ''));
        const secAntes = antes && Number(antes['deshecho']) === 0 ? (antes['secuencia_antes'] as number | null) : (v.secuenciaAntes ?? p.secuencia ?? null);
        db.prepare(
          `INSERT INTO cambios_ruta (placa, ruta, secuencia, nota, usuario, cuando, ruta_antes, secuencia_antes, deshecho)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
           ON CONFLICT (placa) DO UPDATE SET ruta = excluded.ruta, secuencia = excluded.secuencia, nota = excluded.nota, usuario = excluded.usuario,
             cuando = excluded.cuando, ruta_antes = excluded.ruta_antes, secuencia_antes = excluded.secuencia_antes, deshecho = 0`,
        ).run(v.placa, v.ruta, v.secuencia, v.nota || null, usuario, cuando, rutaAntes, secAntes);
      }
      db.exec(APLICAR_CAMBIOS_RUTA);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const f = db.prepare('SELECT * FROM cambios_ruta WHERE placa = ?').get(v.placa) as Record<string, unknown>;
    const cambio = cambioDeFila(f);
    return { cambio, aplicado: aplicadoEn(db, cambio) };
  } finally {
    cerrarEscritura(db);
  }
}

/** Abre un archivo como Fuente del motor: la vista principal cargada y lo demas a pedido. */
export async function abrirFuente(path: string, table?: string, onProgress?: (rows: number) => void): Promise<Fuente> {
  const principal = await cargarDataset(path, table, onProgress);
  if (!esSqlite(path)) {
    const sinBase = (): never => {
      throw new HttpError(404, 'Un CSV no tiene análisis ni ordenativos.');
    };
    return {
      principal,
      tablas: [],
      hayOrdenativos: false,
      codigos: null,
      leerAnalisis: async () => sinBase(),
      leerOrdenativos: async () => sinBase(),
      lecturas: async () => [],
    };
  }
  // Lo que no se puede leer no frena lo demas, pero se avisa: en la consola (motor.ts) y en la pagina (meta.warnings).
  const oAvisar = <T>(que: string, siNo: T) => (err: unknown): T => {
    principal.warnings.push(`No se pudo leer ${que} de la base: ${(err as Error).message}`);
    return siNo;
  };
  const [tablas, ord, codigos] = await Promise.all([
    tablasDisponibles(path).catch(oAvisar('el análisis', [])),
    hayOrdenativos(path).catch(oAvisar('los ordenativos', false)),
    leerCodigos(path).catch(oAvisar('el catálogo de códigos', null)),
  ]);
  return {
    principal,
    tablas,
    hayOrdenativos: ord,
    codigos,
    leerAnalisis: (tabla) => cargarSqlite(path, tabla),
    leerOrdenativos: async () => {
      const t0 = Date.now();
      console.log('Cargando los ordenativos del reporte mensual...');
      const ds = await cargarSqlite(path, TABLA_ORDENATIVOS);
      console.log(`Listo: ${ds.rowCount.toLocaleString('es-AR')} ordenativos en ${((Date.now() - t0) / 1000).toFixed(1)}s.`);
      return ds;
    },
    // La ficha de un medidor lee solo los suyos (indice por placa): cargarlos todos, 4,2 millones, frenaba el servidor 20 segundos.
    ordenativosDe: (placa) => cargarSqlite(path, TABLA_ORDENATIVOS, undefined, `SELECT * FROM "${TABLA_ORDENATIVOS}" WHERE placa = ?`, [placa]),
    guardarCambioRuta: (req) => guardarCambioRuta(path, req),
    cambioRutaDe: (placa) => cambioRutaDe(path, placa),
    lecturas: (placa) => lecturasDe(path, placa),
    fotosDe: (codigo) => fotosDeCodigo(path, codigo),
  };
}
