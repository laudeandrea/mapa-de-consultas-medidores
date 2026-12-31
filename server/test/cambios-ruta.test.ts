import { expect, test } from 'vitest';
import { horaDelCambio } from '../pipeline/cambios-ruta.ts';

/* Entre dos cambios de ruta del mismo medidor gana el mas nuevo, por la hora del servidor (el usuario, 2026-12-25). */

const SERVIDOR = '2026-12-25T10:00:00.123456Z';

test('un cambio hecho en la pagina vale por la hora del servidor, aunque el celular tenga otra', () => {
  for (const cuando of ['2099-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z']) {
    expect(horaDelCambio({ usuario: 'admin@ejemplo.com', cuando, subido: SERVIDOR })).toBe(SERVIDOR);
  }
  // La correccion hecha en la PC al dia siguiente le gana al del reloj adelantado.
  expect('2026-12-26T09:00:00.000Z' >= String(horaDelCambio({ usuario: 'admin@ejemplo.com', cuando: '2099-01-01T00:00:00.000Z', subido: SERVIDOR }))).toBe(true);
});

test('uno hecho en la PC vale por su hora, no por la de cuando se publico', () => {
  expect(horaDelCambio({ usuario: 'PC', cuando: '2026-12-24T09:00:00.000Z', subido: SERVIDOR })).toBe('2026-12-24T09:00:00.000Z');
});
