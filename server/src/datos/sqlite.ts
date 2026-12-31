import type { DatabaseSync } from 'node:sqlite';

/*
 * Abrir y cerrar medidores.db. node:sqlite se importa recien al abrir: imprime
 * un aviso de "experimental" apenas se carga, y con un CSV no hace falta.
 */

/** Un archivo que se abre como base SQLite (y no como CSV). */
export const esSqlite = (path: string): boolean => /\.(db|sqlite|sqlite3)$/i.test(path);

export async function abrir(path: string, soloLectura = true): Promise<DatabaseSync> {
  const { DatabaseSync } = await import('node:sqlite');
  return new DatabaseSync(path, { readOnly: soloLectura });
}

/** La base tiene esa tabla o vista. */
export const existe = (db: DatabaseSync, nombre: string): boolean =>
  !!db.prepare("SELECT 1 FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?").get(nombre);

/**
 * Cierra despues de escribir: vuelca el diario (medidores.db-wal) a la base y
 * lo deja en cero, como cerrarBase en server/pipeline/base.ts. Un diario que quedo
 * abierto llego a 5,9 GB y el servidor tardaba 110 s en arrancar (7 s sin el).
 */
export function cerrarEscritura(db: DatabaseSync): void {
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } finally {
    db.close();
  }
}
