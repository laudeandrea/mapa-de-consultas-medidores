import { describe, expect, test } from 'vitest';
import type { OrdLectura } from '@visualizador/shared/contrato';
import { LECTURAS_EN_LA_IMAGEN, lecturasParaLaImagen, nombreDeLaImagen, partirEnRenglones, textoParaCompartir } from '../src/fichas/imagenMedidor';

/*
 * La imagen de un medidor para pasarle a un lector (fichas/imagenMedidor.ts):
 * lo que lleva (las ultimas lecturas, sin quien las hizo ni contactos en los
 * textos), como parte los textos en renglones y el texto que la acompana. El
 * dibujo en si se prueba en probar-pagina. Con datos inventados.
 */

const lectura = (fecha: string, detalle = ''): OrdLectura => ({
  fecha,
  hora: '10:19:00',
  lector: 'PEREZ ANA',
  actividad: 'Lectura',
  items: [{ ordenativo: '24', descripcion: 'Visor con manchas', detalle }],
});

describe('lecturasParaLaImagen', () => {
  test('las ultimas, sin quien las hizo', () => {
    const todas = ['2026-08-26', '2026-07-27', '2026-06-25', '2026-05-27', '2026-04-27', '2026-03-27'].map((f) => lectura(f));
    const r = lecturasParaLaImagen(todas);
    expect(r).toHaveLength(LECTURAS_EN_LA_IMAGEN);
    expect(r.map((l) => l.fecha)).toEqual(['2026-08-26', '2026-07-27', '2026-06-25', '2026-05-27']);
    expect(r.every((l) => l.lector === '')).toBe(true);
  });

  test('sin telefonos, mails ni DNI en los textos', () => {
    const [l] = lecturasParaLaImagen([lectura('2026-08-26', 'texto adicional: llamar al 11 4567-8901 o a juan@mail.com, DNI 30.123.456')]);
    const detalle = l!.items[0]!.detalle;
    expect(detalle).not.toMatch(/4567|juan@|30\.123/);
    expect(detalle).toContain('texto adicional');
  });
});

describe('partirEnRenglones', () => {
  // Cada letra mide 1: los renglones son de hasta `ancho` letras.
  const medir = (s: string): number => s.length;

  test('parte por palabras y junta las del mismo color', () => {
    const r = partirEnRenglones([{ t: 'Visor con manchas', color: 'a' }, { t: '· texto adicional: comercio', color: 'b' }], 20, medir);
    expect(r.map((renglon) => renglon.map((t) => t.t).join(''))).toEqual(['Visor con manchas ·', 'texto adicional:', 'comercio']);
    expect(r[0]).toEqual([
      { t: 'Visor con manchas', color: 'a' },
      { t: ' ·', color: 'b' },
    ]);
  });

  test('una palabra mas larga que el renglon va sola', () => {
    const r = partirEnRenglones([{ t: 'a muylargapalabra b', color: 'x' }], 5, medir);
    expect(r.map((renglon) => renglon.map((t) => t.t).join(''))).toEqual(['a', 'muylargapalabra', 'b']);
  });

  test('sin texto, sin renglones', () => {
    expect(partirEnRenglones([{ t: '  ', color: 'x' }], 10, medir)).toEqual([]);
  });
});

test('el nombre del archivo y el texto para compartir', () => {
  expect(nombreDeLaImagen({ medidor: '10002306', placa: '10002306-340' })).toBe('Medidor_10002306-340.png');
  expect(textoParaCompartir({ medidor: '10002306', direccion: 'Los Alelies 9225', lugar: 'Villa Garza, Las Garzas', coordenada: { lat: -34.61234, lng: -66.61234 } })).toBe(
    'Medidor 10002306 · Los Alelies 9225, Villa Garza, Las Garzas\nhttps://www.google.com/maps/search/?api=1&query=-34.61234,-66.61234',
  );
  expect(textoParaCompartir({ medidor: '1', direccion: '', lugar: '', coordenada: null })).toBe('Medidor 1');
});
