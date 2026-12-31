import { expect, test } from 'vitest';
import { compararSesion, RENOVAR_CADA } from '../src/plataforma/web/sesionUnica';
import { authTimeDe, DEMASIADOS_INTENTOS, MAL_MAIL_O_CLAVE, mensajeAlEntrar } from '../src/plataforma/web/sesion';

/*
 * Un lector, una sola sesion (sesionUnica.ts). Lo decide Firestore
 * (firestore.rules; sus pruebas, en server/test/reglas-firestore.test.ts): la
 * pagina solo compara lo anotado con el auth_time de su token para saber si
 * tiene que anotarse, renovar la fecha o avisar que la cuenta se abrio en
 * otro equipo. Y la pantalla de entrada dice lo mismo para cualquier problema
 * de la cuenta (sesion.ts).
 */

const AHORA = Date.parse('2026-12-20T12:00:00Z');
const T = 1_766_000_000;
const hace = (ms: number): string => new Date(AHORA - ms).toISOString();

test('la misma sesion, usada hace poco: nada que hacer', () => {
  expect(compararSesion({ authTime: T, fecha: hace(60_000) }, T, AHORA)).toBe('ok');
});

test('la misma sesion, sin usar hace mas de RENOVAR_CADA: se renueva la fecha', () => {
  expect(compararSesion({ authTime: T, fecha: hace(RENOVAR_CADA + 1) }, T, AHORA)).toBe('renovar');
  expect(compararSesion({ authTime: T }, T, AHORA)).toBe('renovar');
});

test('anotada una entrada mas nueva: la cuenta se abrio en otro equipo', () => {
  expect(compararSesion({ authTime: T + 1, fecha: hace(0) }, T, AHORA)).toBe('otro');
});

test('sin documento, de antes de este cambio o de una entrada anterior: esta sesion se anota', () => {
  expect(compararSesion(null, T, AHORA)).toBe('anotar');
  expect(compararSesion({ sesionId: 'abc', fecha: hace(0) }, T, AHORA)).toBe('anotar');
  expect(compararSesion({ authTime: String(T), fecha: hace(0) }, T, AHORA)).toBe('anotar');
  expect(compararSesion({ authTime: T - 1, fecha: hace(0) }, T, AHORA)).toBe('anotar');
});

test('sin el auth_time propio no se sabe', () => {
  expect(compararSesion({ authTime: T }, 0, AHORA)).toBe('desconocido');
});

/** Un token como los de Firebase (sin firma: solo se leen sus datos). */
const jwt = (datos: unknown): string => `e30.${btoa(JSON.stringify(datos)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.firma`;

test('el auth_time sale del token', () => {
  expect(authTimeDe(jwt({ auth_time: T, user_id: 'u', email: 'lector@ejemplo.com' }))).toBe(T);
  expect(authTimeDe(jwt({ user_id: 'u' }))).toBe(0);
  expect(authTimeDe(jwt({ auth_time: '123' }))).toBe(0);
  expect(authTimeDe('no es un token')).toBe(0);
  expect(authTimeDe('')).toBe(0);
});

test('al entrar, cualquier problema de la cuenta da el mismo mensaje (no dice si el mail esta registrado)', () => {
  for (const codigo of [
    'INVALID_LOGIN_CREDENTIALS',
    'EMAIL_NOT_FOUND',
    'INVALID_PASSWORD',
    'USER_DISABLED',
    'INVALID_EMAIL',
    'MISSING_PASSWORD',
    'MISSING_EMAIL',
    'OPERATION_NOT_ALLOWED : Password sign-in is disabled for this project.',
    'UN_CODIGO_NUEVO',
    '400',
  ]) {
    expect(mensajeAlEntrar(codigo), codigo).toBe(MAL_MAIL_O_CLAVE);
  }
  // Lo que no depende de la cuenta (Google frena los intentos seguidos desde el equipo) se dice aparte.
  expect(mensajeAlEntrar('TOO_MANY_ATTEMPTS_TRY_LATER : Access to this account has been temporarily disabled')).toBe(DEMASIADOS_INTENTOS);
});
