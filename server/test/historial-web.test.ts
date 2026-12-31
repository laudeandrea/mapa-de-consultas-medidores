// El historial de las fichas en la pagina web: lo que publica la PC y lo que
// se carga desde la pagina.
//
// El que arma la pagina al cargar un reporte (Cargar reportes;
// shared/src/reglas/reporte.ts) tiene que ser el mismo que publica la PC para
// esas lecturas (lecturas_todas, la tabla ordenativos y consultaHistorial): la
// pagina no tiene la base, asi que las reglas estan copiadas. Se comparan en la
// base de prueba, armada con el pipeline de verdad.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { desempaquetar, fragmentosDe, FRAGMENTOS_FICHA, paqueteFicha, paqueteFichaGestion } from '@visualizador/shared/motor/paquete';
import { historialDeReporte } from '@visualizador/shared/reglas/reporte';
import type { FilaHistorial, Registro } from '@visualizador/shared/reglas/reporte';
import { cargarReincidentes, consultaHistorial, lecturasDe, visitasQueFaltan } from '../src/datos/fuente-sqlite.ts';

const clave = (f: FilaHistorial): string => `${f.placa}|${f.dia}|${f.hora}|${f.actividad}`;
const texto = (v: unknown): string => (v == null ? '' : String(v));
const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
let carpeta = '';
let base = '';
let db: DatabaseSync;

beforeAll(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'visualizador-historial-'));
  base = join(carpeta, 'medidores.db');
  const armado = spawnSync(process.execPath, [join(raiz, 'server', 'test', 'fixtures', 'base-prueba.ts'), '--carpeta', carpeta, '--hoy', '2026-09-29'], { encoding: 'utf8' });
  expect(armado.status, armado.stderr).toBe(0);
  db = new DatabaseSync(base, { readOnly: true });
}, 120_000);
afterAll(() => {
  db?.close();
  rmSync(carpeta, { recursive: true, force: true });
});

/** El historial de las visitas del reporte, como lo arma la pagina. */
const delReporte = (): FilaHistorial[] => {
  // Lo que el importador guardo de las hojas del reporte (vacio = null), en el orden en que entro.
  const registros = (tabla: string): Registro[] =>
    (db.prepare(`SELECT * FROM ${tabla} ORDER BY rowid`).all() as Record<string, unknown>[]).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v == null ? null : String(v)])));
  return historialDeReporte(registros('reporte_lecturas'), registros('reporte_ordenativos')).sort((a, b) => (clave(a) < clave(b) ? -1 : 1));
};

test('historial web: el mismo historial que publica la PC para las lecturas del reporte', () => {
  const web = delReporte();
  // La PC: el historial de la ficha (consultaHistorial), solo lo que salio del reporte.
  const pc = (db.prepare(consultaHistorial(db, "l.fuente = 'reporte'")).all('') as Record<string, unknown>[])
    .map((f): FilaHistorial => ({
      placa: texto(f['placa']),
      dia: texto(f['dia']),
      hora: texto(f['hora']),
      lector: texto(f['lector']),
      con_valor: texto(f['con_valor']),
      actividad: texto(f['actividad']),
      ordenativos: texto(f['ordenativos']),
      modo: texto(f['modo']),
    }))
    .sort((a, b) => (clave(a) < clave(b) ? -1 : 1));
  expect(web.length).toBeGreaterThan(100);
  // Que la prueba mire de todo: visitas sin lectura, con ordenativos (varios en una) y cerradas con I.
  expect(web.some((f) => f.con_valor === '0')).toBe(true);
  expect(web.some((f) => f.ordenativos.includes(' · '))).toBe(true);
  expect(web.some((f) => f.modo === 'I')).toBe(true);
  expect(web).toEqual(pc);
});

test('de lo cargado desde la pagina quedan solo las visitas que la PC no tiene', async () => {
  const web = delReporte();
  expect(await visitasQueFaltan(base, web)).toEqual([]);
  // Otra hora, otro tipo de actividad, otro dia u otro medidor: es otra visita, y no se pierde.
  const [v] = web;
  const otras = [{ ...v!, hora: '23:59:59' }, { ...v!, actividad: 'Otra' }, { ...v!, dia: '2020-01-01' }, { ...v!, placa: '1-1' }];
  expect(await visitasQueFaltan(base, [v!, ...otras])).toEqual(otras);
});

test('publicar arma la ficha de cada medidor con su historial', async () => {
  // En la carpeta de la prueba: deja los paquetes en su dist/paquetes.
  const r = spawnSync(process.execPath, [join(raiz, 'server', 'pipeline', 'publicar.ts'), '--probar', '--base', base], { cwd: carpeta, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  const paquetes = join(carpeta, 'dist', 'paquetes');
  const manifiesto = JSON.parse(readFileSync(join(paquetes, 'manifiesto.json'), 'utf8')) as { paquetes: Record<string, unknown> };
  // Sin las 128 fichas para todos, la pagina dice que ningun medidor tiene lecturas y Cargar reportes no anda.
  expect(fragmentosDe(Object.keys(manifiesto.paquetes))).toBe(FRAGMENTOS_FICHA);
  const lecturas = (nombre: string) => desempaquetar(gunzipSync(readFileSync(join(paquetes, `${nombre}.gz`)))).tablas.get('lecturas')!;
  // Un medidor con ordenativos: las mismas visitas que muestra la PC; quien leyo y los ordenativos, solo en la de gestion.
  const { placa } = db.prepare('SELECT placa FROM ordenativos LIMIT 1').get() as { placa: string };
  const pc = (await lecturasDe(base, placa)).filter((l) => l.lector);
  expect(pc.length).toBeGreaterThan(0);
  const gestion = lecturas(paqueteFichaGestion(placa));
  const filas = Array.from({ length: gestion.rowCount }, (_, f) => f).filter((f) => gestion.column('placa').value(f) === placa);
  const visita = (f: number): string => ['dia', 'hora', 'lector', 'actividad', 'ordenativos', 'modo'].map((c) => gestion.column(c).value(f)).join('|');
  expect(filas.map(visita).sort()).toEqual(pc.map((l) => [l.dia, l.hora, l.lector, l.actividad, l.ordenativos, l.modo].join('|')).sort());
  const todos = lecturas(paqueteFicha(placa));
  expect(todos.rowCount).toBe(gestion.rowCount);
  expect(todos.columns.map((c) => c.name).sort()).toEqual(['actividad', 'con_valor', 'dia', 'hora', 'modo', 'placa']);
  // Lo que lee un lector: los reincidentes solo con sus fechas, sin medidores_problema (el motivo y los ordenativos).
  const analisis = desempaquetar(gunzipSync(readFileSync(join(paquetes, 'analisis.gz')))).tablas;
  expect([...analisis.keys()]).toEqual(['reincidentes']);
  expect(analisis.get('reincidentes')!.columns.map((c) => c.name).sort()).toEqual(['fechas', 'placa', 'veces']);
}, 60_000);

test('los reincidentes de los lectores: los medidores con mas de una visita sin lectura desde ese dia', async () => {
  const desde = '2026-09-10';
  const porPlaca = new Map<string, string[]>();
  for (const v of db.prepare('SELECT DISTINCT placa, dia, hora FROM lecturas_todas WHERE con_valor = 0 AND placa IS NOT NULL AND dia >= ? ORDER BY placa, dia').all(desde) as { placa: string; dia: string }[])
    porPlaca.set(v.placa, [...(porPlaca.get(v.placa) ?? []), v.dia]);
  const esperados = [...porPlaca].filter(([, dias]) => dias.length > 1).map(([placa, dias]) => [placa, String(dias.length), dias.join(' · ')]);
  expect(esperados.length).toBeGreaterThan(0);
  const ds = await cargarReincidentes(base, desde);
  expect(Array.from({ length: ds.rowCount }, (_, r) => ds.row(r)).sort()).toEqual(esperados.sort());
});
