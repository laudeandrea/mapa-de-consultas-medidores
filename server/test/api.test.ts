import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { METODOS, RUTAS } from '@visualizador/shared/contrato';
import type { AnalisisResponse, Ruta } from '@visualizador/shared/contrato';
import { crearApp } from '../src/app.js';
import { abrirFuente } from '../src/datos/fuente-sqlite.js';
import { POLITICA_DE_CONTENIDO, POLITICA_DE_PERMISOS } from '../src/middlewares/seguridad.js';
import { ServicioMotor } from '../src/motor.js';

/*
 * El servidor entero, por HTTP, contra una base de prueba con datos inventados
 * (fixtures/base-prueba.ts, armada con el pipeline de siempre) en una carpeta
 * temporal: los cambios de ruta que escriben estas pruebas no tocan ninguna otra base.
 */

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
let carpeta = '';
let base = '';
let servidor: Server | undefined;
let servicio: ServicioMotor;

beforeAll(async () => {
  carpeta = mkdtempSync(join(tmpdir(), 'visualizador-prueba-'));
  const armado = spawnSync(process.execPath, [join(raiz, 'server', 'test', 'fixtures', 'base-prueba.ts'), '--carpeta', carpeta, '--hoy', '2026-09-29'], {
    encoding: 'utf8',
  });
  if (armado.status !== 0) throw new Error(`No se armo la base de prueba:\n${armado.stdout}\n${armado.stderr}`);
  // Una pagina chica en lugar de la que arma npm run build.
  const publica = join(carpeta, 'publica');
  mkdirSync(join(publica, 'src'), { recursive: true });
  writeFileSync(join(publica, 'index.html'), '<!DOCTYPE html><title>Visualizador de prueba</title>');
  writeFileSync(join(publica, 'src', 'app.js'), 'export {};\n');
  servicio = new ServicioMotor(join(carpeta, 'medidores.db'), undefined, () => {});
  await servicio.cargar();
  const s = crearApp({ servicio, carpetaPublica: publica }).listen(0, '127.0.0.1');
  servidor = s;
  await new Promise((listo) => s.once('listening', listo));
  base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}, 60_000);

afterAll(() => {
  servidor?.close();
  if (carpeta) rmSync(carpeta, { recursive: true, force: true });
});

const post = (ruta: string, cuerpo: unknown, tipo = 'application/json'): Promise<Response> =>
  fetch(`${base}/api/${ruta}`, { method: 'POST', headers: { 'content-type': tipo }, body: typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo) });

const get = (ruta: string, datos: Record<string, string | number> = {}): Promise<Response> =>
  fetch(`${base}/api/${ruta}?${new URLSearchParams(Object.entries(datos).map(([k, v]): [string, string] => [k, String(v)]))}`);

/** Sin lo que cambia de una vez a otra (lo que tardo). */
const sinTiempos = (x: unknown): unknown => JSON.parse(JSON.stringify(x, (k, v: unknown) => (k === 'tookMs' ? undefined : v)));

/** Un medidor sin lectura en mas de una visita (esta en el padron y tiene lecturas), para los pedidos que lo necesitan. */
async function datosDePrueba(): Promise<{ placa: string }> {
  const r = (await (await post('analisis', { tabla: 'medidores_problema', limit: 1, sort: [{ col: 'placa', dir: 'asc' }] })).json()) as AnalisisResponse;
  return { placa: r.filas[0]![r.columnas.findIndex((x) => x.name === 'placa')] ?? '' };
}

describe('la API, del contrato', () => {
  test('cada ruta responde con su metodo (con el otro, 404 en JSON)', async () => {
    const d = await datosDePrueba();
    const pedidos: { [R in Ruta]: Record<string, unknown> } = {
      meta: {},
      rows: { offset: 0, limit: 5 },
      row: { id: 0 },
      facets: { col: 'localidad' },
      groups: { by: 'ruta', cols: ['ciclo'] },
      suggest: { text: 'rivadavia' },
      direcciones: { text: 'rivadavia 300' },
      map: {},
      points: { bbox: { minLat: -35, maxLat: -34, minLng: -59, maxLng: -58 } },
      areas: { by: 'ruta', cols: ['ciclo'] },
      analisis: { tabla: 'medidores_problema', limit: 5 },
      lecturas: { placa: d.placa },
      'ultima-lectura': { placa: d.placa },
      'cambio-ruta/ver': { placa: d.placa },
      'cambio-ruta': { placa: d.placa, ruta: '999001', secuencia: 10, nota: 'prueba de la ruta' },
      codigos: {},
      ordenativos: { limit: 5 },
      'lista-ordenativo': { codigo: '23' },
      'conteo-ordenativos': { desde: '', hasta: '' },
      'fotos-codigo': { codigo: '23' },
    };
    for (const ruta of RUTAS) {
      const datos = pedidos[ruta];
      const res = METODOS[ruta] === 'GET' ? await get(ruta, datos as Record<string, string>) : await post(ruta, datos);
      expect(res.status, ruta).toBe(200);
      expect(res.headers.get('cache-control'), ruta).toBe('no-store');
      const otro = METODOS[ruta] === 'GET' ? await post(ruta, datos) : await get(ruta);
      expect(otro.status, `${ruta} con el otro metodo`).toBe(404);
      expect(await otro.json()).toEqual({ error: 'Ruta no encontrada' });
    }
  });

  test('responde lo mismo que el motor: el servidor no cambia nada', async () => {
    const pedidos = [
      ['rows', { offset: 0, limit: 20, search: 'rivadavia', sort: [{ col: 'direccion', dir: 'desc' }] }],
      ['facets', { col: 'ciclo', filters: [{ col: 'localidad', kind: 'in', values: ['Ombú'] }] }],
      ['analisis', { tabla: 'medidores_problema', limit: 50, facetas: ['ruta'], sumar: ['veces'] }],
      ['suggest', { text: '1000' }],
      ['conteo-ordenativos', { desde: '2026-09-01', hasta: '2026-09-29' }],
    ] as const;
    for (const [ruta, pedido] of pedidos) {
      const porHttp = await (await post(ruta, pedido)).json();
      expect(sinTiempos(porHttp), ruta).toEqual(sinTiempos(await servicio.motor.api(ruta, pedido)));
    }
  });

  test('GET: los datos van en la direccion, como texto (row, meta)', async () => {
    const fila = (await (await get('row', { id: '2' })).json()) as { id: number; values: string[] };
    expect(fila.id).toBe(2);
    expect(fila.values).toEqual(servicio.motor.ds.row(2));
    const meta = (await (await get('meta')).json()) as { rows: number; analisis: string[]; datosAl: string };
    expect(meta.rows).toBe(1679);
    expect(meta.analisis).toEqual(expect.arrayContaining(['medidores_problema', 'dia_rutas']));
    // Las de las pestanas borradas ya no se arman (el usuario, 2026-11-21 y 2026-12-21).
    for (const t of ['precontrol', 'errores', 'lectores_dia', 'ritmo_dia', 'consumos']) expect(meta.analisis).not.toContain(t);
    // vista_consulta solo trae el dia de la ultima lectura: ese dia, sin pasarlo a UTC.
    expect(meta.datosAl).toBe('2026-09-29');
  });

  test('la lista de un ordenativo queda en el motor y filtra la vista', async () => {
    const lista = (await (await post('lista-ordenativo', { codigo: '23', desde: '2026-09-01', hasta: '2026-09-29' })).json()) as { lista: string; medidores: number };
    expect(lista.medidores).toBeGreaterThan(0);
    const filas = (await (await post('rows', { offset: 0, limit: 1, filters: [{ col: 'placa', kind: 'lista', lista: lista.lista }] })).json()) as { total: number };
    expect(filas.total).toBeGreaterThan(0);
    expect(filas.total).toBeLessThanOrEqual(lista.medidores);
  });

  test('las fotos de ejemplo de un codigo (de la minuta y de las auditorias): cuantas dice el catalogo y en orden', async () => {
    const codigos = (await (await get('codigos')).json()) as { codigos: Array<{ codigo: string; fotos?: number }> };
    expect(codigos.codigos.find((c) => c.codigo === '23')?.fotos).toBe(4);
    expect(codigos.codigos.find((c) => c.codigo === '02')?.fotos).toBe(0);
    type Foto = { tipo: string; ancho: number; alto: number; datos: string; grupo?: string; epigrafe?: string };
    const r = (await (await get('fotos-codigo', { codigo: '23' })).json()) as { codigo: string; fotos: Foto[] };
    expect(r.codigo).toBe('23');
    expect(r.fotos.map((f) => [f.tipo, f.ancho, f.alto])).toEqual(Array(4).fill(['image/png', 64, 48]));
    expect(Buffer.from(r.fotos[0]!.datos, 'base64').subarray(1, 4).toString()).toBe('PNG');
    // Cada foto con su epigrafe y su subtitulo, si los tiene (sin subtitulo, el campo no viaja); la de la auditoria, despues de las de la minuta.
    expect(r.fotos.map((f) => [f.grupo, f.epigrafe?.slice(0, 15)])).toEqual([
      [undefined, 'Andamio con lon'],
      ['Casos mal informados', 'Gabinete libre '],
      ['Casos mal informados', 'Vereda levantad'],
      ['Auditoría interna · No informado', 'Andamio delante'],
    ]);
    const sinEpigrafe = (await (await get('fotos-codigo', { codigo: '40' })).json()) as { fotos: Foto[] };
    expect(Object.keys(sinEpigrafe.fotos[0]!).sort()).toEqual(['alto', 'ancho', 'datos', 'tipo']);
    expect(((await (await get('fotos-codigo', { codigo: '02' })).json()) as { fotos: unknown[] }).fotos).toEqual([]);
    expect((await get('fotos-codigo', { codigo: 'x' })).status).toBe(400);
  });
});

test('lo que no se puede leer de la base no frena lo demas, pero se avisa (meta.warnings)', async () => {
  const rota = join(carpeta, 'rota.db');
  const db = new DatabaseSync(rota);
  db.exec("CREATE TABLE vista_consulta (placa); INSERT INTO vista_consulta VALUES ('1-1'); CREATE TABLE codigos_ordenativos (otra)");
  db.close();
  const fuente = await abrirFuente(rota);
  expect(fuente.principal.rowCount).toBe(1);
  expect(fuente.codigos).toBeNull();
  expect(fuente.principal.warnings).toEqual([expect.stringMatching(/^No se pudo leer el catálogo de códigos de la base: /)]);
});

describe('los ordenativos de un medidor', () => {
  test('la ficha lee solo los suyos, y son los mismos que en la tabla entera', async () => {
    const fuente = await abrirFuente(join(carpeta, 'medidores.db'));
    const todos = await fuente.leerOrdenativos();
    const filas = (ds: typeof todos): string[][] => Array.from({ length: ds.rowCount }, (_, r) => ds.row(r)).sort((a, b) => (a.join('|') < b.join('|') ? -1 : 1));
    const iPlaca = todos.columns.findIndex((c) => c.name === 'placa');
    const conAlguno = filas(todos)[0]![iPlaca]!;
    const suyos = (await fuente.ordenativosDe!(conAlguno))!;
    expect(suyos.rowCount).toBeLessThan(todos.rowCount);
    expect(filas(suyos)).toEqual(filas(todos).filter((f) => f[iPlaca] === conAlguno));
    // Uno sin ordenativos (o una placa con comillas): vacio, no un error.
    expect((await fuente.ordenativosDe!("1'-1"))!.rowCount).toBe(0);
    const ficha = (await (await post('ordenativos', { placa: conAlguno })).json()) as { total: number; items: { placa: string }[] };
    expect(ficha.total).toBe(suyos.rowCount);
    expect(ficha.items.map((m) => m.placa)).toEqual([conAlguno]);
  });
});

describe('el cambio de ruta a mano', () => {
  test('solo en JSON; queda en medidores.db y en el padron en el momento; deshacerlo vuelve a lo de antes', async () => {
    const { placa } = await datosDePrueba();
    const db = (): DatabaseSync => new DatabaseSync(join(carpeta, 'medidores.db'), { readOnly: true });
    const delPadron = (): Record<string, unknown> => {
      const d = db();
      const f = { ...(d.prepare('SELECT CAST(ruta AS TEXT) AS ruta, secuencia, cambio_a_mano FROM padron WHERE placa = ?').get(placa) as Record<string, unknown>) };
      d.close();
      return f;
    };
    // Lo que tenia, sin cambios (la prueba de todas las rutas pudo dejar uno: se deshace primero).
    const previo = (await (await get('cambio-ruta/ver', { placa })).json()) as { cambio: { deshecho: boolean } | null };
    if (previo.cambio && !previo.cambio.deshecho) await post('cambio-ruta', { placa, deshacer: true });
    const antes = delPadron();
    const noJson = await post('cambio-ruta', JSON.stringify({ placa, ruta: '490615', secuencia: 7850 }), 'text/plain');
    expect(noJson.status).toBe(415);
    const mal = await post('cambio-ruta', { placa, ruta: 'la de al lado' });
    expect(mal.status).toBe(400);
    const otro = await post('cambio-ruta', { placa: 'no-existe', ruta: '490615' });
    expect(otro.status).toBe(404);
    const ok = (await (await post('cambio-ruta', { placa, ruta: '490615', secuencia: 7850, nota: 'mal seccionado' })).json()) as {
      cambio: { ruta: string; secuencia: number; nota: string; usuario: string; rutaAntes: string; deshecho: boolean };
      aplicado: boolean;
    };
    expect(ok.aplicado).toBe(true);
    expect(ok.cambio).toMatchObject({ ruta: '490615', secuencia: 7850, nota: 'mal seccionado', usuario: 'PC', rutaAntes: antes['ruta'], deshecho: false });
    const despues = delPadron();
    expect(despues['ruta']).toBe('490615');
    expect(despues['secuencia']).toBe(7850);
    expect(String(despues['cambio_a_mano'])).toMatch(/^Ruta 490615, secuencia 7850 \(antes ruta /);
    const visto = (await (await get('cambio-ruta/ver', { placa })).json()) as { cambio: { ruta: string } | null; aplicado: boolean };
    expect(visto).toMatchObject({ cambio: { ruta: '490615' }, aplicado: true });
    // Deshacerlo: queda guardado (deshecho) y el padron vuelve a lo de antes.
    const deshecho = (await (await post('cambio-ruta', { placa, deshacer: true })).json()) as { cambio: { deshecho: boolean }; aplicado: boolean };
    expect(deshecho).toMatchObject({ cambio: { deshecho: true }, aplicado: true });
    expect(delPadron()).toEqual({ ruta: antes['ruta'], secuencia: antes['secuencia'], cambio_a_mano: null });
  });

  test('deshacerlo devuelve tambien el ciclo y la zona de la ruta de antes', async () => {
    const { placa } = await datosDePrueba();
    const uno = (sql: string, valor: string): Record<string, unknown> => {
      const d = new DatabaseSync(join(carpeta, 'medidores.db'), { readOnly: true });
      try {
        return { ...(d.prepare(sql).get(valor) as Record<string, unknown>) };
      } finally {
        d.close();
      }
    };
    const delPadron = (): Record<string, unknown> => uno('SELECT CAST(ruta AS TEXT) AS ruta, secuencia, ciclo, zona FROM padron WHERE placa = ?', placa);
    const antes = delPadron();
    const { ruta } = uno('SELECT CAST(ruta AS TEXT) AS ruta FROM padron WHERE ruta IS NOT NULL AND ciclo <> ? LIMIT 1', String(antes['ciclo']));
    expect((await post('cambio-ruta', { placa, ruta })).status).toBe(200);
    expect(delPadron()['ciclo']).not.toBe(antes['ciclo']);
    expect((await post('cambio-ruta', { placa, deshacer: true })).status).toBe(200);
    expect(delPadron()).toEqual(antes);
  });
});

describe('errores, cabeceras y lo que es solo del servidor', () => {
  test('JSON invalido (400), cuerpo de mas de 4 MB (413) y ruta que no existe (404): en JSON y sin cache', async () => {
    const invalido = await post('rows', '{mal');
    expect(invalido.status).toBe(400);
    expect(await invalido.json()).toEqual({ error: 'JSON inválido.' });
    const grande = await post('rows', { search: 'x'.repeat(5 * 1024 * 1024) });
    expect(grande.status).toBe(413);
    const nada = await get('nada');
    expect(nada.status).toBe(404);
    expect(nada.headers.get('content-type')).toMatch(/^application\/json/);
    expect(nada.headers.get('cache-control')).toBe('no-store');
    expect(await nada.json()).toEqual({ error: 'Ruta no encontrada' });
  });

  test('cabeceras de seguridad en la API y en la pagina, sin decir que servidor es', async () => {
    for (const res of [await get('meta'), await fetch(`${base}/`)]) {
      expect(res.headers.get('content-security-policy')).toBe(POLITICA_DE_CONTENIDO);
      expect(res.headers.get('permissions-policy')).toBe(POLITICA_DE_PERMISOS);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('cross-origin-opener-policy')).toBe('same-origin');
      expect(res.headers.get('cross-origin-resource-policy')).toBe('same-origin');
      expect(res.headers.get('x-powered-by')).toBeNull();
    }
  });

  test('exportar: el CSV con BOM, quien lo bajo y las columnas pedidas, por GET y por formulario', async () => {
    // Solo en la direccion: "rivadavia" sola tambien encuentra los que la tienen de entre calle.
    const porGet = await fetch(`${base}/api/export?${new URLSearchParams({ spec: JSON.stringify({ search: 'direccion:rivadavia' }), cols: 'placa,direccion' })}`);
    expect(porGet.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(porGet.headers.get('content-disposition')).toMatch(/^attachment; filename="seleccion-.+\.csv"$/);
    // El BOM (para que Excel lo abra en UTF-8) va en los bytes: al pasarlo a texto se descarta.
    const bytes = new Uint8Array(await porGet.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const texto = new TextDecoder().decode(bytes);
    const [marca, titulos, primera] = texto.split('\r\n');
    expect(marca).toMatch(/^Exportado por la PC \(visualizador local\) el \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}\. Datos personales: no compartir\.$/);
    expect(titulos).toBe('placa;direccion');
    expect(primera).toMatch(/^\d+-\d+;RIVADAVIA \d+$/);
    const filas = texto.trimEnd().split('\r\n').length - 2;
    const cuenta = (await (await post('rows', { offset: 0, limit: 1, search: 'direccion:rivadavia' })).json()) as { total: number };
    expect(filas).toBe(cuenta.total);
    const formulario = new URLSearchParams({ spec: JSON.stringify({ search: 'lobos' }), cols: 'placa' }).toString();
    const porFormulario = await post('export', formulario, 'application/x-www-form-urlencoded');
    const lineas = (await porFormulario.text()).split('\r\n');
    expect(lineas[1]).toBe('placa');
    // Como antes, el formulario se lee aunque no diga de que tipo es.
    const sinTipo = await post('export', formulario, 'text/plain');
    expect((await sinTipo.text()).split('\r\n').slice(1)).toEqual(lineas.slice(1));
    const mal = await fetch(`${base}/api/export?spec=%7Bmal`);
    expect(mal.status).toBe(400);
  });

  test('reload vuelve a leer la base, pedido en JSON', async () => {
    const res = await post('reload', {});
    expect(await res.json()).toEqual({ rows: 1679 });
    // Un formulario de otra pagina no puede forzar la recarga (solo-json.ts).
    expect((await fetch(`${base}/api/reload`, { method: 'POST' })).status).toBe(415);
  });

  test('dos recargas a la vez leen la base una sola vez (no dos copias en memoria)', async () => {
    const antes = servicio.motor;
    const [a, b] = [servicio.cargar(), servicio.cargar()];
    expect(a).toBe(b);
    const motor = await a;
    expect(motor).not.toBe(antes);
    expect(servicio.motor).toBe(motor);
    // Terminada, la siguiente vuelve a leer.
    expect(await servicio.cargar()).not.toBe(motor);
  });

  test('solo atiende pedidos hechos a esta PC, y ninguna escritura de otra pagina', async () => {
    // Con otro Host (una pagina de internet que apunta su nombre a 127.0.0.1: DNS rebinding), nada.
    const conHost = (host: string, ruta = '/api/meta') =>
      new Promise<number>((ok, mal) => {
        const u = new URL(base);
        const p = request({ host: u.hostname, port: u.port, path: ruta, headers: { host } }, (r) => {
          r.resume();
          ok(r.statusCode ?? 0);
        });
        p.on('error', mal);
        p.end();
      });
    expect(await conHost('malo.ejemplo.com')).toBe(403);
    expect(await conHost('malo.ejemplo.com:8080', '/')).toBe(403);
    expect(await conHost('localhost:8080')).toBe(200);
    expect(await conHost('[::1]:8080')).toBe(200);
    // Una escritura que el navegador marca de otro sitio, o con Origin de otro lado.
    const cambio = { placa: 'no-existe', ruta: '490615' };
    const deOtro = (cabeceras: Record<string, string>) =>
      fetch(`${base}/api/cambio-ruta`, { method: 'POST', headers: { 'content-type': 'application/json', ...cabeceras }, body: JSON.stringify(cambio) });
    expect((await deOtro({ 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await deOtro({ origin: 'https://malo.ejemplo.com' })).status).toBe(403);
    expect((await deOtro({ origin: 'null', 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    // Origin: null con Sec-Fetch-Site same-origin: los formularios de la propia pagina (Referrer-Policy no-referrer).
    expect((await post('export', 'spec=%7B%7D', 'application/x-www-form-urlencoded')).status).toBe(200);
    expect(
      (await fetch(`${base}/api/export`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'null', 'sec-fetch-site': 'same-origin' }, body: 'spec=%7B%7D' })).status,
    ).toBe(200);
    // Leer con Origin de otro lado no cambia nada (el navegador no le deja leer la respuesta: CORS).
    expect((await fetch(`${base}/api/meta`, { headers: { origin: 'https://malo.ejemplo.com' } })).status).toBe(200);
    // Desde la propia pagina, si.
    expect((await post('reload', {})).status).toBe(200);
    expect(
      (await fetch(`${base}/api/reload`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, 'sec-fetch-site': 'same-origin' }, body: '{}' })).status,
    ).toBe(200);
  });

  test('la pagina: sus archivos, index.html para cualquier otra direccion y nada de afuera', async () => {
    const inicio = await fetch(`${base}/`);
    expect(inicio.headers.get('content-type')).toMatch(/^text\/html/);
    expect(inicio.headers.get('cache-control')).toBe('no-cache');
    const js = await fetch(`${base}/src/app.js`);
    expect(js.headers.get('content-type')).toMatch(/^text\/javascript/);
    expect(await js.text()).toBe('export {};\n');
    expect(await (await fetch(`${base}/una/ruta/cualquiera`)).text()).toContain('Visualizador de prueba');
    for (const afuera of ['/../../package.json', '/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/src/../../../package.json']) {
      const texto = await (await fetch(base + afuera)).text();
      expect(texto, afuera).not.toContain('"name"');
    }
  });
});
