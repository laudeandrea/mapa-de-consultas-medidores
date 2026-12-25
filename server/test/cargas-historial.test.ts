import { expect, test } from 'vitest';
import { CARGAS_ANOTADAS, juntarCargas } from '@visualizador/shared/motor/historial';
import type { CargaHistorial } from '@visualizador/shared/motor/historial';
import { moverCargas } from '../pipeline/cargas-historial.ts';
import type { FirebaseCargas } from '../pipeline/cargas-historial.ts';
import { Conflicto } from '../pipeline/firebase.ts';

/*
 * Los reportes cargados desde la pagina (quien y que archivo) salen de
 * datos/historial, que leen tambien los lectores, y pasan a cargas/historial,
 * que lee solo el admin (el usuario, 2026-12-17).
 */

const carga = (archivo: string, cuando: string): CargaHistorial => ({ archivo, dias: ['2026-12-01'], lecturas: 3, medidores: 2, usuario: 'admin@ejemplo.com', cuando });

/** Un Firestore de mentira: documentos en memoria, con una "hora" que cambia en cada escritura. */
function firestore(inicial: Record<string, Record<string, unknown>>, { conflicto = false } = {}) {
  const docs = new Map(Object.entries(inicial).map(([k, v]) => [k, { datos: v, hora: 'h0' }]));
  let n = 0;
  const fs: FirebaseCargas = {
    async leer<T>(ruta: string) {
      return (docs.get(ruta)?.datos ?? null) as T | null;
    },
    async leerConHora<T>(ruta: string) {
      const d = docs.get(ruta);
      return d ? { datos: d.datos as T, hora: d.hora } : null;
    },
    async escribir(ruta, datos, { siNoCambioDesde } = {}) {
      if (siNoCambioDesde && (conflicto || docs.get(ruta)?.hora !== siNoCambioDesde)) throw new Conflicto('cambio');
      docs.set(ruta, { datos, hora: `h${++n}` });
    },
  };
  return { fs, docs };
}

test('las cargas del indice pasan a cargas/historial, juntas con las de alla, y salen del indice', async () => {
  const { fs, docs } = firestore({
    'datos/historial': { fragmentos: 128, paquetes: { 'historial-001': { partes: 1 } }, cargas: [carga('a.xlsx', '2026-12-01T10:00:00Z')] },
    'cargas/historial': { cargas: [carga('b.xlsx', '2026-12-02T10:00:00Z')] },
  });
  expect(await moverCargas(fs)).toBe(1);
  const indice = docs.get('datos/historial')!.datos;
  expect('cargas' in indice).toBe(false);
  expect(indice['fragmentos']).toBe(128);
  expect(indice['paquetes']).toEqual({ 'historial-001': { partes: 1 } });
  expect((docs.get('cargas/historial')!.datos['cargas'] as CargaHistorial[]).map((c) => c.archivo)).toEqual(['b.xlsx', 'a.xlsx']);
  // Ya pasadas: no hace nada mas.
  expect(await moverCargas(fs)).toBe(0);
});

test('sin indice, o sin cargas en el, no toca nada', async () => {
  const vacio = firestore({});
  expect(await moverCargas(vacio.fs)).toBe(0);
  expect(vacio.docs.size).toBe(0);
  const nuevo = firestore({ 'datos/historial': { fragmentos: 128, paquetes: {} } });
  expect(await moverCargas(nuevo.fs)).toBe(0);
  expect(nuevo.docs.get('datos/historial')!.hora).toBe('h0');
});

test('si la pagina cambio el indice mientras tanto, no lo pisa (las cargas ya quedaron copiadas)', async () => {
  const { fs, docs } = firestore({ 'datos/historial': { fragmentos: 128, paquetes: {}, cargas: [carga('a.xlsx', '2026-12-01T10:00:00Z')] } }, { conflicto: true });
  expect(await moverCargas(fs)).toBe(1);
  expect('cargas' in docs.get('datos/historial')!.datos).toBe(true);
  expect((docs.get('cargas/historial')!.datos['cargas'] as CargaHistorial[]).length).toBe(1);
});

test('juntar cargas: cada una una vez, la mas nueva primero, hasta el maximo', () => {
  const a = carga('a.xlsx', '2026-12-01T10:00:00Z');
  const b = carga('b.xlsx', '2026-12-03T10:00:00Z');
  expect(juntarCargas([a], [b, a]).map((c) => c.archivo)).toEqual(['b.xlsx', 'a.xlsx']);
  const muchas = Array.from({ length: CARGAS_ANOTADAS + 5 }, (_, i) => carga(`${i}.xlsx`, `2026-12-01T10:${String(i % 60).padStart(2, '0')}:${String(Math.floor(i / 60)).padStart(2, '0')}Z`));
  expect(juntarCargas(muchas)).toHaveLength(CARGAS_ANOTADAS);
});
