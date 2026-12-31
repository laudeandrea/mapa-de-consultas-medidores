import { expect, test } from 'vitest';
import { Builder, Dataset } from '@visualizador/shared/motor/dataset';
import { nombreHistorial } from '@visualizador/shared/motor/historial';
import { paqueteFicha, paqueteFichaGestion } from '@visualizador/shared/motor/paquete';
import { hoyAR, sumarDias } from '@visualizador/shared/reglas/fechas';
import { abrirFuenteWeb } from '../src/plataforma/web/fuente-web';
import type { Manifiesto, Paquete } from '../src/plataforma/web/tipos';

/*
 * Los ordenativos de los reportes cargados desde la pagina (Cargar reportes) en la pestana Ordenativos y en la ficha
 * y la fecha de lectura del mapa (el usuario, 2026-11-27: se veian en el historial de la ficha pero no en Ordenativos
 * ni en el mapa; "solo para administrador"). El admin los suma a lo publicado por la PC, sin repetir lo que la PC ya
 * publico; un supervisor y un lector no bajan nada de eso.
 */

function tabla(nombre: string, columnas: string[], filas: string[][]): Dataset {
  const b = new Builder();
  b.setHeader(columnas);
  for (const f of filas) b.addRow(f);
  const { cols, rowCount, warnings } = b.finish();
  return new Dataset(nombre, ';', cols, rowCount, 0, 0, new Date(0), warnings);
}

const info = { partes: 1, bytes: 1, crudo: 1, hash: 'h' };
const COLS_ORD = ['medidor', 'placa', 'fecha_lectura', 'hora_lectura', 'ordenativo', 'descripcion', 'detalle', 'lector', 'tipo_actividad', 'ruta', 'secuencia', 'ciclo', 'zona', 'direccion', 'partido'];
const COLS_HIST = ['placa', 'dia', 'hora', 'lector', 'con_valor', 'actividad', 'ordenativos', 'modo'];
const FRAGMENTOS = 4;

// Publicado por la PC: una visita del 22/11 (la del 1-340, codigo 48).
const publicados = tabla('ordenativos', COLS_ORD, [['1', '1-340', '2026-11-22', '09:00:00', '48', 'Vereda cortada', '', 'ANA', 'lectura', '100', '5', '13', 'OMBU', 'BELGRANO 1', 'Ombú']]);
// Cargado desde la pagina: la misma visita (ya publicada: no se repite) y dos nuevas del 26/11 (una con dos codigos).
const cargadas = tabla('lecturas', COLS_HIST, [
  ['1-340', '2026-11-22', '09:00:00', 'ANA', '1', 'lectura', '48', 'P'],
  ['1-340', '2026-11-26', '10:00:00', 'ANA', '1', 'lectura', '48 · 99', 'P'],
  ['2-550', '2026-11-26', '11:00:00', 'LUIS', '0', 'lectura', '06', 'P'],
  ['2-550', '2026-11-25', '11:00:00', 'LUIS', '1', 'lectura', '', 'P'],
]);
const padron = tabla('principal', ['placa', 'medidor', 'direccion', 'partido', 'zona', 'ruta', 'orden', 'ciclo', 'fecha_lectura', 'latitud', 'longitud'], [
  ['1-340', '1', 'BELGRANO 1', 'Ombú', 'OMBU', '100', '5', '13', '2026-11-22', '-34.6', '-58.5'],
  ['2-550', '2', 'SARMIENTO 2', 'Ombú', 'OMBU', '200', '7', '14', '2026-11-27', '-34.7', '-58.6'],
  ['3-1', '3', 'MITRE 3', 'Ombú', 'OMBU', '200', '8', '14', '2026-11-01', '-34.7', '-58.6'],
]);
const catalogo = {
  codigos: [
    { codigo: '06', descripcion: 'Paso cerrado', titulo: '', texto: '', origen: 'planilla', veces: 3 },
    { codigo: '48', descripcion: 'Vereda cortada', titulo: '', texto: '', origen: 'planilla', veces: 10 },
  ],
  criterios: '',
  generales: [],
};

// Cada placa a su paquete de historial de gestion (repartido como las fichas); los demas paquetes del historial, vacios.
const historiales = new Map<string, string[][]>();
for (let r = 0; r < cargadas.rowCount; r++) {
  const fila = cargadas.columns.map((c) => c.value(r));
  const n = nombreHistorial(fila[0]!, FRAGMENTOS, true);
  historiales.set(n, [...(historiales.get(n) ?? []), fila]);
}

function paquetes(): Record<string, Paquete> {
  const p: Record<string, Paquete> = {
    principal: { tablas: new Map([['principal', padron]]), extra: null },
    analisis: { tablas: new Map(), extra: { codigos: catalogo, tablas: [] } },
    gestion: {
      tablas: new Map(),
      extra: { tablas: [], conteoOrdenativos: { veces: { '2026-11-22': { '48': 1 } }, lecturas: { '2026-11-22': 1 } } },
    },
    ordenativos: { tablas: new Map([['ordenativos', publicados]]), extra: null },
  };
  for (const [n, filas] of historiales) p[n] = { tablas: new Map([['lecturas', tabla('lecturas', COLS_HIST, filas)]]), extra: null };
  // Las fichas de gestion: sin ordenativos propios (los del 1-340 ya estan en la de la PC de verdad; aca alcanza vacia).
  for (const placa of ['1-340', '2-550']) {
    p[paqueteFichaGestion(placa, FRAGMENTOS)] = { tablas: new Map([['ordenativos', tabla('ordenativos', COLS_ORD, placa === '1-340' ? [publicados.columns.map((c) => c.value(0))] : [])]]), extra: null };
  }
  return p;
}

function manifiesto(p: Record<string, Paquete>): Manifiesto {
  const paq: Manifiesto['paquetes'] = { principal: info, analisis: info, gestion: info, ordenativos: info };
  for (const n of Object.keys(p)) paq[n] = info;
  // Las fichas, repartidas en FRAGMENTOS paquetes (como publica la PC: ficha-NNN y gestion-ficha-NNN).
  for (const placa of ['1-340', '2-550', '3-1', '4-1', '5-1', '6-1', '7-1', '8-1']) {
    paq[paqueteFicha(placa, FRAGMENTOS)] = info;
    paq[paqueteFichaGestion(placa, FRAGMENTOS)] = info;
  }
  return { version: 'v1', publicado: '2026-11-23T00:00:00.000Z', historial: FRAGMENTOS, paquetes: paq };
}

const valores = (ds: Dataset): Record<string, string>[] =>
  Array.from({ length: ds.rowCount }, (_, r) => Object.fromEntries(ds.columns.map((c) => [c.name, c.value(r)])));

test('el admin ve en Ordenativos y en el mapa lo cargado desde la pagina, sin repetir lo que la PC ya publico', async () => {
  const p = paquetes();
  const fuente = await abrirFuenteWeb(manifiesto(p), async (n) => p[n] ?? { tablas: new Map(), extra: null }, true, true);
  // La fecha de lectura del padron: la del 1-340 pasa al 26/11; la del 2-550 ya era mas nueva; la del 3-1, sin visitas.
  expect(valores(fuente.principal).map((f) => f['fecha_lectura'])).toEqual(['2026-11-26', '2026-11-27', '2026-11-01']);
  const filas = valores(await fuente.leerOrdenativos());
  // La publicada, mas tres codigos nuevos (48 y 99 del 1-340, 06 del 2-550); la del 22/11 cargada no se repite.
  expect(filas).toHaveLength(4);
  const nuevo = filas.find((f) => f['placa'] === '2-550')!;
  expect(nuevo).toMatchObject({ medidor: '2', fecha_lectura: '2026-11-26', hora_lectura: '11:00:00', ordenativo: '06', descripcion: 'Paso cerrado', lector: 'LUIS', ruta: '200', secuencia: '7', ciclo: '14', direccion: 'SARMIENTO 2' });
  expect(filas.filter((f) => f['placa'] === '1-340' && f['fecha_lectura'] === '2026-11-26').map((f) => f['ordenativo']).sort()).toEqual(['48', '99']);

  // La cuenta por periodo y las veces del catalogo suman lo cargado.
  expect(await fuente.conteoOrdenativos!('2026-11-20', '2026-11-30')).toEqual({ veces: { '48': 2, '99': 1, '06': 1 }, lecturas: 4 });
  expect(await fuente.conteoOrdenativos!('2026-11-26', '2026-11-26')).toEqual({ veces: { '48': 1, '99': 1, '06': 1 }, lecturas: 3 });
  const cat = await fuente.codigosAlDia!();
  expect(cat!.codigos.map((c) => [c.codigo, c.veces])).toEqual([['06', 4], ['48', 11]]);

  // La ficha: sus ordenativos con los cargados (sin repetir el publicado).
  const ficha = valores((await fuente.ordenativosDe!('1-340'))!);
  expect(ficha.map((f) => `${f['fecha_lectura']} ${f['ordenativo']}`).sort()).toEqual(['2026-11-22 48', '2026-11-26 48', '2026-11-26 99']);
});

test('un supervisor no baja el historial cargado: ve lo que publico la PC', async () => {
  const p = paquetes();
  const pedidos: string[] = [];
  const fuente = await abrirFuenteWeb(manifiesto(p), async (n) => (pedidos.push(n), p[n] ?? { tablas: new Map(), extra: null }), true, false);
  expect(valores(await fuente.leerOrdenativos())).toHaveLength(1);
  expect(await fuente.conteoOrdenativos!('2026-11-20', '2026-11-30')).toEqual({ veces: { '48': 1 }, lecturas: 1 });
  expect(valores(fuente.principal).map((f) => f['fecha_lectura'])).toEqual(['2026-11-22', '2026-11-27', '2026-11-01']);
  expect(pedidos.some((n) => /^gestion-historial-\d+$/.test(n))).toBe(false);
  // En la ficha, el historial de visitas de esa placa (como siempre), pero sin sumar sus ordenativos.
  expect(valores((await fuente.ordenativosDe!('1-340'))!)).toHaveLength(1);
});

test('un lector no baja el historial cargado ni ve sus ordenativos', async () => {
  const p = paquetes();
  const pedidos: string[] = [];
  const fuente = await abrirFuenteWeb(manifiesto(p), async (n) => (pedidos.push(n), p[n] ?? { tablas: new Map(), extra: null }), false, true);
  expect(await fuente.codigosAlDia!()).toMatchObject({ codigos: [{ codigo: '06' }, { codigo: '48' }] });
  expect(valores(fuente.principal).map((f) => f['fecha_lectura'])).toEqual(['2026-11-22', '2026-11-27', '2026-11-01']);
  expect(pedidos.some((n) => n.startsWith('gestion-historial-'))).toBe(false);
});

test('un lector ve los reincidentes solo con sus fechas, de los ultimos 4 meses', async () => {
  const p = paquetes();
  const [reciente, vieja] = [sumarDias(hoyAR(), -10), sumarDias(hoyAR(), -200)];
  p['analisis'] = {
    tablas: new Map([
      ['reincidentes', tabla('reincidentes', ['placa', 'veces', 'fechas'], [['1-340', '3', `${vieja} · ${reciente} · ${reciente}`], ['2-550', '2', `${vieja} · ${reciente}`]])],
      ['medidores_problema', tabla('medidores_problema', ['placa', 'motivo'], [['1-340', '48 Obstruccion']])],
    ]),
    extra: { codigos: catalogo, tablas: ['reincidentes', 'medidores_problema'] },
  };
  const fuente = await abrirFuenteWeb(manifiesto(p), async (n) => p[n] ?? { tablas: new Map(), extra: null }, false);
  expect(fuente.tablas).toEqual(['reincidentes']);
  expect(valores(await fuente.leerAnalisis('reincidentes'))).toEqual([{ placa: '1-340', veces: '2', fechas: `${reciente} · ${reciente}` }]);
  await expect(fuente.leerAnalisis('medidores_problema')).rejects.toThrow();
  await expect(fuente.leerOrdenativos()).rejects.toThrow();
});
