// huella.ts
//
// La huella de lo que usa el rearmado (el usuario, 2026-12-01: "no seria mas
// facil que arme solo lo nuevo?"). Rearmar solo los dias nuevos
// (incremental.ts) da lo mismo que rearmar todo si lo demas no cambio desde el
// ultimo rearmado: las lecturas y los ordenativos ya importados, el portal,
// las zonas del mapa, los cambios de ruta hechos a mano y el codigo que arma
// las tablas. Algunos comandos cambian eso sin rearmar (npm run zonas, un
// cambio de ruta desde la ficha, importar con --sin-rearmar, un cambio en
// analisis.ts...): lo toma el rearmado entero siguiente.
//
// Cada rearmado (entero o de los dias nuevos) guarda al terminar la huella de
// todo eso en la tabla rearmado_hecho. Antes de importar, se calcula de nuevo:
// si no coincide, algo cambio por otro lado y se rearma entero, como siempre.

import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const TABLA = 'rearmado_hecho';

/** El codigo que arma las tablas: si cambia (una regla nueva, un arreglo), hay que rearmar entero. */
const CODIGO = [
  './analisis.ts',
  './ordenativos.ts',
  './padron.ts',
  './ubicacion.ts',
  './zonas-rutas.ts',
  './incremental.ts',
  './huella.ts',
  '../../shared/src/reglas/cambios.ts',
];

const existe = (db: DatabaseSync, nombre: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nombre);

/**
 * La huella de lo que usa el rearmado: cuantas filas tiene cada tabla de
 * entrada y la ultima (las importaciones solo agregan al final), el contenido
 * entero de las chicas que se cambian en el lugar (zonas, cambios_ruta) y el
 * codigo. Tarda unos segundos (cuenta las filas de las tablas grandes).
 */
export function huellaEntradas(db: DatabaseSync): string {
  const h = createHash('sha256');
  const sumar = (s: string) => h.update(`${s}\n`);
  for (const t of ['reporte_lecturas', 'reporte_ordenativos', 'pedidos', 'medidores', 'rutas']) {
    if (!existe(db, t)) {
      sumar(`${t}: no`);
      continue;
    }
    const r = db.prepare(`SELECT count(*) AS n, max(rowid) AS ultima FROM ${t}`).get() as { n: number; ultima: number | null };
    sumar(`${t}: ${r.n} ${r.ultima ?? ''}`);
  }
  // El portal tambien cambia filas que ya estaban (el estado de un pedido): lo toma el rearmado de npm run extraer.
  if (existe(db, 'pedidos')) sumar(`pedidos leidos: ${JSON.stringify(db.prepare('SELECT max(read_at) AS m, count(read_at) AS n FROM pedidos').get())}`);
  for (const t of ['zonas', 'cambios_ruta']) {
    if (!existe(db, t)) {
      sumar(`${t}: no`);
      continue;
    }
    sumar(`${t}:`);
    const stmt = db.prepare(`SELECT * FROM ${t} ORDER BY rowid`);
    stmt.setReturnArrays(true);
    for (const fila of stmt.iterate() as Iterable<unknown[]>) sumar(JSON.stringify(fila));
  }
  // Sin los fines de linea de Windows: un checkout con CRLF no es otro codigo.
  for (const f of CODIGO) {
    const texto = readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    sumar(`${f}: ${createHash('sha256').update(texto).digest('hex')}`);
  }
  return h.digest('hex');
}

/** Guarda la huella de ahora: el rearmado (entero o de los dias nuevos) termino. */
export function guardarHuella(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS ${TABLA} (clave TEXT PRIMARY KEY, valor TEXT)`);
  db.prepare(`INSERT OR REPLACE INTO ${TABLA} VALUES ('huella', ?), ('cuando', ?)`).run(huellaEntradas(db), new Date().toISOString());
}

/** La huella del ultimo rearmado (null si nunca se guardo, una base de antes). */
export function huellaGuardada(db: DatabaseSync): string | null {
  if (!existe(db, TABLA)) return null;
  return (db.prepare(`SELECT valor FROM ${TABLA} WHERE clave = 'huella'`).get() as { valor: string } | undefined)?.valor ?? null;
}
