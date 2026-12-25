#!/usr/bin/env node
// respaldo.ts
//
// Copia de seguridad de medidores.db: una por dia, comprimida, en respaldos/
// (esta en .gitignore: son datos personales), y al lado una copia de los
// archivos hechos a mano que no estan en git ni en la base (ARCHIVOS_A_MANO:
// las correcciones de la minuta, los criterios, los epigrafes de las fotos...).
//
//   respaldos/medidores-2026-09-25.db.gz
//   respaldos/archivos-2026-09-25/correcciones-codigos.json ...
//
// Que copias quedan (2026-11-21; antes no se borraba ninguna y ya eran 12 GB,
// con copias de 2 GB): todas las de los ultimos 7 dias, la ultima de cada una
// de las ultimas 4 semanas y la ultima de cada uno de los ultimos 12 meses
// (2026-11-22: antes "para siempre"; con datos personales hace falta un plazo,
// y cada copia tiene todo lo de las anteriores, asi que la historia que no se
// puede volver a bajar sigue en las copias nuevas). La mas nueva nunca se borra.
// Las demas se borran despues de cada copia nueva que salio bien. Un archivo
// con otro nombre (medidores-2026-10-02-antes-del-portal.db.gz) no se toca.
//
// Si se corre dos veces el mismo dia, la copia de ese dia se reemplaza por la
// nueva: el archivo del dia se va actualizando. La copia sale de VACUUM INTO,
// una foto consistente de la base aunque el visualizador la tenga abierta, y
// se revisa (PRAGMA quick_check) antes de comprimirla. Con menos de 20 GB
// libres en el disco no copia y avisa, para no llenarlo.
//
// Uso (desde la raiz del proyecto, donde esta medidores.db):
//
//   npm run respaldo                              la copia de hoy
//   npm run respaldo -- --lista                   las copias que hay
//   npm run respaldo -- --podar --probar          que copias se borrarian, sin borrar nada
//   npm run respaldo -- --podar                   las borra (sin hacer una copia nueva)
//   npm run respaldo -- --afuera E:\              lleva la copia mas nueva (y sus archivos a mano)
//                                                 a un pendrive o disco externo, en
//                                                 E:\respaldos-visualizador\ (quedan las 2 mas nuevas)
//   npm run respaldo -- --restaurar 2026-09-25    descomprime esa copia en
//                                                 medidores-restaurado.db (no toca medidores.db);
//                                                 los archivos a mano estan tal cual en
//                                                 respaldos/archivos-2026-09-25/
//
// Para el script diario:
//
//   import { respaldar } from './respaldo.ts';
//   const { archivo, bytes, borradas } = await respaldar();

import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { createGunzip, createGzip } from 'node:zlib';
import { soloOpciones } from './opciones.ts';

const DB_PATH = 'medidores.db';
const CARPETA = 'respaldos';
const RESTAURADO = 'medidores-restaurado.db';
/** Por debajo de esto no se copia: una copia comprimida pesa unos 2 GB (la base, unos 10). */
const LIBRE_MINIMO = 20 * 1024 ** 3;

/**
 * Los archivos hechos a mano que no estan en git (.gitignore: datos de la
 * empresa o del personal) ni en la base: si se pierde la PC, no se pueden
 * volver a armar. Se copian tal cual con cada respaldo.
 */
export const ARCHIVOS_A_MANO = [
  'correcciones-codigos.json',
  'criterios-agregados.json',
  'epigrafes-fotos.json',
  'fotos-auditorias.json',
  'lecturistas.json',
  'zonas-correcciones.kml',
];

/** Todas las copias de los ultimos DIAS dias. */
const DIAS = 7;
/** La ultima copia de cada una de las ultimas SEMANAS semanas (de lunes a domingo). */
const SEMANAS = 4;
/** La ultima copia de cada uno de los ultimos MESES meses (contando el actual). */
const MESES = 12;

/** El mes de una fecha AAAA-MM-DD como numero (anio * 12 + mes). */
const mesNumero = (fecha: string) => Number(fecha.slice(0, 4)) * 12 + Number(fecha.slice(5, 7)) - 1;

const diaNumero = (fecha: string) => Math.floor(Date.parse(`${fecha}T00:00:00Z`) / 86_400_000);
/** El lunes de la semana de esa fecha, como numero de dia (el 1/1/1970 fue jueves). */
const lunesDe = (fecha: string) => {
  const n = diaNumero(fecha);
  return n - ((n + 3) % 7);
};

/**
 * Que copias (por fecha) se borran: quedan las de los ultimos DIAS dias, la
 * ultima de cada una de las ultimas SEMANAS semanas, la ultima de cada uno de
 * los ultimos MESES meses y la mas nueva de todas. Sin efectos: lo prueba server/test/respaldo.test.ts.
 */
export function queBorrar(fechas: string[], hoy: string): string[] {
  const todas = [...new Set(fechas)].sort();
  if (!todas.length) return [];
  const quedan = new Set<string>([todas[todas.length - 1]!]);
  const hoyN = diaNumero(hoy);
  const desdeLunes = lunesDe(hoy) - (SEMANAS - 1) * 7;
  const ultimaPorSemana = new Map<number, string>();
  const ultimaPorMes = new Map<string, string>();
  for (const f of todas) {
    if (hoyN - diaNumero(f) < DIAS) quedan.add(f);
    if (lunesDe(f) >= desdeLunes) ultimaPorSemana.set(lunesDe(f), f);
    if (mesNumero(hoy) - mesNumero(f) < MESES) ultimaPorMes.set(f.slice(0, 7), f);
  }
  for (const f of ultimaPorSemana.values()) quedan.add(f);
  for (const f of ultimaPorMes.values()) quedan.add(f);
  return todas.filter((f) => !quedan.has(f));
}

const carpetaArchivosDe = (fecha: string) => join(CARPETA, `archivos-${fecha}`);

/** Las fechas de las copias de archivos a mano que hay (respaldos/archivos-AAAA-MM-DD/). */
function fechasDeArchivos(): string[] {
  if (!existsSync(CARPETA)) return [];
  return readdirSync(CARPETA)
    .map((n) => /^archivos-(\d{4}-\d{2}-\d{2})$/.exec(n)?.[1])
    .filter((f): f is string => !!f);
}

/** Copia los archivos a mano que haya a respaldos/archivos-<fecha>/ (si ya habia, se reemplaza). */
function copiarArchivosAMano(fecha: string): string[] {
  const carpeta = carpetaArchivosDe(fecha);
  rmSync(carpeta, { recursive: true, force: true });
  const hay = ARCHIVOS_A_MANO.filter((a) => existsSync(a));
  if (!hay.length) return [];
  mkdirSync(carpeta, { recursive: true });
  for (const a of hay) copyFileSync(a, join(carpeta, a));
  return hay;
}

/**
 * Borra las copias que ya no hacen falta (queBorrar): la base comprimida y
 * los archivos a mano de esa fecha. Con `probar`, solo dice cuales.
 */
export function podar({ hoy = hoyLocal(), probar = false }: { hoy?: string; probar?: boolean } = {}): { fechas: string[]; bytes: number } {
  const bases = listarRespaldos();
  const fechas = queBorrar([...bases.map((c) => c.fecha), ...fechasDeArchivos()], hoy);
  let bytes = 0;
  for (const f of fechas) {
    const base = bases.find((c) => c.fecha === f);
    if (base) bytes += base.bytes;
    if (probar) continue;
    if (base) rmSync(base.archivo, { force: true });
    rmSync(carpetaArchivosDe(f), { recursive: true, force: true });
  }
  return { fechas, bytes };
}

/** La fecha de hoy en la hora de la maquina ("2026-09-25"). */
function hoyLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const archivoDe = (fecha: string) => join(CARPETA, `medidores-${fecha}.db.gz`);

/** 1234567890 -> "1.15 GB". */
function tamano(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

/**
 * Hace (o rehace) la copia de hoy, con los archivos a mano, y despues borra
 * las que ya no hacen falta (podar). Devuelve el archivo, su tamano
 * comprimido, el de la base copiada, los archivos a mano copiados y las
 * fechas de las copias borradas.
 */
export async function respaldar({ db = DB_PATH, fecha = hoyLocal() }: { db?: string; fecha?: string } = {}): Promise<{
  archivo: string;
  bytes: number;
  original: number;
  aMano: string[];
  borradas: string[];
}> {
  if (!existsSync(db)) throw new Error(`No existe ${db}.`);
  mkdirSync(CARPETA, { recursive: true });
  const { bavail, bsize } = statfsSync(CARPETA);
  if (bavail * bsize < LIBRE_MINIMO) {
    throw new Error(`Quedan ${tamano(bavail * bsize)} libres en el disco: no se hizo la copia (hacen falta ${tamano(LIBRE_MINIMO)}). Libera espacio o mueve respaldos/ a otro disco.`);
  }
  const final = archivoDe(fecha);
  const copia = join(CARPETA, `.medidores-${fecha}.db.tmp`);
  const comprimido = `${final}.tmp`;
  rmSync(copia, { force: true });
  rmSync(comprimido, { force: true });
  try {
    const origen = new DatabaseSync(db, { readOnly: true });
    try {
      origen.prepare('VACUUM INTO ?').run(copia);
    } finally {
      origen.close();
    }
    const revisar = new DatabaseSync(copia, { readOnly: true });
    try {
      const ok = revisar.prepare('PRAGMA quick_check').all().map((r) => Object.values(r)[0]);
      if (ok.length !== 1 || ok[0] !== 'ok') throw new Error(`La copia no paso la revision: ${ok.slice(0, 3).join('; ')}`);
    } finally {
      revisar.close();
    }
    const original = statSync(copia).size;
    await pipeline(createReadStream(copia), createGzip({ level: 6 }), createWriteStream(comprimido));
    // Recien con la copia completa se reemplaza la del dia (si ya habia una).
    renameSync(comprimido, final);
    const aMano = copiarArchivosAMano(fecha);
    // Y recien con la copia nueva en su lugar se borran las viejas que sobran.
    const { fechas: borradas } = podar({ hoy: fecha });
    return { archivo: final, bytes: statSync(final).size, original, aMano, borradas };
  } finally {
    rmSync(copia, { force: true });
    rmSync(comprimido, { force: true });
  }
}

/** Las copias que hay (en respaldos/ u otra carpeta), de la mas vieja a la mas nueva. */
export function listarRespaldos(carpeta = CARPETA): { fecha: string; archivo: string; bytes: number }[] {
  if (!existsSync(carpeta)) return [];
  return readdirSync(carpeta)
    .map((n) => /^medidores-(\d{4}-\d{2}-\d{2})\.db\.gz$/.exec(n))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ fecha: m[1]!, archivo: join(carpeta, m[0]), bytes: statSync(join(carpeta, m[0])).size }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** La carpeta que se crea en el pendrive o disco externo (copiarAfuera). */
export const CARPETA_AFUERA = 'respaldos-visualizador';
/** Cuantas copias quedan afuera: las mas nuevas (un pendrive no tiene lugar para todas). */
const QUEDAN_AFUERA = 2;

async function sha256(archivo: string): Promise<string> {
  const h = createHash('sha256');
  await pipeline(createReadStream(archivo), h);
  return h.digest('hex');
}

/**
 * Copia la copia mas nueva (la base comprimida y sus archivos a mano) a otro
 * disco: un pendrive o disco externo (el consejo de revision, 2026-11-21: si
 * se rompe el disco de la PC, se perdian la base y todas sus copias juntas).
 * Queda en <destino>/respaldos-visualizador/, se compara byte a byte (sha256)
 * con el original y ahi quedan solo las QUEDAN_AFUERA mas nuevas. Si ya
 * estaba igual, no la vuelve a copiar.
 */
export async function copiarAfuera(destino: string, { origen = CARPETA }: { origen?: string } = {}): Promise<{ archivo: string; copiado: boolean; borradas: string[] }> {
  if (!existsSync(destino)) throw new Error(`No existe ${destino}: conecta el pendrive o disco y fijate la letra (por ejemplo E:\\).`);
  const ultima = listarRespaldos(origen).at(-1);
  if (!ultima) throw new Error('Todavia no hay copias para llevar afuera: npm run respaldo');
  const carpeta = join(destino, CARPETA_AFUERA);
  mkdirSync(carpeta, { recursive: true });
  const nombre = `medidores-${ultima.fecha}.db.gz`;
  const final = join(carpeta, nombre);
  const hash = await sha256(ultima.archivo);
  let copiado = false;
  if (!existsSync(final) || statSync(final).size !== ultima.bytes || (await sha256(final)) !== hash) {
    const { bavail, bsize } = statfsSync(carpeta);
    if (bavail * bsize < ultima.bytes + 100 * 1024 ** 2) throw new Error(`En ${destino} quedan ${tamano(bavail * bsize)} libres y la copia pesa ${tamano(ultima.bytes)}.`);
    const tmp = `${final}.tmp`;
    try {
      copyFileSync(ultima.archivo, tmp);
      if ((await sha256(tmp)) !== hash) throw new Error(`La copia en ${destino} salio distinta del original: el pendrive o disco puede estar fallando.`);
      renameSync(tmp, final);
    } finally {
      rmSync(tmp, { force: true });
    }
    copiado = true;
  }
  // Los archivos a mano de esa fecha, tal cual.
  const aMano = join(origen, `archivos-${ultima.fecha}`);
  if (existsSync(aMano)) {
    const dest = join(carpeta, `archivos-${ultima.fecha}`);
    rmSync(dest, { recursive: true, force: true });
    mkdirSync(dest, { recursive: true });
    for (const a of readdirSync(aMano)) copyFileSync(join(aMano, a), join(dest, a));
  }
  // Solo las mas nuevas: las demas se borran (solo despues de copiar bien la nueva).
  const afuera = listarRespaldos(carpeta).map((c) => c.fecha);
  const borradas = afuera.slice(0, Math.max(0, afuera.length - QUEDAN_AFUERA));
  for (const f of borradas) {
    rmSync(join(carpeta, `medidores-${f}.db.gz`), { force: true });
    rmSync(join(carpeta, `archivos-${f}`), { recursive: true, force: true });
  }
  return { archivo: final, copiado, borradas };
}

/** Descomprime la copia de una fecha en medidores-restaurado.db, sin tocar medidores.db. */
export async function restaurar(fecha: string): Promise<string> {
  const origen = archivoDe(fecha);
  if (!existsSync(origen)) throw new Error(`No hay copia del ${fecha} (npm run respaldo -- --lista).`);
  if (existsSync(RESTAURADO)) throw new Error(`Ya existe ${RESTAURADO}: renombralo o borralo antes de restaurar otra copia.`);
  const tmp = `${RESTAURADO}.tmp`;
  try {
    await pipeline(createReadStream(origen), createGunzip(), createWriteStream(tmp));
    renameSync(tmp, RESTAURADO);
  } finally {
    rmSync(tmp, { force: true });
  }
  return RESTAURADO;
}

async function main() {
  const op = soloOpciones('respaldo', {
    lista: { type: 'boolean' },
    podar: { type: 'boolean' },
    probar: { type: 'boolean' },
    afuera: { type: 'string' },
    restaurar: { type: 'string' },
  });
  if (op.probar && !op.podar) throw new Error('--probar va con --podar: npm run respaldo -- --podar --probar. No se hizo nada.');
  if (op.lista) {
    const copias = listarRespaldos();
    if (!copias.length) console.log('Todavia no hay copias (npm run respaldo).');
    for (const c of copias) console.log(`${c.fecha}  ${tamano(c.bytes).padStart(9)}  ${c.archivo}`);
    if (copias.length) console.log(`${copias.length} copias, ${tamano(copias.reduce((t, c) => t + c.bytes, 0))} en total.`);
    return;
  }
  if (op.podar) {
    const probar = !!op.probar;
    const { fechas, bytes } = podar({ probar });
    if (!fechas.length) console.log('No sobra ninguna copia.');
    else console.log(`${probar ? 'Se borrarian' : 'Borradas'} ${fechas.length} copias (${tamano(bytes)}): ${fechas.join(', ')}`);
    if (probar && fechas.length) console.log('Para borrarlas: npm run respaldo -- --podar');
    return;
  }
  if (op.afuera !== undefined) {
    if (!op.afuera) throw new Error('Indica el pendrive o disco: npm run respaldo -- --afuera E:\\');
    const t0 = Date.now();
    const r = await copiarAfuera(op.afuera);
    console.log(`${r.copiado ? 'Copiada y comprobada' : 'Ya estaba (identica)'}: ${r.archivo} (${((Date.now() - t0) / 1000).toFixed(0)} s), con sus archivos a mano.`);
    if (r.borradas.length) console.log(`Copias viejas borradas de ahi: ${r.borradas.join(', ')}.`);
    console.log('Guarda el pendrive o disco lejos de la PC. Tiene datos personales: mejor con BitLocker (clic derecho en la unidad > Activar BitLocker).');
    return;
  }
  if (op.restaurar !== undefined) {
    const fecha = op.restaurar;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('Indica la fecha de la copia: npm run respaldo -- --restaurar 2026-09-25');
    const archivo = await restaurar(fecha);
    console.log(`Copia del ${fecha} restaurada en ${archivo}. Para usarla, cerra el visualizador y reemplaza medidores.db por ese archivo.`);
    return;
  }
  const t0 = Date.now();
  const r = await respaldar();
  console.log(`Copia de hoy: ${r.archivo} (${tamano(r.bytes)}, la base pesa ${tamano(r.original)}) en ${((Date.now() - t0) / 1000).toFixed(0)} s.`);
  console.log(`Archivos a mano copiados: ${r.aMano.length ? r.aMano.join(', ') : 'ninguno'}.`);
  if (r.borradas.length) console.log(`Copias viejas borradas: ${r.borradas.join(', ')}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
