#!/usr/bin/env node
// probar-incremental.ts
//
// Comprueba que rearmar solo los dias nuevos (server/pipeline/incremental.ts)
// da lo mismo que rearmar todo. Nunca toca la base que se le pasa: trabaja en
// copias.
//
//   node server/herramientas/probar-incremental.ts --base <medidores.db> --dias 3 [--carpeta <dir>]
//       en una copia saca los ultimos N dias de lecturas y ordenativos del
//       reporte, rearma todo, los vuelve a poner y rearma de las dos formas
//       (entera y solo esos dias); despues compara (abajo). Con la base de
//       prueba (npm run base-prueba) tarda segundos; con la real, horas.
//
//   node server/herramientas/probar-incremental.ts --comparar <a.db> <b.db>
//       compara las tablas que arma el rearmado: las mismas filas (y, en las
//       chicas que la pagina muestra en el orden de la tabla, el mismo orden).
//       Sin las columnas que dicen cuando se importo (importado, primera_vez).
//
// Sale con 1 si hay diferencias.

import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { armarAnalisis } from '../pipeline/analisis.ts';
import { cerrarBase } from '../pipeline/base.ts';
import { huellaEntradas } from '../pipeline/huella.ts';
import { porQueRearmarTodo, rearmarDias } from '../pipeline/incremental.ts';
import { armarOrdenativos } from '../pipeline/ordenativos.ts';
import { actualizarPadron } from '../pipeline/padron.ts';

const args = process.argv.slice(2);
const opcion = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};

/** Las tablas que arma el rearmado; true: la pagina las muestra en el orden de la tabla (se compara tambien el orden). */
const TABLAS: Record<string, boolean> = {
  ordenativos: false,
  padron: false,
  lecturas_todas: false,
  dia_rutas: true,
  medidores_problema: true,
  zonas_rutas: false,
  dias_dudosos: false,
};
/** Lo que depende de cuando se corrio, no de los datos. */
const SIN = new Set(['primera_vez', 'importado', 'actualizado']);

const columnasDe = (db: DatabaseSync, esquema: string, t: string) =>
  (db.prepare(`SELECT name FROM pragma_table_info(?, ?)`).all(t, esquema) as { name: string }[]).map((c) => c.name);

function comparar(a: string, b: string): number {
  const db = new DatabaseSync(a, { readOnly: true });
  db.exec(`ATTACH DATABASE '${b.replace(/'/g, "''")}' AS b`);
  db.exec('PRAGMA temp_store = MEMORY; PRAGMA cache_size = -262144;');
  let diferencias = 0;
  for (const [t, conOrden] of Object.entries(TABLAS)) {
    const ca = columnasDe(db, 'main', t);
    const cb = columnasDe(db, 'b', t);
    if (!ca.length && !cb.length) continue;
    if (ca.join() !== cb.join()) {
      console.log(`✗ ${t}: columnas distintas\n    ${ca.join(', ')}\n    ${cb.join(', ')}`);
      diferencias++;
      continue;
    }
    const cols = ca.filter((c) => !SIN.has(c)).map((c) => `"${c}"`).join(', ');
    const n = (e: string) => (db.prepare(`SELECT count(*) AS n FROM ${e}.${t}`).get() as { n: number }).n;
    const [na, nb] = [n('main'), n('b')];
    const solo = (x: string, y: string) => db.prepare(`SELECT ${cols} FROM ${x}.${t} EXCEPT SELECT ${cols} FROM ${y}.${t}`).all();
    const enA = solo('main', 'b');
    const enB = solo('b', 'main');
    let orden = '';
    if (conOrden && !enA.length && !enB.length && na === nb) {
      const fila = (e: string) => db.prepare(`SELECT ${cols} FROM ${e}.${t} ORDER BY rowid`).all().map((r) => JSON.stringify(r));
      const [fa, fb] = [fila('main'), fila('b')];
      const i = fa.findIndex((x, k) => x !== fb[k]);
      if (i >= 0) orden = `el orden cambia desde la fila ${i + 1}:\n    ${fa[i]}\n    ${fb[i]}`;
    }
    if (na !== nb || enA.length || enB.length || orden) {
      diferencias++;
      console.log(`✗ ${t}: ${na} y ${nb} filas; ${enA.length} solo en la primera, ${enB.length} solo en la segunda`);
      for (const r of enA.slice(0, 3)) console.log(`    1: ${JSON.stringify(r).slice(0, 400)}`);
      for (const r of enB.slice(0, 3)) console.log(`    2: ${JSON.stringify(r).slice(0, 400)}`);
      if (orden) console.log(`    ${orden}`);
    } else console.log(`✓ ${t}: ${na} filas iguales${conOrden ? ', en el mismo orden' : ''}`);
  }
  db.close();
  return diferencias;
}

/** El rearmado entero, como al importar (importar-reporte.ts). */
function rearmarTodo(db: DatabaseSync): void {
  const ahora = '2000-01-01T00:00:00.000Z';
  armarOrdenativos(db);
  actualizarPadron(db, ahora);
  armarAnalisis(db);
}

async function probar(base: string, n: number, carpeta: string): Promise<number> {
  mkdirSync(carpeta, { recursive: true });
  const preparada = join(carpeta, 'preparada.db');
  const entera = join(carpeta, 'entera.db');
  const parcial = join(carpeta, 'parcial.db');
  for (const f of [preparada, entera, parcial]) for (const x of ['', '-wal', '-shm']) rmSync(f + x, { force: true });
  console.log(`Copiando ${base} ...`);
  copyFileSync(base, preparada);
  for (const x of ['-wal']) if (existsSync(base + x)) copyFileSync(base + x, preparada + x);

  let db = new DatabaseSync(preparada);
  const dias = (db.prepare(`SELECT DISTINCT fecha_lectura AS d FROM reporte_lecturas WHERE fecha_lectura IS NOT NULL ORDER BY 1 DESC LIMIT ?`).all(n) as { d: string }[]).map((r) => r.d);
  console.log(`Los ultimos ${n} dias: ${[...dias].reverse().join(', ')}. Se sacan, se rearma todo y se vuelven a poner...`);
  // Aparte, como estaban (en el orden en que se importaron).
  const lista = dias.map((d) => `'${d}'`).join(', ');
  for (const t of ['reporte_lecturas', 'reporte_ordenativos']) {
    db.exec(`DROP TABLE IF EXISTS aparte_${t}; CREATE TABLE aparte_${t} AS SELECT * FROM ${t} WHERE fecha_lectura IN (${lista}) ORDER BY rowid;
             DELETE FROM ${t} WHERE fecha_lectura IN (${lista});`);
  }
  let t0 = Date.now();
  rearmarTodo(db);
  console.log(`  rearmado entero sin esos dias: ${Math.round((Date.now() - t0) / 1000)} s`);
  const huellaAntes = huellaEntradas(db);
  // Vuelven, como si se importaran ahora (al final de la tabla).
  for (const t of ['reporte_lecturas', 'reporte_ordenativos']) {
    db.exec(`INSERT INTO ${t} SELECT * FROM aparte_${t} ORDER BY rowid; DROP TABLE aparte_${t};`);
  }
  db.prepare(`CREATE TABLE prueba_huella AS SELECT ? AS huella`).run(huellaAntes);
  cerrarBase(db);
  copyFileSync(preparada, entera);
  copyFileSync(preparada, parcial);

  db = new DatabaseSync(entera);
  t0 = Date.now();
  rearmarTodo(db);
  console.log(`Rearmado entero: ${Math.round((Date.now() - t0) / 1000)} s`);
  cerrarBase(db);

  db = new DatabaseSync(parcial);
  const huella = (db.prepare('SELECT huella FROM prueba_huella').get() as { huella: string }).huella;
  const porQue = porQueRearmarTodo(db, huella, new Set(dias));
  if (porQue) throw new Error(`No rearmaria solo lo nuevo: ${porQue}`);
  t0 = Date.now();
  rearmarDias(db, new Set(dias), '2000-01-01T00:00:00.000Z');
  console.log(`Rearmado de solo esos dias: ${Math.round((Date.now() - t0) / 1000)} s`);
  cerrarBase(db);

  console.log('\nComparando (entera y solo esos dias):');
  return comparar(entera, parcial);
}

const cmp = args.indexOf('--comparar');
let dif: number;
if (cmp >= 0) {
  const [a, b] = [args[cmp + 1], args[cmp + 2]];
  if (!a || !b) throw new Error('Uso: --comparar <a.db> <b.db>');
  dif = comparar(resolve(a), resolve(b));
} else {
  const base = opcion('--base');
  if (!base || !existsSync(base)) throw new Error('Uso: --base <medidores.db> --dias N [--carpeta <dir>]');
  dif = await probar(resolve(base), Number(opcion('--dias') ?? 3), resolve(opcion('--carpeta') ?? join(tmpdir(), 'probar-incremental')));
}
console.log(dif ? `\n${dif} tabla(s) con diferencias.` : '\nTodo igual.');
process.exit(dif ? 1 : 0);
