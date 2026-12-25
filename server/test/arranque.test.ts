import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { archivoAAbrir, carpetaDePagina, leerOpciones } from '../src/config.js';
import { escuchar } from '../src/escuchar.js';

/* Las opciones del servidor y ponerlo a escuchar: por defecto, solo en 127.0.0.1. */

const abiertos: Server[] = [];
afterEach(() => {
  for (const s of abiertos.splice(0)) s.close();
});

test('opciones: por defecto 127.0.0.1:8080; el archivo, la tabla y el puerto a mano', () => {
  const nada = leerOpciones([], {});
  expect(nada).toMatchObject({ archivo: '', tabla: '', puerto: 8080, host: '127.0.0.1', puertoElegido: false });
  const todo = leerOpciones(['medidores.db', '--tabla', 'padron', '--port', '9000', '--no-open'], {});
  expect(todo).toMatchObject({ archivo: 'medidores.db', tabla: 'padron', puerto: 9000, puertoElegido: true, abrir: false });
  expect(leerOpciones(['-f', 'otro.csv', '--open'], {})).toMatchObject({ archivo: 'otro.csv', abrir: true });
  expect(leerOpciones([], { PORT: '9100', HOST: '0.0.0.0', CSV_FILE: 'x.csv' })).toMatchObject({ puerto: 9100, host: '0.0.0.0', archivo: 'x.csv' });
  // Un puerto que no es un numero vuelve al de siempre.
  expect(leerOpciones(['--port', 'abc'], {}).puerto).toBe(8080);
});

test('un archivo que no existe: el error dice como indicarlo', () => {
  expect(() => archivoAAbrir({ ...leerOpciones([], {}), archivo: '/no/existe/medidores.db' })).toThrow(/No se encontro el archivo: \/no\/existe\/medidores\.db/);
});

test('--pagina: la pagina de otra carpeta (sin --pagina, la de siempre); sin index.html, un error', () => {
  expect(carpetaDePagina(leerOpciones([], {}))).toBeNull();
  const carpeta = mkdtempSync(join(tmpdir(), 'pagina-'));
  try {
    expect(() => carpetaDePagina(leerOpciones(['--pagina', carpeta], {}))).toThrow(/falta index\.html/);
    writeFileSync(join(carpeta, 'index.html'), '<!doctype html>');
    expect(carpetaDePagina(leerOpciones(['medidores.db', '--pagina', carpeta], {}))).toBe(carpeta);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});

test('escuchar: con el puerto ocupado prueba el siguiente; elegido a mano, avisa', async () => {
  const ocupado = createServer();
  abiertos.push(ocupado);
  await new Promise<void>((listo) => ocupado.listen(0, '127.0.0.1', listo));
  const puerto = (ocupado.address() as AddressInfo).port;

  const otro = createServer();
  abiertos.push(otro);
  const usado = await escuchar(otro, puerto, '127.0.0.1', false);
  expect(usado).toBeGreaterThan(puerto);
  expect((otro.address() as AddressInfo).address).toBe('127.0.0.1');

  const elegido = createServer();
  abiertos.push(elegido);
  await expect(escuchar(elegido, puerto, '127.0.0.1', true)).rejects.toThrow(`El puerto ${puerto} esta ocupado. Proba con --port ${puerto + 1}`);
});
