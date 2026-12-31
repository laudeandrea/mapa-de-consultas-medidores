import { describe, expect, test } from 'vitest';
import { agregarUso, contarTipos, cuandoTexto, ES_FILA, idDeUso, leerUsos, MAX } from '../src/pestanas/informes/registro';
import type { Uso } from '../src/pestanas/informes/registro';

/*
 * Lo generado antes en las pestanas de informes (registro.ts): leer lo
 * guardado sin romperse, agregar (reemplazando el mismo Excel, solapa y
 * periodo), contar los tipos de multa. Con datos inventados.
 */

const esFila = (f: unknown): f is { n: number } => typeof (f as { n?: unknown } | null)?.n === 'number';
const uso = (o: Partial<Uso<{ n: number }>> = {}): Uso<{ n: number }> => ({ cuando: '2026-11-09T14:32:00.000Z', archivo: 'a.xlsx', solapa: 'Nov int 26', periodo: 'NOVIEMBRE', filas: [{ n: 1 }], ...o });

describe('registro de informes', () => {
  test('leer lo guardado: vacio, roto o con usos y filas de otra forma', () => {
    expect(leerUsos(null, esFila)).toEqual([]);
    expect(leerUsos('{roto', esFila)).toEqual([]);
    expect(leerUsos('{"a":1}', esFila)).toEqual([]);
    const guardado = JSON.stringify([uso(), { cuando: 1 }, null, uso({ cuando: 'x', filas: [{ n: 2 }, { m: 3 } as never] })]);
    expect(leerUsos(guardado, esFila)).toEqual([uso(), uso({ cuando: 'x', filas: [{ n: 2 }] })]);
  });

  test('una fila de auditoria con o sin auditor (lo anotado antes no lo tiene); un auditor que no es texto no vale', () => {
    const fila = { nombre: 'Perez Ana', legajo: '99001', ruta: '132000', fecha: '28/09/2026', errores: 1, fotos: 0, porcentaje: 0.005, excedido: false };
    expect(ES_FILA.auditorias(fila)).toBe(true);
    expect(ES_FILA.auditorias({ ...fila, auditor: 'Martinez Jorge' })).toBe(true);
    expect(ES_FILA.auditorias({ ...fila, auditor: 3 })).toBe(false);
  });

  test('agregar: el nuevo primero, reemplaza el mismo Excel + solapa + periodo, hasta MAX', () => {
    const a = uso({ cuando: '1' });
    const b = uso({ cuando: '2', solapa: 'Oct int 26' });
    const c = uso({ cuando: '3' });
    expect(agregarUso(agregarUso(agregarUso([], a), b), c).map((u) => u.cuando)).toEqual(['3', '2']);
    let lista: Uso<{ n: number }>[] = [];
    for (let i = 0; i < MAX + 5; i++) lista = agregarUso(lista, uso({ cuando: String(i), periodo: String(i) }));
    expect(lista).toHaveLength(MAX);
    expect(lista[0]!.cuando).toBe(String(MAX + 4));
  });

  test('contar los tipos de multa en el orden del informe (los que no estan, al final)', () => {
    const casos = ['Ordenativo', 'Lectura', 'Lectura', 'Otro'].map((tipoMulta) => ({ tipoMulta }));
    expect(contarTipos(['Lectura', 'Ordenativo', 'Sin casos'], casos)).toEqual([
      ['Lectura', 2],
      ['Ordenativo', 1],
      ['Otro', 1],
    ]);
  });

  test('el id de un uso (el documento en la nube): el mismo Excel, solapa y periodo dan el mismo', () => {
    const id = idDeUso(uso());
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(idDeUso(uso({ cuando: 'otro', filas: [] }))).toBe(id);
    expect(idDeUso(uso({ periodo: 'OCTUBRE' }))).not.toBe(id);
    expect(idDeUso(uso({ archivo: 'b.xlsx' }))).not.toBe(id);
    // Sin confundir donde termina cada uno.
    expect(idDeUso({ archivo: 'ab', solapa: 'c', periodo: '' })).not.toBe(idDeUso({ archivo: 'a', solapa: 'bc', periodo: '' }));
  });

  test('la fecha y hora', () => {
    const d = new Date(2026, 10, 6, 9, 5);
    expect(cuandoTexto(d.toISOString())).toBe('06/11/2026 09:05');
    expect(cuandoTexto('cualquiera')).toBe('cualquiera');
  });
});
