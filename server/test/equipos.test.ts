import { expect, test } from 'vitest';
import { conDetalle, equipoDe } from '../pipeline/equipos.ts';

/*
 * El equipo de cada entrada del registro de accesos (npm run usuario --
 * --accesos): sin la version del navegador, asi una actualizacion no cuenta
 * como otro equipo.
 */

const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const SAMSUNG = 'Mozilla/5.0 (Linux; Android 13; SM-A135M) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';

test('navegador, sistema, modelo si lo dice, pantalla e idioma', () => {
  expect(equipoDe({ navegador: CHROME_ANDROID, pantalla: '412x915', idioma: 'es-AR' })).toBe('Chrome · Android 10 · 412x915 · es-AR');
  expect(equipoDe({ navegador: SAMSUNG, pantalla: '384x854', idioma: 'es-US' })).toBe('Samsung Internet · Android 13 (SM-A135M) · 384x854 · es-US');
  expect(equipoDe({ navegador: IPHONE, pantalla: '390x844', idioma: 'es-419' })).toBe('Safari · iPhone iOS 17 · 390x844 · es-419');
  expect(equipoDe({ navegador: EDGE, pantalla: '1920x1080', idioma: 'es' })).toBe('Edge · Windows · 1920x1080 · es');
});

test('otra version del mismo navegador es el mismo equipo', () => {
  const nuevo = CHROME_ANDROID.replace('131.0.0.0', '132.0.0.0');
  expect(equipoDe({ navegador: nuevo, pantalla: '412x915', idioma: 'es-AR' })).toBe(equipoDe({ navegador: CHROME_ANDROID, pantalla: '412x915', idioma: 'es-AR' }));
});

test('las entradas de antes dicen solo celular o PC', () => {
  expect(equipoDe({ dispositivo: 'celular' })).toBe('celular, sin detalle');
  expect(conDetalle({ dispositivo: 'PC' })).toBe(false);
  expect(conDetalle({ navegador: EDGE })).toBe(true);
});
