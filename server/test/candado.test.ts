import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { tomarCandado } from '../pipeline/candado.ts';

/* Un solo npm run publicar a la vez (candado.ts). */

const dir = mkdtempSync(join(tmpdir(), 'candado-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test('el segundo no entra mientras el primero lo tiene; al soltarlo, si', () => {
  const archivo = join(dir, 'a.candado');
  const primero = tomarCandado(archivo);
  expect('soltar' in primero).toBe(true);
  const segundo = tomarCandado(archivo);
  expect(segundo).toMatchObject({ ocupado: expect.stringContaining(`proceso ${process.pid}`) });
  if ('soltar' in primero) primero.soltar();
  expect(existsSync(archivo)).toBe(false);
  const tercero = tomarCandado(archivo);
  expect('soltar' in tercero).toBe(true);
  if ('soltar' in tercero) tercero.soltar();
});

test('el de un publicar que se corto (el proceso ya no existe) se saca solo', () => {
  const archivo = join(dir, 'b.candado');
  // Un numero de proceso que no existe.
  writeFileSync(archivo, JSON.stringify({ pid: 2 ** 22 + 12345, desde: '2026-11-21T10:00:00.000Z' }));
  const c = tomarCandado(archivo);
  expect('soltar' in c).toBe(true);
  if ('soltar' in c) c.soltar();
  // Roto (a medio escribir): tambien.
  writeFileSync(archivo, '{"pid":');
  const d = tomarCandado(archivo);
  expect('soltar' in d).toBe(true);
  if ('soltar' in d) d.soltar();
});
