import { beforeEach, expect, test, vi } from 'vitest';

/*
 * El boton "atras" (web/src/lib/capas.ts) contra un historial como el del
 * navegador: volver tarda unos milisegundos, y un paso agregado mientras
 * vuelve se pierde (medido en el Edge: queda parado en la pagina sin capas).
 */

let pasos: number;
let alVolver: () => void;
let capas: typeof import('../src/lib/capas');

/** El boton "atras" del celular; false si saldria de la pagina. */
function atras(): boolean {
  if (pasos === 0) return false;
  pasos--;
  alVolver();
  return true;
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  pasos = 0;
  vi.stubGlobal('window', { addEventListener: (_: string, f: () => void) => (alVolver = f) });
  vi.stubGlobal('history', {
    pushState: () => pasos++,
    go: (n: number) => {
      const destino = pasos + n;
      setTimeout(() => {
        pasos = destino;
        alVolver();
      }, 4);
    },
  });
  capas = await import('../src/lib/capas');
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

test('una capa cerrada y otra abierta en el mismo toque: la nueva usa el mismo paso', () => {
  const [una, otra] = [vi.fn(), vi.fn()];
  capas.abrirCapa(una);
  capas.cerrarCapa(una);
  capas.abrirCapa(otra);
  vi.runAllTimers();
  expect(pasos).toBe(1);
  expect(atras()).toBe(true);
  expect(otra).toHaveBeenCalledOnce();
  expect(una).not.toHaveBeenCalled();
});

test('una capa abierta mientras el navegador vuelve: "atras" la cierra, no sale de la pagina', () => {
  const [una, otra] = [vi.fn(), vi.fn()];
  capas.abrirCapa(una);
  capas.cerrarCapa(una);
  vi.advanceTimersByTime(2);
  capas.abrirCapa(otra);
  vi.runAllTimers();
  expect(pasos).toBe(1);
  expect(atras()).toBe(true);
  expect(otra).toHaveBeenCalledOnce();
});

test('abierta y cerrada mientras el navegador vuelve: no queda un paso de mas', () => {
  const [una, otra] = [vi.fn(), vi.fn()];
  capas.abrirCapa(una);
  capas.cerrarCapa(una);
  vi.advanceTimersByTime(2);
  capas.abrirCapa(otra);
  capas.cerrarCapa(otra);
  vi.runAllTimers();
  expect(pasos).toBe(0);
  expect(una).not.toHaveBeenCalled();
  expect(otra).not.toHaveBeenCalled();
});
