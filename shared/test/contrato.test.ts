import { describe, expect, test } from 'vitest';
import { ESCRIBEN, esRuta, METODOS, RUTAS } from '../src/contrato/rutas.js';
import type { Ruta } from '../src/contrato/rutas.js';
import { Motor } from '../src/motor/motor.js';
import { HttpError } from '../src/motor/query.js';
import { fuenteDePrueba, tabla } from './ayuda.js';

/** Un pedido valido de cada ruta, con los datos de prueba. */
const PEDIDOS: { [R in Ruta]: Record<string, unknown> } = {
  meta: {},
  rows: { offset: 0, limit: 10 },
  row: { id: 0 },
  facets: { col: 'localidad' },
  groups: { by: 'ruta', cols: ['ciclo'] },
  suggest: { text: 'lobos' },
  direcciones: { text: 'rivadavia 1200' },
  map: {},
  points: { bbox: { minLat: -35, maxLat: -34, minLng: -59, maxLng: -58 } },
  areas: { by: 'ruta', cols: ['ciclo'] },
  analisis: { tabla: 'medidores_problema' },
  lecturas: { placa: '1000234-340' },
  'ultima-lectura': { placa: '1000234-340' },
  'cambio-ruta': { placa: '1000234-340', ruta: '437615', secuencia: 7850 },
  'cambio-ruta/ver': { placa: '1000234-340' },
  codigos: {},
  ordenativos: {},
  'lista-ordenativo': { codigo: '23' },
  'conteo-ordenativos': { desde: '', hasta: '' },
  'fotos-codigo': { codigo: '23' },
};

describe('contrato', () => {
  test('cada ruta tiene su metodo, y las que escriben van por POST', () => {
    expect(RUTAS.length).toBe(Object.keys(PEDIDOS).length);
    for (const r of RUTAS) expect(['GET', 'POST']).toContain(METODOS[r]);
    for (const r of ESCRIBEN) expect(METODOS[r]).toBe('POST');
  });

  test('el motor atiende todas las rutas del contrato', async () => {
    const motor = new Motor(fuenteDePrueba());
    for (const ruta of RUTAS) {
      // Algunas necesitan datos que la prueba no tiene (los ordenativos):
      // pueden responder un error del pedido, pero nunca "Ruta no encontrada".
      await motor.api(ruta, PEDIDOS[ruta]).catch((err: unknown) => {
        expect(err).toBeInstanceOf(HttpError);
        expect((err as HttpError).message).not.toBe('Ruta no encontrada');
      });
    }
  });

  test('una ruta que no existe es un 404, tambien los nombres propios de los objetos', async () => {
    const motor = new Motor(fuenteDePrueba());
    for (const nombre of ['nada', 'constructor', 'toString', '__proto__', 'reload', 'export']) {
      expect(esRuta(nombre)).toBe(false);
      await expect(motor.api(nombre)).rejects.toMatchObject({ status: 404, message: 'Ruta no encontrada' });
    }
  });
});

describe('cambios de ruta a mano (reglas/cambios.ts)', () => {
  test('se controla el pedido; sin donde guardarlo (la pagina web) es un 403', async () => {
    const motor = new Motor(fuenteDePrueba());
    await expect(motor.api('cambio-ruta', { placa: '1000234-340', ruta: '437615', secuencia: 7850 })).rejects.toMatchObject({ status: 403 });
    expect(await motor.api('cambio-ruta/ver', { placa: '1000234-340' })).toEqual({ cambio: null, aplicado: false });
    await expect(motor.api('cambio-ruta/ver', {})).rejects.toMatchObject({ status: 400 });
    const guardados: unknown[] = [];
    const conPc = new Motor(
      fuenteDePrueba({
        guardarCambioRuta: async (req) => {
          guardados.push(req);
          return { cambio: null, aplicado: true };
        },
      }),
    );
    await expect(conPc.api('cambio-ruta', { placa: '1000234-340', ruta: 'abc' })).rejects.toMatchObject({ status: 400 });
    await expect(conPc.api('cambio-ruta', { placa: '1000234-340', ruta: '437615', secuencia: 7.5 })).rejects.toMatchObject({ status: 400 });
    await conPc.api('cambio-ruta', { placa: ' 1000234-340 ', ruta: '437615', secuencia: '7850', nota: '  mal seccionado  ' });
    expect(guardados).toEqual([{ placa: '1000234-340', ruta: '437615', secuencia: 7850, nota: 'mal seccionado', rutaAntes: '', secuenciaAntes: null, deshacer: false }]);
  });
});

describe('motor', () => {
  test('meta: las columnas, el archivo y hasta cuando llegan los datos', async () => {
    const meta = await new Motor(fuenteDePrueba()).pedir('meta', {});
    expect(meta.rows).toBe(3);
    expect(meta.lat).toBe('latitud');
    expect(meta.lng).toBe('longitud');
    expect(meta.analisis).toEqual(['medidores_problema']);
    expect(meta.datosAl).toBe(new Date('2026-09-23T09:10:00.000-03:00').toISOString());
    expect(meta.columns.find((c) => c.name === 'estado')?.label).toBe('Estado');
  });

  test('meta: con solo el dia de la ultima lectura (vista_consulta), ese dia de Argentina', async () => {
    const consulta = tabla('vista_consulta', ['placa', 'fecha_lectura'], [['1000234-340', '2026-10-05'], ['2200000-538', '2026-10-06'], ['1000234-530', '']]);
    const meta = await new Motor(fuenteDePrueba({ principal: consulta })).pedir('meta', {});
    expect(meta.datosAl).toBe('2026-10-06');
  });

  test('meta: lo que agrega la fuente (la pagina web dice cuando se publico)', async () => {
    const meta = await new Motor(fuenteDePrueba({ extraMeta: () => ({ publicado: '2026-09-29T10:00:00.000Z' }) })).pedir('meta', {});
    expect(meta.publicado).toBe('2026-09-29T10:00:00.000Z');
  });

  test('rows: los estados de la API en castellano, el orden y el limite acotado', async () => {
    const motor = new Motor(fuenteDePrueba());
    const r = await motor.pedir('rows', { offset: 0, limit: 10, sort: [{ col: 'direccion', dir: 'asc' }] });
    expect(r.total).toBe(3);
    const estado = r.rows.map((f) => f[6]);
    expect(estado).toEqual(['Pendiente', 'Completado', 'Completado']);
    expect(r.rows.map((f) => f[2])).toEqual(['BRAGADO 9082', 'LOBOS 9480', 'RIVADAVIA 1200']);
    // Un limite fuera de rango se acota (1 a 2000), no falla.
    const uno = await motor.api('rows', { offset: 0, limit: 0 });
    expect((uno as { rows: unknown[] }).rows).toHaveLength(1);
  });

  test('busqueda: el numero trae los dos medidores y la placa, uno solo', async () => {
    const motor = new Motor(fuenteDePrueba());
    expect((await motor.pedir('rows', { offset: 0, limit: 10, search: '1000234' })).total).toBe(2);
    expect((await motor.pedir('rows', { offset: 0, limit: 10, search: '1000234-340' })).total).toBe(1);
    expect((await motor.pedir('rows', { offset: 0, limit: 10, search: 'perez ombu' })).total).toBe(2);
  });

  test('row: por su numero, tambien si llega como texto (pedido GET)', async () => {
    const motor = new Motor(fuenteDePrueba());
    const r = (await motor.api('row', { id: '1' })) as { id: number; values: string[] };
    expect(r.id).toBe(1);
    expect(r.values[0]).toBe('1000234-530');
  });

  test('facets: cuantos medidores tiene cada valor', async () => {
    const f = await new Motor(fuenteDePrueba()).pedir('facets', { col: 'localidad', includeEmpty: false });
    expect(f.values).toEqual([
      { value: 'Ombú', count: 2 },
      { value: 'Talar', count: 1 },
    ]);
  });

  test('points: sin el rectangulo es un error del pedido', async () => {
    const motor = new Motor(fuenteDePrueba());
    await expect(motor.api('points', {})).rejects.toMatchObject({ status: 400 });
    const p = await motor.pedir('points', { bbox: { minLat: -35, maxLat: -34, minLng: -59, maxLng: -58 }, colorBy: 'estado' });
    expect(p.count).toBe(3);
    expect(p.categories).toEqual(['Completado', 'Pendiente']);
  });

  test('analisis: una tabla que la base no tiene responde vacia', async () => {
    const motor = new Motor(fuenteDePrueba());
    const nada = await motor.pedir('analisis', { tabla: 'dia_rutas' });
    expect(nada.available).toBe(false);
    const casos = await motor.pedir('analisis', { tabla: 'medidores_problema', facetas: ['veces'] });
    expect(casos.total).toBe(2);
    expect(casos.facetas['veces']?.map((v) => v.value).sort()).toEqual(['2', '3']);
  });

  test('analisis: con columnas, las filas traen solo esas (en ese orden; las que no estan, no)', async () => {
    const motor = new Motor(fuenteDePrueba());
    const todas = await motor.pedir('analisis', { tabla: 'medidores_problema', sort: [{ col: 'placa', dir: 'asc' }] });
    const dos = await motor.pedir('analisis', { tabla: 'medidores_problema', sort: [{ col: 'placa', dir: 'asc' }], columnas: ['motivo', 'placa', 'no_existe'] });
    expect(dos.columnas.map((c) => c.name)).toEqual(['motivo', 'placa']);
    expect(dos.total).toBe(todas.total);
    const i = (n: string) => todas.columnas.findIndex((c) => c.name === n);
    expect(dos.filas).toEqual(todas.filas.map((f) => [f[i('motivo')], f[i('placa')]]));
  });

  test('el CSV lleva BOM, quien lo bajo y el separador del archivo', () => {
    const motor = new Motor(fuenteDePrueba());
    const { filas, columnas } = motor.exportar({ search: 'lobos' }, ['placa', 'direccion']);
    const csv = [...motor.csv(filas, columnas, 'Exportado por la PC (visualizador local) el 26/09/2026 10:15. Datos personales: no compartir.')].join('');
    expect(csv).toBe(
      '\uFEFFExportado por la PC (visualizador local) el 26/09/2026 10:15. Datos personales: no compartir.\r\nplaca;direccion\r\n1000234-340;LOBOS 9480\r\n',
    );
  });
});
