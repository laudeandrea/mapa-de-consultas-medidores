import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { seguridad } from '../src/middlewares/seguridad.js';

/*
 * Las cabeceras de firebase.json (la CSP de la pagina publicada) son las que
 * mandan la pagina de prueba (servir-web.ts) y el servidor de la PC
 * (seguridad.ts, sin los hosts de Firebase): un cambio que la CSP de Firebase
 * bloquearia tiene que romperse ya en las pruebas, no recien desplegado.
 */

type Regla = { source: string; headers: { key: string; value: string }[] };
const firebase = JSON.parse(readFileSync(fileURLToPath(new URL('../../firebase.json', import.meta.url)), 'utf8')) as { hosting: { headers: Regla[] } };
const deRegla = (source: string) =>
  Object.fromEntries((firebase.hosting.headers.find((r) => r.source === source)?.headers ?? []).map((c) => [c.key.toLowerCase(), c.value]));
const deTodo = deRegla('**');
const deAssets = deRegla('/assets/**');

test('firebase.json tiene las reglas que estas pruebas comparan', () => {
  expect(deTodo['content-security-policy']).toMatch(/default-src 'self'/);
  expect(deAssets['cache-control']).toMatch(/immutable/);
});

test('el servidor de la PC manda las cabeceras de firebase.json, sin los hosts de Firebase', () => {
  const puestas: Record<string, string> = {};
  const res = { setHeader: (clave: string, valor: string) => void (puestas[clave.toLowerCase()] = valor) };
  seguridad({} as never, res as never, () => {});
  const { 'cache-control': _cache, ...esperadas } = deTodo; // la cache la decide cada ruta del servidor (la API no guarda nada)
  esperadas['content-security-policy'] = (esperadas['content-security-policy'] ?? '').replaceAll(
    / https:\/\/(firestore|identitytoolkit|securetoken)\.googleapis\.com/g,
    '',
  );
  expect(puestas).toEqual(esperadas);
});

describe('la pagina de prueba (servir-web) responde como Firebase Hosting', () => {
  let carpeta = '';
  let hijo: ChildProcess | undefined;
  let base = '';

  beforeAll(async () => {
    carpeta = mkdtempSync(join(tmpdir(), 'servir-web-'));
    mkdirSync(join(carpeta, 'assets'));
    writeFileSync(join(carpeta, 'index.html'), '<!doctype html><title>prueba</title>');
    writeFileSync(join(carpeta, 'assets', 'a.js'), 'export {};');
    const script = fileURLToPath(new URL('../herramientas/servir-web.ts', import.meta.url));
    const proceso = spawn(process.execPath, [script, '--raiz', carpeta, '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
    hijo = proceso;
    base = await new Promise<string>((resolve, reject) => {
      let salida = '';
      proceso.stdout.on('data', (d: Buffer) => {
        salida += d.toString();
        const m = /http:\/\/127\.0\.0\.1:\d+/.exec(salida);
        if (m) resolve(m[0]);
      });
      proceso.stderr.on('data', (d: Buffer) => (salida += d.toString()));
      proceso.on('exit', (codigo) => reject(new Error(`servir-web termino (${codigo}): ${salida}`)));
    });
  });

  afterAll(() => {
    hijo?.kill();
    rmSync(carpeta, { recursive: true, force: true });
  });

  const comparar = (res: Response, esperadas: Record<string, string>) => {
    for (const [clave, valor] of Object.entries(esperadas)) expect(res.headers.get(clave), clave).toBe(valor);
  };

  test('la pagina y cualquier ruta: las cabeceras de **', async () => {
    for (const ruta of ['/', '/una/ruta/cualquiera']) {
      const res = await fetch(`${base}${ruta}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toMatch(/^text\/html/);
      comparar(res, deTodo);
    }
  });

  test('/assets/: las de ** con la cache de /assets/**, y 404 si no existe (como el rewrite de Firebase)', async () => {
    const res = await fetch(`${base}/assets/a.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/javascript/);
    comparar(res, { ...deTodo, ...deAssets });
    const falta = await fetch(`${base}/assets/no-existe.js`);
    expect(falta.status).toBe(404);
    expect(falta.headers.get('content-security-policy')).toBe(deTodo['content-security-policy']);
  });
});
