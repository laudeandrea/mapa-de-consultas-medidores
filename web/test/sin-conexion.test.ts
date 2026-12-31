import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { iniciarFirestore, leer, SinPermiso } from '../src/plataforma/web/firestore';
import { iniciar, salir, SinConexion, SinSesion } from '../src/plataforma/web/sesion';

/*
 * Que cuenta como estar sin conexion (SinConexion): con eso la pagina abre
 * con lo guardado (arranque.ts, sinRed) y no cierra la sesion. Tambien Google
 * o Firestore caidos o sin cupo (el plan gratis corta con un 429 hasta el dia
 * siguiente), no solo quedarse sin senal.
 */

const SESION = 'visualizador.sesion';
const guardado = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v), removeItem: (k: string) => void guardado.delete(k) });
afterAll(() => vi.unstubAllGlobals());

const json = (status: number, cuerpo: unknown = {}) => async (): Promise<Response> => new Response(JSON.stringify(cuerpo), { status });
const sinSenal = async (): Promise<Response> => {
  throw new TypeError('Failed to fetch');
};
const TOKEN = json(200, { id_token: 't', refresh_token: 'r', expires_in: '3600', user_id: 'u' });

/** Lo que contestan las cuentas de Google (al renovar la sesion) y Firestore. */
function contestan(cuentas: () => Promise<Response>, firestore: () => Promise<Response>): void {
  vi.stubGlobal('fetch', (url: string) => (url.startsWith('https://securetoken.googleapis.com/') ? cuentas() : firestore()));
}

beforeEach(() => {
  salir();
  guardado.set(SESION, JSON.stringify({ email: 'lector@ejemplo.com', refresh: 'r', usado: Date.now(), uid: 'u' }));
  iniciar('clave');
  iniciarFirestore('demo');
});

test('Firestore sin senal, caido, sin cupo o cortado a mitad de la respuesta: sin conexion', async () => {
  for (const respuesta of [sinSenal, json(503), json(429, { error: { message: 'Quota exceeded.' } }), async () => new Response('{"fields":')]) {
    contestan(TOKEN, respuesta);
    await expect(leer('datos/manifiesto')).rejects.toBeInstanceOf(SinConexion);
  }
});

test('lo que Firestore contesta de verdad no es estar sin conexion', async () => {
  contestan(TOKEN, json(403));
  await expect(leer('datos/manifiesto')).rejects.toBeInstanceOf(SinPermiso);
  contestan(TOKEN, json(404));
  expect(await leer('datos/manifiesto')).toBeNull();
  contestan(TOKEN, json(400, { error: { message: 'mal pedido' } }));
  await expect(leer('datos/manifiesto')).rejects.not.toBeInstanceOf(SinConexion);
});

test('un pedido cancelado a proposito sigue siendo un pedido cancelado', async () => {
  contestan(TOKEN, async () => {
    throw new DOMException('Se canceló el pedido.', 'AbortError');
  });
  await expect(leer('datos/manifiesto')).rejects.toMatchObject({ name: 'AbortError' });
});

test('las cuentas de Google sin senal o caidas no cierran la sesion; si dicen que no, si', async () => {
  for (const respuesta of [sinSenal, json(503), json(429), async () => new Response('<html>el wifi del bar</html>')]) {
    contestan(respuesta, json(200));
    await expect(leer('datos/manifiesto')).rejects.toBeInstanceOf(SinConexion);
    expect(guardado.has(SESION)).toBe(true);
  }
  contestan(json(400, { error: { message: 'TOKEN_EXPIRED' } }), json(200));
  await expect(leer('datos/manifiesto')).rejects.toBeInstanceOf(SinSesion);
  expect(guardado.has(SESION)).toBe(false);
});
