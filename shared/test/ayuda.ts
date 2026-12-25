import { Builder, Dataset } from '../src/motor/dataset.js';
import type { Fuente } from '../src/motor/motor.js';
import { HttpError } from '../src/motor/query.js';

/** Una tabla chica del motor, como la que arma el servidor con la base. */
export function tabla(nombre: string, columnas: string[], filas: string[][]): Dataset {
  const b = new Builder();
  b.setHeader(columnas);
  for (const f of filas) b.addRow(f);
  const { cols, rowCount, warnings } = b.finish();
  return new Dataset(nombre, ';', cols, rowCount, 0, 0, new Date(0), warnings);
}

/** Medidores inventados (ninguno es real): dos comparten el numero, como pasa en la base. */
export const MEDIDORES = [
  ['placa', 'medidor', 'direccion', 'localidad', 'ruta', 'ciclo', 'estado', 'lector', 'fecha_lectura', 'latitud', 'longitud'],
  ['1000234-340', '1000234', 'LOBOS 9480', 'Ombú', '124240', '13', 'Completado', 'Ana PÉREZ', '2026-09-22T13:55:20.000-03:00', '-34.65', '-58.62'],
  ['1000234-530', '1000234', 'BRAGADO 9082', 'Talar', '124241', '13', 'pending', 'Luis GOMEZ', '', '-34.64', '-58.60'],
  ['2200000-538', '2200000', 'RIVADAVIA 1200', 'Ombú', '124240', '14', 'finished', 'Ana PÉREZ', '2026-09-23T09:10:00.000-03:00', '-34.66', '-58.61'],
] as const;

export const REINCIDENTES = [
  ['placa', 'veces', 'motivo', 'ruta'],
  ['1000234-340', '3', '23 Lugar en obra', '124240'],
  ['2200000-538', '2', '06 Perro suelto', '124240'],
] as const;

const filas = (t: readonly (readonly string[])[]): string[][] => t.slice(1).map((f) => [...f]);

/** Una Fuente del motor en memoria: la vista principal y una tabla de analisis (medidores_problema). */
export function fuenteDePrueba(extra: Partial<Fuente> = {}): Fuente {
  const principal = tabla('vista_medidores', [...MEDIDORES[0]], filas(MEDIDORES));
  const problema = tabla('medidores_problema', [...REINCIDENTES[0]], filas(REINCIDENTES));
  return {
    principal,
    tablas: ['medidores_problema'],
    hayOrdenativos: false,
    codigos: null,
    leerAnalisis: async (t) => {
      if (t === 'medidores_problema') return problema;
      throw new HttpError(404, `No hay ${t}.`);
    },
    leerOrdenativos: async () => {
      throw new HttpError(404, 'Sin ordenativos.');
    },
    lecturas: async () => [],
    ...extra,
  };
}
