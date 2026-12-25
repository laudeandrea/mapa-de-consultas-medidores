#!/usr/bin/env node
// Baja las zonas del mapa de Google My Maps (poligonos de rutas y de ciclos) y
// las guarda en medidores.db, tabla `zonas`. El visualizador las usa para
// dibujar cada ruta con su forma real; las rutas que no esten en el mapa se
// siguen dibujando con el contorno de sus lecturas.
//
// Uso (desde la raiz del proyecto):
//
//   npm run zonas                        usa MAPA_ZONAS del archivo .env
//   npm run zonas -- "<link o archivo>"  un link de My Maps, el id del mapa o un .kml
//
// Un .kml exportado de My Maps puede traer las zonas o solo un link al mapa
// ("mantener sincronizado"); en ese caso se sigue el link. Para bajarlo, el
// mapa tiene que estar compartido como "cualquier persona con el vinculo".
// Cada corrida reemplaza las zonas guardadas por las del mapa.
//
// Nombres que se reconocen: "13-151530" es la ruta 151530 del ciclo 13;
// "CB13" es la zona de todo el ciclo. Lo demas se guarda como "otro".

import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { cerrarBase } from './base.ts';
import { escribirPlano, PLANO } from './plano-rutas.ts';

const DB_PATH = 'medidores.db';
const source = process.argv[2] ?? process.env['MAPA_ZONAS'] ?? '';

if (!source) {
  console.error('Falta el mapa. Pasale el link de My Maps o un .kml:');
  console.error('  npm run zonas -- "https://www.google.com/maps/d/...mid=..."');
  console.error('o agrega al archivo .env la linea  MAPA_ZONAS=<link del mapa>');
  process.exit(1);
}
if (!existsSync(DB_PATH)) {
  console.error(`No esta ${DB_PATH} en esta carpeta: corre primero el extractor (npm run extraer).`);
  process.exit(1);
}

/** Id del mapa de My Maps en un link (`mid=...`) o suelto. */
function mapId(text: string): string | null {
  const m = text.match(/[?&]mid=([\w-]+)/) ?? text.trim().match(/^([\w-]{20,})$/);
  return m ? m[1]! : null;
}

/** Texto del KML con las zonas, siguiendo el link si el archivo es solo un vinculo. */
async function kmlText(from: string, depth = 0): Promise<{ text: string; origin: string }> {
  if (existsSync(from)) {
    const text = readFileSync(from, 'utf8');
    if (text.includes('<Placemark')) return { text, origin: from };
    const href = text.match(/<href>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/href>/)?.[1]?.trim();
    if (!href || depth > 1) throw new Error('El archivo no tiene zonas ni un link a un mapa de My Maps.');
    return kmlText(href, depth + 1);
  }
  const id = mapId(from);
  if (!id) throw new Error(`No se reconoce el mapa: ${from}`);
  const url = `https://www.google.com/maps/d/kml?forcekml=1&mid=${id}`;
  console.log(`Bajando el mapa ${id} ...`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} al bajar el mapa.`);
  const text = await res.text();
  if (!text.includes('<kml')) {
    throw new Error('Google no devolvio el mapa: tiene que estar compartido como "cualquier persona con el vinculo".');
  }
  return { text, origin: `https://www.google.com/maps/d/viewer?mid=${id}` };
}

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();

/** Contornos exteriores de un placemark, cada uno como [lat, lng, lat, lng, ...]. */
function rings(placemark: string): number[][] {
  const out: number[][] = [];
  for (const m of placemark.matchAll(/<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/g)) {
    const ring: number[] = [];
    for (const t of m[1]!.trim().split(/\s+/)) {
      const [lng = NaN, lat = NaN] = t.split(',').map(Number);
      if (Number.isFinite(lat) && Number.isFinite(lng)) ring.push(+lat.toFixed(6), +lng.toFixed(6));
    }
    if (ring.length >= 6) out.push(ring);
  }
  return out;
}

/** Que representa cada zona segun su nombre. */
function classify(name: string): { tipo: string; ruta: string | null; ciclo: string | null } {
  const route = name.match(/^(\d{1,2})\s*[-.]\s*(\d{6})\b/);
  if (route) return { tipo: 'ruta', ruta: route[2]!, ciclo: route[1]!.padStart(2, '0') };
  const cycle = name.match(/^(C[BM])\s*(\d{1,2})\s*$/i);
  if (cycle) return { tipo: 'ciclo', ruta: null, ciclo: cycle[1]!.toUpperCase() + cycle[2]!.padStart(2, '0') };
  return { tipo: 'otro', ruta: null, ciclo: null };
}

/**
 * Una zona del mapa, con su capa (carpeta de My Maps). `nombreMapa` es el nombre que tiene en el mapa y `origen` de
 * donde sale: 'mapa', 'correccion' (zonas-correcciones.kml) o 'nombre corregido' (conNombresCorregidos).
 */
type Zona = {
  capa: string;
  nombre: string;
  tipo: string;
  ruta: string | null;
  ciclo: string | null;
  poligonos: number[][];
  nombreMapa: string;
  origen: string;
};

function parse(kml: string): Zona[] {
  const zonas: Zona[] = [];
  const add = (capa: string, body: string) => {
    for (const m of body.matchAll(/<Placemark>([\s\S]*?)<\/Placemark>/g)) {
      const p = m[1]!;
      if (!p.includes('<Polygon')) continue; // los puntos sueltos no son zonas
      const nombre = decode(p.match(/<name>([\s\S]*?)<\/name>/)?.[1] ?? '');
      const poligonos = rings(p);
      if (poligonos.length) zonas.push({ capa, nombre, ...classify(nombre), poligonos, nombreMapa: nombre, origen: 'mapa' });
    }
  };
  let rest = kml;
  for (const f of kml.matchAll(/<Folder>\s*<name>([\s\S]*?)<\/name>([\s\S]*?)<\/Folder>/g)) {
    add(decode(f[1]!), f[2]!);
    rest = rest.replace(f[0], '');
  }
  add('', rest); // lo que no esta en ninguna capa
  return zonas;
}

/**
 * Correcciones propias (el usuario, 2026-11-11: el mapa de My Maps es de otra
 * persona, "lo usamos de inspiracion nomas", y no se puede editar): las formas
 * de CORRECCIONES (un .kml en la raiz del proyecto, gitignored como todos los
 * .kml) reemplazan a las del mapa con el mismo nombre ("22-437645"), en la
 * misma capa; las que el mapa no tiene se agregan en la capa "Correcciones".
 */
const CORRECCIONES = 'zonas-correcciones.kml';

function conCorrecciones(zonas: Zona[]): Zona[] {
  if (!existsSync(CORRECCIONES)) return zonas;
  const propias = parse(readFileSync(CORRECCIONES, 'utf8'));
  const nombres = new Set(propias.map((z) => z.nombre));
  const capaDe = new Map(zonas.map((z) => [z.nombre, z.capa]));
  const out = [...zonas.filter((z) => !nombres.has(z.nombre)), ...propias.map((z) => ({ ...z, capa: capaDe.get(z.nombre) ?? 'Correcciones', origen: 'correccion' }))];
  console.log(`Correcciones propias (${CORRECCIONES}): ${propias.map((z) => z.nombre).join(', ') || 'ninguna'}.`);
  return out;
}

/**
 * Nombres mal escritos en el mapa (2026-12-09: "34-175080" estaba dibujada sobre la ruta 176080 y la 175080 de
 * verdad es "18-175080", "01-440015" sobre la 441015, "19-737865" sobre la 437865...). Con el nombre mal, la ruta
 * de verdad quedaba sin zona y la del nombre sumaba un poligono ajeno. Una zona de ruta pasa a llamarse como la
 * ruta S cuando S no tiene zona en el mapa, cae adentro al menos el 80 % de los medidores ubicados de S (5 o mas)
 * y al menos el 80 % de los medidores ubicados que caen adentro son de S. Se avisa cada cambio. Sin el padron
 * (vista_consulta) no cambia nada.
 */
const COINCIDENCIA_MINIMA = 0.8;

function adentro(la: number, lo: number, ring: number[]): boolean {
  let ok = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ai = ring[i]!, oi = ring[i + 1]!, aj = ring[j]!, oj = ring[j + 1]!;
    if (ai > la !== aj > la && lo < ((oj - oi) * (la - ai)) / (aj - ai) + oi) ok = !ok;
  }
  return ok;
}

function conNombresCorregidos(zonas: Zona[], db: DatabaseSync): Zona[] {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'vista_consulta'").get()) return zonas;
  const filas = db
    .prepare(
      `SELECT ruta, latitud AS la, longitud AS lo FROM vista_consulta
       WHERE ruta IS NOT NULL AND ruta <> '' AND latitud IS NOT NULL AND longitud IS NOT NULL AND latitud <> 0`,
    )
    .all() as Array<{ ruta: string; la: number | string; lo: number | string }>;
  const lat = new Float64Array(filas.length);
  const lng = new Float64Array(filas.length);
  const dePorRuta = new Map<string, number[]>();
  filas.forEach((f, i) => {
    lat[i] = Number(f.la);
    lng[i] = Number(f.lo);
    let l = dePorRuta.get(f.ruta);
    if (!l) dePorRuta.set(f.ruta, (l = []));
    l.push(i);
  });
  const caja = (rings: number[][]) => {
    const b = { minLa: Infinity, maxLa: -Infinity, minLo: Infinity, maxLo: -Infinity };
    for (const r of rings) {
      for (let i = 0; i < r.length; i += 2) {
        b.minLa = Math.min(b.minLa, r[i]!);
        b.maxLa = Math.max(b.maxLa, r[i]!);
        b.minLo = Math.min(b.minLo, r[i + 1]!);
        b.maxLo = Math.max(b.maxLo, r[i + 1]!);
      }
    }
    return b;
  };
  const deRuta = zonas.map((z, i) => ({ z, i, b: caja(z.poligonos) })).filter((x) => x.z.tipo === 'ruta');
  const enCaja = (i: number, b: ReturnType<typeof caja>) => lat[i]! >= b.minLa && lat[i]! <= b.maxLa && lng[i]! >= b.minLo && lng[i]! <= b.maxLo;
  const dentroDe = (i: number, z: Zona) => z.poligonos.some((r) => adentro(lat[i]!, lng[i]!, r));
  const conZona = new Set(deRuta.map((x) => x.z.ruta));
  const out = [...zonas];
  const usadas = new Set<number>();
  for (const [ruta, idx] of dePorRuta) {
    if (conZona.has(ruta) || idx.length < 5) continue;
    let mejor: { i: number; n: number } | null = null;
    for (const x of deRuta) {
      if (usadas.has(x.i)) continue;
      const n = idx.filter((i) => enCaja(i, x.b) && dentroDe(i, x.z)).length;
      if (n > (mejor?.n ?? 0)) mejor = { i: x.i, n };
    }
    if (!mejor || mejor.n < COINCIDENCIA_MINIMA * idx.length) continue;
    const z = zonas[mejor.i]!;
    const b = deRuta.find((x) => x.i === mejor.i)!.b;
    let todos = 0;
    for (let i = 0; i < lat.length; i++) if (enCaja(i, b) && dentroDe(i, z)) todos++;
    if (mejor.n < COINCIDENCIA_MINIMA * todos) continue;
    usadas.add(mejor.i);
    const nombre = `${z.ciclo}-${ruta}`;
    out[mejor.i] = { ...z, nombre, ruta, origen: 'nombre corregido' };
    console.log(
      `Nombre corregido: "${z.nombre}" es la ruta ${ruta} (adentro caen ${mejor.n} de sus ${idx.length} medidores ubicados ` +
        `y ${todos - mejor.n} de otras rutas).`,
    );
  }
  return out;
}

async function main() {
  const { text, origin } = await kmlText(source);
  const db = new DatabaseSync(DB_PATH);
  const zonas = conNombresCorregidos(conCorrecciones(parse(text)), db);
  if (!zonas.length) throw new Error('El mapa no tiene poligonos.');

  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
    DROP TABLE IF EXISTS zonas_nombres;
    CREATE TABLE zonas_nombres (nombre TEXT, nombre_mapa TEXT, origen TEXT);
  `);
  // De donde sale cada nombre (para el plano). Aparte de zonas: no entra en la huella del rearmado.
  const deNombre = db.prepare('INSERT INTO zonas_nombres (nombre, nombre_mapa, origen) VALUES (?, ?, ?)');
  db.exec('BEGIN');
  for (const z of zonas) if (z.origen !== 'mapa') deNombre.run(z.nombre, z.nombreMapa, z.origen);
  db.exec('COMMIT');

  // Con el mapa igual que la vez anterior, la tabla no se toca: la huella (huella.ts) lee la tabla entera, con la
  // fecha, y cambiarla haria rearmar todo en la proxima importacion sin que haya cambiado nada.
  const fila = (z: { capa: string; nombre: string; tipo: string; ruta: string | null; ciclo: string | null; poligonos: string }) =>
    JSON.stringify([z.capa, z.nombre, z.tipo, z.ruta, z.ciclo, z.poligonos]);
  const hayZonas = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'zonas'").get();
  const antes = hayZonas
    ? (db.prepare('SELECT capa, nombre, tipo, ruta, ciclo, poligonos FROM zonas ORDER BY id').all() as Parameters<typeof fila>[0][]).map(fila)
    : [];
  const ahora = zonas.map((z) => fila({ ...z, poligonos: JSON.stringify(z.poligonos) }));
  const igual = antes.length === ahora.length && antes.every((f, i) => f === ahora[i]);
  if (igual) console.log('El mapa no cambio desde la ultima vez: las zonas guardadas quedan como estaban.');
  else db.exec(`
    DROP TABLE IF EXISTS zonas;
    CREATE TABLE zonas (
      id          INTEGER PRIMARY KEY,
      capa        TEXT,
      nombre      TEXT,
      tipo        TEXT,   -- ruta, ciclo u otro
      ruta        TEXT,
      ciclo       TEXT,
      poligonos   TEXT,   -- JSON: [[lat, lng, lat, lng, ...], ...]
      actualizado TEXT
    );
    CREATE INDEX zonas_ruta ON zonas (ruta);
  `);
  const now = new Date().toISOString();
  const insert = db.prepare(
    'INSERT INTO zonas (capa, nombre, tipo, ruta, ciclo, poligonos, actualizado) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  db.exec('BEGIN');
  if (!igual) for (const z of zonas) insert.run(z.capa, z.nombre, z.tipo, z.ruta, z.ciclo, JSON.stringify(z.poligonos), now);
  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('mapa_zonas', ?)").run(origin);
  db.exec('COMMIT');
  const plano = escribirPlano(db);

  const count = (tipo: string) => zonas.filter((z) => z.tipo === tipo).length;
  const rutasMapa = new Set(zonas.filter((z) => z.ruta).map((z) => z.ruta));
  const hasRutas = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'rutas'").get();
  const rutasBase = hasRutas ? (db.prepare('SELECT DISTINCT external_id AS r FROM rutas').all() as { r: string }[]).map((r) => r.r) : [];
  const faltan = rutasBase.filter((r) => !rutasMapa.has(r));
  cerrarBase(db);

  console.log(`${igual ? 'En el mapa' : 'Guardadas'} ${zonas.length} zonas: ${count('ruta')} de ruta, ${count('ciclo')} de ciclo, ${count('otro')} otras.`);
  console.log(`Capas: ${[...new Set(zonas.map((z) => z.capa).filter(Boolean))].join(', ')}`);
  if (rutasBase.length) {
    console.log(`Rutas de la base con zona en el mapa: ${rutasBase.length - faltan.length} de ${rutasBase.length}.`);
    if (faltan.length) console.log(`Sin zona (se dibujan con el contorno de sus lecturas): ${faltan.slice(0, 15).join(', ')}${faltan.length > 15 ? '...' : ''}`);
  }
  console.log(
    `Plano en ${PLANO}: ${plano.rutas} rutas en ${plano.ciclos} ciclos, ${plano.sinZona} rutas sin zona, ` +
      `${plano.sinMedidores} zonas del mapa sin medidores.`,
  );
  if (!igual) {
    console.log('En el visualizador, apreta Recargar para verlas.');
    console.log('Las zonas cambiaron: rearma las ubicaciones con npm run extraer -- --vistas y despues npm run publicar.');
  }
}

main().catch((err) => {
  console.error(`No se pudieron bajar las zonas: ${err.message}`);
  process.exit(1);
});
