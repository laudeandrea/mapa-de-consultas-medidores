// rearmado.ts
//
// La marca de "rearmado en curso" (el consejo de revision, 2026-11-21). El
// rearmado de las tablas derivadas (armarOrdenativos y armarAnalisis) va por
// pasos, cada uno en su transaccion, y tarda mas de una hora: si se corta a
// la mitad (Ctrl+C, se apaga la PC; paso el 17 y el 18/11), quedan unas
// tablas nuevas y otras viejas, y publicar las subia mezcladas sin avisar.
//
// Ahora el rearmado pone la marca al empezar y la saca al terminar entero; si
// esta puesta, publicar no sube nada y dice como terminarlo
// (npm run extraer -- --vistas, sin conectarse a la distribuidora).

import type { DatabaseSync } from 'node:sqlite';

const TABLA = 'rearmado_en_curso';

/** Pone la marca (o la deja como estaba, con su hora, si ya habia una de un rearmado cortado). */
export function empezarRearmado(db: DatabaseSync, que: string): void {
  db.exec(`CREATE TABLE IF NOT EXISTS ${TABLA} (id INTEGER PRIMARY KEY CHECK (id = 1), desde TEXT NOT NULL, que TEXT NOT NULL)`);
  db.prepare(`INSERT OR IGNORE INTO ${TABLA} (id, desde, que) VALUES (1, ?, ?)`).run(new Date().toISOString(), que);
}

/** Saca la marca: el rearmado termino entero. */
export function terminarRearmado(db: DatabaseSync): void {
  db.exec(`DROP TABLE IF EXISTS ${TABLA}`);
}

/** Si hay un rearmado que no termino: desde cuando y que paso empezo; null si no. */
export function rearmadoCortado(db: DatabaseSync): { desde: string; que: string } | null {
  const hay = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(TABLA);
  if (!hay) return null;
  return (db.prepare(`SELECT desde, que FROM ${TABLA} WHERE id = 1`).get() as { desde: string; que: string } | undefined) ?? null;
}
