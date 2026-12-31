import { expect, test } from 'vitest';
import { columnasProhibidas, noDeclaradas, PUBLICABLES, revisarPaquete } from '../pipeline/privacidad.ts';

/* El ultimo control de publicar: ninguna columna con nombre de dato personal del cliente. */

test('las columnas privadas de siempre y las parecidas', () => {
  expect(columnasProhibidas(['placa', 'cliente', 'nro_cliente', 'direccion', 'DNI', 'Teléfono', 'email_contacto', 'Cuenta'])).toEqual([
    'cliente',
    'nro_cliente',
    'DNI',
    'Teléfono',
    'email_contacto',
    'Cuenta',
  ]);
});

test('lo que se publica hoy pasa (las columnas reales de los paquetes del 2026-11-21, una muestra)', () => {
  const hoy = ['placa', 'medidor', 'direccion', 'entre_calles', 'lector', 'nombre', 'legajo', 'legajo_distribuidora', 'latitud', 'longitud', 'ordenativos', 'modo', 'con_valor', 'que_es', 'tipo_medidor', 'ultimo_lector'];
  expect(columnasProhibidas(hoy)).toEqual([]);
});

test('un paquete con una columna privada no se publica y dice cual', () => {
  expect(() => revisarPaquete('gestion', [{ nombre: 'lectores', columnas: ['lector', 'dni'] }])).toThrow(/gestion.*lectores\.dni/);
  expect(() => revisarPaquete('principal', [{ nombre: 'principal', columnas: ['placa', 'direccion'] }])).not.toThrow();
});

test('lista de lo permitido: una tabla o columna nueva no se publica sola', () => {
  // Lo de hoy pasa.
  for (const [tabla, columnas] of Object.entries(PUBLICABLES)) expect(() => revisarPaquete('x', [{ nombre: tabla, columnas: [...columnas] }])).not.toThrow();
  expect(noDeclaradas('principal', ['placa', 'ruta'])).toEqual([]);
  // Una columna nueva en una tabla conocida (por ejemplo, la vista del portal con su estado y su lector).
  expect(noDeclaradas('principal', ['placa', 'estado', 'lector'])).toEqual(['estado', 'lector']);
  expect(() => revisarPaquete('principal', [{ nombre: 'principal', columnas: ['placa', 'observacion_cliente'] }])).toThrow(/principal\.observacion_cliente.*PUBLICABLES/);
  // Una tabla nueva, entera.
  expect(() => revisarPaquete('gestion', [{ nombre: 'consumos', columnas: ['placa', 'kwh'] }])).toThrow(/la tabla consumos \(entera\)/);
  // Un nombre prohibido no pasa aunque alguien lo sume a la lista.
  expect(() => revisarPaquete('gestion', [{ nombre: 'lectores', columnas: ['dni'] }], { publicables: { lectores: ['dni'] } })).toThrow(/datos personales/);
});

test('ninguna columna de la lista tiene nombre prohibido', () => {
  for (const columnas of Object.values(PUBLICABLES)) expect(columnasProhibidas([...columnas])).toEqual([]);
});

test('quien leyo va solo en los paquetes de gestion: nunca en uno que leen los lectores', () => {
  const ficha = (columnas: string[]) => [{ nombre: 'lecturas', columnas }];
  expect(() => revisarPaquete('ficha-007', ficha(['placa', 'dia', 'lector']), { paraTodos: true })).toThrow(/ficha-007.*lecturas\.lector/);
  expect(() => revisarPaquete('gestion-ficha-007', ficha(['placa', 'dia', 'lector', 'ordenativos']))).not.toThrow();
  expect(() => revisarPaquete('ficha-007', ficha(['placa', 'dia', 'hora', 'con_valor', 'actividad', 'modo']), { paraTodos: true })).not.toThrow();
  expect(() => revisarPaquete('analisis', [{ nombre: 'medidores_problema', columnas: ['placa', 'ultimo_lector'] }], { paraTodos: true })).toThrow(/ultimo_lector/);
});

test('los reincidentes de los lectores: solo las fechas, sin el motivo ni los ordenativos', () => {
  const reincidentes = (columnas: string[]) => [{ nombre: 'reincidentes', columnas }];
  expect(() => revisarPaquete('analisis', reincidentes(['placa', 'veces', 'fechas']), { paraTodos: true })).not.toThrow();
  for (const c of ['motivo', 'ordenativos', 'sugerencia', 'modo']) expect(() => revisarPaquete('analisis', reincidentes(['placa', 'fechas', c]), { paraTodos: true })).toThrow(new RegExp(`reincidentes\\.${c}`));
});
