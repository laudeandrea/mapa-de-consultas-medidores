import { afterAll, expect, test, vi } from 'vitest';

/*
 * Al cerrar la sesion (plataforma/web/arranque.ts) no queda en el equipo lo
 * ultimo que se busco ni donde estaba el mapa; las preferencias, si.
 */

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('cerrar la sesion olvida la busqueda, los filtros y donde estaba el mapa, y deja las preferencias', async () => {
  const guardado = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v), removeItem: (k: string) => void guardado.delete(k) });
  // lib/movil.ts pregunta el tamano de la pantalla al cargarse.
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  const { olvidarBusqueda } = await import('../src/estado/estado');
  const { guardarPreferencias, olvidarVista } = await import('../src/mapa/preferencias');
  const lee = (k: string): unknown => JSON.parse(guardado.get(k) ?? 'null');

  guardado.set('visualizador.v2', JSON.stringify({ theme: 'light', visible: ['medidor'], search: 'calle falsa 123', cols: [['ruta', { values: ['124240'] }]] }));
  olvidarBusqueda();
  expect(lee('visualizador.v2')).toEqual({ theme: 'light', visible: ['medidor'] });

  vi.useFakeTimers();
  guardarPreferencias({ tipo: 'satelite', vista: { lat: -34.65, lng: -58.62, z: 18 } });
  vi.runAllTimers();
  expect(lee('visualizador.mapa')).toMatchObject({ mapType: 'satelite', view: { lat: -34.65 } });
  // Lo que todavia no se habia guardado (se guarda un rato despues) no vuelve a traer el lugar.
  guardarPreferencias({ etiquetas: false });
  olvidarVista();
  vi.runAllTimers();
  expect(lee('visualizador.mapa')).toMatchObject({ mapType: 'satelite', labels: false, view: null });
});
