import { expect, test } from 'vitest';
import { marcaExportacion, QUIEN_EN_LA_PC, sinFormula } from '../src/reglas/exportacion.js';
import { csvEscape } from '../src/motor/motor.js';
import { cuandoAR, diaAR, diaCorto, diasEntre, fechaHoraAR, fechaVisible, mesesAntes, rangoEnTexto, sumarDias } from '../src/reglas/fechas.js';
import { taparContactos } from '../src/reglas/contactos.js';

test('fechas: sumar dias, dias entre fechas y el periodo en palabras', () => {
  expect(sumarDias('2026-02-28', 1)).toBe('2026-03-01');
  expect(sumarDias('2026-03-01', -1)).toBe('2026-02-28');
  expect(mesesAntes('2026-12-28', 4)).toBe('2026-08-28');
  // Un mes mas corto (su ultimo dia) y otro anio.
  expect(mesesAntes('2026-10-31', 4)).toBe('2026-06-30');
  expect(mesesAntes('2026-02-15', 4)).toBe('2025-10-15');
  expect(diasEntre('2026-09-01', '2026-09-24')).toBe(23);
  expect(diaCorto('2026-09-24')).toBe('24/09/2026');
  expect(rangoEnTexto('2025-01-01', '2025-01-31')).toBe('del 01/01/2025 al 31/01/2025');
  expect(rangoEnTexto('2025-01-05', '2025-01-05')).toBe('el 05/01/2025');
  expect(rangoEnTexto('2025-01-05', '')).toBe('desde el 05/01/2025');
  expect(rangoEnTexto('', '')).toBe('todas');
});

test('fechas: siempre en hora de Argentina', () => {
  // 13:15 UTC son las 10:15 en Argentina.
  expect(fechaHoraAR(new Date('2026-09-26T13:15:00Z'))).toBe('26/09/2026 10:15');
  expect(cuandoAR('2026-09-24T16:28:00Z')).toBe('jueves 24/09, 13:28');
  // Un dia solo es ese dia en Argentina, sin hora (no la medianoche en UTC: el 05/10 a las 21).
  expect(cuandoAR('2026-10-06')).toBe('martes 06/10');
  expect(diaAR('2026-10-06')).toBe('2026-10-06');
  expect(diaAR('2026-10-06T01:30:00Z')).toBe('2026-10-05');
  // Un dia solo, una fecha con la hora de Argentina (queda como viene) y una en UTC (se pasa).
  expect(fechaVisible('2026-10-02')).toBe('02/10/2026');
  expect(fechaVisible('2026-09-22T13:55:20.000-03:00')).toBe('22/09/2026 13:55');
  expect(fechaVisible('2026-09-22T16:55:20.000Z')).toBe('22/09/2026 13:55');
  expect(fechaVisible('sin fecha')).toBe('sin fecha');
});

test('exportar: cada archivo dice quien lo bajo y cuando', () => {
  expect(marcaExportacion('ana@mail.com', '26/09/2026 10:15')).toBe('Exportado por ana@mail.com el 26/09/2026 10:15. Datos personales: no compartir.');
  expect(marcaExportacion(QUIEN_EN_LA_PC, '26/09/2026 10:15')).toBe(
    'Exportado por la PC (visualizador local) el 26/09/2026 10:15. Datos personales: no compartir.',
  );
});

test('exportacion: un texto que Excel tomaria como formula va como texto en el CSV; los numeros no', () => {
  for (const f of ['=HYPERLINK("http://x","y")', '+1+1', '-2+3', '@SUMA(A1)', '\t=1', '=1']) expect(sinFormula(f)).toBe("'" + f);
  for (const v of ['-34.6372189', '+5', '-1.234,5', '1e5', '-', '', 'PEREZ JUAN', '2026-11-18', 'a=b']) expect(sinFormula(v)).toBe(v);
  expect(csvEscape('=1+1', ';')).toBe("'=1+1");
  expect(csvEscape('=A1;B1', ';')).toBe(`"'=A1;B1"`);
  expect(csvEscape('-58.5', ';')).toBe('-58.5');
});

test('contactos: se tapan mails y telefonos de los textos; medidores, placas, fechas y numeros quedan', () => {
  // Telefonos y mails inventados.
  expect(taparContactos('Se llamo al teléfono: 1145678901 Se dejó tarjeta')).toBe('Se llamo al teléfono: (teléfono oculto) Se dejó tarjeta');
  expect(taparContactos('Se dejó tarjeta de int. Se llamo al tel. 5491145678901')).toBe('Se dejó tarjeta de int. Se llamo al tel. (teléfono oculto)');
  expect(taparContactos('cel 11 4567-8901 pide que lo llamen')).toBe('cel (teléfono oculto) pide que lo llamen');
  expect(taparContactos('dueño: 15-4567-8901')).toBe('dueño: (teléfono oculto)');
  expect(taparContactos('llamar al 4567-8901')).toBe('llamar al (teléfono oculto)');
  expect(taparContactos('mandar a ana.perez@mail.com')).toBe('mandar a (mail oculto)');
  expect(taparContactos('Medidores Cruzados, con cuenta: 1234567890')).toBe('Medidores Cruzados, con cuenta: (número oculto)');
  // Lo que no es un contacto queda como esta.
  for (const t of [
    'Vec...1000237.....66560',
    'Vec. 900000123 estado 12345',
    'M.v 123456 estado 12345',
    '10002308-584',
    'telaraña',
    'Verificar tarifa de telectura M. Num. 12345678',
    'acumulado 2025-2026',
    '2026-09-22T13:55:20.000-03:00',
    '-34.651234567',
    '1234567890',
    '',
  ]) {
    expect(taparContactos(t)).toBe(t);
  }
});

test('contactos: DNI, CUIT y el nombre despues de Sr./Sra. (inventados)', () => {
  expect(taparContactos('atendio titular DNI 12345678')).toBe('atendio titular DNI (DNI oculto)');
  expect(taparContactos('D.N.I.: 12.345.678 firma')).toBe('D.N.I.: (DNI oculto) firma');
  expect(taparContactos('documento nro 7654321')).toBe('documento nro (DNI oculto)');
  expect(taparContactos('titular 23.456.789')).toBe('titular (DNI oculto)');
  expect(taparContactos('cuit 20-12345678-3')).toBe('cuit (DNI oculto)');
  expect(taparContactos('Sra. Marta Gomez atiende')).toBe('Sra. (nombre oculto) atiende');
  expect(taparContactos('SR JUAN dice que no hay medidor')).toBe('SR (nombre oculto) dice que no hay medidor');
  expect(taparContactos('señora Ana')).toBe('señora (nombre oculto)');
  // "Sra." sin nombre, y lo que no es un DNI, queda.
  for (const t of ['la sra dice que esta roto', 'Sr. dueño no permite', 'kwh 1.234,5', 'Vec. 12345678', 'medidor 1234567']) expect(taparContactos(t)).toBe(t);
  // En una direccion "Señora" es parte de la calle.
  expect(taparContactos('NUESTRA SEÑORA ROSARIO 123', { nombres: false })).toBe('NUESTRA SEÑORA ROSARIO 123');
});
