import { expect, test } from 'vitest';
import { desempaquetar, empaquetar, esPaqueteDeGestion, fragmentosDe, nombreFicha, PAQUETES_DE_GESTION, paqueteFicha, paqueteFichaGestion, reincidentesAl, sinContactos, TABLAS_PARA_TODOS } from '../src/motor/paquete.js';
import { QueryEngine } from '../src/motor/query.js';
import { Dataset } from '../src/motor/dataset.js';
import { tabla } from './ayuda.js';

const CASOS = [
  ['1000234-340', 'Ana PÉREZ', 'Multable'],
  ['1000234-341', 'Luis GOMEZ', 'Probable multa'],
  ['2200000-538', 'Ana PÉREZ', 'Multable'],
];

test('motor: ordenar contando da el mismo orden que comparar de a pares (vacios al final, empates por fila)', () => {
  // Datos al azar (con semilla): texto, numeros con vacios y valores que no son numero, y pocos valores (muchos empates).
  let semilla = 7;
  const azar = (n: number): number => {
    semilla = (semilla * 1103515245 + 12345) % 2147483648;
    return semilla % n;
  };
  const filas = Array.from({ length: 3000 }, () => [
    ['', 'Ombú', 'Talar', 'Espinal', 'Yataí', 'espinal'][azar(6)]!,
    ['', '10', '9', '100', '7.5', '156*', '-3'][azar(7)]!,
    String(azar(40)),
    ['', 'a', 'b'][azar(3)]!,
  ]);
  const ds = tabla('azar', ['localidad', 'numero', 'ruta', 'letra'], filas);
  const q = new QueryEngine(ds);
  // El de antes, tal cual: comparar de a pares.
  const antes = (rows: Int32Array, sort: { col: string; dir: 'asc' | 'desc' }[]): number[] => {
    const parts = sort.map((s) => {
      const c = ds.column(s.col);
      return { codes: c.codes, rank: c.rank(), blank: c.blanks(), dir: s.dir === 'desc' ? -1 : 1 };
    });
    return [...rows].sort((a, b) => {
      for (const p of parts) {
        const ca = p.codes[a]!;
        const cb = p.codes[b]!;
        if (ca === cb) continue;
        const blankA = p.blank[ca]!;
        const blankB = p.blank[cb]!;
        if (blankA !== blankB) return blankA ? 1 : -1;
        if (blankA && blankB) continue;
        const d = p.rank[ca]! - p.rank[cb]!;
        if (d !== 0) return d * p.dir;
      }
      return a - b;
    });
  };
  const ordenes: { col: string; dir: 'asc' | 'desc' }[][] = [
    [{ col: 'localidad', dir: 'asc' }],
    [{ col: 'localidad', dir: 'desc' }],
    [{ col: 'numero', dir: 'asc' }],
    [{ col: 'numero', dir: 'desc' }],
    [{ col: 'letra', dir: 'asc' }, { col: 'numero', dir: 'desc' }],
    [{ col: 'localidad', dir: 'desc' }, { col: 'letra', dir: 'asc' }, { col: 'ruta', dir: 'desc' }],
  ];
  for (const sort of ordenes) {
    for (const filtros of [[], [{ col: 'letra', kind: 'in' as const, values: ['a', ''] }]]) {
      const base = q.filter({ filters: filtros });
      expect([...q.resolveSorted({ filters: filtros, sort }).rows]).toEqual(antes(base, sort));
    }
  }
});

test('motor: filtros por valor y busqueda sin mayusculas ni acentos', () => {
  const q = new QueryEngine(tabla('casos', ['placa', 'lector', 'nivel'], CASOS));
  expect(q.filter({ filters: [{ col: 'nivel', kind: 'in', values: ['Multable'] }] }).length).toBe(2);
  expect(q.filter({ search: 'perez' }).length).toBe(2);
  expect(q.filter({ search: 'gomez multa' }).length).toBe(1);
  // Una placa completa es ese medidor solo (el numero puede ser de dos).
  expect(q.filter({ search: '1000234-340' }).length).toBe(1);
});

test('motor: de las listas de "Ver en el mapa" quedan solo las ultimas (la mas grande pesa unos 12 MB)', () => {
  const q = new QueryEngine(tabla('casos', ['placa', 'lector', 'nivel'], CASOS));
  const filtrar = (lista: string): number => q.filter({ filters: [{ col: 'placa', kind: 'lista', lista }] }).length;
  for (const n of ['a', 'b', 'c', 'd']) q.listas.set(n, new Set(['1000234-340']));
  expect(filtrar('d')).toBe(1);
  expect(filtrar('b')).toBe(1);
  expect(() => filtrar('a')).toThrow('elegila de nuevo');
});

test('motor: un paquete de la pagina web vuelve igual', () => {
  const ds = tabla('casos', ['placa', 'lector', 'nivel'], CASOS);
  const { tablas } = desempaquetar(empaquetar([{ nombre: 'casos', ds }]));
  const vuelta = tablas.get('casos');
  expect(vuelta).toBeDefined();
  expect(vuelta!.rowCount).toBe(CASOS.length);
  for (let i = 0; i < CASOS.length; i++) expect(vuelta!.row(i)).toEqual(CASOS[i]);
});

test('motor: el paquete de la vista principal, en el orden de las rutas y con el numero y el tipo desde la placa', () => {
  const ds = tabla('vista_medidores', ['placa', 'medidor', 'tipo_medidor', 'ruta', 'orden'], [
    ['1000234-340', '1000234', '340', '125241', '2'],
    ['1000234-530', '1000234', '530', '125240', '1'],
    ['2200000-538', '2200000', '538', '125240', '5'],
  ]);
  const bytes = empaquetar([{ nombre: 'principal', ds, reordenar: { por: ['ruta', 'orden'], clave: 'placa' } }]);
  // VMP4: filas reordenadas, columnas derivadas de la placa y las formas compactas.
  expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('VMP4');
  const vuelta = desempaquetar(bytes).tablas.get('principal')!;
  for (let i = 0; i < ds.rowCount; i++) expect(vuelta.row(i)).toEqual(ds.row(i));
});

/** Las columnas de un paquete como quedaron en el encabezado (para ver que forma eligio cada una). */
function formas(bytes: Uint8Array): Record<string, string> {
  const largo = new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true);
  const cab = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + largo))) as { tablas: Array<{ columnas: Array<{ name: string; numeros?: unknown; dict?: Record<string, unknown>; derivada?: unknown }> }> };
  return Object.fromEntries(cab.tablas[0]!.columnas.map((c) => [c.name, c.numeros ? 'numeros' : c.derivada ? 'derivada' : c.dict ? Object.keys(c.dict)[0]! : 'texto']));
}

test('paquete: las formas compactas (VMP4) vuelven igual, con el mismo diccionario y los mismos codigos', () => {
  // Datos inventados con todo lo raro: vacios, decimales, ceros adelante, sin numero, emojis, numeros enormes.
  const filas: string[][] = [];
  for (let i = 0; i < 3000; i++) {
    const calle = ['SAN MARTIN', 'RIVADAVIA', 'CALLE 9 DE JULIO', 'MITRE'][i % 4]!;
    const direccion = i % 97 === 0 ? `${calle} S/N` : i % 101 === 0 ? `${calle} 0${i}` : i % 89 === 0 ? `${calle} ${i} 😀 2º B` : `${calle} ${1000 + (i % 700)}`;
    filas.push([
      `${1000000 + ((i * 7919) % 500000)}-${['340', '530', '538'][i % 3]}`,
      direccion,
      i % 50 === 0 ? '' : String(Math.round((-34.6 - (i % 900) / 1e4 - i / 1e5) * 1e5) / 1e5),
      String(i % 1300),
      i % 3 === 0 ? '' : String(2 ** 52 + i),
      i % 2 ? '1.50' : String(i),
    ]);
  }
  const ds = tabla('prueba', ['placa', 'direccion', 'latitud', 'orden', 'enorme', 'raro'], filas);
  const bytes = empaquetar([{ nombre: 'prueba', ds }]);
  const f = formas(bytes);
  // latitud y orden como numeros; los enormes y los "1.50" no se pueden (quedan con diccionario).
  expect(f['latitud']).toBe('numeros');
  expect(f['orden']).toBe('numeros');
  expect(f['enorme']).not.toBe('numeros');
  expect(f['raro']).not.toBe('numeros');
  const vuelta = desempaquetar(bytes).tablas.get('prueba')!;
  for (const c of ds.columns) {
    const v = vuelta.column(c.name);
    expect(v.dict, c.name).toEqual(c.dict);
    expect([...v.codes], c.name).toEqual([...c.codes]);
  }
  // Con otra forma de medir (elige otras formas): los mismos valores.
  const otro = desempaquetar(empaquetar([{ nombre: 'prueba', ds }], null, { medir: (b) => b.reduce((n, x) => n + (x ? 1 : 0), 0) })).tablas.get('prueba')!;
  for (let i = 0; i < ds.rowCount; i++) expect(otro.row(i)).toEqual(ds.row(i));
});

test('paquete: la placa ordenada y las direcciones por partes (en su primer y en su ultimo numero), en el orden de las rutas', () => {
  const filas: string[][] = [];
  for (let i = 0; i < 2000; i++) {
    filas.push([`${String(1000000 + i * 37)}-${i % 2 ? '340' : '530'}`, String(120000 + (i % 40)), String(i % 50), `CALLE ${i % 40} ${100 + (i % 77) * 2}`]);
  }
  filas.sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
  const ds = tabla('vista', ['placa', 'ruta', 'orden', 'direccion'], filas);
  // Medido "comprimido" como cuenta la cantidad de bytes distintos de cero: favorece las formas con menos texto.
  const bytes = empaquetar([{ nombre: 'principal', ds, reordenar: { por: ['ruta', 'orden'], clave: 'placa' } }], null, { medir: (b) => b.reduce((n, x) => n + (x ? 1 : 0), 0) });
  const f = formas(bytes);
  // Desde el 2026-11-20 la placa va partida en su primer numero (antes, con prefijos): el numero del medidor y el tipo.
  expect(f['placa']).toBe('partes');
  expect(f['direccion']).toBe('partes');
  const vuelta = desempaquetar(bytes).tablas.get('principal')!;
  for (let i = 0; i < ds.rowCount; i++) expect(vuelta.row(i)).toEqual(ds.row(i));
});

test('paquete: abierto desde un Buffer de Node (gunzipSync en la PC) queda igual que desde un Uint8Array', () => {
  // Columnas con codigos de 1, 2 y 4 bytes (hasta 256, hasta 65536 y mas valores distintos).
  const filas: string[][] = [];
  for (let i = 0; i < 70000; i++) filas.push([String(i % 200), `L${i % 3000}`, `${1000000 + i * 13}-${i % 2 ? '340' : '530'}`]);
  const ds = tabla('lecturas', ['chico', 'mediano', 'placa'], filas);
  const bytes = empaquetar([{ nombre: 'lecturas', ds }]);
  // Como un Buffer de Node (sale asi de gunzipSync): su slice no copia, y esta sobre un pedazo de memoria mas grande.
  class ComoBuffer extends Uint8Array {
    override slice(desde?: number, hasta?: number): ComoBuffer {
      return this.subarray(desde, hasta) as ComoBuffer;
    }
  }
  const grande = new ComoBuffer(bytes.length + 3);
  grande.set(bytes, 1);
  const buf = grande.subarray(1, 1 + bytes.length);
  const vuelta = desempaquetar(buf).tablas.get('lecturas')!;
  for (const c of ds.columns) {
    expect([...vuelta.column(c.name).codes], c.name).toEqual([...c.codes]);
    expect(vuelta.column(c.name).dict, c.name).toEqual(c.dict);
  }
});

test('paquete: la placa partida en su primer numero (el numero del medidor y el tipo), y vuelve igual', () => {
  const filas: string[][] = [];
  // Casi todas "numero-tipo"; algunas raras: con cero adelante, sin numero, con letras, enormes.
  for (let i = 0; i < 5000; i++) {
    const raro = i % 401 === 0 ? `0${1000000 + i}-340` : i % 409 === 0 ? 'SIN PLACA' : i % 419 === 0 ? `A${i}-B` : i % 421 === 0 ? `${'9'.repeat(18)}-${i}` : `${10000000 + i * 211}-${['340', '530', '538'][i % 3]}`;
    filas.push([raro, String(i % 7)]);
  }
  filas.sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
  const ds = tabla('vista', ['placa', 'ruta'], filas);
  // Sin medir comprimido: la forma mas chica tal cual (numero del medidor como diferencia, el tipo con un codigo).
  const bytes = empaquetar([{ nombre: 'vista', ds }]);
  expect(formas(bytes)['placa']).toBe('partes');
  const vuelta = desempaquetar(bytes).tablas.get('vista')!;
  for (let i = 0; i < ds.rowCount; i++) expect(vuelta.row(i)).toEqual(ds.row(i));
});

test('motor: la ficha de un medidor va siempre al mismo paquete (la PC y la pagina calculan igual)', () => {
  // Desde el 2026-10-30, 128 paquetes con tres cifras; lo publicado antes (32, con dos) se sigue leyendo igual.
  expect(paqueteFicha('1000234-340')).toMatch(/^ficha-\d{3}$/);
  expect(paqueteFicha('1000234-340')).toBe(paqueteFicha('1000234-340'));
  expect(paqueteFicha('1000234-340', 32)).toMatch(/^ficha-\d{2}$/);
  const usados = new Set(Array.from({ length: 2000 }, (_, i) => paqueteFicha(`${1000000 + i}-340`)));
  expect(usados.size).toBeGreaterThan(100);
  // El reparto en 32 es el mismo de siempre: cada paquete de 128 cae entero en uno de 32 (h % 32 = (h % 128) % 32).
  for (let i = 0; i < 300; i++) {
    const placa = `${2000000 + i * 7}-${i % 3 ? 340 : 1}`;
    expect(Number(paqueteFicha(placa, 32).slice(6))).toBe(Number(paqueteFicha(placa).slice(6)) % 32);
  }
  // Cuantos son lo dice lo publicado: solo los de todos (los de gestion no cuentan).
  expect(fragmentosDe(['principal', 'ficha-00', 'ficha-31', 'gestion-ficha-00'])).toBe(2);
  expect(fragmentosDe(Array.from({ length: 128 }, (_, i) => nombreFicha(i)))).toBe(128);
  expect(nombreFicha(7, 32)).toBe('ficha-07');
  expect(paqueteFichaGestion('1000234-340')).toBe(`gestion-${paqueteFicha('1000234-340')}`);
});

test('roles: lo de gestion nunca va en el paquete de todos', () => {
  // Un lector solo baja las tablas de TABLAS_PARA_TODOS (lo demas va en `gestion`, que solo leen los supervisores).
  for (const t of ['dia_rutas', 'medidores_problema']) {
    expect(TABLAS_PARA_TODOS).not.toContain(t);
  }
  expect(PAQUETES_DE_GESTION).toContain('gestion');
  expect(PAQUETES_DE_GESTION).toContain('recorridos');
});

test('roles: los reincidentes de un lector son los de los ultimos 4 meses contados desde hoy', () => {
  // Publicado el 01/12: con el 28/12, lo de antes del 28/08 ya no cuenta.
  const ds = tabla('reincidentes', ['placa', 'veces', 'fechas'], [
    ['1-340', '3', '2026-08-10 · 2026-08-28 · 2026-11-05'],
    ['2-340', '2', '2026-08-27 · 2026-11-05'],
    ['3-340', '2', '2026-11-05 · 2026-11-05'],
  ]);
  const al = reincidentesAl(ds, '2026-12-28');
  expect(Array.from({ length: al.rowCount }, (_, r) => al.row(r))).toEqual([
    ['1-340', '2', '2026-08-28 · 2026-11-05'],
    ['3-340', '2', '2026-11-05 · 2026-11-05'],
  ]);
});

test('roles: los ordenativos son de gestion (el usuario, 2026-10-06: los lectores no los ven)', () => {
  expect(esPaqueteDeGestion('ordenativos')).toBe(true);
  // La ficha con ordenativos va a gestion, con el mismo reparto por placa; la de todos (sin ellos), no.
  expect(paqueteFichaGestion('1000234-340')).toBe(`gestion-${paqueteFicha('1000234-340')}`);
  for (let i = 0; i < 500; i++) expect(esPaqueteDeGestion(paqueteFichaGestion(`${1000000 + i}-340`))).toBe(true);
  // Tambien las del reparto de antes (32), que un lector borra de lo guardado.
  for (let i = 0; i < 100; i++) expect(esPaqueteDeGestion(paqueteFichaGestion(`${1000000 + i}-340`, 32))).toBe(true);
  expect(esPaqueteDeGestion(paqueteFicha('1000234-340'))).toBe(false);
  expect(esPaqueteDeGestion(paqueteFicha('1000234-340', 32))).toBe(false);
  expect(esPaqueteDeGestion('principal')).toBe(false);
  expect(esPaqueteDeGestion('analisis')).toBe(false);
});

test('paquete: sin contactos, los textos de cada columna sin mails ni telefonos (datos inventados)', () => {
  const ds = tabla('ordenativos', ['placa', 'detalle', 'latitud'], [
    ['1000234-340', 'Se llamo al tel 1145678901', '-34.651234567'],
    ['1000234-341', 'Se llamo al tel 1199998888', '-34.66'],
    ['1234567890-329', 'telaraña', '-34.67'],
  ]);
  const { ds: limpio, tapados } = sinContactos(ds);
  expect(tapados).toEqual({ detalle: 2 });
  const detalle = limpio.column('detalle');
  expect([0, 1, 2].map((r) => detalle.value(r))).toEqual(['Se llamo al tel (teléfono oculto)', 'Se llamo al tel (teléfono oculto)', 'telaraña']);
  // Los dos textos que quedaron iguales son un solo valor; las otras columnas no cambian.
  expect(detalle.dict.filter((v) => v.startsWith('Se llamo')).length).toBe(1);
  // La placa no se toca aunque tenga 10 cifras.
  expect(limpio.column('placa').value(2)).toBe('1234567890-329');
  expect(limpio.column('latitud').value(0)).toBe('-34.651234567');
  const vuelta = desempaquetar(empaquetar([{ nombre: 'ordenativos', ds: limpio }])).tablas.get('ordenativos');
  expect(vuelta?.column('detalle').value(1)).toBe('Se llamo al tel (teléfono oculto)');
});

test('motor: las zonas de las rutas en el paquete, compactas (zonasD) y las de My Maps aparte para la pagina de antes', () => {
  const ds = tabla('vista_consulta', ['placa', 'ruta'], [['1000234-340', '125240'], ['2200000-538', '125241']]);
  // La calculada de 125240 tiene un hueco (anillo al reves); la 125241 solo esta en My Maps.
  ds.routeShapes = new Map([
    ['125240', [[-34.6, -58.5, -34.6, -58.49, -34.61, -58.49, -34.61, -58.5], [-34.605, -58.4955, -34.6055, -58.4955, -34.6055, -58.495]]],
    ['125241', [[-34.700001, -58.6, -34.7, -58.59, -34.71, -58.6]]],
  ]);
  ds.routeShapesMapa = new Map([['125241', [[-34.700001, -58.6, -34.7, -58.59, -34.71, -58.6]]]]);
  const bytes = empaquetar([{ nombre: 'principal', ds, zonas: true }]);
  const largo = new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true);
  const cab = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + largo))) as { tablas: Array<{ zonas?: Record<string, number[][]>; zonasD?: Record<string, number[][]> }> };
  // La pagina de antes lee `zonas`: solo las de My Maps, tal cual.
  expect(cab.tablas[0]!.zonas).toEqual({ '125241': [[-34.700001, -58.6, -34.7, -58.59, -34.71, -58.6]] });
  // En diferencias de enteros de 1e-5 grados: el primer punto entero, los demas chicos.
  expect(cab.tablas[0]!.zonasD!['125240']![0]!.slice(0, 4)).toEqual([-3460000, -5850000, 0, 1000]);
  // La nueva: las de zonasD, con 5 decimales (un metro), huecos incluidos.
  const vuelta = desempaquetar(bytes).tablas.get('principal')!;
  expect([...vuelta.routeShapes.keys()].sort()).toEqual(['125240', '125241']);
  expect(vuelta.routeShapes.get('125240')).toEqual(ds.routeShapes.get('125240'));
  expect(vuelta.routeShapes.get('125241')![0]![0]).toBe(-34.7);
  // El mismo paquete con los mismos datos: identico byte por byte (publicar no lo vuelve a subir), aunque la base pese
  // otra cosa o se haya leido en otro momento (2026-11-28: el tamano de medidores.db hacia subir todo de nuevo).
  expect(empaquetar([{ nombre: 'principal', ds, zonas: true }])).toEqual(bytes);
  const otraVez = new Dataset(ds.path, ds.delimiter, ds.columns, ds.rowCount, ds.fileSize + 4096, 1234, new Date(), ds.warnings);
  otraVez.routeShapes = ds.routeShapes;
  otraVez.routeShapesMapa = ds.routeShapesMapa;
  expect(empaquetar([{ nombre: 'principal', ds: otraVez, zonas: true }])).toEqual(bytes);
});

test('sugerencias: la placa entera (con el guion, como en la etiqueta) se sugiere aunque su numero sea de un solo medidor', async () => {
  const { MEDIDORES } = await import('./ayuda.js');
  const { suggest } = await import('../src/motor/suggest.js');
  const ds = tabla('medidores', [...MEDIDORES[0]], MEDIDORES.slice(1).map((f) => [...f]));
  const valores = (texto: string) => suggest(ds, texto).map((s) => `${s.col}:${s.value}`);
  // El numero solo: el medidor, sin repetirlo con su unica placa.
  expect(valores('2200000')).toContain('medidor:2200000');
  expect(valores('2200000')).not.toContain('placa:2200000-538');
  // La placa entera: el medidor no coincide con lo escrito, asi que va la placa (antes no salia nada).
  expect(valores('2200000-538')).toContain('placa:2200000-538');
  // Un numero de dos medidores: las dos placas, para elegir.
  expect(valores('1000234')).toEqual(expect.arrayContaining(['placa:1000234-340', 'placa:1000234-530']));
});

test('sugerencias: cada columna junta (un solo grupo Medidor) y los numeros en orden', async () => {
  const { suggest } = await import('../src/motor/suggest.js');
  // Seis numeros que empiezan igual; el 10002305 es de dos medidores (dos placas).
  const filas = ['10002300-340', '10002301-340', '10002302-340', '10002303-340', '10002304-340', '10002305-340', '10002305-530'].map((p, i) => [p.split('-')[0]!, p, `SAN MARTIN ${100 + i}`, 'OMBU']);
  const ds = tabla('medidores', ['medidor', 'placa', 'direccion', 'localidad'], filas);
  const sug = suggest(ds, '1000230').map((s) => `${s.col}:${s.value}`);
  const columnas = sug.map((s) => s.split(':')[0]!);
  // Las de una columna, seguidas: antes las que pasaban el tope de 4 iban al final, despues de las placas.
  expect(columnas.filter((c, i) => c !== columnas[i - 1])).toEqual(['medidor', 'placa']);
  // Los numeros en orden (antes el de dos medidores, el mas comun, salia primero).
  expect(sug.filter((s) => s.startsWith('medidor:'))).toEqual(['10002300', '10002301', '10002302', '10002303', '10002304', '10002305'].map((n) => `medidor:${n}`));
});
