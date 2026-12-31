import { expect, test } from 'vitest';
import { LARGO_FALLO, limpiarMensaje } from '../src/plataforma/web/fallos';

/*
 * Los errores de la pagina web se anotan sin datos (la misma prueba que
 * tenia el cliente anterior en pruebas/unidad.test.mjs).
 */

test('errores de la pagina: sin mails ni numeros largos, en un renglon y cortos', () => {
  expect(limpiarMensaje('Falló ana.perez@mail.com con\n 1234567 y 12345')).toBe('Falló (mail) con (número) y 12345');
  expect(limpiarMensaje('x'.repeat(500))).toHaveLength(LARGO_FALLO);
});
