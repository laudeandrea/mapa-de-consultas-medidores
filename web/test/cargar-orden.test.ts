// Cargar reportes: las listas por los dias de cada reporte (el usuario, 2026-12-08: "que se acomode automaticamente
// por fecha de DIAS"), no por el orden en que se eligieron o se subieron. Con nombres de archivo inventados.
import { expect, test } from 'vitest';
import { cargadosPorDia, elegidosPorDia } from '../src/pestanas/cargar/orden';

test('los elegidos: del dia mas viejo al mas nuevo, en el orden que sea que se eligieron', () => {
  const elegidos = [
    { archivo: 'Reporte_c.xlsx', dias: ['2026-12-03'] },
    { archivo: 'Reporte_a.xlsx', dias: ['2026-11-28', '2026-11-29'] },
    { archivo: 'Reporte_d.xlsx', dias: [] },
    { archivo: 'Reporte_b.xlsx', dias: ['2026-12-01'] },
    { archivo: 'Reporte_e.xlsx', dias: ['2026-11-28'] },
  ];
  expect(elegidosPorDia(elegidos).map((r) => r.archivo)).toEqual(['Reporte_e.xlsx', 'Reporte_a.xlsx', 'Reporte_b.xlsx', 'Reporte_c.xlsx', 'Reporte_d.xlsx']);
  // No cambia la lista de entrada (es el estado de la pestana).
  expect(elegidos[0]!.archivo).toBe('Reporte_c.xlsx');
});

test('los ya cargados: el dia mas nuevo arriba; a igual dia, el ultimo cargado; sin dias, al final', () => {
  const cargas = [
    { archivo: 'Reporte_1.xlsx', dias: ['2026-12-02'], cuando: '2026-12-05T10:00:00Z' },
    { archivo: 'Reporte_2.xlsx', dias: ['2026-12-04'], cuando: '2026-12-04T10:00:00Z' },
    { archivo: 'Reporte_3.xlsx', cuando: '2026-12-06T10:00:00Z' },
    { archivo: 'Reporte_4.xlsx', dias: ['2026-12-02'], cuando: '2026-12-07T10:00:00Z' },
    { archivo: 'Reporte_5.xlsx', dias: ['2026-11-30', '2026-12-03'], cuando: '2026-12-03T10:00:00Z' },
  ];
  expect(cargadosPorDia(cargas).map((c) => c.archivo)).toEqual(['Reporte_2.xlsx', 'Reporte_5.xlsx', 'Reporte_4.xlsx', 'Reporte_1.xlsx', 'Reporte_3.xlsx']);
});
