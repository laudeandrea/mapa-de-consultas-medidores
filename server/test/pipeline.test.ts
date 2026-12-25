// Pruebas cortas de las reglas del pipeline de datos (server/pipeline, npm
// test): segundos, sin la base ni el navegador. Prueban lo que se puede romper
// sin que la pantalla lo muestre: el cruce de un ordenativo con su lectura, las
// coordenadas confiables de cada visita y que cambiar los
// nombres del catalogo de lo mismo que rearmar todo. Las del motor, las
// fechas y los paquetes de la pagina web estan en shared/test; las del
// servidor, en server/test; las de la pagina, en web/test. La prueba completa, con
// la pagina, es npm run probar-pagina.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import {
  armarAnalisis, diasDudosos, medidoresProblema, pasoImposible, puntoDeVisita, refrescarNombres,
} from '../pipeline/analisis.ts';
import { armarOrdenativos } from '../pipeline/ordenativos.ts';
import { actualizarPadron } from '../pipeline/padron.ts';
import { afinarConVecinos, describirUbicacion, distanciaAZona, RADIO_M, TOLERANCIA_ZONA_M, ubicarMedidor, zonaDe } from '../pipeline/ubicacion.ts';
import type { MedidorParaAfinar, PuntoVisita } from '../pipeline/ubicacion.ts';
import { calcularZonas } from '../pipeline/zonas-rutas.ts';
import type { PuntoRuta } from '../pipeline/zonas-rutas.ts';

// ---------- ubicacion de los medidores (ubicacion.ts) ----------

/** Un cuadrado de unos 1,1 km de lado, como un poligono de ruta de My Maps. */
const RUTA = zonaDe([[-34.6, -58.5, -34.6, -58.49, -34.61, -58.49, -34.61, -58.5]])!;
/** Un punto a `m` metros al norte de (-34.605, -58.495), el centro de RUTA. */
const alNorte = (m: number, cuando: string, leida = true): PuntoVisita => ({ lat: -34.605 + m / 110_950, lng: -58.495, cuando, leida });

test('ubicacion: la distancia a la zona de la ruta', () => {
  expect(distanciaAZona(-34.605, -58.495, RUTA)).toBe(0);
  // 0,002 grados al norte del borde: unos 222 m.
  expect(distanciaAZona(-34.598, -58.495, RUTA)).toBeGreaterThan(215);
  expect(distanciaAZona(-34.598, -58.495, RUTA)).toBeLessThan(230);
  // Muy lejos: igual da mas que cualquier margen.
  expect(distanciaAZona(-34.7, -58.495, RUTA)).toBeGreaterThan(TOLERANCIA_ZONA_M);
});

test('ubicacion: 3 visitas en el mismo lugar y una 4ta afuera de la ruta: queda la que mas se repite', () => {
  const puntos = [alNorte(0, '2026-01-10'), alNorte(5, '2026-02-10'), alNorte(10, '2026-03-10'), { lat: -34.65, lng: -58.45, cuando: '2026-04-10', leida: true }];
  const u = ubicarMedidor(puntos, RUTA)!;
  expect(u.como).toBe('coinciden');
  expect(u.coinciden).toBe(3);
  expect(u.descartadas).toBe(1);
  expect(u.visitas).toBe(4);
  expect(u.fueraDeRuta).toBe(false);
  // La mediana del grupo (el del medio) y la fecha de la mas reciente del grupo, no la de la descartada.
  expect(u.lat).toBeCloseTo(alNorte(5, '').lat, 9);
  expect(u.cuando).toBe('2026-03-10');
  expect(describirUbicacion(u)).toBe('Donde coinciden 3 de sus 4 visitas leídas (GPS)');
});

test('ubicacion: dentro de la ruta, gana el grupo mas grande aunque la ultima visita este en otro lado', () => {
  const puntos = [alNorte(0, '2026-01-10'), alNorte(8, '2026-02-10'), alNorte(300, '2026-03-10'), alNorte(4, '2026-04-10'), alNorte(310, '2026-05-10')];
  const u = ubicarMedidor(puntos, RUTA)!;
  expect(u.coinciden).toBe(3);
  expect(u.lat).toBeCloseTo(alNorte(4, '').lat, 9);
  // Sin zona (una ruta que no esta en el mapa): lo mismo, solo por las que coinciden.
  expect(ubicarMedidor(puntos, null)!.coinciden).toBe(3);
});

test('ubicacion: los cierres con I no cuentan si el medidor se leyo alguna vez', () => {
  const puntos = [alNorte(0, '2026-01-10'), alNorte(200, '2026-02-10', false), alNorte(205, '2026-03-10', false), alNorte(210, '2026-04-10', false)];
  const u = ubicarMedidor(puntos, RUTA)!;
  expect(u.como).toBe('una sola visita');
  expect(u.lat).toBeCloseTo(alNorte(0, '').lat, 9);
  expect(u.visitas).toBe(1);
  // Nunca leido: los cierres con I, y queda dicho.
  const soloI = ubicarMedidor(puntos.slice(1), RUTA)!;
  expect(soloI.como).toBe('solo cierres con I');
  expect(soloI.coinciden).toBe(3);
});

test('ubicacion: sin coincidencias, la mas reciente; ninguna en la ruta, se marca', () => {
  const u = ubicarMedidor([alNorte(0, '2026-01-10'), alNorte(RADIO_M * 4, '2026-03-10'), alNorte(RADIO_M * 8, '2026-02-10')], RUTA)!;
  expect(u.como).toBe('no coinciden: la mas reciente');
  expect(u.cuando).toBe('2026-03-10');
  expect(u.coinciden).toBe(1);
  // Todas a 2 km de la ruta (el poligono no esta al dia): se usan igual, y queda marcado.
  const fuera = ubicarMedidor([alNorte(2000, '2026-01-10'), alNorte(2005, '2026-02-10')], RUTA)!;
  expect(fuera.fueraDeRuta).toBe(true);
  expect(fuera.coinciden).toBe(2);
  expect(describirUbicacion(fuera)).toBe('Donde coinciden 2 de sus 2 visitas leídas (GPS); ninguna cae dentro de su ruta en el mapa');
  // Una sola visita dentro de la ruta y las otras afuera.
  const una = ubicarMedidor([alNorte(0, '2026-01-10'), alNorte(2000, '2026-02-10'), alNorte(2001, '2026-03-10')], RUTA)!;
  expect(una.como).toBe('una sola visita');
  expect(una.descartadas).toBe(2);
  expect(describirUbicacion(una)).toBe('Donde se lo leyó dentro de su ruta (sus otras 2 visitas leídas, fuera de la ruta)');
  expect(ubicarMedidor([], RUTA)).toBe(null);
  expect(ubicarMedidor([{ lat: 0, lng: 0, cuando: '', leida: true }], RUTA)).toBe(null);
});

test('ubicacion: los de ubicacion debil, con los de la misma direccion o entre sus vecinos de secuencia', () => {
  const m = (placa: string, secuencia: number, direccion: string, lat: number | null, como: string | null, fueraDeRuta = false): MedidorParaAfinar => ({
    placa, ruta: '124120', secuencia, direccion, lat, lng: lat === null ? null : -58.495, como, fueraDeRuta,
  });
  const norte = (metros: number): number => -34.605 + metros / 110_950;
  const r = afinarConVecinos([
    // Un edificio: dos confiables en LARREA 794 y uno sin ubicacion (va con ellos) y otro cerrado con I a 400 m.
    m('a', 100, 'LARREA 794', norte(0), 'coinciden'),
    m('b', 110, 'Larrea  794', norte(2), 'coinciden'),
    m('c', 120, 'LARREA 794', null, null),
    m('d', 130, 'LARREA 794', norte(400), 'solo cierres con I'),
    // Una cuadra: 200 y 220 confiables a 40 m; el 210, de una sola visita a 300 m, va entre ellos; el 215, cerca, queda.
    m('e', 200, 'PASO 10', norte(1000), 'coinciden'),
    m('f', 220, 'PASO 50', norte(1040), 'coinciden'),
    m('g', 210, 'PASO 30', norte(1300), 'una sola visita'),
    m('h', 215, 'PASO 40', norte(1030), 'una sola visita'),
    // Un barrio sin altura (S/N): no se usa la direccion.
    m('i', 300, 'BARRIO S/N', norte(3000), 'coinciden'),
    m('j', 310, 'BARRIO S/N', norte(3500), 'coinciden'),
    m('k', 305, 'BARRIO S/N', null, null),
  ]);
  expect(r.get('c')).toMatchObject({ como: 'misma direccion' });
  expect(r.get('c')!.lat).toBeCloseTo(norte(1), 7);
  expect(r.get('d')).toMatchObject({ como: 'misma direccion' });
  expect(r.get('g')).toMatchObject({ como: 'entre sus vecinos' });
  expect(r.get('g')!.lat).toBeCloseTo(norte(1020), 7);
  expect(r.has('h')).toBe(false);
  expect(r.has('a') || r.has('e')).toBe(false);
  // El del barrio: los de su direccion estan a 500 m entre si (no es un edificio) y sus vecinos de secuencia tambien.
  expect(r.has('k')).toBe(false);
});

test('padron: la ruta de la lectura mas nueva, sea del portal o del reporte', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE reporte_lecturas (clave TEXT PRIMARY KEY, medidor, fecha_hora, placa, fecha_lectura, horario_lectura, lector, ruta,
    recorrido, ciclo, zona, calle, numero, piso, dpto, entre_calle_1, entre_calle_2, localidad, tipo_medidor, cuenta, pto_servicio, tarifa,
    cliente, contratista, latitud, longitud)`);
  const lectura = db.prepare(`INSERT INTO reporte_lecturas (clave, medidor, fecha_hora, placa, fecha_lectura, horario_lectura, ruta, recorrido, ciclo, zona)
    VALUES (?, ?, ?, ?, ?, '10:00:00', ?, ?, 'CB22', 'PASO HONDO')`);
  // 1-500: cambio de ruta despues de la ultima corrida del extractor (15/10): queda la del reporte.
  lectura.run('a', '1', '2026-11-03T10:00:00.000-03:00', '1-500', '2026-11-03', '437665', '1200');
  // 2-500: la lectura del reporte es anterior a la corrida: queda la del portal.
  lectura.run('b', '2', '2026-10-01T10:00:00.000-03:00', '2-500', '2026-10-01', '437665', '1300');
  // 3-500: solo en el reporte; primero en una ruta y despues en otra: queda la de la ultima lectura.
  lectura.run('c1', '3', '2026-08-01T10:00:00.000-03:00', '3-500', '2026-08-01', '437645', '1400');
  lectura.run('c2', '3', '2026-09-29T10:00:00.000-03:00', '3-500', '2026-09-29', '437665', '1500');
  db.exec(`CREATE TABLE medidores (meter_number, meter_type, address, city, ruta_city, district, client_name, client_number, meter_location,
    route_external_id, read_sequence, read_cycle, zone_name, zone_code, contractor, probe_identifier, device_identifier, corrida, ultima_corrida_medidor)`);
  const medidor = db.prepare(`INSERT INTO medidores (meter_number, meter_type, route_external_id, read_sequence, read_cycle, zone_name, corrida, ultima_corrida_medidor)
    VALUES (?, '500', '437645', ?, 'CB22', 'PASO HONDO', '2026-10-15T17:36:05.333Z', '2026-10-15T17:36:05.333Z')`);
  medidor.run('1', 4500);
  medidor.run('2', 4600);
  db.exec('CREATE TABLE pedidos (id, meter_number, meter_type, read_at, read_latitude, read_longitude)');
  actualizarPadron(db, '2026-11-10T00:00:00Z');
  const rutas = db.prepare('SELECT placa, ruta, secuencia FROM padron ORDER BY placa').all().map((f) => ({ ...f }));
  expect(rutas).toStrictEqual([
    { placa: '1-500', ruta: '437665', secuencia: 1200 },
    { placa: '2-500', ruta: '437645', secuencia: 4600 },
    { placa: '3-500', ruta: '437665', secuencia: 1500 },
  ]);
  db.close();
});

test('padron: la secuencia de la lectura mas nueva y el Nuevo Recorrido (el usuario, 2026-11-16)', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE reporte_lecturas (clave TEXT PRIMARY KEY, medidor, fecha_hora, placa, fecha_lectura, horario_lectura, lector, ruta,
    recorrido, nuevo_recorrido, ciclo, zona, calle, numero, piso, dpto, entre_calle_1, entre_calle_2, localidad, tipo_medidor, cuenta, pto_servicio,
    tarifa, cliente, contratista, latitud, longitud)`);
  const lectura = db.prepare(`INSERT INTO reporte_lecturas (clave, medidor, fecha_hora, placa, fecha_lectura, horario_lectura, ruta, recorrido,
    nuevo_recorrido, ciclo, zona) VALUES (?, ?, ?, ?, ?, '10:00:00', '437665', ?, ?, 'CB22', 'PASO HONDO')`);
  // 1-500: la misma ruta y otra secuencia en la lectura mas nueva (antes no se tomaba: solo si cambiaba la ruta).
  lectura.run('a1', '1', '2026-09-01T10:00:00.000-03:00', '1-500', '2026-09-01', '1200', null);
  lectura.run('a2', '1', '2026-10-01T10:00:00.000-03:00', '1-500', '2026-10-01', '1250', null);
  // 2-500: sin secuencia (0) y con Nuevo Recorrido: queda el nuevo, y la de antes en secuencia_antes.
  lectura.run('b', '2', '2026-11-03T10:00:00.000-03:00', '2-500', '2026-11-03', '0', '1610');
  // 3-500: el Nuevo Recorrido corrido de columna (trae el ciclo): no cuenta.
  lectura.run('c', '3', '2026-11-03T10:00:00.000-03:00', '3-500', '2026-11-03', '1700', 'CB13');
  // 4-500: tuvo un Nuevo Recorrido, pero la lectura siguiente (mas nueva) no lo aplico: manda la mas nueva.
  lectura.run('d1', '4', '2026-10-01T10:00:00.000-03:00', '4-500', '2026-10-01', '1800', '1850');
  lectura.run('d2', '4', '2026-11-01T10:00:00.000-03:00', '4-500', '2026-11-01', '1800', null);
  db.exec('CREATE TABLE pedidos (id, meter_number, meter_type, read_at, read_latitude, read_longitude)');
  actualizarPadron(db, '2026-11-10T00:00:00Z');
  const filas = db.prepare('SELECT placa, secuencia, secuencia_antes FROM padron ORDER BY placa').all().map((f) => ({ ...f }));
  expect(filas).toStrictEqual([
    { placa: '1-500', secuencia: 1250, secuencia_antes: null },
    { placa: '2-500', secuencia: 1610, secuencia_antes: 0 },
    { placa: '3-500', secuencia: 1700, secuencia_antes: null },
    { placa: '4-500', secuencia: 1800, secuencia_antes: null },
  ]);
  db.close();
});

// ---------- la forma de cada ruta (zonas-rutas.ts) ----------

/** Un punto a (este, norte) metros de (-34.65, -58.6). */
const enMetros = (ruta: string, este: number, norte: number): PuntoRuta => ({ ruta, lat: -34.65 + norte / 110_574, lng: -58.6 + este / (111_320 * Math.cos((34.65 * Math.PI) / 180)) });

/** Si (lat, lng) esta adentro de los anillos, contando los cruces de todos juntos (los huecos, afuera). */
function adentroDe(p: PuntoRuta, anillos: number[][]): boolean {
  let c = false;
  for (const r of anillos) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      if (r[i]! > p.lat !== r[j]! > p.lat && p.lng < ((r[j + 1]! - r[i + 1]!) * (p.lat - r[i]!)) / (r[j]! - r[i]!) + r[i + 1]!) c = !c;
    }
  }
  return c;
}

test('zonas: cada ruta con sus medidores adentro, el borde entre dos rutas por el medio de la calle', () => {
  // La vereda norte de una calle es de la ruta A y la sur de la B (20 m de calle de por medio), un medidor cada 10 m.
  const puntos: PuntoRuta[] = [];
  for (let x = 0; x <= 200; x += 10) puntos.push(enMetros('A', x, 10), enMetros('B', x, -10));
  const z = calcularZonas(puntos);
  for (const p of puntos) expect(adentroDe(p, z.get(p.ruta)!.anillos)).toBe(true);
  // El medio de la calle es el borde: a 4 m de cada lado, cada una con lo suyo y sin pisarse.
  expect(adentroDe(enMetros('?', 100, 4), z.get('A')!.anillos)).toBe(true);
  expect(adentroDe(enMetros('?', 100, 4), z.get('B')!.anillos)).toBe(false);
  expect(adentroDe(enMetros('?', 100, -4), z.get('B')!.anillos)).toBe(true);
  expect(adentroDe(enMetros('?', 100, -4), z.get('A')!.anillos)).toBe(false);
  // Sin vecinas, la zona llega hasta el radio (casas cada 10 m: el chico, 45 m) y no mas.
  expect(z.get('A')!.radio).toBe(45);
  expect(adentroDe(enMetros('?', 100, 50), z.get('A')!.anillos)).toBe(true);
  expect(adentroDe(enMetros('?', 100, 70), z.get('A')!.anillos)).toBe(false);
});

test('zonas: una ruta adentro de otra es un hueco; el fondo vacio de la manzana se rellena', () => {
  // La ruta A da la vuelta a una manzana de 120 m (un medidor cada 10 m en el borde) y tiene dos cuadras mas al este;
  // la B, 3 casas en el medio de esas dos cuadras, rodeada por A.
  const puntos: PuntoRuta[] = [];
  for (let t = 0; t < 120; t += 10) puntos.push(enMetros('A', t, 0), enMetros('A', 120, t), enMetros('A', 120 - t, 120), enMetros('A', 0, 120 - t));
  for (let t = 300; t < 420; t += 10) puntos.push(enMetros('A', t, 0), enMetros('A', t, 60));
  puntos.push(enMetros('B', 350, 30), enMetros('B', 360, 30), enMetros('B', 370, 30));
  const z = calcularZonas(puntos);
  // El centro de la manzana (a 60 m de todo medidor, mas que el radio) queda de A: el hueco vacio se relleno.
  expect(adentroDe(enMetros('?', 60, 60), z.get('A')!.anillos)).toBe(true);
  // Las casas de B, en B y no en A (su lugar es un hueco de A).
  for (const p of puntos.filter((q) => q.ruta === 'B')) {
    expect(adentroDe(p, z.get('B')!.anillos)).toBe(true);
    expect(adentroDe(p, z.get('A')!.anillos)).toBe(false);
  }
  // Una ruta de pocos medidores va con el radio chico (no se queda con lo vacio de alrededor).
  expect(z.get('B')!.radio).toBe(45);
});

test('zonas: un medidor lejos de los demas de su ruta no le da forma', () => {
  const puntos: PuntoRuta[] = [];
  for (let x = 0; x <= 100; x += 10) puntos.push(enMetros('A', x, 0));
  puntos.push(enMetros('A', 2000, 0));
  const a = calcularZonas(puntos).get('A')!;
  expect(a.aislados).toBe(1);
  expect(a.medidores).toBe(11);
  expect(a.anillos.length).toBe(1);
});

test('ubicacion: el padron triangula con el reporte y el portal, sin los dias mezclados', () => {
  const db = new DatabaseSync(':memory:');
  const lat = (m: number) => String(-34.605 + m / 110_950);
  db.exec(`CREATE TABLE reporte_lecturas (clave TEXT PRIMARY KEY, medidor, fecha_hora, placa, fecha_lectura, horario_lectura, lector, ruta,
    recorrido, ciclo, zona, calle, numero, piso, dpto, entre_calle_1, entre_calle_2, localidad, tipo_medidor, cuenta, pto_servicio, tarifa,
    cliente, contratista, latitud, longitud, modo_lectura, archivo)`);
  const fila = db.prepare(`INSERT INTO reporte_lecturas (clave, medidor, fecha_hora, placa, fecha_lectura, horario_lectura, lector, ruta, recorrido,
    ciclo, zona, calle, numero, localidad, contratista, latitud, longitud, modo_lectura, archivo)
    VALUES (?, '1', ?, '1-500', ?, ?, 'Ana', '124120', '10', 'CB01', 'OMBU', 'LARREA', '794', 'Ombu', 'cont', ?, '-58.495', ?, ?)`);
  const poner = (dia: string, hora: string, m: number, modo: string, archivo: string) =>
    fila.run(`${dia}|${hora}|${m}|${archivo}`, `${dia}T${hora}.000-03:00`, dia, hora, lat(m), modo, archivo);
  poner('2026-01-10', '10:00:00', 0, 'A', 'enero.xlsx');
  poner('2026-02-10', '10:00:00', 6, 'M', 'febrero.xlsx');
  poner('2026-03-10', '10:00:00', 900, 'M', 'marzo.xlsx'); // una lectura cargada a 900 m
  poner('2026-04-10', '10:00:00', 3000, 'A', 'abril.xlsx'); // la ultima, fuera de la ruta
  poner('2026-05-10', '10:00:00', 200, 'I', 'mayo.xlsx'); // un cierre con I
  // La misma visita del 10/03 en el portal, con la coordenada buena: gana la del portal.
  db.exec(`CREATE TABLE pedidos (id, meter_number, meter_type, read_at, read_latitude, read_longitude)`);
  db.prepare("INSERT INTO pedidos VALUES (1, '1', '500', '2026-03-10T10:00:12.000-03:00', ?, -58.495)").run(Number(lat(3)));
  db.exec(`CREATE TABLE zonas (id, capa, nombre, tipo, ruta, ciclo, poligonos, actualizado)`);
  db.prepare("INSERT INTO zonas VALUES (1, 'x', '01-124120', 'ruta', '124120', 'CB01', ?, '')").run(JSON.stringify(RUTA.anillos));
  actualizarPadron(db, '2026-11-10T00:00:00Z');
  const p = db.prepare('SELECT latitud, longitud, fecha_coordenada, ubicacion_visitas, ubicacion_coinciden, ubicacion_descartadas, ubicacion_como FROM padron').get() as Record<string, unknown>;
  // Antes quedaba la de abril (la mas reciente), a 3 km.
  expect(p['latitud']).toBeCloseTo(Number(lat(3)), 9);
  expect(p['ubicacion_visitas']).toBe(4);
  expect(p['ubicacion_coinciden']).toBe(3);
  expect(p['ubicacion_descartadas']).toBe(1);
  expect(p['ubicacion_como']).toBe('coinciden');
  expect(p['fecha_coordenada']).toBe('2026-03-10T10:00:00.000-03:00');
  db.close();
});

test('ordenativos: se cruzan con su lectura aunque el reporte traiga la hora sin segundos', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE reporte_ordenativos (medidor, placa, fecha_lectura, horario_lectura, ordenativo, orden, desc_dato, valor)`);
  db.exec(`CREATE TABLE reporte_lecturas (placa, fecha_lectura, horario_lectura, lector, tipo_actividad, ruta, recorrido, ciclo, zona, calle, numero, localidad)`);
  const lectura = db.prepare('INSERT INTO reporte_lecturas VALUES (?, ?, ?, ?, NULL, ?, NULL, NULL, NULL, NULL, NULL, NULL)');
  lectura.run('1-500', '2026-08-06', '17:02:00', 'Ana PEREZ', '124120'); // el 06/08 vino sin segundos
  lectura.run('2-500', '2026-08-06', '09:10:15', 'Juan GOMEZ', '124125');
  lectura.run('2-500', '2026-08-06', '09:10:00', 'Otro', '999999'); // la exacta gana
  const ord = db.prepare("INSERT INTO reporte_ordenativos VALUES (?, ?, ?, ?, '23', '1', NULL, NULL)");
  ord.run('1', '1-500', '2026-08-06', '17:02:48');
  ord.run('2', '2-500', '2026-08-06', '09:10:15');
  ord.run('3', '3-500', '2026-06-25', '12:31:35'); // sin lectura en ningun archivo
  armarOrdenativos(db);
  const filas = db.prepare('SELECT placa, hora_lectura, lector, ruta FROM ordenativos ORDER BY placa').all().map((f) => ({ ...f }));
  expect(filas).toStrictEqual([
    { placa: '1-500', hora_lectura: '17:02:00', lector: 'Ana PEREZ', ruta: '124120' },
    { placa: '2-500', hora_lectura: '09:10:15', lector: 'Juan GOMEZ', ruta: '124125' },
    { placa: '3-500', hora_lectura: '12:31:35', lector: null, ruta: null },
  ]);
});

test('visitas: donde fue la visita, con la coordenada del portal o una confiable del reporte', () => {
  const dudosos = new Set(['agosto|2026-08-10']);
  // El portal gana: es la que se toma por buena.
  expect(puntoDeVisita({ lat: -34.6, lng: -58.5 }, [{ lat: -34.7, lng: -58.6, clave: 'agosto|2026-08-10' }], dudosos)).toStrictEqual({ lat: -34.6, lng: -58.5, origen: 'Portal' });
  // Sin el portal: un dia del reporte con las coordenadas mezcladas no sirve.
  expect(puntoDeVisita(null, [{ lat: -34.7, lng: -58.6, clave: 'agosto|2026-08-10' }], dudosos)).toStrictEqual({ motivo: 'dudosa' });
  // La misma visita en dos filas con distinta coordenada: no se sabe cual es.
  expect(
    puntoDeVisita(null, [{ lat: -34.7, lng: -58.6, clave: 'sep|2026-09-11' }, { lat: -34.5, lng: -58.4, clave: 'sep|2026-09-11' }], dudosos),
  ).toStrictEqual({ motivo: 'dos' });
  expect(puntoDeVisita(null, [], dudosos)).toStrictEqual({ motivo: 'sin' });
  expect(puntoDeVisita(null, [{ lat: -34.7, lng: -58.6, clave: 'julio|2026-07-10' }], dudosos)).toStrictEqual({ lat: -34.7, lng: -58.6, origen: 'Reporte' });
});

test('visitas: un dia del reporte es dudoso con mas de 5 de cada 100 pasos imposibles', () => {
  expect(pasoImposible(600, 0)).toBe(true);
  expect(pasoImposible(600, 10)).toBe(true); // 216 km/h
  expect(pasoImposible(600, 600)).toBe(false); // 3,6 km/h: caminando
  expect(pasoImposible(400, 1)).toBe(false); // menos de 500 m
  const pasos = new Map([
    ['agosto|2026-08-10', { pasos: 1000, imposibles: 870 }],
    ['sep|2026-09-02', { pasos: 1000, imposibles: 3 }],
    ['sep|2026-09-03', { pasos: 20, imposibles: 20 }], // pocos pasos: no se juzga
  ]);
  expect([...diasDudosos(pasos)]).toStrictEqual(['agosto|2026-08-10']);
});

test('reincidentes: solo las visitas sin lectura de los ultimos 6 meses; con un dia nuevo, igual que armarla entera', () => {
  const nueva = () => {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE lecturas_todas (placa TEXT, medidor TEXT, dia TEXT, hora TEXT, direccion TEXT, partido TEXT, ruta TEXT, ciclo TEXT, lector TEXT, con_valor INTEGER)`);
    return db;
  };
  const visita = (db: DatabaseSync, placa: string, dia: string, conValor = 0) =>
    db.prepare(`INSERT INTO lecturas_todas VALUES (?, ?, ?, '10:00', 'Calle 1', 'Partido', '1-01-001', '01', 'L', ?)`).run(placa, placa.split('-')[0]!, dia, conValor);
  const armar = (db: DatabaseSync, placas?: string) => medidoresProblema(db, false, placas);
  const tabla = (db: DatabaseSync) => db.prepare('SELECT placa, veces, fechas, ultima_visita FROM medidores_problema ORDER BY placa').all();
  const conVisitas = () => {
    const db = nueva();
    // La visita mas nueva es del 20/07/2025: cuenta desde el 20/01/2025.
    visita(db, '1-340', '2025-01-10'); visita(db, '1-340', '2025-07-01'); // una afuera: no es reincidente
    visita(db, '2-340', '2025-02-01'); visita(db, '2-340', '2025-07-15');
    visita(db, '3-340', '2024-12-01'); visita(db, '3-340', '2025-03-01'); visita(db, '3-340', '2025-07-20');
    return db;
  };
  const db = conVisitas();
  armar(db);
  expect(tabla(db)).toEqual([
    { placa: '2-340', veces: 2, fechas: '01/02 · 15/07', ultima_visita: '2025-07-15' },
    { placa: '3-340', veces: 2, fechas: '01/03 · 20/07', ultima_visita: '2025-07-20' },
  ]);
  // Un dia nuevo (10/08, solo de otro medidor, leido): la ventana pasa al 10/02 y el 2-340 deja de ser reincidente,
  // aunque el rearmado de los dias nuevos no lo visito.
  visita(db, '4-340', '2025-08-10', 1);
  db.exec(`CREATE TEMP TABLE nuevas (placa TEXT); INSERT INTO nuevas VALUES ('4-340')`);
  armar(db, 'temp.nuevas');
  const entera = conVisitas();
  visita(entera, '4-340', '2025-08-10', 1);
  armar(entera);
  expect(tabla(db)).toEqual([{ placa: '3-340', veces: 2, fechas: '01/03 · 20/07', ultima_visita: '2025-07-20' }]);
  expect(tabla(db)).toEqual(tabla(entera));
  db.close();
  entera.close();
});

test('codigos: cambiar los nombres en las tablas da lo mismo que rearmar todo (en segundos, no en una hora)', () => {
  // La base de prueba entera, dos copias con los mismos nombres cambiados: una con refrescarNombres, otra rearmada.
  const carpeta = mkdtempSync(join(tmpdir(), 'visualizador-nombres-'));
  try {
    const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
    const armado = spawnSync(process.execPath, [join(raiz, 'server', 'test', 'fixtures', 'base-prueba.ts'), '--carpeta', carpeta, '--hoy', '2026-09-29'], { encoding: 'utf8' });
    expect(armado.status, armado.stderr).toBe(0);
    copyFileSync(join(carpeta, 'medidores.db'), join(carpeta, 'rearmada.db'));
    const [rapida, rearmada] = [new DatabaseSync(join(carpeta, 'medidores.db')), new DatabaseSync(join(carpeta, 'rearmada.db'))];
    for (const db of [rapida, rearmada]) {
      // Nombres nuevos (con ñ), y algunos sin nombre: quedan con el titulo de la minuta o sin nada.
      const cods = (db.prepare('SELECT codigo FROM codigos_ordenativos ORDER BY codigo').all() as { codigo: string }[]).map((r) => r.codigo);
      for (const [i, c] of cods.entries()) db.prepare('UPDATE codigos_ordenativos SET descripcion = ? WHERE codigo = ?').run(i % 7 === 3 ? null : `Nombre nuevo ${c} ñ`, c);
    }
    const cambiadas = refrescarNombres(rapida);
    armarOrdenativos(rearmada);
    armarAnalisis(rearmada);
    const filas = (db: DatabaseSync, t: string) => (db.prepare(`SELECT * FROM ${t}`).all() as object[]).map((f) => JSON.stringify(f)).sort();
    for (const t of ['ordenativos', 'medidores_problema']) {
      expect(cambiadas[t], t).toBeGreaterThan(0);
      expect(filas(rapida, t), t).toEqual(filas(rearmada, t));
    }
    // Otra vez: ya esta todo al dia, no escribe nada.
    expect(Object.values(refrescarNombres(rapida)).every((n) => n === 0)).toBe(true);
    rapida.close();
    rearmada.close();
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
}, 60_000);
