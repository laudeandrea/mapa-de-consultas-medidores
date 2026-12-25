import { expect, test } from 'vitest';
import { historialDeReporte, horasDeLectura, leerHoja, tipoDeHoja } from '../src/reglas/reporte.js';

/*
 * El reporte crudo leido en la pagina (Cargar reportes), como lo lee npm run
 * importar: las hojas, el encabezado, las fechas y horas de Excel y el
 * historial que sale. La comparacion con lo que arma la PC, en la base de
 * prueba, esta en server/test/historial-web.test.ts.
 */

const ENCABEZADO = ['Lector', 'Nº Legajo', 'Número Medidor', 'Medidor', 'Fecha de Lectura', 'Horario de Lectura', 'Tipo Actividad', 'Modo Lectura', 'Cliente', 'KWH', 'Latitud', 'Longitud'];

test('reporte: las hojas que se leen, por su nombre', () => {
  expect(tipoDeHoja('Total Lecturas')).toBe('lecturas');
  expect(tipoDeHoja('TOTAL MASIVO')).toBe('lecturas');
  expect(tipoDeHoja('Total Ac')).toBe('lecturas');
  expect(tipoDeHoja('Ordenativos')).toBe('ordenativos');
  expect(tipoDeHoja('Resumen')).toBe(null);
});

test('reporte: el encabezado y los valores, como el importador', () => {
  const [r] = leerHoja(
    [ENCABEZADO, [' PEREZ JUAN ', '123', '1000234-340', '1000234', '46336.4340277778', '', 'lectura', 'I', 'CLIENTE', '', '-346372189', '-58.5']],
    'lecturas',
    'Total Lecturas',
  );
  // "Número Medidor" es la placa; "Medidor" no pisa la columna medidor del importador.
  expect(r!['placa']).toBe('1000234-340');
  expect(r!['medidor_2']).toBe('1000234');
  expect(r!['legajo']).toBe('123');
  // La fecha de Excel con la hora pegada: se separan.
  expect(r!['fecha_lectura']).toBe('2026-11-10');
  expect(r!['horario_lectura']).toBe('10:25:00');
  expect(r!['fecha_hora']).toBe('2026-11-10T10:25:00.000-03:00');
  // Coordenada sin el punto decimal, y la celda vacia es null.
  expect(r!['latitud']).toBe('-34.6372189');
  expect(r!['kwh']).toBe(null);
});

test('reporte: sin una columna de la clave, no es el formato del reporte', () => {
  expect(() => leerHoja([['Lector', 'Fecha de Lectura'], ['A', '2026-11-11']], 'lecturas', 'Total Lecturas')).toThrow(/no tiene la columna placa/);
});

test('reporte: el historial (una visita por medidor, dia, hora y actividad; solo con lector)', () => {
  const lecturas = leerHoja(
    [
      ENCABEZADO,
      ['PEREZ JUAN', '1', '1-1', '1', '2026-11-18', '08:10:15', 'lectura', '', 'X', '1234', '-34.6', '-58.5'],
      // La misma visita con otra coordenada: va una sola, la primera.
      ['PEREZ JUAN', '1', '1-1', '1', '2026-11-18', '08:10:15', 'lectura', '', 'X', '9999', '-34.7', '-58.5'],
      // Sin lectura y cerrada con I.
      ['PEREZ JUAN', '1', '2-2', '2', '2026-11-18', '08:20:00', 'lectura', ' I ', 'X', '', '-34.6', '-58.5'],
      // Sin lector: no va al historial (como la ficha de la PC).
      ['', '', '3-3', '3', '2026-11-18', '08:30:00', 'lectura', '', 'X', '5', '-34.6', '-58.5'],
    ],
    'lecturas',
    'Total Lecturas',
  );
  const ordenativos = leerHoja(
    [
      ['Nº Placa', 'Fecha Lectura', 'Horario Lectura', 'Ordenativo', 'Orden', 'Desc Dato', 'Valor'],
      ['1-1', '2026-11-18', '08:10:15', '99', '2', 'texto_adicional', 'perro'],
      ['1-1', '2026-11-18', '08:10:15', '6', '1', '', ''],
      // Sin segundos: va a la lectura de ese minuto.
      ['2-2', '2026-11-18', '08:20', '23', '1', '', ''],
    ],
    'ordenativos',
    'Ordenativos',
    horasDeLectura(lecturas),
  );
  const h = historialDeReporte(lecturas, ordenativos);
  expect(h).toEqual([
    { placa: '1-1', dia: '2026-11-18', hora: '08:10:15', lector: 'PEREZ JUAN', con_valor: '1', actividad: 'lectura', ordenativos: '06 · 99', modo: '' },
    { placa: '2-2', dia: '2026-11-18', hora: '08:20:00', lector: 'PEREZ JUAN', con_valor: '0', actividad: 'lectura', ordenativos: '23', modo: 'I' },
  ]);
});
