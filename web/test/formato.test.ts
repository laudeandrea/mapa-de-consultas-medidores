// nombrePropio: las direcciones en mayusculas, para leer.
import { expect, test } from 'vitest';
import { mismoLugar, nombrePropio } from '../src/lib/formato';

test('direcciones: mayusculas y minusculas como se leen', () => {
  const casos: Array<[string, string]> = [
    ['SAN MARTIN 9102', 'San Martin 9102'],
    ['28 DE SETIEMBRE 91047', '28 de Setiembre 91047'],
    ['RIO DE LA PLATA AVDA 98057', 'Rio de la Plata Avda 98057'],
    ['RUIZ DE LOS LLANOS y ENCINA C', 'Ruiz de los Llanos y Encina C'],
    ['GENOVA y VERDI J', 'Genova y Verdi J'],
    ['CANTON E 92156', 'Canton E 92156'],
    ["O'HIGGINS GRAL 91618", "O'Higgins Gral 91618"],
    ['LLAVALLOL F GDOR 91368', 'Llavallol F Gdor 91368'],
    ['CASTELLI J JOSE DR 9710', 'Castelli J Jose Dr 9710'],
    ['LAS FLORES(LAF) 93702', 'Las Flores(LAF) 93702'],
    ['LOS AROMOS-EL MORO 9530', 'Los Aromos-El Moro 9530'],
    ['PIO XII 9300', 'Pio XII 9300'],
    ['BUSTAMANTE Y GUEVARA 92890', 'Bustamante y Guevara 92890'],
    ['MZ 12 LT 4 S/N', 'MZ 12 LT 4 S/N'],
    ['ZABALA B M DE 92905', 'Zabala B M de 92905'],
  ];
  for (const [de, a] of casos) expect(nombrePropio(de), de).toBe(a);
});

test('direcciones: lo que ya tiene minusculas o no tiene letras queda igual', () => {
  expect(nombrePropio('Ombú')).toBe('Ombú');
  expect(nombrePropio('San Martín 9102')).toBe('San Martín 9102');
  expect(nombrePropio('1234')).toBe('1234');
  expect(nombrePropio('')).toBe('');
});

test('zona y partido: el mismo lugar no se repite en las fichas', () => {
  expect(mismoLugar('OMBU', 'Ombú')).toBe(true);
  expect(mismoLugar('PASO  HONDO ', 'paso hondo')).toBe(true);
  expect(mismoLugar('PASO HONDO', 'Las Garzas')).toBe(false);
  expect(mismoLugar('', '')).toBe(false);
});
