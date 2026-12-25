import { describe, expect, test } from 'vitest';
import { consejoCoordenadas, esPunto, leerCoordenadas, textoDePunto } from '../src/lib/coordenadas';

/*
 * Coordenadas pegadas en el buscador (el usuario, 2026-12-18): se marcan en el
 * mapa sin filtrar nada. Lo que se suele copiar (la ficha, Google Maps, un
 * link, grados y minutos) y lo que no es una coordenada (alturas, rutas, una
 * placa) y tiene que seguir buscandose como siempre.
 */

const cerca = (c: { lat: number; lng: number } | null, lat: number, lng: number): void => {
  expect(c).not.toBeNull();
  expect(c!.lat).toBeCloseTo(lat, 4);
  expect(c!.lng).toBeCloseTo(lng, 4);
};

describe('leerCoordenadas', () => {
  test('la de la ficha y la de Google Maps, con o sin espacio, con punto y coma o entre parentesis', () => {
    for (const t of ['-34.6497, -58.6199', '-34.6497,-58.6199', '-34.6497 -58.6199', '-34.6497; -58.6199', '(-34.6497, -58.6199)', '  -34.649700, -58.619900  ', 'lat: -34.6497 lng: -58.6199', 'Latitud -34.6497 Longitud -58.6199']) {
      const c = leerCoordenadas(t);
      cerca(c, -34.6497, -58.6199);
      expect(c!.fuera, t).toBe(false);
    }
  });

  test('con coma decimal', () => {
    for (const t of ['-34,6497 -58,6199', '-34,6497; -58,6199', '-34,6497,-58,6199', '-34,6497, -58,6199']) cerca(leerCoordenadas(t), -34.6497, -58.6199);
  });

  test('al reves (longitud, latitud), sin el signo menos o con el menos de Word', () => {
    cerca(leerCoordenadas('-58.6199, -34.6497'), -34.6497, -58.6199);
    cerca(leerCoordenadas('34.6497, 58.6199'), -34.6497, -58.6199);
    cerca(leerCoordenadas('-34.6497, 58.6199'), -34.6497, -58.6199);
    cerca(leerCoordenadas('−34.6497, −58.6199'), -34.6497, -58.6199);
  });

  test('grados, minutos y segundos (con S y W u O) y grados con decimales', () => {
    cerca(leerCoordenadas(`34°38'59.0"S 58°37'11.6"W`), -34.649722, -58.619889);
    cerca(leerCoordenadas(`34° 38' 59" S, 58° 37' 11.6" O`), -34.649722, -58.619889);
    cerca(leerCoordenadas(`58°37'11.6"W 34°38'59.0"S`), -34.649722, -58.619889);
    cerca(leerCoordenadas('34.6497° S, 58.6199° W'), -34.6497, -58.6199);
    cerca(leerCoordenadas('-34.6497°, -58.6199°'), -34.6497, -58.6199);
    // Minutos o segundos imposibles: no es una coordenada.
    expect(leerCoordenadas(`34°75'00"S 58°37'11"W`)).toBeNull();
  });

  test('links de Google Maps y geo:, solos o dentro de un mensaje', () => {
    cerca(leerCoordenadas('https://www.google.com/maps/search/?api=1&query=-34.6497,-58.6199'), -34.6497, -58.6199);
    cerca(leerCoordenadas('https://maps.google.com/?q=-34.6497,-58.6199'), -34.6497, -58.6199);
    cerca(leerCoordenadas('https://www.google.com/maps/@-34.6497,-58.6199,17z'), -34.6497, -58.6199);
    cerca(leerCoordenadas('https://www.google.com/maps/search/-34.6497,+-58.6199?entry=tts'), -34.6497, -58.6199);
    cerca(leerCoordenadas('https://www.google.com/maps/search/?api=1&query=-34.6497%2C-58.6199'), -34.6497, -58.6199);
    // En /place/, el lugar marcado (!3d !4d), no el centro de la vista (@).
    cerca(leerCoordenadas('https://www.google.com/maps/place/Ombu/@-34.60,-58.55,15z/data=!3m1!4b1!3d-34.6497!4d-58.6199'), -34.6497, -58.6199);
    cerca(leerCoordenadas('geo:-34.6497,-58.6199?z=17'), -34.6497, -58.6199);
    cerca(leerCoordenadas('Mi ubicación: https://maps.google.com/?q=-34.6497,-58.6199'), -34.6497, -58.6199);
  });

  test('fuera de Argentina: vuelve marcada, para avisar', () => {
    const c = leerCoordenadas('40.4168, -3.7038');
    expect(c).toEqual({ lat: 40.4168, lng: -3.7038, fuera: true });
    expect(esPunto('40.4168, -3.7038')).toBeNull();
    expect(esPunto('-34.6497, -58.6199')).not.toBeNull();
  });

  test('lo que no es una coordenada se sigue buscando como siempre', () => {
    for (const t of ['', 'ombu', 'rivadavia 1200', '151670', '151670 124230', '1000234-340', 'ruta:124240', '13:55', '-34 -58', '-34.6 -58.6', '1.5 2.3', 'san martin 1.234', 'https://maps.app.goo.gl/AbCdEf123']) {
      expect(leerCoordenadas(t), t).toBeNull();
    }
  });
});

describe('consejoCoordenadas', () => {
  test('fuera de Argentina y links cortos lo dicen; lo demas no', () => {
    expect(consejoCoordenadas('40.4168, -3.7038')).toMatch(/fuera de Argentina/);
    expect(consejoCoordenadas('https://maps.app.goo.gl/AbCdEf123')).toMatch(/link corto/);
    expect(consejoCoordenadas('zzzzqq')).toBeNull();
    expect(consejoCoordenadas('-34.6497, -58.6199')).toBeNull();
  });
});

test('textoDePunto: con 5 decimales', () => {
  expect(textoDePunto(-34.6497, -58.6199)).toBe('-34.64970, -58.61990');
});
