import { describe, expect, test } from 'vitest';
import { contornosDe, diasALaVista } from '../src/lib/misRutas';
import type { Asignacion } from '../src/lib/misRutas';
import { encuadre, ubicarRotulos } from '../src/mapa/proyeccion';

/*
 * Mis rutas (el usuario, 2026-12-25): que dias ve un lector y el mapa con sus
 * rutas. Lo que se ve en pantalla lo revisa probar-pagina.
 */

const dia = (d: string): Asignacion => ({ dia: d, sale: true, confirmada: null, actualizado: '', rutas: [] });
const ver = (dias: string[], hoy: string): string[] => diasALaVista(dias.map(dia), hoy).map((d) => d.dia.slice(8));

describe('diasALaVista', () => {
  // Sin domingo 20: no se planifica.
  const semana = ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'];
  test('tres dias planificados para atras (un domingo no cuenta), hoy y el que sigue', () => {
    expect(ver(semana, '2026-12-22')).toEqual(['18', '19', '21', '22', '23']);
  });
  test('un dia sin plan (domingo, feriado): los tres de antes y el que sigue', () => {
    expect(ver(semana, '2026-12-20')).toEqual(['17', '18', '19', '21']);
    expect(ver(semana, '2026-12-25')).toEqual(['22', '23', '24']);
  });
  test('sin dias, ninguno', () => expect(ver([], '2026-12-25')).toEqual([]));
});

describe('contornosDe', () => {
  const de = (contorno?: string): number[][] => contornosDe({ ruta: 1, ciclo: '1', tipo: 'lectura', zona: '', t1: 1, t2: 0, marca: '', lat: 0, lng: 0, ...(contorno === undefined ? {} : { contorno }) });
  test('los de la ruta; lo que no se entiende no rompe el mapa', () => {
    expect(de('[[-34.6,-58.6,-34.61,-58.6,-34.61,-58.61]]')).toEqual([[-34.6, -58.6, -34.61, -58.6, -34.61, -58.61]]);
    for (const malo of [undefined, '', 'x', 'null', '{}', '[1]', '[[1,2]]', '[[1,2,3,4,5,"6"]]', '[[1,2,3,4,5,6,7]]']) expect(de(malo), String(malo)).toEqual([]);
  });
});

describe('encuadre', () => {
  test('entra todo, con margen y centrado', () => {
    const { cx, cy, escala } = encuadre([{ x: 10, y: 20 }, { x: 14, y: 21 }], 400, 300);
    expect([cx, cy]).toEqual([12, 20.5]);
    expect(4 * escala).toBeCloseTo(336);
  });
  test('un punto solo (una ruta sin contorno) no se acerca sin limite', () => {
    expect(encuadre([{ x: 10, y: 20 }], 400, 300)).toEqual({ cx: 10, cy: 20, escala: 2 ** 17 });
  });
});

describe('ubicarRotulos', () => {
  const forma = (x0: number, y0: number, lado: number) => ({ x0, y0, x1: x0 + lado, y1: y0 + lado, w: 50 });
  const en = (formas: ReturnType<typeof forma>[]) => ubicarRotulos(formas, 300, 200, 16);
  test('adentro si entra; si no, arriba', () => {
    expect(en([forma(100, 50, 80), forma(20, 100, 16)])).toEqual([{ x: 140, y: 90 }, { x: 28, y: 92 }]);
  });
  test('dos pegadas: ningun numero pisa al otro ni queda sobre la otra ruta', () => {
    expect(en([forma(100, 100, 16), forma(100, 116, 16)])).toEqual([{ x: 108, y: 92 }, { x: 108, y: 140 }]);
  });
  test('en el borde no se corta, y si no hay lugar no va', () => {
    expect(en([forma(100, 2, 16)])).toEqual([{ x: 108, y: 26 }]);
    expect(en([forma(-90, -90, 60)])).toEqual([null]);
  });
});
