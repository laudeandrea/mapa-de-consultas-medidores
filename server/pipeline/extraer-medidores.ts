// extraer-medidores.ts
//
// Recorre el Portal de Lecturas (rutas -> pedidos de lectura) y guarda todo en
// una base SQLite local (medidores.db) con tres partes:
//
//   rutas      una fila por instancia de ruta: el mismo numero de ruta
//              (external_id) aparece una vez por ciclo y por tipo (P lectura,
//              R revisita), cada una con su id. Zona, contratista, lector...
//   pedidos    una fila por pedido de lectura. Un mismo medidor puede tener
//              varios: la lectura del ciclo y las vueltas a calle cuando no se
//              pudo leer. Mes a mes se acumula el historial.
//   padron     (tabla) el padron de medidores: una fila por medidor, con sus
//              datos (direccion, cliente, ruta, secuencia...) y la ultima
//              coordenada conocida. Nunca se borra: cada corrida agrega los
//              medidores nuevos y actualiza los que ya estaban. Tambien lo
//              alimenta el reporte mensual (ver padron.ts).
//   medidores  (vista) una fila por medidor, unico, con los datos de su pedido
//              mas reciente y los de su ruta.
//
// La "lupa" de un numero de ruta devuelve los pedidos de todas sus instancias
// abiertas, asi que se pide una sola vez por numero; cada pedido indica a que
// instancia pertenece (routes_to_read_id).
//
// Cada corrida actualiza sin duplicar (upsert por id de ruta y de pedido). El
// visualizador abre medidores.db directamente. Para ver todo lo de un medidor:
// npm run medidor -- <numero>
//
// Trafico: para no cargar el portal, los pedidos van de a uno, con una pausa
// al azar de 3 a 7 segundos entre cada uno, y solo se abre la lupa de las rutas
// que cambiaron desde la corrida anterior (el listado de rutas trae cuantos
// pedidos tiene cada una, cuantos terminaron, estado, lector y fechas; si nada
// de eso cambio, se reutiliza lo guardado). La primera corrida pide todas.
//
// Usa el SQLite que ya trae Node (node:sqlite), asi que no hace falta
// instalar nada. Requiere Node 22.13+ (probado con 24).
//
// El token NUNCA va escrito en este archivo. Va en un archivo .env en la raiz
// del proyecto (ya esta en .gitignore), junto con el Utility-ID que manda el
// portal (los dos salen de los encabezados de cualquier pedido en DevTools):
//
//   PORTAL_TOKEN=tu_token_aca
//   PORTAL_UTILITY_ID=el_numero_de_utility_id
//
// y se corre asi:
//
//   npm run extraer
//
// Opciones:
//
//   --todo       vuelve a abrir la lupa de todas las rutas, aunque no cambiaron
//   --solo-nuevas  abre la lupa solo de los numeros de ruta que nunca se
//                trajeron (sin pedidos en la base) o que estan incompletos (el
//                listado dice mas medidores de ciclo que los que hay en la
//                base: se trajeron cuando solo tenian revisitas abiertas): el
//                listado + una lupa por ruta. De las demas guarda lo que trae el listado
//                (estado, avance, lector: la foto del dia), sin abrir su lupa,
//                asi que sus medidores quedan como en la corrida anterior.
//   --lupas N    con --solo-nuevas, abre como mucho N rutas (el usuario,
//                2026-10-15: "solo las primeras 200 rutas de esas 504"):
//                primero las que no tienen ningun medidor en el padron (rutas
//                nuevas para la pagina), despues las otras nuevas y despues
//                las incompletas, en el orden del listado. Las que no se abren
//                quedan para otra corrida (siguen sin pedidos en la base).
//   --contar     solo el listado de rutas (sin ninguna lupa): dice cuantas
//                rutas activas no estan en la base y cuantos pedidos haria
//                --solo-nuevas. No guarda nada.
//   --vistas     solo rearma las vistas, el padron y los ordenativos, sin llamar a la API
//   --rutas N    procesa solo los primeros N numeros de ruta (para probar)
//
// Para revisar la forma de las respuestas antes de la primera corrida (pide
// una sola ruta y muestra nombres de campos y cantidades, sin datos personales):
//
//   npm run extraer -- --muestra
//
// La base se escribe en la carpeta desde donde se corre.

import { DatabaseSync } from 'node:sqlite';
import type { SQLInputValue, SQLOutputValue, StatementSync } from 'node:sqlite';
import { armarAnalisis } from './analisis.ts';
import { armarOrdenativos } from './ordenativos.ts';
import { actualizarPadron, crearPadron, PLACA_API } from './padron.ts';
import { cerrarBase } from './base.ts';
import { soloOpciones } from './opciones.ts';

// Una opcion mal escrita o sin el -- del medio corta aca (opciones.ts): si se
// ignorara, el comando iria al portal de la distribuidora en vez de quedarse en la base.
const op = soloOpciones('extraer', {
  vistas: { type: 'boolean' },
  todo: { type: 'boolean' },
  muestra: { type: 'boolean' },
  'solo-nuevas': { type: 'boolean' },
  contar: { type: 'boolean' },
  rutas: { type: 'string' },
  lupas: { type: 'string' },
  // Se sacaron el 2026-12-24. Siguen aca para cortar: sin declararlas, `npm run extraer --solo-csv` (sin el --) iria al portal.
  csv: { type: 'boolean' },
  'solo-csv': { type: 'boolean' },
});
if (op.csv || op['solo-csv']) {
  console.error('extraer ya no exporta la base a CSV. No se hizo nada. Lo que se ve en el Mapa se baja en CSV desde el visualizador.');
  process.exit(1);
}
const SOLO_VISTAS = !!op.vistas;
const TODO = !!op.todo;
const MUESTRA = !!op.muestra;
const SOLO_NUEVAS = !!op['solo-nuevas'];
const CONTAR = !!op.contar;
if (SOLO_NUEVAS && TODO) {
  console.error('--solo-nuevas y --todo no van juntos: uno abre solo las rutas nuevas y el otro todas.');
  process.exit(1);
}
// Para probar: procesa solo las primeras N rutas (--rutas 5).
const LIMITE = op.rutas === undefined ? 0 : Number(op.rutas);
if (op.rutas !== undefined && (!Number.isInteger(LIMITE) || LIMITE < 1)) {
  console.error('--rutas N es cuantas rutas procesar (un numero entero mayor que 0).');
  process.exit(1);
}
// Con --solo-nuevas: cuantas rutas abrir como mucho (--lupas 200).
const MAX_LUPAS = op.lupas === undefined ? 0 : Number(op.lupas);
if (op.lupas !== undefined && (!SOLO_NUEVAS || !Number.isInteger(MAX_LUPAS) || MAX_LUPAS < 1)) {
  console.error('--lupas N va con --solo-nuevas, y N es cuantas rutas abrir como mucho (un numero entero mayor que 0).');
  process.exit(1);
}
const DB_PATH = 'medidores.db';

const TOKEN = process.env['PORTAL_TOKEN'];
const UTILITY_ID = process.env['PORTAL_UTILITY_ID'];
if ((!TOKEN || !UTILITY_ID) && !SOLO_VISTAS) {
  console.error('Faltan datos en .env. En la raiz del proyecto tiene que tener estas lineas:');
  console.error('  PORTAL_TOKEN=tu_token');
  console.error('  PORTAL_UTILITY_ID=el_utility_id');
  console.error('Los dos se copian de los encabezados (Authorization y Utility-ID) de un pedido del portal en DevTools.');
  process.exit(1);
}

const BASE = 'https://api.portal-lecturas.example/backoffice_api';
const HEADERS = {
  Authorization: TOKEN ?? '', // tal cual lo manda el portal (copiado del encabezado Authorization)
  'Utility-ID': UTILITY_ID ?? '',
  Accept: 'application/json',
  Origin: 'https://portal-lecturas.example',
  Referer: 'https://portal-lecturas.example/',
};

// Ajusta estos filtros si tu vista en el portal usa otros (Ciclo, Zona, etc.)
// Los que aparecian en la captura por defecto eran regular + telemetry, activos.
const LIST_QS = 'show_filters=true&assignment_type[]=regular&assignment_type[]=telemetry&life_cycle[]=active';
const DETAIL_QS = 'assignment_type[]=regular&assignment_type[]=telemetry';

const PAGE_SIZE = 100; // mas grande = menos pedidos para la lista de rutas
// Pausa entre pedidos, al azar dentro de este rango: pocos pedidos por minuto,
// para que la carga sobre el servidor sea minima.
const PAUSA_MIN_MS = 3000;
const PAUSA_MAX_MS = 7000;
const REINTENTOS = 3; // ante 429, 5xx o corte de red

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
const pausa = () => sleep(PAUSA_MIN_MS + Math.random() * (PAUSA_MAX_MS - PAUSA_MIN_MS));

class TokenVencido extends Error {}

/** Una ruta como la trae la API (el listado); los campos sin columna propia van a `extra`. */
type RutaApi = { id: number; external_id?: string | number | null; [campo: string]: unknown };
/** Un pedido de lectura como lo trae la API (la lupa de una ruta). */
type PedidoApi = { id?: number | null; meter_number?: string | number | null; related_photos?: unknown; [campo: string]: unknown };
/** El listado de rutas, una pagina. */
type Paginas = { total_pages?: number };
type ListadoRutas = { routes?: RutaApi[]; metadata?: { pages_information?: Paginas }; pages_information?: Paginas };
/** La lupa de una ruta. */
type DetalleRuta = { read_requests?: PedidoApi[]; total_read_requests?: number | null };
/** Una fila para guardar (los nombres de columna son los de la API). */
type FilaSql = Record<string, SQLInputValue>;

// ---------- esquema ----------

// Campos de la API que van a columnas propias. Lo que no este aca se guarda
// igual, en la columna `extra` como JSON, para no perder nada si la API suma
// campos nuevos.
const CAMPOS_RUTA = [
  'external_id', 'read_cycle', 'route_type', 'zone_name', 'zone_code', 'contractor', 'density', 'risk',
  'district', 'city', 'status', 'assigned_to', 'assigned_to_id', 'future_assigned_to',
  'future_assigned_to_id', 'assignment_status', 'assignment_type', 'life_cycle', 'cycle_end_date',
  'finished_at', 'prorogued', 'telemetry', 'qa_campaign_id', 'mechanical_meters',
  'electronic_t1_meters', 'electronic_t2_t3_meters', 'total_read_requests',
  'finished_read_requests', 'received_meters', 'programmed_meters', 'transmitted_meters',
  'managed_meters',
];

const CAMPOS_PEDIDO = [
  'meter_number', 'routes_to_read_id', 'read_sequence', 'meter_type', 'address', 'city',
  'client_name', 'client_number', 'meter_location', 'request_type', 'request_type_label',
  'status', 'read_cycle', 'read_latitude', 'read_longitude', 'read_at', 'assigned_to',
  'assigned_to_id', 'future_assigned_to', 'future_assigned_to_id', 'assignment_status',
  'probe_identifier', 'probe_firmware_version', 'device_identifier', 'has_observations',
  'has_related_pictures',
];

function openDb() {
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');

  // Base de una version anterior del script (una tabla plana "medidores"):
  // se descarta, porque la corrida siguiente vuelve a traer todo.
  const vieja = db.prepare("SELECT type FROM sqlite_master WHERE name = 'medidores'").get() as { type: string } | undefined;
  if (vieja?.type === 'table') db.exec('DROP TABLE medidores;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS rutas (
      id          INTEGER PRIMARY KEY,
      ${CAMPOS_RUTA.map((c) => `${c}`).join(',\n      ')},
      extra       TEXT,
      corrida     TEXT,
      actualizado TEXT
    );
    CREATE TABLE IF NOT EXISTS pedidos (
      id                INTEGER PRIMARY KEY,
      route_external_id TEXT,
      ${CAMPOS_PEDIDO.map((c) => `${c}`).join(',\n      ')},
      fotos       INTEGER,
      extra       TEXT,
      corrida     TEXT,
      actualizado TEXT
    );
    CREATE INDEX IF NOT EXISTS pedidos_medidor ON pedidos (meter_number);
    CREATE INDEX IF NOT EXISTS pedidos_ruta ON pedidos (route_external_id);
    CREATE INDEX IF NOT EXISTS rutas_numero ON rutas (external_id);
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);
  // Padron de medidores (padron.ts), antes de las vistas que lo usan.
  crearPadron(db);

  // El reporte mensual o diario (npm run importar) puede tener lecturas de
  // despues de la ultima corrida: un medidor que la API dio sin leer y que se
  // leyo mas tarde (con valor) figura como leido, con esa fecha. Solo si la
  // lectura es posterior a la corrida en que se bajo el pedido, asi nunca
  // pisa algo mas nuevo de la API.
  const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  const valores = ['kwh', 'kvarh', 'kwh2', 'kwh_punta'].filter((c) => cols('reporte_lecturas').includes(c));
  const tarde = valores.length
    ? `LEFT JOIN (
         SELECT r.placa, MAX(r.fecha_hora) AS cuando FROM reporte_lecturas r
         WHERE COALESCE(${valores.map((c) => `r.${c}`).join(', ')}) IS NOT NULL AND r.fecha_hora IS NOT NULL
         GROUP BY r.placa
       ) rl ON rl.placa = m.placa AND COALESCE(m.status, '') <> 'finished'
               AND julianday(rl.cuando) > julianday(m.corrida)`
    : 'LEFT JOIN (SELECT NULL AS cuando) rl ON 0';

  db.exec(`
    -- Un medidor por fila: su pedido mas reciente (el de id mas alto de la
    -- ultima corrida en que aparecio), este leido o no: si tiene una revisita
    -- pendiente, esa es su situacion actual. Va con los datos de su ruta. Si la
    -- instancia del pedido no vino en el listado (por ejemplo, un ciclo ya
    -- cerrado), se toma la instancia mas nueva del mismo numero de ruta. El
    -- medidor es numero y tipo (la placa): el mismo numero puede ser de dos
    -- medidores distintos, de otro tipo y en otra direccion.
    DROP VIEW IF EXISTS medidores;
    CREATE VIEW medidores AS
    WITH ruta_ultima AS (
      SELECT * FROM (
        SELECT r.*, ROW_NUMBER() OVER (
          PARTITION BY r.external_id ORDER BY r.cycle_end_date DESC, r.id DESC
        ) AS n_ruta
        FROM rutas r
      ) WHERE n_ruta = 1
    ),
    orden AS (
      SELECT p.*,
             ROW_NUMBER() OVER (
               PARTITION BY p.meter_number, p.meter_type
               ORDER BY p.corrida DESC, p.id DESC
             ) AS n,
             COUNT(*) OVER (PARTITION BY p.meter_number, p.meter_type, p.corrida) AS pedidos_corrida,
             COUNT(*) OVER (PARTITION BY p.meter_number, p.meter_type) AS pedidos_historial,
             MAX(p.corrida) OVER (PARTITION BY p.meter_number, p.meter_type) AS ultima_corrida_medidor
      FROM pedidos p
    )
    SELECT o.*, ${PLACA_API('o')} AS placa,
           COALESCE(r.zone_name, u.zone_name) AS zone_name,
           COALESCE(r.zone_code, u.zone_code) AS zone_code,
           COALESCE(r.contractor, u.contractor) AS contractor,
           COALESCE(r.district, u.district) AS district,
           COALESCE(r.city, u.city) AS ruta_city,
           COALESCE(r.density, u.density) AS density,
           COALESCE(r.risk, u.risk) AS risk,
           COALESCE(r.route_type, u.route_type) AS route_type,
           COALESCE(r.status, u.status) AS ruta_status,
           COALESCE(r.assigned_to, u.assigned_to) AS ruta_lector,
           COALESCE(r.cycle_end_date, u.cycle_end_date) AS cycle_end_date,
           COALESCE(r.telemetry, u.telemetry) AS telemetry,
           COALESCE(r.prorogued, u.prorogued) AS prorogued
    FROM orden o
    LEFT JOIN rutas r ON r.id = o.routes_to_read_id
    LEFT JOIN ruta_ultima u ON u.external_id = o.route_external_id
    WHERE o.n = 1;

    -- Los pedidos del portal como los muestra el visualizador: nombres en
    -- castellano y latitud/longitud, que el mapa reconoce solo.
    DROP VIEW IF EXISTS vista_medidores;
    CREATE VIEW vista_medidores AS
    SELECT m.meter_number AS medidor, m.placa, m.meter_type AS tipo_medidor, m.address AS direccion,
           COALESCE(m.city, m.ruta_city) AS localidad, m.district AS partido,
           m.client_name AS cliente, m.client_number AS nro_cliente,
           m.route_external_id AS ruta, m.routes_to_read_id AS id_ruta,
           m.read_sequence AS orden, m.read_cycle AS ciclo,
           m.cycle_end_date AS fin_ciclo, m.zone_name AS zona, m.zone_code AS cod_zona,
           m.contractor AS contratista, m.assigned_to AS lector, m.route_type AS tipo_ruta,
           ${estado('m.ruta_status')} AS estado_ruta, m.density AS densidad,
           ${siNo('m.risk')} AS riesgo, ${siNo('m.telemetry')} AS telemetria,
           CASE WHEN rl.cuando IS NOT NULL THEN 'Completado' ELSE ${estado('m.status')} END AS estado,
           ${tipoPedido('m')} AS tipo_pedido,
           m.pedidos_corrida AS pedidos_ciclo, m.pedidos_historial,
           COALESCE(m.read_at, rl.cuando) AS fecha_lectura,
           -- Sin leer, el medidor no tiene coordenada propia: va la de su ultima
           -- lectura guardada, si hay (origen_coordenadas lo aclara).
           COALESCE(m.read_latitude, pa.latitud) AS latitud,
           COALESCE(m.read_longitude, pa.longitud) AS longitud,
           CASE WHEN m.read_latitude IS NOT NULL THEN 'lectura'
                WHEN rl.cuando IS NOT NULL AND pa.fecha_coordenada = rl.cuando THEN 'lectura del reporte'
                WHEN pa.latitud IS NOT NULL THEN 'lectura anterior'
           END AS origen_coordenadas,
           m.meter_location AS ubicacion_medidor, m.probe_identifier AS sonda,
           m.probe_firmware_version AS firmware_sonda, m.device_identifier AS dispositivo,
           ${siNo('m.has_observations')} AS observaciones, m.fotos,
           CASE
             WHEN (SELECT value FROM meta WHERE key = 'last_run') IS NULL THEN NULL
             WHEN m.corrida >= (SELECT value FROM meta WHERE key = 'last_run') THEN 'si'
             ELSE 'no'
           END AS en_ultima_corrida,
           -- De donde sale el estado: la API tal cual, y si el reporte lo da leido despues.
           ${estado('m.status')} AS estado_portal,
           rl.cuando AS leido_segun_reporte,
           m.actualizado
    FROM medidores m LEFT JOIN padron pa ON pa.placa = m.placa
    ${tarde};

    -- Todos los pedidos, con el historial de corridas anteriores.
    DROP VIEW IF EXISTS vista_pedidos;
    CREATE VIEW vista_pedidos AS
    SELECT p.id AS id_pedido, p.meter_number AS medidor, ${PLACA_API('p')} AS placa, ${tipoPedido('p')} AS tipo_pedido,
           ${estado('p.status')} AS estado, p.read_at AS fecha_lectura, p.assigned_to AS lector,
           p.route_external_id AS ruta, p.read_cycle AS ciclo,
           COALESCE(r.zone_name, (SELECT u.zone_name FROM rutas u WHERE u.external_id = p.route_external_id
                                  ORDER BY u.cycle_end_date DESC LIMIT 1)) AS zona,
           COALESCE(r.district, (SELECT u.district FROM rutas u WHERE u.external_id = p.route_external_id
                                 ORDER BY u.cycle_end_date DESC LIMIT 1)) AS partido,
           p.city AS localidad, p.address AS direccion, p.client_name AS cliente,
           p.read_latitude AS latitud, p.read_longitude AS longitud,
           ${siNo('p.has_observations')} AS observaciones, p.fotos, p.corrida
    FROM pedidos p LEFT JOIN rutas r ON r.id = p.routes_to_read_id;
  `);
  return db;
}

// ---------- API ----------

async function fetchJson(url: string): Promise<unknown> {
  for (let intento = 1; ; intento++) {
    let res;
    try {
      res = await fetch(url, { headers: HEADERS });
    } catch (err) {
      if (intento > REINTENTOS) throw err;
      await sleep(15000 * intento); // si el servidor se queja, se espera bastante mas
      continue;
    }
    if (res.status === 401) {
      throw new TokenVencido('Token vencido o invalido (401). Volve a loguearte en el portal, copia el token nuevo y actualiza PORTAL_TOKEN en .env.');
    }
    if ((res.status === 429 || res.status >= 500) && intento <= REINTENTOS) {
      await sleep(15000 * intento); // si el servidor se queja, se espera bastante mas
      continue;
    }
    if (!res.ok) {
      const cuerpo = (await res.text().catch(() => '')).slice(0, 300);
      throw new Error(`HTTP ${res.status} en ${url}\n  ${cuerpo}`);
    }
    return res.json();
  }
}

/** Trae todas las rutas (el objeto completo), recorriendo la paginacion. */
async function listarRutas(): Promise<RutaApi[]> {
  const rutas: RutaApi[] = [];
  let page = 1;
  let totalPages = 1;

  do {
    const url = `${BASE}/v2/routes_to_reads?page=${page}&page_size=${PAGE_SIZE}&${LIST_QS}`;
    const data = (await fetchJson(url)) as ListadoRutas;
    for (const r of data.routes ?? []) {
      if (r.external_id) rutas.push(r);
    }
    const pages = data.metadata?.pages_information ?? data.pages_information;
    totalPages = pages?.total_pages ?? page;
    console.log(`Rutas: pagina ${page}/${totalPages} (${rutas.length} acumuladas)`);
    page++;
    await pausa();
  } while (page <= totalPages);

  return rutas;
}

/**
 * Trae los pedidos de una ruta (la "lupa" del portal). La API los devuelve
 * todos juntos, y en total_read_requests dice cuantos deberian ser.
 */
async function pedidosDeRuta(externalId: string): Promise<{ pedidos: PedidoApi[]; esperados: number | null }> {
  const data = (await fetchJson(`${BASE}/v1/routes_to_reads/${externalId}?${DETAIL_QS}`)) as DetalleRuta;
  return {
    pedidos: data.read_requests ?? [],
    esperados: data.total_read_requests ?? null,
  };
}

/** Resume un objeto: nombre y tipo de cada campo; los numeros se muestran. */
function estructura(obj: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj ?? {})) {
    if (typeof v === 'number' || typeof v === 'boolean' || v === null) out[k] = v;
    else if (Array.isArray(v)) out[k] = `[${v.length} elementos]`;
    else out[k] = typeof v;
  }
  return out;
}

/**
 * Pide la primera ruta del listado y muestra la forma de las respuestas, para
 * ver si hay paginacion o algun campo con la cantidad de medidores por ruta.
 */
async function muestra() {
  const lista = (await fetchJson(`${BASE}/v2/routes_to_reads?page=1&page_size=5&${LIST_QS}`)) as ListadoRutas;
  console.log('Listado de rutas, campos de la respuesta:', estructura(lista));
  console.log('pages_information:', lista.metadata?.pages_information ?? lista.pages_information);
  const ruta = lista.routes?.[0];
  if (!ruta) {
    console.log('El listado vino sin rutas: revisar los filtros de LIST_QS.');
    return;
  }
  console.log('Primera ruta, campos:', estructura(ruta));

  const detalle = (await fetchJson(`${BASE}/v1/routes_to_reads/${ruta.external_id}?${DETAIL_QS}`)) as DetalleRuta;
  console.log(`Detalle de la ruta ${ruta.external_id}, campos:`, estructura(detalle));
  const n = detalle.read_requests?.length ?? 0;
  console.log(`read_requests: ${n} pedidos`);
  if (n) console.log('Primer pedido, campos:', estructura(detalle.read_requests?.[0]));
}

// ---------- guardado ----------

/** Valor apto para SQLite: listas y objetos como JSON, booleanos como 1/0. */
function sqlVal(v: unknown): SQLInputValue {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'object') return JSON.stringify(v);
  return v as SQLInputValue;
}

/** Campos de la API que no tienen columna propia, como JSON (o null). */
function extra(obj: Record<string, unknown>, conocidos: Set<string>): string | null {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (!conocidos.has(k)) out[k] = v;
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

function prepararUpserts(db: DatabaseSync): { ruta: StatementSync; pedido: StatementSync } {
  const upsert = (tabla: string, clave: string, cols: string[]) =>
    db.prepare(`
      INSERT INTO ${tabla} (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})
      ON CONFLICT(${clave}) DO UPDATE SET
        ${cols.filter((c) => c !== clave).map((c) => `${c} = excluded.${c}`).join(',\n        ')};
    `);
  return {
    ruta: upsert('rutas', 'id', ['id', ...CAMPOS_RUTA, 'extra', 'corrida', 'actualizado']),
    pedido: upsert('pedidos', 'id', ['id', 'route_external_id', ...CAMPOS_PEDIDO, 'fotos', 'extra', 'corrida', 'actualizado']),
  };
}

const CONOCIDOS_RUTA = new Set(['id', ...CAMPOS_RUTA]);
const CONOCIDOS_PEDIDO = new Set(['id', ...CAMPOS_PEDIDO, 'related_photos']);

type Upserts = ReturnType<typeof prepararUpserts>;

function guardarInstancias(upserts: Upserts, externalId: string, instancias: RutaApi[], corrida: string, now: string): void {
  for (const ruta of instancias) {
    const filaRuta: FilaSql = { id: ruta.id, extra: extra(ruta, CONOCIDOS_RUTA), corrida, actualizado: now };
    for (const c of CAMPOS_RUTA) filaRuta[c] = sqlVal(ruta[c]);
    filaRuta['external_id'] = externalId;
    upserts.ruta.run(filaRuta);
  }
}

// Campos del listado de rutas que cambian cuando cambia algo adentro: si
// ninguno cambio desde la corrida anterior, no hace falta abrir la lupa.
const FIRMA = [
  'total_read_requests', 'finished_read_requests', 'status', 'assigned_to_id', 'assignment_status',
  'finished_at', 'cycle_end_date', 'managed_meters', 'received_meters', 'programmed_meters',
  'transmitted_meters', 'prorogued',
];

/** Verdadero si todas las instancias de la ruta ya estan guardadas y no cambiaron. */
function sinCambios(db: DatabaseSync, externalId: string, instancias: RutaApi[]): boolean {
  const guardadas = new Map(
    db.prepare('SELECT * FROM rutas WHERE external_id = ?').all(externalId).map((r): [SQLOutputValue | undefined, Record<string, SQLOutputValue>] => [r['id'], r]),
  );
  for (const inst of instancias) {
    const g = guardadas.get(inst.id);
    if (!g) return false;
    for (const c of FIRMA) if (sqlVal(inst[c]) !== g[c]) return false;
  }
  return !!db.prepare('SELECT 1 FROM pedidos WHERE route_external_id = ? LIMIT 1').get(externalId);
}

/**
 * Ruta sin cambios: no se llama a la API. Se actualizan sus instancias con lo
 * que trajo el listado y sus pedidos pasan a contar como vistos en esta corrida.
 */
function reutilizarRuta(db: DatabaseSync, upserts: Upserts, externalId: string, instancias: RutaApi[], corrida: string): number {
  db.exec('BEGIN');
  try {
    guardarInstancias(upserts, externalId, instancias, corrida, new Date().toISOString());
    const { changes } = db.prepare(`
      UPDATE pedidos SET corrida = ?
      WHERE route_external_id = ?
        AND corrida = (SELECT MAX(corrida) FROM pedidos WHERE route_external_id = ?)
    `).run(corrida, externalId, externalId);
    db.exec('COMMIT');
    return Number(changes);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Verdadero si el numero de ruta ya tiene pedidos guardados (se trajo alguna vez). */
function rutaConocida(db: DatabaseSync, externalId: string): boolean {
  return !!db.prepare('SELECT 1 FROM pedidos WHERE route_external_id = ? LIMIT 1').get(externalId);
}

/**
 * Medidores de ciclo que le faltan a una ruta conocida: una ruta traida cuando
 * solo tenia abiertas revisitas (instancias R) tiene esos pocos medidores pero
 * no los de su ciclo (instancia P). Si hoy el listado trae su instancia P y en
 * la base no hay ningun pedido de una instancia P de esa ruta, faltan los de
 * ese ciclo (lo que dice el listado; dos ciclos abiertos tienen los mismos
 * medidores, por eso el mayor). Los cambios chicos de una ruta ya traida (un
 * medidor que se agrega) los trae la corrida normal.
 */
function medidoresFaltantes(db: DatabaseSync, externalId: string, instancias: RutaApi[]): number {
  const enListado = Math.max(0, ...instancias.filter((r) => r['route_type'] === 'P').map((r) => Number(r['total_read_requests']) || 0));
  if (!enListado) return 0;
  const conCiclo = db.prepare(`
    SELECT 1 FROM pedidos p JOIN rutas r ON r.id = p.routes_to_read_id
    WHERE p.route_external_id = ? AND r.route_type = 'P' LIMIT 1
  `).get(externalId);
  return conCiclo ? 0 : enListado;
}

/** --solo-nuevas y --contar: las rutas del listado a las que hay que abrirles la lupa. */
function rutasParaTraer(db: DatabaseSync, rutas: string[], porNumero: Map<string, RutaApi[]>): { nuevas: string[]; incompletas: string[]; faltantes: number } {
  const nuevas: string[] = [];
  const incompletas: string[] = [];
  let faltantes = 0;
  for (const id of rutas) {
    if (!rutaConocida(db, id)) {
      nuevas.push(id);
      continue;
    }
    const f = medidoresFaltantes(db, id, porNumero.get(id)!);
    if (f > 0) {
      incompletas.push(id);
      faltantes += f;
    }
  }
  return { nuevas, incompletas, faltantes };
}

/**
 * --solo-nuevas, ruta ya conocida: se guarda lo que trajo el listado (para la
 * foto del dia), sin llamar a la API; sus pedidos no se tocan.
 */
function guardarSoloListado(db: DatabaseSync, upserts: Upserts, externalId: string, instancias: RutaApi[], corrida: string): void {
  db.exec('BEGIN');
  try {
    guardarInstancias(upserts, externalId, instancias, corrida, new Date().toISOString());
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Guarda las instancias de un numero de ruta y sus pedidos en una sola transaccion. */
function guardarRuta(db: DatabaseSync, upserts: Upserts, externalId: string, instancias: RutaApi[], pedidos: PedidoApi[], corrida: string): number {
  const now = new Date().toISOString();
  let guardados = 0;
  db.exec('BEGIN');
  try {
    guardarInstancias(upserts, externalId, instancias, corrida, now);

    for (const p of pedidos) {
      if (p.id == null || !p.meter_number) continue; // sin id o sin medidor no hay como guardarlo
      const fila: FilaSql = {
        id: p.id,
        route_external_id: externalId,
        fotos: Array.isArray(p.related_photos) ? p.related_photos.length : null,
        extra: extra(p, CONOCIDOS_PEDIDO),
        corrida,
        actualizado: now,
      };
      for (const c of CAMPOS_PEDIDO) fila[c] = sqlVal(p[c]);
      fila['meter_number'] = String(p.meter_number);
      if (fila['client_number'] != null) fila['client_number'] = String(fila['client_number']);
      upserts.pedido.run(fila);
      guardados++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return guardados;
}

// ---------- los textos de las vistas ----------

/** SQL: 1/0 como si/no. */
function siNo(col: string): string {
  return `CASE ${col} WHEN 1 THEN 'si' WHEN 0 THEN 'no' END`;
}

/**
 * SQL: el estado que manda la API, en castellano (finished -> Completado). En
 * masculino, porque concuerda con "estado"; son las mismas palabras que usa el
 * visualizador (shared/src/motor/dataset.ts). Lo que no este en la lista pasa tal cual.
 */
function estado(col: string): string {
  return `CASE ${col}
            WHEN 'finished' THEN 'Completado'
            WHEN 'in_progress' THEN 'En curso'
            WHEN 'pending' THEN 'Pendiente'
            WHEN 'not_started' THEN 'Sin iniciar'
            WHEN 'assigned' THEN 'Asignado'
            WHEN 'unassigned' THEN 'Sin asignar'
            WHEN 'paused' THEN 'Pausado'
            WHEN 'cancelled' THEN 'Cancelado'
            WHEN 'canceled' THEN 'Cancelado'
            WHEN 'expired' THEN 'Vencido'
            ELSE ${col} END`;
}

/** SQL: "P (cycle)", "R (field_activity)": la letra que usa el portal y el tipo. */
function tipoPedido(t: string): string {
  return `CASE WHEN ${t}.request_type_label IS NOT NULL AND ${t}.request_type IS NOT NULL
            THEN ${t}.request_type_label || ' (' || ${t}.request_type || ')'
            ELSE COALESCE(${t}.request_type_label, ${t}.request_type) END`;
}

/**
 * --contar: con el listado ya bajado, cuantas rutas activas no tienen pedidos
 * en la base, por ciclo, y cuantas de esas ya tienen medidores en el padron
 * (por los reportes). No escribe nada.
 */
function contarNuevas(db: DatabaseSync, todas: string[], porNumero: Map<string, RutaApi[]>, instancias: number): void {
  const { nuevas, incompletas, faltantes } = rutasParaTraer(db, todas, porNumero);
  const rutasPadron = new Set(
    (db.prepare('SELECT DISTINCT CAST(ruta AS TEXT) AS r FROM padron WHERE ruta IS NOT NULL').all() as { r: string }[]).map((f) => f.r),
  );
  let conPadron = 0;
  let medidoresPortal = 0;
  const porCiclo = new Map<string, number>();
  for (const id of nuevas) {
    if (rutasPadron.has(id)) conPadron++;
    const inst = porNumero.get(id)!;
    medidoresPortal += inst.reduce((n, r) => n + (Number(r['total_read_requests']) || 0), 0);
    const ciclo = String(inst[0]?.['read_cycle'] ?? '?');
    porCiclo.set(ciclo, (porCiclo.get(ciclo) ?? 0) + 1);
  }
  const lupas = nuevas.length + incompletas.length;
  const minutos = Math.ceil((lupas * (PAUSA_MIN_MS + PAUSA_MAX_MS)) / 2 / 60000);
  console.log(`Activas hoy en el portal: ${todas.length} numeros de ruta (${instancias} instancias).`);
  console.log(`Ya en la base: ${todas.length - nuevas.length}. Nuevas (sin medidores del portal): ${nuevas.length}` +
    ` (${conPadron} con medidores en el padron por los reportes, ${nuevas.length - conPadron} sin ninguno).`);
  console.log(`Pedidos de lectura que informa el listado en las nuevas: ${medidoresPortal}.`);
  if (nuevas.length) {
    console.log(`Por ciclo: ${[...porCiclo].sort(([a], [b]) => a.localeCompare(b)).map(([c, n]) => `${c} ${n}`).join(' · ')}`);
  }
  console.log(`Incompletas (ya en la base, con menos medidores de ciclo que los del listado): ${incompletas.length}, faltan ${faltantes} medidores.`);
  if (lupas) console.log(`--solo-nuevas haria ${lupas} lupas (unos ${minutos} min) + el listado.`);
  console.log('No se guardo nada.');
}

// ---------- corrida ----------

async function main() {
  if (MUESTRA) {
    await muestra();
    return;
  }
  const db = openDb();
  if (SOLO_VISTAS) {
    // openDb ya rearmo las vistas; el padron se completa con lo que ya hay guardado.
    const nuevos = actualizarPadron(db, new Date().toISOString());
    const { n } = db.prepare('SELECT count(*) AS n FROM padron').get() as { n: number };
    const ordenativos = armarOrdenativos(db);
    const analisis = armarAnalisis(db);
    cerrarBase(db);
    console.log(`Vistas rearmadas en ${DB_PATH}. Padron: ${n} medidores (${nuevos} nuevos).`);
    if (ordenativos !== null) console.log(`Ordenativos por medidor: ${ordenativos}.`);
    if (analisis) console.log(`Analisis: ${Object.entries(analisis).map(([t, n]) => `${t} ${n}`).join(', ')}.`);
    return;
  }
  const upserts = prepararUpserts(db);
  const corrida = new Date().toISOString();
  console.log('Buscando listado de rutas...');
  // Las instancias se agrupan por numero de ruta: la lupa se pide una vez por numero.
  const porNumero = new Map<string, RutaApi[]>();
  for (const r of await listarRutas()) {
    const k = String(r.external_id);
    if (!porNumero.has(k)) porNumero.set(k, []);
    porNumero.get(k)!.push(r);
  }
  const todas = [...porNumero.keys()];
  const rutas = LIMITE > 0 ? todas.slice(0, LIMITE) : todas;
  const instancias = [...porNumero.values()].reduce((n, l) => n + l.length, 0);
  if (CONTAR) {
    contarNuevas(db, todas, porNumero, instancias);
    cerrarBase(db);
    return;
  }
  console.log(`${instancias} instancias de ruta en ${todas.length} numeros de ruta. A procesar: ${rutas.length}`);
  let aTraer: Set<string> | null = null;
  if (SOLO_NUEVAS) {
    const { nuevas, incompletas: sinCiclo, faltantes } = rutasParaTraer(db, rutas, porNumero);
    // Primero las que no tienen ningun medidor en el padron: son las que faltan en la pagina.
    const enPadron = new Set(
      (db.prepare('SELECT DISTINCT CAST(ruta AS TEXT) AS r FROM padron WHERE ruta IS NOT NULL').all() as { r: string }[]).map((f) => f.r),
    );
    const orden = [...nuevas.filter((r) => !enPadron.has(r)), ...nuevas.filter((r) => enPadron.has(r)), ...sinCiclo];
    aTraer = new Set(MAX_LUPAS ? orden.slice(0, MAX_LUPAS) : orden);
    if (MAX_LUPAS && orden.length > MAX_LUPAS) {
      console.log(`Con --lupas ${MAX_LUPAS}: se abren ${aTraer.size} de las ${orden.length} rutas a traer; las otras ${orden.length - aTraer.size} quedan para otra corrida.`);
    }
    // Una lupa por ruta, con la pausa de 3 a 7 s (5 s en promedio) entre cada una.
    const minutos = Math.ceil((aTraer.size * (PAUSA_MIN_MS + PAUSA_MAX_MS)) / 2 / 60000);
    console.log(`Solo rutas nuevas: ${nuevas.length} sin medidores en la base y ${sinCiclo.length} incompletas ` +
      `(faltan ${faltantes} medidores de ciclo): ${aTraer.size} pedidos a la API, unos ${minutos} min; ` +
      `las otras ${rutas.length - aTraer.size} se guardan del listado, sin abrir su lupa.`);
  }

  let procesadas = 0;
  let consultadas = 0;
  let totalPedidos = 0;
  const fallidas: string[] = [];
  const incompletas: string[] = [];
  let cortada = false;
  const progreso = () => {
    if (procesadas % 20 === 0 || procesadas === rutas.length) {
      console.log(
        `Rutas: ${procesadas}/${rutas.length} (${consultadas} consultadas a la API, ` +
          `${procesadas - consultadas} ${aTraer ? 'sin abrir' : 'sin cambios'}) · pedidos: ${totalPedidos}`,
      );
    }
  };

  for (const id of rutas) {
    const instanciasRuta = porNumero.get(id)!;
    if (aTraer && !aTraer.has(id)) {
      guardarSoloListado(db, upserts, id, instanciasRuta, corrida);
      procesadas++;
      progreso();
      continue; // sin pedido a la API, sin pausa
    }
    // Con --solo-nuevas, una ruta a traer se abre aunque el listado no haya
    // cambiado: una incompleta pudo quedar guardada del listado en una corrida
    // anterior con --solo-nuevas, y sinCambios la daria por vista.
    if (!TODO && !aTraer && sinCambios(db, id, instanciasRuta)) {
      totalPedidos += reutilizarRuta(db, upserts, id, instanciasRuta, corrida);
      procesadas++;
      progreso();
      continue; // sin pedido a la API, sin pausa
    }
    try {
      const { pedidos, esperados } = await pedidosDeRuta(id);
      consultadas++;
      if (esperados != null && pedidos.length !== esperados) {
        incompletas.push(`${id} (${pedidos.length} de ${esperados})`);
      }
      totalPedidos += guardarRuta(db, upserts, id, instanciasRuta, pedidos, corrida);
      procesadas++;
      progreso();
    } catch (err) {
      console.error(`Error en ruta ${id}: ${(err as Error).message}`);
      if (err instanceof TokenVencido) {
        console.error('Deteniendo: hay que renovar el token. Lo ya guardado queda en la base.');
        cortada = true;
        break;
      }
      fallidas.push(id);
    }
    await pausa();
  }

  // Solo una corrida completa define que medidores "siguen estando": si se
  // corto a mitad, los que faltan no se marcan como retirados. Con
  // --solo-nuevas tampoco: las rutas conocidas no se volvieron a abrir.
  if (!cortada && fallidas.length === 0 && rutas.length === todas.length && !SOLO_NUEVAS) {
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run('last_run', corrida);
  }

  // Aunque la corrida se haya cortado: lo que se guardo es valido.
  const nuevos = actualizarPadron(db, corrida);
  const { n } = db.prepare('SELECT count(*) AS n FROM padron').get() as { n: number };
  // La foto de las rutas de hoy y los analisis (dia a dia, medidores sin lectura...).
  armarAnalisis(db);
  console.log(`Listo. ${totalPedidos} pedidos leidos; el padron tiene ${n} medidores (${nuevos} nuevos en esta corrida) (${DB_PATH})`);
  if (incompletas.length) console.log(`Rutas con menos pedidos que los que informa la API (${incompletas.length}): ${incompletas.join(', ')}`);
  else console.log('Todas las rutas trajeron la cantidad de pedidos que informa la API.');
  if (fallidas.length) console.log(`Rutas con error (${fallidas.length}): ${fallidas.join(', ')}`);
  console.log(`Pedidos a la API en esta corrida: ${consultadas} lupas + el listado de rutas.`);
  cerrarBase(db);
}

main().catch((err) => {
  console.error('Error fatal:', err.message ?? err);
  process.exit(1);
});
