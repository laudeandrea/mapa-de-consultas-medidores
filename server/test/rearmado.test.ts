import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { armarAnalisis } from '../pipeline/analisis.ts';
import { empezarRearmado, rearmadoCortado, terminarRearmado } from '../pipeline/rearmado.ts';

/* Un rearmado cortado a la mitad deja la marca, y publicar no sube tablas mezcladas (rearmado.ts). */

test('la marca: se pone al empezar, queda la primera hora y se saca al terminar', () => {
  const db = new DatabaseSync(':memory:');
  expect(rearmadoCortado(db)).toBeNull();
  empezarRearmado(db, 'ordenativos');
  const primera = rearmadoCortado(db);
  expect(primera?.que).toBe('ordenativos');
  // El analisis que sigue no la pisa: se ve desde cuando quedo cortado.
  empezarRearmado(db, 'analisis');
  expect(rearmadoCortado(db)).toEqual(primera);
  terminarRearmado(db);
  expect(rearmadoCortado(db)).toBeNull();
  db.close();
});

test('armarAnalisis la saca aunque no haya nada que rearmar', () => {
  const db = new DatabaseSync(':memory:');
  empezarRearmado(db, 'ordenativos');
  expect(armarAnalisis(db)).toBeNull();
  expect(rearmadoCortado(db)).toBeNull();
  db.close();
});
