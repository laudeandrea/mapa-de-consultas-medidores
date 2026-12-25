// ubicacion.ts
//
// Donde esta cada medidor, "triangulado" con todas sus visitas (el usuario,
// 2026-11-10: "si una geo sale 3 veces en el mismo lugar, y una 4ta sale fuera
// de la ruta, zona o ciclo, la descartes... dejar la que mas se repita"). Antes
// el padron tomaba la coordenada de la ultima lectura, y una sola lectura mal
// ubicada (el GPS del celular, una lectura cargada desde otra cuadra, un dia
// del reporte con las coordenadas mezcladas) movia el medidor de lugar.
//
// Para cada medidor:
//
//   1. un punto por visita (puntoDeVisita): la coordenada del portal si la
//      tiene; si no, la del reporte, salvo los dias del reporte con las
//      coordenadas mezcladas (diasDudosos) y las visitas que vienen dos veces
//      con distinta coordenada;
//   2. solo las visitas leidas: las cerradas con I (imposibilidad de lectura)
//      son justo las que se pueden cerrar desde lejos. Si el medidor nunca se
//      leyo, se usan esas, y queda dicho;
//   3. los puntos fuera de su ruta (el poligono de My Maps, tabla zonas, con
//      TOLERANCIA_ZONA_M de margen; sin poligono de la ruta, el de su ciclo) se
//      descartan, si queda alguno adentro. Si ninguno cae adentro (la ruta del
//      mapa no esta al dia, o el medidor cambio de ruta) se usan todos y queda
//      marcado `fuera_de_ruta`;
//   4. de los que quedan, el grupo mas grande de puntos que coinciden (a menos
//      de RADIO_M entre si): la ubicacion es la mediana de ese grupo; los demas
//      puntos se descartan. Si ningun par coincide, el mas reciente.
//
//   5. los que quedan con una ubicacion debil (una sola visita, solo cierres
//      con I, visitas que no coinciden, fuera de su ruta) o sin ninguna, con
//      sus vecinos de ubicacion confiable (afinarConVecinos, el usuario,
//      2026-11-16: "mejorar lo mayor posible la geo"): donde estan los otros
//      medidores de la misma direccion o, si no, entre el anterior y el
//      siguiente de su ruta en la secuencia. Solo si la suya cae lejos.
//
// El resultado va a padron (latitud, longitud, fecha_coordenada y
// ubicacion_*: cuantas visitas habia, cuantas coinciden, cuantas se
// descartaron y como se eligio) y de ahi a vista_consulta, el Mapa y la
// pagina.

import type { DatabaseSync } from 'node:sqlite';

/** Dos visitas a menos de esto coinciden: el GPS de un celular en la calle (se midio con las lecturas). */
export const RADIO_M = 30;
/** Margen alrededor del poligono de la ruta: los poligonos de My Maps estan dibujados a mano y la vereda de enfrente cuenta. */
export const TOLERANCIA_ZONA_M = 150;
/**
 * Un dia de un reporte trae las coordenadas mezcladas si mas de esta parte de
 * los pasos de una visita a la siguiente del mismo lector son imposibles (mas
 * de 500 m en el mismo segundo o a mas de 40 km/h). El reporte de agosto 2026
 * viene asi de origen (en el Excel, dos medidores de la misma direccion
 * cerrados con 5 segundos de diferencia estan a 14 km; contra el portal, la
 * mitad de sus lecturas esta a kilometros): 27 de sus 29 dias pasan el 50 %.
 * Los dias de los demas reportes quedan por debajo del 0,5 %.
 */
export const DIA_DUDOSO = 0.05;
/** Pasos que hacen falta para juzgar un dia de un reporte (con menos, se toma por bueno). */
const MIN_PASOS_DIA = 50;

/** La coordenada cae en la zona (Argentina). */
export const coordValida = (lat: number, lng: number): boolean =>
  Number.isFinite(lat) && Number.isFinite(lng) && lat > -56 && lat < -21 && lng > -74 && lng < -53;

/** Distancia en metros entre dos puntos (haversine). */
export function metros(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Un salto: de una lectura a la siguiente, mas de 500 m a mas de 40 km/h (imposible caminando entre medidores). */
export function esSalto(m: number, segundos: number): boolean {
  return m > 500 && segundos > 0 && (m / segundos) * 3.6 > 40;
}

/** Un paso imposible de una visita a la siguiente: mas de 500 m en el mismo segundo o a mas de 40 km/h. */
export const pasoImposible = (m: number, segundos: number): boolean => m > 500 && (segundos <= 0 || esSalto(m, segundos));

/** Donde se hizo una visita (puntoDeVisita), o por que no se sabe. */
export type Punto =
  | { lat: number; lng: number; origen: 'Portal' | 'Reporte'; motivo?: undefined }
  | { lat?: undefined; lng?: undefined; origen?: undefined; motivo: 'dudosa' | 'dos' | 'sin' };

/**
 * Donde se hizo una visita: la coordenada del portal si la API tiene esa
 * visita (es la que se toma por buena); si no, la del reporte, salvo que ese
 * dia del reporte traiga las coordenadas mezcladas o que la visita venga en
 * dos filas con distinta coordenada (no se sabe cual es la suya).
 *
 *   portal   { lat, lng } o null
 *   filas    [{ lat, lng, clave }] (clave: archivo|dia del reporte)
 *
 * Devuelve { lat, lng, origen: 'Portal' | 'Reporte' } o { motivo: 'dudosa' | 'dos' | 'sin' }.
 */
export function puntoDeVisita(
  portal: { lat: number; lng: number } | null,
  filas: { lat: number; lng: number; clave: string }[],
  dudosos: Set<string>,
): Punto {
  if (portal && coordValida(portal.lat, portal.lng)) return { lat: portal.lat, lng: portal.lng, origen: 'Portal' };
  const conCoord = filas.filter((f) => coordValida(f.lat, f.lng));
  if (!conCoord.length) return { motivo: 'sin' };
  const buenas = conCoord.filter((f) => !dudosos.has(f.clave));
  if (!buenas.length) return { motivo: 'dudosa' };
  if (new Set(buenas.map((f) => `${f.lat},${f.lng}`)).size > 1) return { motivo: 'dos' };
  return { lat: buenas[0]!.lat, lng: buenas[0]!.lng, origen: 'Reporte' };
}

/** Un punto de una visita: donde estaba el lector, cuando y si leyo (no cerro con I). */
export type PuntoVisita = { lat: number; lng: number; cuando: string; leida: boolean };

/** Como se eligio la ubicacion de un medidor. */
export type ComoUbicado = 'coinciden' | 'una sola visita' | 'no coinciden: la mas reciente' | 'solo cierres con I';

export type Ubicacion = {
  lat: number;
  lng: number;
  /** La visita mas reciente del grupo elegido. */
  cuando: string;
  /** Visitas con coordenada confiable (despues del paso 1). */
  visitas: number;
  /** Las del grupo elegido. */
  coinciden: number;
  /** Las que no se usaron: fuera de la ruta o fuera del grupo. */
  descartadas: number;
  como: ComoUbicado;
  /** Ningun punto cae en su ruta (ni con el margen): la ubicacion es dudosa o el poligono de la ruta no esta al dia. */
  fueraDeRuta: boolean;
};

/** Una zona del mapa lista para medir: sus anillos [lat, lng, lat, lng...] y su rectangulo. */
export type Zona = { anillos: number[][]; latMin: number; latMax: number; lngMin: number; lngMax: number };

export function zonaDe(anillos: number[][]): Zona | null {
  const buenos = anillos.filter((a) => a.length >= 6);
  if (!buenos.length) return null;
  let latMin = Infinity;
  let latMax = -Infinity;
  let lngMin = Infinity;
  let lngMax = -Infinity;
  for (const a of buenos) {
    for (let i = 0; i < a.length; i += 2) {
      latMin = Math.min(latMin, a[i]!);
      latMax = Math.max(latMax, a[i]!);
      lngMin = Math.min(lngMin, a[i + 1]!);
      lngMax = Math.max(lngMax, a[i + 1]!);
    }
  }
  return { anillos: buenos, latMin, latMax, lngMin, lngMax };
}

/** Metros por grado de latitud, y de longitud a la latitud de Buenos Aires (alcanza para distancias de cientos de metros). */
const M_LAT = 110_950;
const M_LNG = 111_320 * Math.cos((34.6 * Math.PI) / 180);

/**
 * Cuanto le falta a un punto para entrar en la zona, en metros: 0 si esta
 * adentro de alguno de sus anillos; si no, la distancia al borde mas cercano.
 */
export function distanciaAZona(lat: number, lng: number, zona: Zona): number {
  // Lejos del rectangulo: alcanza con esa distancia (es menor o igual a la real, y ya pasa cualquier margen).
  const dLat = Math.max(zona.latMin - lat, 0, lat - zona.latMax) * M_LAT;
  const dLng = Math.max(zona.lngMin - lng, 0, lng - zona.lngMax) * M_LNG;
  if (dLat > 2000 || dLng > 2000) return Math.hypot(dLat, dLng);
  // Adentro de algun anillo (par-impar): casi todos los puntos; la distancia al borde solo hace falta afuera.
  for (const a of zona.anillos) {
    const n = a.length / 2;
    let adentro = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const yi = a[2 * i]!;
      const xi = a[2 * i + 1]!;
      const yj = a[2 * j]!;
      const xj = a[2 * j + 1]!;
      if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) adentro = !adentro;
    }
    if (adentro) return 0;
  }
  let min = Infinity;
  for (const a of zona.anillos) {
    const n = a.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      // Distancia al lado, en metros, en el plano local del punto.
      const ax = (a[2 * i + 1]! - lng) * M_LNG;
      const ay = (a[2 * i]! - lat) * M_LAT;
      const dx = (a[2 * j + 1]! - lng) * M_LNG - ax;
      const dy = (a[2 * j]! - lat) * M_LAT - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      min = Math.min(min, Math.hypot(ax + t * dx, ay + t * dy));
    }
  }
  return min;
}

const mediana = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};

/**
 * La ubicacion de un medidor a partir de los puntos de sus visitas (ya
 * filtrados por puntoDeVisita) y la zona de su ruta (o de su ciclo; null si no
 * hay). Ver los pasos 2 a 4 arriba. Devuelve null si no hay ningun punto.
 */
export function ubicarMedidor(puntos: PuntoVisita[], zona: Zona | null): Ubicacion | null {
  const validos = puntos.filter((p) => coordValida(p.lat, p.lng));
  if (!validos.length) return null;
  const leidas = validos.filter((p) => p.leida);
  const base = leidas.length ? leidas : validos;
  let candidatos = base;
  let fueraDeRuta = false;
  if (zona) {
    const adentro = base.filter((p) => distanciaAZona(p.lat, p.lng, zona) <= TOLERANCIA_ZONA_M);
    if (adentro.length) candidatos = adentro;
    else fueraDeRuta = true;
  }
  // El grupo mas grande: para cada punto, los que estan a menos de RADIO_M. A igual tamano, el mas
  // apretado (menos metros sumados) y despues el mas reciente.
  let mejor: { grupo: PuntoVisita[]; suma: number; cuando: string } | null = null;
  for (const p of candidatos) {
    const grupo: PuntoVisita[] = [];
    let suma = 0;
    for (const q of candidatos) {
      const m = metros(p.lat, p.lng, q.lat, q.lng);
      if (m <= RADIO_M) {
        grupo.push(q);
        suma += m;
      }
    }
    const cuando = grupo.reduce((c, q) => (q.cuando > c ? q.cuando : c), '');
    if (
      !mejor ||
      grupo.length > mejor.grupo.length ||
      (grupo.length === mejor.grupo.length && (suma < mejor.suma || (suma === mejor.suma && cuando > mejor.cuando)))
    ) {
      mejor = { grupo, suma, cuando };
    }
  }
  const { grupo, cuando } = mejor!;
  let elegido = grupo;
  let como: ComoUbicado;
  if (!leidas.length) como = 'solo cierres con I';
  else if (candidatos.length === 1) como = 'una sola visita';
  else if (grupo.length === 1) {
    // Ningun par coincide: la visita mas reciente (como antes), de las que quedaron.
    elegido = [candidatos.reduce((a, b) => (b.cuando > a.cuando ? b : a))];
    como = 'no coinciden: la mas reciente';
  } else como = 'coinciden';
  return {
    lat: elegido.length === 1 ? elegido[0]!.lat : mediana(elegido.map((p) => p.lat)),
    lng: elegido.length === 1 ? elegido[0]!.lng : mediana(elegido.map((p) => p.lng)),
    cuando: elegido.length === 1 ? elegido[0]!.cuando : cuando,
    visitas: base.length,
    coinciden: elegido.length,
    descartadas: base.length - elegido.length,
    como,
    fueraDeRuta,
  };
}

/** En palabras, de donde sale la ubicacion (padron.ubicacion). */
export function describirUbicacion(u: Ubicacion): string {
  const fuera = u.fueraDeRuta ? '; ninguna cae dentro de su ruta en el mapa' : '';
  const otras = (n: number) => (n === 1 ? 'su otra visita leída, fuera de la ruta' : `sus otras ${n} visitas leídas, fuera de la ruta`);
  switch (u.como) {
    case 'coinciden':
      return `Donde coinciden ${u.coinciden} de sus ${u.visitas} visitas leídas (GPS)${fuera}`;
    case 'una sola visita':
      return u.visitas === 1
        ? `Donde se lo leyó (su única visita leída con GPS confiable)${fuera}`
        : `Donde se lo leyó dentro de su ruta (${otras(u.descartadas)})`;
    case 'no coinciden: la mas reciente':
      return `Su última visita leída (sus ${u.visitas} visitas no coinciden entre sí)${fuera}`;
    case 'solo cierres con I':
      return `Donde se lo cerró con I (nunca se leyó con GPS confiable)${fuera}`;
  }
}

/** Las zonas del mapa (tabla zonas, npm run zonas): por ruta y por ciclo. */
function zonasDelMapa(db: DatabaseSync): { porRuta: Map<string, Zona>; porCiclo: Map<string, Zona> } {
  const porRuta = new Map<string, Zona>();
  const porCiclo = new Map<string, Zona>();
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'zonas'").get()) return { porRuta, porCiclo };
  const anillos = { ruta: new Map<string, number[][]>(), ciclo: new Map<string, number[][]>() };
  for (const z of db.prepare("SELECT tipo, ruta, ciclo, poligonos FROM zonas WHERE tipo IN ('ruta', 'ciclo')").iterate() as Iterable<{
    tipo: 'ruta' | 'ciclo';
    ruta: string | null;
    ciclo: string | null;
    poligonos: string | null;
  }>) {
    const clave = String(z.tipo === 'ruta' ? z.ruta : z.ciclo ?? '').trim();
    if (!clave || !z.poligonos) continue;
    let ps: unknown;
    try {
      ps = JSON.parse(z.poligonos);
    } catch {
      continue;
    }
    if (!Array.isArray(ps)) continue;
    const m = anillos[z.tipo];
    const lista = m.get(clave) ?? [];
    for (const a of ps) if (Array.isArray(a) && a.every((x) => typeof x === 'number')) lista.push(a as number[]);
    m.set(clave, lista);
  }
  for (const [k, a] of anillos.ruta) {
    const z = zonaDe(a);
    if (z) porRuta.set(k, z);
  }
  for (const [k, a] of anillos.ciclo) {
    const z = zonaDe(a);
    if (z) porCiclo.set(k, z);
  }
  return { porRuta, porCiclo };
}

/** Columnas que agrega ubicarPadron al padron. */
export const COLUMNAS_UBICACION = [
  'ubicacion_visitas', // visitas con coordenada confiable (las leidas; si no hay, los cierres con I)
  'ubicacion_coinciden', // las del grupo elegido
  'ubicacion_descartadas', // fuera de la ruta o fuera del grupo
  'ubicacion_como', // ComoUbicado
  'ubicacion_fuera_de_ruta', // 'Si' si ninguna cae en su ruta (o su ciclo) del mapa
  'ubicacion', // en palabras (describirUbicacion)
];

/**
 * Triangula la ubicacion de cada medidor del padron con todas sus visitas (las
 * del reporte y las del portal; la misma visita en las dos cuenta una vez, con
 * la coordenada del portal) y la guarda en latitud, longitud,
 * fecha_coordenada y las COLUMNAS_UBICACION. Un medidor sin ninguna visita con
 * coordenada confiable conserva la que tenia. Devuelve cuantos se ubicaron de
 * cada forma. Va dentro de la transaccion de actualizarPadron.
 *
 * Con `solo` (rearmarDias, incremental.ts), solo los medidores de esas rutas
 * (y los de la tabla `placas`): cada ruta se ubica y se afina aparte, asi que
 * las demas quedan como estaban. `dias`: la tabla de los dias nuevos, para
 * los dias dudosos (diasDudososGuardados).
 */
export function ubicarPadron(db: DatabaseSync, solo?: { rutas: Set<string>; placas: string; dias: string }): Record<string, number> {
  const existe = (n: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?").get(n);
  const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  const hayReporte = existe('reporte_lecturas') && ['placa', 'fecha_hora', 'latitud', 'longitud', 'archivo', 'fecha_lectura'].every((c) => cols('reporte_lecturas').includes(c));
  const hayPortal = existe('pedidos');
  const conModo = hayReporte && cols('reporte_lecturas').includes('modo_lectura');
  const { porRuta, porCiclo } = zonasDelMapa(db);
  const dudosos = hayReporte && cols('reporte_lecturas').includes('lector') ? diasDudososGuardados(db, solo?.dias) : new Set<string>();
  // Los medidores a ubicar: todos, o los de esas rutas y esa tabla.
  if (solo) {
    db.exec('DROP TABLE IF EXISTS temp.a_ubicar; CREATE TEMP TABLE a_ubicar (placa TEXT PRIMARY KEY)');
    const poner = db.prepare('INSERT OR IGNORE INTO temp.a_ubicar VALUES (?)');
    // La ruta como la agrupa afinarConVecinos (abajo).
    for (const r of db.prepare('SELECT placa, CAST(ruta AS TEXT) AS ruta FROM padron').iterate() as Iterable<{ placa: string; ruta: string | null }>) {
      if (solo.rutas.has((r.ruta ?? '').trim())) poner.run(r.placa);
    }
    db.exec(`INSERT OR IGNORE INTO temp.a_ubicar SELECT placa FROM ${solo.placas}`);
  }
  const aUbicar = solo ? new Set((db.prepare('SELECT placa FROM temp.a_ubicar').all() as { placa: string }[]).map((r) => r.placa)) : null;

  // Las visitas del portal por placa (la API trae la coordenada de la lectura, la que se toma por buena).
  type DelPortal = { cuando: string; lat: number; lng: number; usada: boolean };
  const portal = new Map<string, DelPortal[]>();
  if (hayPortal) {
    // Con `solo`, por el indice pedidos_medidor (los numeros de esas placas, como texto y como entero: la columna no
    // tiene tipo), y no las ~96 millones de filas enteras (unos 2 minutos de cada importacion de dias nuevos).
    if (aUbicar) {
      db.exec(`DROP TABLE IF EXISTS temp.numeros_a_ubicar; CREATE TEMP TABLE numeros_a_ubicar (n);
        INSERT INTO temp.numeros_a_ubicar
          SELECT DISTINCT CASE WHEN instr(placa, '-') > 0 THEN substr(placa, 1, instr(placa, '-') - 1) ELSE placa END FROM temp.a_ubicar;
        INSERT INTO temp.numeros_a_ubicar SELECT CAST(n AS INTEGER) FROM temp.numeros_a_ubicar WHERE n <> '' AND n NOT GLOB '*[^0-9]*'`);
    }
    for (const p of db
      .prepare(
        `SELECT meter_number || CASE WHEN COALESCE(meter_type, '') <> '' THEN '-' || meter_type ELSE '' END AS placa,
                read_at AS cuando, read_latitude AS lat, read_longitude AS lng
         FROM pedidos WHERE read_at IS NOT NULL AND read_latitude IS NOT NULL AND read_longitude IS NOT NULL
               ${aUbicar ? 'AND meter_number IN (SELECT n FROM temp.numeros_a_ubicar)' : ''}`,
      )
      .iterate() as Iterable<{ placa: string; cuando: string; lat: number; lng: number }>) {
      if (aUbicar && !aUbicar.has(p.placa)) continue;
      const l = portal.get(p.placa) ?? [];
      l.push({ cuando: p.cuando, lat: Number(p.lat), lng: Number(p.lng), usada: false });
      portal.set(p.placa, l);
    }
  }

  const ruta = new Map<string, { ruta: string; ciclo: string }>();
  for (const r of db.prepare('SELECT placa, ruta, ciclo FROM padron').iterate() as Iterable<{ placa: string; ruta: unknown; ciclo: unknown }>) {
    ruta.set(r.placa, { ruta: String(r.ruta ?? '').trim(), ciclo: String(r.ciclo ?? '').trim() });
  }
  const zonaDeMedidor = (placa: string): Zona | null => {
    const r = ruta.get(placa);
    if (!r) return null;
    return porRuta.get(r.ruta) ?? porCiclo.get(r.ciclo) ?? null;
  };

  const poner = db.prepare(`UPDATE padron SET latitud = ?, longitud = ?, fecha_coordenada = ?,
    ${COLUMNAS_UBICACION.map((c) => `${c} = ?`).join(', ')} WHERE placa = ?`);
  const sinUbicar = db.prepare(`UPDATE padron SET ${COLUMNAS_UBICACION.map((c) => `${c} = NULL`).join(', ')} WHERE placa = ?`);
  const cuenta: Record<string, number> = {};
  const vistas = new Set<string>();
  const guardar = (placa: string, puntos: PuntoVisita[]) => {
    vistas.add(placa);
    if (!ruta.has(placa)) return;
    const u = ubicarMedidor(puntos, zonaDeMedidor(placa));
    if (!u) {
      sinUbicar.run(placa);
      cuenta['sin visitas con coordenada confiable'] = (cuenta['sin visitas con coordenada confiable'] ?? 0) + 1;
      return;
    }
    poner.run(u.lat, u.lng, u.cuando, u.visitas, u.coinciden, u.descartadas, u.como, u.fueraDeRuta ? 'Si' : 'No', describirUbicacion(u), placa);
    const k = u.fueraDeRuta ? `${u.como} (fuera de la ruta)` : u.como;
    cuenta[k] = (cuenta[k] ?? 0) + 1;
  };
  /** Las visitas del portal que no estan en el reporte (otro minuto) suman como visitas leidas. */
  const delPortalSueltas = (placa: string): PuntoVisita[] =>
    (portal.get(placa) ?? []).filter((p) => !p.usada).map((p) => ({ lat: p.lat, lng: p.lng, cuando: p.cuando, leida: true }));

  if (hayReporte) {
    type Fila = { placa: string; cuando: string; clave: string; lat: number | null; lng: number | null; modo: string | null };
    let placa: string | null = null;
    let puntos: PuntoVisita[] = [];
    let visita: Fila[] = [];
    const cerrarVisita = () => {
      const f = visita[0];
      if (!f) return;
      // La misma visita en el portal: la misma hora, o el mismo minuto (el reporte a veces viene sin los segundos).
      const delPortal = (portal.get(f.placa) ?? []).find((p) => !p.usada && (p.cuando === f.cuando || p.cuando.slice(0, 16) === f.cuando.slice(0, 16)));
      if (delPortal) delPortal.usada = true;
      const filas = visita.filter((x) => x.lat != null && x.lng != null).map((x) => ({ lat: x.lat!, lng: x.lng!, clave: x.clave }));
      const punto = puntoDeVisita(delPortal ?? null, filas, dudosos);
      const modo = visita.find((x) => x.modo)?.modo ?? null;
      if (punto.origen) puntos.push({ lat: punto.lat, lng: punto.lng, cuando: f.cuando, leida: modo !== 'I' });
      visita = [];
    };
    const cerrarPlaca = () => {
      cerrarVisita();
      if (placa !== null) guardar(placa, [...puntos, ...delPortalSueltas(placa)]);
      puntos = [];
    };
    for (const f of db
      .prepare(
        `SELECT placa, fecha_hora AS cuando, archivo || '|' || fecha_lectura AS clave,
                CAST(latitud AS REAL) AS lat, CAST(longitud AS REAL) AS lng,
                ${conModo ? "NULLIF(TRIM(modo_lectura), '')" : 'NULL'} AS modo
         FROM reporte_lecturas
         WHERE placa IS NOT NULL AND placa <> '' AND fecha_hora IS NOT NULL
               ${aUbicar ? 'AND placa IN (SELECT placa FROM temp.a_ubicar)' : ''}
         ORDER BY placa, fecha_lectura, horario_lectura`,
      )
      .iterate() as Iterable<Fila>) {
      if (f.placa !== placa) {
        cerrarPlaca();
        placa = f.placa;
      } else if (visita[0] && visita[0].cuando !== f.cuando) cerrarVisita();
      visita.push(f);
    }
    cerrarPlaca();
  }
  // Los medidores que solo estan en el portal.
  for (const placa of portal.keys()) if (!vistas.has(placa)) guardar(placa, delPortalSueltas(placa));

  // Los de ubicacion debil (o sin ninguna), con sus vecinos de ubicacion confiable: los de la misma direccion o los
  // de al lado en la secuencia (afinarConVecinos; el 16/11, 555 medidores, 131 de ellos sin ninguna ubicacion).
  const medidores = (
    db
      .prepare(
        `SELECT placa, CAST(ruta AS TEXT) AS ruta, secuencia, direccion, latitud AS lat, longitud AS lng,
                ubicacion_como AS como, ubicacion_fuera_de_ruta AS fuera FROM padron`,
      )
      .all() as Array<{ placa: string; ruta: string | null; secuencia: unknown; direccion: string | null; lat: number | null; lng: number | null; como: string | null; fuera: string | null }>
  )
    // Cada ruta se afina sola (afinarConVecinos): con `solo`, las rutas que se volvieron a ubicar.
    .filter((f) => !solo || solo.rutas.has((f.ruta ?? '').trim()))
    .map((f) => {
    const sec = f.secuencia === null || f.secuencia === '' ? NaN : Number(f.secuencia);
    const lat = f.lat === null ? NaN : Number(f.lat);
    const lng = f.lng === null ? NaN : Number(f.lng);
    const ubicado = coordValida(lat, lng);
    return {
      placa: f.placa,
      ruta: (f.ruta ?? '').trim(),
      secuencia: Number.isFinite(sec) ? sec : null,
      direccion: f.direccion ?? '',
      lat: ubicado ? lat : null,
      lng: ubicado ? lng : null,
      como: f.como,
      fueraDeRuta: f.fuera === 'Si',
    };
  });
  const afinar = db.prepare('UPDATE padron SET latitud = ?, longitud = ?, ubicacion_como = ?, ubicacion = ? WHERE placa = ?');
  for (const [placa, a] of afinarConVecinos(medidores)) {
    afinar.run(a.lat, a.lng, a.como, a.texto, placa);
    cuenta[a.como] = (cuenta[a.como] ?? 0) + 1;
  }
  if (solo) db.exec('DROP TABLE temp.a_ubicar');
  return cuenta;
}

/** Donde quedan los dias dudosos (archivo|dia) del ultimo rearmado, para que el de solo los dias nuevos no recorra todo. */
const TABLA_DUDOSOS = 'dias_dudosos';

/**
 * Los dias dudosos (diasDudososDe), guardados en la tabla dias_dudosos. Sin
 * `dias` (o sin la tabla), los de todo el reporte, y los guarda. Con `dias`
 * (una tabla con la columna dia: rearmarDias en incremental.ts), solo
 * recalcula los de esos dias y toma los demas de la tabla: cada dia de cada
 * archivo se calcula aparte (los pasos son de un lector, un archivo y un dia).
 */
export function diasDudososGuardados(db: DatabaseSync, dias?: string): Set<string> {
  const hayTabla = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(TABLA_DUDOSOS);
  const parcial = !!dias && hayTabla;
  const nuevos = diasDudososDe(db, parcial ? dias : undefined);
  db.exec(`CREATE TABLE IF NOT EXISTS ${TABLA_DUDOSOS} (clave TEXT PRIMARY KEY, dia TEXT)`);
  if (parcial) db.exec(`DELETE FROM ${TABLA_DUDOSOS} WHERE dia IN (SELECT dia FROM ${dias})`);
  else db.exec(`DELETE FROM ${TABLA_DUDOSOS}`);
  const poner = db.prepare(`INSERT OR REPLACE INTO ${TABLA_DUDOSOS} VALUES (?, ?)`);
  for (const k of nuevos) poner.run(k, k.slice(k.lastIndexOf('|') + 1));
  return new Set((db.prepare(`SELECT clave FROM ${TABLA_DUDOSOS}`).all() as { clave: string }[]).map((r) => r.clave));
}

/**
 * Los dias de cada reporte (archivo|dia) con las coordenadas mezcladas: mas de
 * DIA_DUDOSO de los pasos de una visita a la siguiente del mismo lector son
 * imposibles (el reporte de agosto 2026 viene asi de origen, el 87 % de los
 * pasos). `pasos` es archivo|dia -> { pasos, imposibles }.
 */
export function diasDudosos(pasos: Map<string, { pasos: number; imposibles: number }>): Set<string> {
  const out = new Set<string>();
  for (const [clave, p] of pasos) if (p.pasos >= MIN_PASOS_DIA && p.imposibles / p.pasos > DIA_DUDOSO) out.add(clave);
  return out;
}

/**
 * Recorre las lecturas del reporte por archivo, lector y hora y devuelve los
 * dias dudosos (diasDudosos). No cuenta las visitas que vienen en dos filas con
 * distinta coordenada (no se sabe cual es la suya). Con `dias` (una tabla con
 * la columna dia), solo los de esos dias.
 */
export function diasDudososDe(db: DatabaseSync, dias?: string): Set<string> {
  type Paso = { archivo: string; lector: string; dia: string; cuando: string; placa: string; lat: number; lng: number };
  const pasos = new Map<string, { pasos: number; imposibles: number }>();
  let prev: Paso | null = null;
  let grupo: Paso[] = [];
  const pasar = () => {
    const coords = new Map<string, Set<string>>();
    for (const f of grupo) coords.set(f.placa, (coords.get(f.placa) ?? new Set<string>()).add(`${f.lat},${f.lng}`));
    for (const f of grupo) {
      if (coords.get(f.placa)!.size > 1) continue;
      if (prev && prev.archivo === f.archivo && prev.lector === f.lector && prev.dia === f.dia) {
        const clave = `${f.archivo}|${f.dia}`;
        const p = pasos.get(clave) ?? { pasos: 0, imposibles: 0 };
        p.pasos++;
        if (pasoImposible(metros(prev.lat, prev.lng, f.lat, f.lng), (Date.parse(f.cuando) - Date.parse(prev.cuando)) / 1000)) p.imposibles++;
        pasos.set(clave, p);
      }
      prev = f;
    }
    grupo = [];
  };
  for (const f of db
    .prepare(
      `SELECT archivo, TRIM(lector) AS lector, fecha_lectura AS dia, fecha_hora AS cuando, placa,
              CAST(latitud AS REAL) AS lat, CAST(longitud AS REAL) AS lng
       FROM reporte_lecturas
       WHERE fecha_hora IS NOT NULL AND lector IS NOT NULL AND latitud IS NOT NULL AND longitud IS NOT NULL
             ${dias ? `AND fecha_lectura IN (SELECT dia FROM ${dias})` : ''}
       ORDER BY archivo, lector, fecha_hora`,
    )
    .iterate() as Iterable<Paso>) {
    if (!coordValida(f.lat, f.lng)) continue;
    const g = grupo[0];
    if (g && (g.archivo !== f.archivo || g.lector !== f.lector || g.cuando !== f.cuando)) pasar();
    grupo.push(f);
  }
  pasar();
  return diasDudosos(pasos);
}

// ---------- afinar con los vecinos (el usuario, 2026-11-16: "mejorar lo mayor posible la geo") ----------

/** A mas de esto del tramo entre sus vecinos de secuencia, una ubicacion debil no se cree. */
export const LEJOS_DE_VECINOS_M = 100;
/** Dos vecinos de secuencia a mas de esto entre si no son de la misma cuadra: no sirven para ubicar al del medio. */
export const VECINOS_JUNTOS_M = 120;
/**
 * Los medidores de una misma direccion tienen que estar a menos de esto de su mediana para ser un edificio: una
 * direccion de un barrio o complejo sin numero puede ser la de cientos de medidores desparramados (hay una de 366).
 */
export const MISMA_DIRECCION_M = 60;

/** Un medidor del padron, como lo mira afinarConVecinos. */
export interface MedidorParaAfinar {
  placa: string;
  ruta: string;
  secuencia: number | null;
  direccion: string;
  lat: number | null;
  lng: number | null;
  /** ComoUbicado, o null si no tiene ubicacion. */
  como: string | null;
  fueraDeRuta: boolean;
}

/** Lo que cambia afinarConVecinos en un medidor. */
export interface Afinado {
  lat: number;
  lng: number;
  como: 'misma direccion' | 'entre sus vecinos';
  texto: string;
}

/** Una ubicacion confiable: varias visitas que coinciden, dentro de su ruta. */
const confiable = (m: MedidorParaAfinar): boolean => m.como === 'coinciden' && !m.fueraDeRuta && m.lat !== null && m.lng !== null;

/** La direccion para comparar: sin espacios de mas ni mayusculas ("LARREA  794" = "Larrea 794"); sin altura, vacia. */
const direccionNormal = (d: string): string => {
  const t = d.trim().replace(/\s+/g, ' ').toUpperCase();
  return /[1-9]/.test(t) ? t : '';
};

/** Distancia en metros de (lat, lng) al tramo de a a b (plano local: son decenas de metros). */
function aTramo(lat: number, lng: number, a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110574;
  const px = (lng - a.lng) * kx;
  const py = (lat - a.lat) * ky;
  const dx = (b.lng - a.lng) * kx;
  const dy = (b.lat - a.lat) * ky;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
  return Math.hypot(px - t * dx, py - t * dy);
}

/**
 * Los medidores con una ubicacion debil (una sola visita, solo cierres con I,
 * visitas que no coinciden, fuera de su ruta) o sin ninguna, ubicados con sus
 * vecinos de ubicacion confiable:
 *
 *   1. misma direccion: otros medidores de la misma ruta y la misma direccion
 *      (un edificio, una casa con dos medidores) estan en un lugar confiable;
 *      si el debil esta a mas de RADIO_M de ellos (o no tiene), va ahi;
 *   2. entre sus vecinos de secuencia: si no, el confiable anterior y el
 *      siguiente de su ruta (a menos de VECINOS_JUNTOS_M entre si: la misma
 *      cuadra); si el debil esta a mas de LEJOS_DE_VECINOS_M del tramo entre
 *      ellos (o no tiene), va sobre ese tramo, en proporcion a su secuencia.
 *
 * Una ubicacion debil que cae cerca de sus vecinos se deja como esta. Pura:
 * la usa ubicarPadron y su prueba.
 */
export function afinarConVecinos(medidores: MedidorParaAfinar[]): Map<string, Afinado> {
  const out = new Map<string, Afinado>();
  const porRuta = new Map<string, MedidorParaAfinar[]>();
  for (const m of medidores) {
    if (!m.ruta) continue;
    const l = porRuta.get(m.ruta);
    if (l) l.push(m);
    else porRuta.set(m.ruta, [m]);
  }
  for (const lista of porRuta.values()) {
    const debiles = lista.filter((m) => !confiable(m));
    if (!debiles.length) continue;
    const buenos = lista.filter(confiable);
    if (!buenos.length) continue;
    // Los confiables por direccion y en el orden de la secuencia.
    const porDireccion = new Map<string, MedidorParaAfinar[]>();
    for (const b of buenos) {
      const d = direccionNormal(b.direccion);
      if (!d) continue;
      const l = porDireccion.get(d);
      if (l) l.push(b);
      else porDireccion.set(d, [b]);
    }
    const enOrden = buenos.filter((b) => b.secuencia !== null && b.secuencia > 0).sort((a, b) => a.secuencia! - b.secuencia!);
    // Donde esta cada direccion: la mediana de sus confiables, si estan juntos (un edificio, no un barrio).
    const lugarDe = new Map<string, { lat: number; lng: number; n: number }>();
    for (const [d, l] of porDireccion) {
      const lat = mediana(l.map((b) => b.lat!));
      const lng = mediana(l.map((b) => b.lng!));
      if (l.every((b) => metros(b.lat!, b.lng!, lat, lng) <= MISMA_DIRECCION_M)) lugarDe.set(d, { lat, lng, n: l.length });
    }
    for (const m of debiles) {
      // 1. La misma direccion.
      const d = direccionNormal(m.direccion);
      const lugar = d ? lugarDe.get(d) : undefined;
      if (lugar) {
        const { lat, lng, n } = lugar;
        if (m.lat === null || m.lng === null || metros(m.lat, m.lng, lat, lng) > RADIO_M) {
          out.set(m.placa, { lat, lng, como: 'misma direccion', texto: `Donde ${n === 1 ? 'está el otro medidor' : `están los otros ${n} medidores`} de la misma dirección (sus visitas no daban un lugar confiable)` });
        }
        continue;
      }
      // 2. Entre sus vecinos de secuencia.
      if (m.secuencia === null || m.secuencia <= 0 || enOrden.length < 2) continue;
      let k = 0;
      while (k < enOrden.length && enOrden[k]!.secuencia! < m.secuencia) k++;
      const antes = enOrden[k - 1];
      const despues = enOrden[k]?.secuencia === m.secuencia ? enOrden[k + 1] : enOrden[k];
      if (!antes || !despues) continue;
      const a = { lat: antes.lat!, lng: antes.lng! };
      const b = { lat: despues.lat!, lng: despues.lng! };
      if (metros(a.lat, a.lng, b.lat, b.lng) > VECINOS_JUNTOS_M) continue;
      if (m.lat !== null && m.lng !== null && aTramo(m.lat, m.lng, a, b) <= LEJOS_DE_VECINOS_M) continue;
      const t = (m.secuencia - antes.secuencia!) / (despues.secuencia! - antes.secuencia!);
      out.set(m.placa, {
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t,
        como: 'entre sus vecinos',
        texto: `Entre los medidores de secuencia ${antes.secuencia} y ${despues.secuencia} de su ruta (sus visitas no daban un lugar confiable)`,
      });
    }
  }
  return out;
}
