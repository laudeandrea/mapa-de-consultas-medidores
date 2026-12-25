// base.ts
//
// Cerrar medidores.db despues de escribir. La base esta en modo WAL: lo que se
// escribe va primero a un diario (medidores.db-wal) y SQLite lo vuelca a la
// base al cerrar la ultima conexion. Si en ese momento habia otra abierta (el
// servidor, una prueba) o el proceso se corto, el diario queda y crece: el
// 2026-09-28 llego a 5,9 GB y el servidor tardaba 110 s en arrancar (7 s sin
// el). Por eso cada comando que escribe lo vuelca y lo deja en cero al terminar.

import type { DatabaseSync } from 'node:sqlite';

/** Vuelca el diario a la base, lo deja en cero y cierra. */
export function cerrarBase(db: DatabaseSync): void {
  try {
    // Si otra conexion la esta leyendo, vuelca lo que puede y no falla: el resto, la proxima vez.
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } finally {
    db.close();
  }
}
