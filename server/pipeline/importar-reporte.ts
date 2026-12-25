#!/usr/bin/env node
// importar-reporte.ts
//
// Importa el reporte mensual de lecturas en Excel ("Reporte de lecturas por
// Zona-Contratista ... .xlsx") a medidores.db, sin perder nada:
//
//   reporte_lecturas     hoja "Total Lecturas": una fila por lectura, con todas
//                        las columnas del Excel (lector, fecha y hora, medidor,
//                        cuenta, cliente, direccion, ruta, recorrido, tarifa,
//                        consumos, coordenadas...).
//   reporte_ordenativos  hoja "Ordenativos": los codigos y observaciones de
//                        cada lectura.
//
// y despues rearma la tabla `ordenativos` (los ordenativos por medidor, ver
// ordenativos.ts) y completa el padron de medidores (ver padron.ts).
//
// Tambien lee los reportes de antes, con la hoja "Lecturas" en lugar de "Total
// Lecturas" y la fecha y la hora de los ordenativos juntas en una celda, y los
// que traen las lecturas en mas de una hoja: "Total Masivo" y "Total Ac" (el de
// agosto 2026), o "Total Lecturas" y ademas "Total Ac" (el de julio). Se leen
// todas: la misma lectura en dos hojas queda una sola (por la clave).
//
// Arregla al importar lo que el Excel trae mal: las coordenadas que perdieron
// el punto decimal ("-346372189" es -34.6372189), las fechas en otros
// formatos y los codigos de ordenativo de una cifra (se guardan con dos: "06").
// Esas reglas, los nombres de columna y que hojas se leen estan en
// shared/src/reglas/reporte.ts: son las mismas que usa la pagina al cargar un
// reporte (Cargar reportes), asi las dos guardan la misma clave para la misma
// fila. Lo que ya estaba guardado con el formato de antes se corrige al
// empezar; si asi aparece la misma fila dos veces (la misma lectura importada
// de dos archivos), quedan unidas en una.
//
// Nunca hay duplicados: cada fila tiene una clave (medidor, fecha, hora, tipo
// de actividad y coordenadas en las lecturas; medidor, fecha, hora,
// ordenativo, orden y dato en los ordenativos). Una fila que ya esta no se
// vuelve a agregar: solo se completan las columnas que tenia vacias. Asi se
// puede importar el reporte actualizado todas las veces que haga falta, o
// varios reportes que se pisan en fechas. Una columna nueva en el Excel se
// agrega sola a la tabla.
//
// Uso (desde la raiz del proyecto, donde esta medidores.db):
//
//   npm run importar -- "C:\Users\...\Downloads\Reporte de lecturas ... .xlsx"
//   npm run importar -- a.xlsx b.xlsx            varios: se rearma todo una sola vez, al final
//   npm run importar -- "<carpeta>"              todos los .xlsx de la carpeta y sus subcarpetas
//                                                (la de descarga-reportes: descargas/), salvo las
//                                                que empiezan con "_" (_revisar: los que la revision
//                                                aparto para volver a pedir)
//   npm run importar -- <...> --rearmar-todo     rearma todo aunque alcance con los dias nuevos (ver
//                                                incremental.ts: si nada mas cambio, solo esos dias)
//   npm run importar -- <...> --sin-rearmar      solo guarda las lecturas; despues,
//                                                npm run extraer -- --vistas rearma todo
//
// Cada archivo importado queda anotado en `reportes_importados` (nombre,
// tamano y fecha del archivo): si se vuelve a pasar sin cambios, se saltea. Asi
// la carpeta de los diarios se puede pasar entera cada vez y solo entran los
// dias nuevos (o los que se volvieron a bajar).
//
// Lee el .xlsx directamente (es un zip con XML adentro): no hace falta Excel
// ni instalar nada. El archivo trae datos personales y consumos de clientes:
// queda solo en la base local (esta en .gitignore, igual que los .xlsx).

import { DatabaseSync } from 'node:sqlite';
import type { SQLOutputValue } from 'node:sqlite';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { armarAnalisis } from './analisis.ts';
import { armarOrdenativos } from './ordenativos.ts';
import { actualizarPadron } from './padron.ts';
import { huellaEntradas } from './huella.ts';
import { porQueRearmarTodo, rearmarDias } from './incremental.ts';
import { abrirZip, filas, hojasDelLibro, textosCompartidos } from './xlsx.ts';
import type { Zip } from './xlsx.ts';
import { cerrarBase } from './base.ts';
import { opcionesOSalir } from './opciones.ts';
import {
  COLUMNAS_COORDENADAS,
  HOJA_LECTURAS,
  HOJA_ORDENATIVOS,
  columnasDeHoja,
  coordenada,
  corrector,
  dosCifras,
  fechaHora,
  momento,
  slug,
} from '@visualizador/shared/reglas/reporte';
import type { HojaDelReporte } from '@visualizador/shared/reglas/reporte';

const DB_PATH = 'medidores.db';
const LOTE = 5000; // filas por transaccion

/** Como se guarda una hoja del Excel (ver HOJAS). */
type DefHoja = {
  /** Que hojas son, los nombres de columna corregidos, la clave y los codigos: las reglas que comparte con la pagina. */
  reglas: HojaDelReporte;
  tabla: string;
  indices: string[][];
  /** Si la fecha no trae la hora, sale de la lectura del medidor ese dia (de reporte_lecturas). */
  horaDeLectura?: boolean;
};

/** Como se guarda cada hoja. */
const HOJAS: DefHoja[] = [
  {
    reglas: HOJA_LECTURAS,
    tabla: 'reporte_lecturas',
    indices: [['medidor'], ['fecha_lectura'], ['ruta'], ['placa', 'fecha_lectura', 'horario_lectura']],
  },
  {
    reglas: HOJA_ORDENATIVOS,
    tabla: 'reporte_ordenativos',
    indices: [['medidor'], ['placa', 'fecha_lectura', 'horario_lectura']],
    horaDeLectura: true,
  },
];

/** Un valor guardado como texto para las reglas (null si esta vacio). */
const texto = (v: SQLOutputValue | undefined): string | null => (v == null ? null : String(v));

// ---------- importacion ----------

/**
 * Corrige lo guardado con el formato de antes: fechas que no quedaron como
 * aaaa-mm-dd (con la hora pegada) y coordenadas sin el punto decimal. Esas
 * filas cambian de clave; si ya hay otra con la misma (la misma lectura,
 * importada de otro archivo), a esa se le completan los vacios con esta y
 * esta se borra: nunca quedan dos.
 */
function repararTabla(db: DatabaseSync, def: DefHoja): { corregidas: number; unidas: number } {
  const cols = (db.prepare(`PRAGMA table_info(${def.tabla})`).all() as { name: string }[]).map((c) => c.name);
  const has = (c: string) => cols.includes(c);
  const q = (n: string) => `"${n}"`;
  const { codigos, clave: columnasClave } = def.reglas;
  const conds: string[] = [];
  if (has('fecha_lectura')) conds.push(`fecha_lectura NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`);
  for (const c of COLUMNAS_COORDENADAS) if (has(c)) conds.push(`(${q(c)} GLOB '*[0-9][0-9][0-9][0-9][0-9]' AND ${q(c)} NOT LIKE '%.%')`);
  // Codigos de una cifra ("6") o con ceros de mas ("006").
  for (const c of codigos) if (has(c)) conds.push(`(${q(c)} GLOB '[0-9]' OR ${q(c)} GLOB '0[0-9][0-9]*')`);
  if (!conds.length) return { corregidas: 0, unidas: 0 };
  const filas = db.prepare(`SELECT rowid AS _fila, * FROM ${def.tabla} WHERE ${conds.join(' OR ')}`).all();
  if (!filas.length) return { corregidas: 0, unidas: 0 };

  const datos = cols.filter((c) => c !== 'clave' && c !== 'archivo' && c !== 'importado');
  // Solo cambian estas columnas (y la clave).
  const cambian = ['fecha_lectura', 'horario_lectura', 'fecha_hora', ...COLUMNAS_COORDENADAS, ...codigos].filter(has);
  const buscar = db.prepare(`SELECT rowid AS _fila FROM ${def.tabla} WHERE clave = ?`);
  const leer = db.prepare(`SELECT * FROM ${def.tabla} WHERE rowid = ?`);
  const actualizar = db.prepare(`UPDATE ${def.tabla} SET clave = ?, ${cambian.map((c) => `${q(c)} = ?`).join(', ')} WHERE rowid = ?`);
  const completar = db.prepare(`UPDATE ${def.tabla} SET ${datos.map((c) => `${q(c)} = COALESCE(${q(c)}, ?)`).join(', ')} WHERE rowid = ?`);
  const borrar = db.prepare(`DELETE FROM ${def.tabla} WHERE rowid = ?`);
  let corregidas = 0;
  let unidas = 0;
  db.exec('BEGIN');
  try {
    for (const f of filas) {
      const v = { ...f };
      if (has('fecha_lectura') && v['fecha_lectura'] != null) {
        const fh = fechaHora(String(v['fecha_lectura']));
        v['fecha_lectura'] = fh.fecha;
        if (fh.hora && has('horario_lectura') && !v['horario_lectura']) v['horario_lectura'] = fh.hora;
      }
      for (const c of COLUMNAS_COORDENADAS) if (has(c) && v[c] != null) v[c] = coordenada(String(v[c]));
      for (const c of codigos) if (has(c) && v[c] != null) v[c] = dosCifras(String(v[c]));
      if (has('fecha_hora')) v['fecha_hora'] = momento(texto(v['fecha_lectura']), texto(v['horario_lectura']));
      const clave = columnasClave.map((k) => (v[k] == null ? '' : String(v[k]))).join('|');
      const otra = buscar.get(clave) as { _fila: number } | undefined;
      const fila = f['_fila'] as number;
      if (otra && otra._fila !== fila) {
        // La misma fila dos veces: queda la que se importo primero, con los vacios completados.
        if (otra._fila < fila) {
          completar.run(...datos.map((c) => v[c] ?? null), otra._fila);
          borrar.run(fila);
        } else {
          const nueva = leer.get(otra._fila) as Record<string, SQLOutputValue>;
          borrar.run(otra._fila);
          actualizar.run(clave, ...cambian.map((c) => v[c] ?? null), fila);
          completar.run(...datos.map((c) => nueva[c] ?? null), fila);
        }
        unidas++;
      } else {
        actualizar.run(clave, ...cambian.map((c) => v[c] ?? null), fila);
        corregidas++;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { corregidas, unidas };
}

/** Las hojas del archivo que van a esa tabla (por cualquiera de sus nombres), en el orden del libro. */
function hojasDe(hojas: Map<string, string>, def: DefHoja): [string, string][] {
  const nombresHoja = def.reglas.hojas.map(slug);
  return [...hojas].filter(([n]) => nombresHoja.includes(slug(n)));
}

async function importarHoja(
  db: DatabaseSync,
  zip: Zip,
  hoja: string,
  parte: string,
  def: DefHoja,
  compartidos: string[],
  archivo: string,
  ahora: string,
  dias: Set<string>,
): Promise<{ leidas: number; nuevas: number }> {
  const it = filas(zip, parte, compartidos);
  const primera = await it.next();
  if (primera.done) return { leidas: 0, nuevas: 0 };

  // Encabezado -> nombres de columna (sin repetir), como en la pagina.
  const { cols, sinHora } = columnasDeHoja(primera.value, def.reglas);

  // Algunos reportes (los de antes y los diarios) no traen la hora en una
  // columna aparte: viene pegada a la fecha ("23-09-2026 10:21:34"). Se separa,
  // asi la fila tiene la misma clave que en el reporte mensual y no se duplica
  // al importar los dos. En los ordenativos, si la fecha no trae la hora, se
  // toma la de la lectura del mismo medidor ese dia (si hubo una sola).
  let horaDe: ((placa: string, dia: string) => string) | undefined;
  if (sinHora) {
    const hayLecturas =
      def.horaDeLectura && !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'reporte_lecturas'").get();
    const buscar = hayLecturas
      ? db.prepare('SELECT DISTINCT horario_lectura AS h FROM reporte_lecturas WHERE placa = ? AND fecha_lectura = ? LIMIT 2')
      : null;
    if (buscar) {
      horaDe = (placa, dia) => {
        const r = buscar.all(placa, dia) as { h: SQLOutputValue }[];
        return r.length === 1 && r[0]!.h != null ? String(r[0]!.h) : '';
      };
    }
    console.log(`  ${hoja}: la hora no viene en una columna aparte; se toma la que trae la fecha.`);
  }
  const nombres = cols.map((c) => c.nombre);
  for (const k of def.reglas.clave) {
    if (!nombres.includes(k)) throw new Error(`La hoja "${hoja}" no tiene la columna ${k}: no se puede importar sin duplicar.`);
  }

  const q = (n: string) => `"${n}"`;
  db.exec(`CREATE TABLE IF NOT EXISTS ${def.tabla} (
    clave TEXT PRIMARY KEY, medidor TEXT, fecha_hora TEXT, ${nombres.map(q).join(', ')}, archivo TEXT, importado TEXT)`);
  const hay = new Set((db.prepare(`PRAGMA table_info(${def.tabla})`).all() as { name: string }[]).map((c) => c.name));
  for (const n of nombres) {
    if (!hay.has(n)) {
      db.exec(`ALTER TABLE ${def.tabla} ADD COLUMN ${q(n)}`);
      console.log(`  columna nueva en ${def.tabla}: ${n}`);
    }
  }
  for (const idx of def.indices) {
    db.exec(`CREATE INDEX IF NOT EXISTS ${def.tabla}_${idx.join('_')} ON ${def.tabla} (${idx.map(q).join(', ')})`);
  }
  // Una vez por tabla y corrida: recorre la tabla entera, y lo que entra en esta corrida ya viene corregido.
  if (!reparadas.has(def.tabla)) {
    reparadas.add(def.tabla);
    const r = repararTabla(db, def);
    // Cambiaron filas de dias que ya estaban: se rearma entero (incremental.ts).
    if (r.corregidas || r.unidas) filasViejasCambiadas = true;
    if (r.corregidas || r.unidas) {
      console.log(
        `  ${def.tabla}: ${r.corregidas.toLocaleString('es-AR')} filas guardadas con el formato de antes corregidas` +
          (r.unidas ? `, ${r.unidas.toLocaleString('es-AR')} unidas con la misma fila de otro archivo` : '') + '.',
      );
    }
  }

  // Una fila que ya esta solo completa lo que tenia vacio; nunca se duplica.
  const todas = ['clave', 'medidor', 'fecha_hora', ...nombres, 'archivo', 'importado'];
  const completar = ['medidor', 'fecha_hora', ...nombres];
  const insertar = db.prepare(`
    INSERT INTO ${def.tabla} (${todas.map(q).join(', ')}) VALUES (${todas.map(() => '?').join(', ')})
    ON CONFLICT (clave) DO UPDATE SET
      ${completar.map((n) => `${q(n)} = COALESCE(${def.tabla}.${q(n)}, excluded.${q(n)})`).join(',\n      ')}
  `);

  // Las filas nuevas van al final (rowid creciente; nada se borra mientras se importa): contar asi es
  // instantaneo, y count(*) recorre la tabla entera en cada hoja de cada archivo.
  const ultimaFila = () => (db.prepare(`SELECT COALESCE(max(rowid), 0) AS n FROM ${def.tabla}`).get() as { n: number }).n;
  const antes = ultimaFila();
  const iFecha = nombres.indexOf('fecha_lectura');
  const iHora = nombres.indexOf('horario_lectura');
  const iPlaca = nombres.indexOf('placa');
  const iClave = def.reglas.clave.map((k) => nombres.indexOf(k));
  // Fecha, hora, coordenadas y codigos: las mismas correcciones que la pagina (corrector, en shared).
  const corregir = corrector(nombres, def.reglas, horaDe);
  let leidas = 0;
  let enLote = 0;
  db.exec('BEGIN');
  try {
    for await (const fila of it) {
      const valores = cols.map((c) => (fila[c.i] ?? '').trim());
      if (valores.every((v) => v === '')) continue;
      corregir(valores);
      const placa = iPlaca >= 0 ? valores[iPlaca]! : '';
      // El medidor es la placa sin el sufijo: "2200000-538" -> "2200000", como en la API.
      const medidor = placa.split('-')[0]!.trim() || null;
      const cuando = momento(valores[iFecha] ?? null, valores[iHora] ?? null);
      const clave = iClave.map((i) => valores[i]).join('|');
      insertar.run(clave, medidor, cuando, ...valores.map((v) => (v === '' ? null : v)), archivo, ahora);
      // Los dias que trae el archivo: lo que se rearma (incremental.ts).
      if (iFecha >= 0 && valores[iFecha]) dias.add(valores[iFecha]!);
      leidas++;
      if (++enLote >= LOTE) {
        db.exec('COMMIT');
        db.exec('BEGIN');
        enLote = 0;
      }
      if (leidas % 100000 === 0) console.log(`  ${hoja}: ${leidas.toLocaleString('es-AR')} filas...`);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  const nuevas = ultimaFila() - antes;
  console.log(
    `${hoja}: ${leidas.toLocaleString('es-AR')} filas en el archivo; ` +
      `${nuevas.toLocaleString('es-AR')} nuevas, ${(leidas - nuevas).toLocaleString('es-AR')} ya estaban.`,
  );
  return { leidas, nuevas };
}

/** Tablas que ya se revisaron con repararTabla en esta corrida. */
const reparadas = new Set<string>();
/** repararTabla corrigio filas guardadas antes (de otros dias): rearmar solo los dias nuevos no alcanza. */
let filasViejasCambiadas = false;

/**
 * Los .xlsx a importar: cada archivo tal cual y, de cada carpeta, los de
 * adentro y de sus subcarpetas, salvo las que empiezan con "_" (`_revisar` de
 * descarga-reportes: los dias que la revision aparto) y los temporales de Excel
 * ("~$..."). En orden de ruta, sin repetir.
 */
export function archivosAImportar(rutas: string[]): string[] {
  const out: string[] = [];
  const recorrer = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.isDirectory()) {
        if (!e.name.startsWith('_')) recorrer(join(dir, e.name));
      } else if (/\.xlsx$/i.test(e.name) && !e.name.startsWith('~$')) out.push(join(dir, e.name));
    }
  };
  for (const r of rutas) {
    if (statSync(r).isDirectory()) recorrer(r);
    else out.push(r);
  }
  return [...new Set(out)];
}

/** Anota cada archivo importado, para saltearlo si se vuelve a pasar sin cambios. */
function crearRegistro(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS reportes_importados (
    archivo TEXT PRIMARY KEY, tamano INTEGER, modificado TEXT, lecturas INTEGER, lecturas_nuevas INTEGER,
    ordenativos INTEGER, ordenativos_nuevos INTEGER, importado TEXT)`);
}

async function main() {
  const { valores: op, posicionales: rutas } = opcionesOSalir('importar', { 'sin-rearmar': { type: 'boolean' }, 'rearmar-todo': { type: 'boolean' } });
  const sinRearmar = !!op['sin-rearmar'];
  const rearmarTodo = !!op['rearmar-todo'];
  if (!rutas.length) {
    console.log('Uso: npm run importar -- "<reporte .xlsx o carpeta>" [mas] [--sin-rearmar]');
    process.exit(1);
  }
  for (const r of rutas) {
    if (!existsSync(r)) {
      console.error(`No existe: ${r}`);
      process.exit(1);
    }
  }
  const archivos = archivosAImportar(rutas);
  if (!archivos.length) {
    console.error('No hay ningun .xlsx para importar.');
    process.exit(1);
  }
  const t0 = Date.now();
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  crearRegistro(db);
  const ahora = new Date().toISOString();
  // Lo que uso el ultimo rearmado, antes de importar: si sigue igual, se rearma solo lo nuevo (incremental.ts).
  const huellaAntes = sinRearmar || rearmarTodo ? '' : huellaEntradas(db);
  const dias = new Set<string>();
  const registrado = db.prepare('SELECT tamano, modificado FROM reportes_importados WHERE archivo = ?');
  const registrar = db.prepare(`INSERT INTO reportes_importados VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (archivo) DO UPDATE SET tamano = excluded.tamano, modificado = excluded.modificado, lecturas = excluded.lecturas,
      lecturas_nuevas = excluded.lecturas_nuevas, ordenativos = excluded.ordenativos, ordenativos_nuevos = excluded.ordenativos_nuevos,
      importado = excluded.importado`);
  let importados = 0;
  let salteados = 0;
  for (const [i, archivo] of archivos.entries()) {
    const nombre = basename(archivo);
    const st = statSync(archivo);
    const modificado = st.mtime.toISOString();
    const antes = registrado.get(nombre) as { tamano: number; modificado: string } | undefined;
    if (antes && antes.tamano === st.size && antes.modificado === modificado) {
      salteados++;
      continue;
    }
    console.log(`\n[${i + 1}/${archivos.length}] Leyendo ${nombre} ...`);
    const zip = abrirZip(archivo);
    const hojas = hojasDelLibro(zip);
    const compartidos = textosCompartidos(zip);
    const cuenta = { reporte_lecturas: { leidas: 0, nuevas: 0 }, reporte_ordenativos: { leidas: 0, nuevas: 0 } } as Record<string, { leidas: number; nuevas: number }>;
    for (const def of HOJAS) {
      const partes = hojasDe(hojas, def);
      if (!partes.length) console.log(`La hoja "${def.reglas.hojas[0]}" no esta en el archivo (hojas: ${[...hojas.keys()].join(', ')}). Se saltea.`);
      for (const [hoja, parte] of partes) {
        const r = await importarHoja(db, zip, hoja, parte, def, compartidos, nombre, ahora, dias);
        const c = cuenta[def.tabla]!;
        c.leidas += r.leidas;
        c.nuevas += r.nuevas;
      }
    }
    const l = cuenta['reporte_lecturas']!;
    const o = cuenta['reporte_ordenativos']!;
    registrar.run(nombre, st.size, modificado, l.leidas, l.nuevas, o.leidas, o.nuevas, ahora);
    importados++;
  }
  if (salteados) console.log(`\n${salteados} archivo(s) ya importados antes, sin cambios: se saltearon.`);
  if (!importados) {
    cerrarBase(db);
    console.log('No habia nada nuevo para importar.');
    return;
  }
  if (sinRearmar) {
    cerrarBase(db);
    console.log(`\n${importados} archivo(s) importados en ${Math.round((Date.now() - t0) / 1000)} s, sin rearmar. Para rearmar: npm run extraer -- --vistas`);
    return;
  }

  // Solo lo nuevo, si nada mas cambio desde el ultimo rearmado (incremental.ts).
  const porQue = rearmarTodo ? 'se pidio con --rearmar-todo' : filasViejasCambiadas ? 'se corrigieron filas guardadas antes' : porQueRearmarTodo(db, huellaAntes, dias);
  if (!porQue) {
    const lista = [...dias].sort();
    console.log(`\nRearmando solo lo de ${lista.length === 1 ? `el ${lista[0]}` : `los ${lista.length} dias (${lista[0]} a ${lista.at(-1)})`}...`);
    const r = rearmarDias(db, dias, ahora);
    const { n } = db.prepare('SELECT count(*) AS n FROM padron').get() as { n: number };
    cerrarBase(db);
    console.log(
      `Listo en ${Math.round((Date.now() - t0) / 1000)} s: ${r.medidores.toLocaleString('es-AR')} medidores visitados esos dias` +
        `. El padron tiene ${n.toLocaleString('es-AR')} medidores` +
        ` (${r.nuevos.toLocaleString('es-AR')} nuevos).`,
    );
    return;
  }
  console.log(`\nRearmando todo: ${porQue}.`);
  console.log('Armando los ordenativos por medidor...');
  const ordenativos = armarOrdenativos(db);
  if (ordenativos !== null) console.log(`La tabla ordenativos tiene ${ordenativos.toLocaleString('es-AR')}.`);

  console.log('Actualizando el padron de medidores...');
  const nuevos = actualizarPadron(db, ahora);
  const { n } = db.prepare('SELECT count(*) AS n FROM padron').get() as { n: number };
  console.log('Armando los analisis (dia a dia, medidores sin lectura...)...');
  armarAnalisis(db);
  cerrarBase(db);
  console.log(
    `Listo en ${Math.round((Date.now() - t0) / 1000)} s. El padron tiene ${n.toLocaleString('es-AR')} medidores ` +
      `(${nuevos.toLocaleString('es-AR')} nuevos).`,
  );
}

// Solo si se corre (npm run importar), no si otro modulo lo importa.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
