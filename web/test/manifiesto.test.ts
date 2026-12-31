import { expect, test } from 'vitest';
import { FORMATO_DATOS } from '@visualizador/shared/reglas/formato';
import { AVISO_PAGINA_VIEJA, controlarFormato, mismoManifiesto } from '../src/plataforma/web/datos';
import type { Manifiesto } from '../src/plataforma/web/tipos';

/*
 * El arranque arma el motor con lo guardado mientras pregunta si hay algo
 * nuevo (arranque.ts, anticipar): solo lo usa si lo publicado es exactamente
 * lo mismo. Cualquier diferencia (un paquete, su version o coleccion, el
 * historial cargado desde la pagina) lo descarta.
 */

const base = (): Manifiesto => ({
  version: 'v1',
  publicado: '2026-11-20T01:54:17.000Z',
  paquetes: {
    principal: { partes: 5, bytes: 4_300_000, crudo: 15_800_000, hash: 'aaa' },
    analisis: { partes: 1, bytes: 200_000, crudo: 600_000, hash: 'bbb', version: 'v0' },
    gestion: { partes: 5, bytes: 4_200_000, crudo: 9_800_000, hash: 'ccc', coleccion: 'gestion' },
  },
  historial: 128,
});

test('el mismo manifiesto, aunque las claves vengan en otro orden', () => {
  const b = base();
  const otroOrden: Manifiesto = { ...b, paquetes: { gestion: b.paquetes['gestion']!, analisis: b.paquetes['analisis']!, principal: b.paquetes['principal']! } };
  expect(mismoManifiesto(base(), otroOrden)).toBe(true);
});

test('cualquier cambio lo descarta', () => {
  const cambios: Array<(m: Manifiesto) => void> = [
    (m) => (m.version = 'v2'),
    (m) => (m.publicado = '2026-11-21T00:00:00.000Z'),
    (m) => delete m.historial,
    (m) => (m.paquetes['principal']!.hash = 'zzz'),
    (m) => (m.paquetes['principal']!.partes = 6),
    (m) => (m.paquetes['analisis']!.version = 'v1'),
    (m) => delete m.paquetes['gestion']!.coleccion,
    (m) => delete m.paquetes['gestion'],
    (m) => (m.paquetes['historial-007'] = { partes: 1, bytes: 1, crudo: 1, hash: 'h' }),
  ];
  for (const cambiar of cambios) {
    const m = base();
    cambiar(m);
    expect(mismoManifiesto(base(), m)).toBe(false);
    expect(mismoManifiesto(m, base())).toBe(false);
  }
});

test('datos de un formato mas nuevo que la pagina: pide recargar en vez de romperse', () => {
  expect(controlarFormato(base())).toEqual(base());
  expect(controlarFormato({ ...base(), formato: FORMATO_DATOS })).toBeTruthy();
  expect(() => controlarFormato({ ...base(), formato: FORMATO_DATOS + 1 })).toThrow(AVISO_PAGINA_VIEJA);
});