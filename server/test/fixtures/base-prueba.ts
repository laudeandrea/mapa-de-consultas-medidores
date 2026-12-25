#!/usr/bin/env node
// base-prueba.ts
//
// Arma una medidores.db de PRUEBA con datos inventados (ningun medidor,
// cliente ni lector es real), para probar el visualizador sin la base de
// verdad: las pruebas del servidor, la pagina de punta a punta y el
// desarrollo. Crea las tablas "crudas" como las dejan el extractor y los
// importadores (rutas, pedidos, reporte_lecturas, reporte_ordenativos,
// codigos_ordenativos, zonas) y
// despues arma todo lo demas con el pipeline de siempre
// (server/pipeline/extraer-medidores.ts --vistas, que no se conecta a nada): asi las
// vistas y las tablas de analisis tienen exactamente las columnas de la base
// real.
//
// Los datos son siempre los mismos para el mismo dia de "hoy" (el azar tiene
// semilla fija). Hay de todo lo que muestra la pagina: rutas terminadas, en
// curso hoy y sin empezar (Asignado hoy, Sin leer), numeros de medidor de dos
// medidores, medidores sin ubicacion, visitas sin lectura repetidas
// (Reincidentes), cierres con I (cerca y lejos del medidor) y zonas del mapa.
//
// Queda en dist/base-prueba/medidores.db (dist/ esta fuera de git). Nunca toca
// otra base: si en la carpeta hay una medidores.db que no es de prueba, se
// detiene sin hacer nada.
//
//   npm run base-prueba                                   hasta hoy
//   npm run base-prueba -- --hoy 2026-09-29               hasta ese dia (para repetir)
//   npm run base-prueba -- --carpeta <dir>                en otra carpeta

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { crc32, deflateSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const args = process.argv.slice(2);
const opcion = (nombre: string) => {
  const i = args.indexOf(nombre);
  return i >= 0 ? args[i + 1] : undefined;
};

const MARCA = 'base_de_prueba';
const carpeta = resolve(opcion('--carpeta') ?? join(raiz, 'dist', 'base-prueba'));
const archivo = join(carpeta, 'medidores.db');
const hoyAR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
const HOY = opcion('--hoy') ?? hoyAR();
if (!/^\d{4}-\d{2}-\d{2}$/.test(HOY)) {
  console.error(`--hoy tiene que ser AAAA-MM-DD (dice "${HOY}").`);
  process.exit(1);
}

// ---------------------------------------------------------------- seguridad

// Nunca pisar la base de verdad: solo se reemplaza una base que ya era de prueba.
if (archivo === join(raiz, 'medidores.db')) {
  console.error('La base de prueba no va en la raiz del proyecto (ahi esta la de verdad). Usa otra carpeta.');
  process.exit(1);
}
if (existsSync(archivo)) {
  let esDePrueba = false;
  try {
    const vieja = new DatabaseSync(archivo, { readOnly: true });
    esDePrueba = !!vieja.prepare(`SELECT 1 FROM meta WHERE key = '${MARCA}'`).get();
    vieja.close();
  } catch {
    esDePrueba = false;
  }
  if (!esDePrueba) {
    console.error(`${archivo} ya existe y no es una base de prueba: no se toca.`);
    process.exit(1);
  }
  for (const f of ['', '-wal', '-shm']) rmSync(archivo + f, { force: true });
}
mkdirSync(carpeta, { recursive: true });

// ---------------------------------------------------------------- azar

/** mulberry32: el mismo azar cada vez (semilla fija). */
function azar(semilla: number): () => number {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = azar(20260929);
const entre = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
const uno = <T>(lista: T[]): T => lista[Math.floor(r() * lista.length)]!;
const chance = (p: number) => r() < p;

// ---------------------------------------------------------------- fechas

const sumarDias = (dia: string, n: number) => {
  const [y, m, d] = dia.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const diaDeSemana = (dia: string) => new Date(`${dia}T12:00:00Z`).getUTCDay();
const hhmmss = (seg: number) => [Math.floor(seg / 3600), Math.floor((seg % 3600) / 60), seg % 60].map((x) => String(x).padStart(2, '0')).join(':');
/** "2026-09-22" y "13:55:20" -> "2026-09-22T13:55:20.000-03:00", como la API y el reporte. */
const momento = (dia: string, hora: string) => `${dia}T${hora}.000-03:00`;

/** Los dias habiles de las ultimas tres semanas, hasta hoy (sin domingos). */
const DIAS: string[] = [];
for (let i = 20; i >= 0; i--) {
  const d = sumarDias(HOY, -i);
  if (diaDeSemana(d) !== 0) DIAS.push(d);
}
const CORRIDA = new Date(`${HOY}T17:30:00.000Z`).toISOString(); // la corrida del extractor: hoy a las 14:30

// ---------------------------------------------------------------- lugares, lectores y codigos

/** Un partido con sus localidades: [nombre, latitud, longitud]. */
type Partido = { partido: string; zona: string; codZona: string; localidades: [nombre: string, lat: number, lng: number][] };
/** Un lector inventado (convenio null: no esta en el listado de lecturistas). */
type Lector = { nombre: string; legajo: string; convenio: string | null };

const PARTIDOS: Partido[] = [
  // Lugares inventados, en un campo vacio (sur de San Luis, a la latitud de la base real: las distancias en metros
  // dan igual). Como en la base real: una zona que se llama como su partido (y abarca otros), otra que
  // se llama como una localidad y no como el partido, nombres con tildes y uno largo.
  { partido: 'Arroyo Celeste', zona: 'ARROYO CELESTE', codZona: 'ACE', localidades: [['Arroyo Celeste', -34.6534, -66.6198], ['Paso del Tero', -34.644, -66.592], ['Villa Ombú', -34.6528, -66.644]] },
  { partido: 'Lomas del Ceibo', zona: 'ARROYO CELESTE', codZona: 'ACE', localidades: [['Lomas del Ceibo', -34.59, -66.639], ['Barrio Las Glicinas Norte', -34.58, -66.66]] },
  { partido: 'Laguna Turquesa', zona: 'ARROYO CELESTE', codZona: 'ACE', localidades: [['Laguna Turquesa', -34.658, -66.672]] },
  { partido: 'Cañadón Azul', zona: 'PUERTO BENTEVEO', codZona: 'PBE', localidades: [['Puerto Benteveo', -34.683, -66.56], ['Villa Tranquera', -34.645, -66.565]] },
];
const CALLES = ['RIVADAVIA', 'BELGRANO', 'SARMIENTO', 'MITRE', 'SAN MARTIN', 'PUEYRREDON', 'ALMAFUERTE', 'CASTELLI', 'LAPRIDA', 'COLON', 'ARIETA', 'OROÑO', '11 DE SETIEMBRE', 'GRAL. PAZ'];

// Lectores inventados. Los dos ultimos no estan en el listado de lecturistas
// (uno se fue de la empresa; el otro es la cuenta de la contratista).
const LECTORES: Lector[] = [
  { nombre: 'Ana PEREZ', legajo: '260101', convenio: 'LyF' },
  { nombre: 'Luis GOMEZ', legajo: '260102', convenio: 'LyF' },
  { nombre: 'Marta DIAZ', legajo: '260103', convenio: 'LyF' },
  { nombre: 'Jorge ROMERO', legajo: '260104', convenio: 'Uocra' },
  { nombre: 'Sofia TORRES', legajo: '260105', convenio: 'Uocra' },
  { nombre: 'Diego ACOSTA', legajo: '260106', convenio: 'LyF' },
  { nombre: 'Paula MEDINA', legajo: '260107', convenio: 'Uocra' },
  { nombre: 'Ruben SOSA', legajo: '260108', convenio: 'LyF' },
  { nombre: 'Carlos ZAPATA', legajo: '260990', convenio: null },
  { nombre: 'EMPRESA CONTRATISTA', legajo: '100000', convenio: null },
];

/** Los tipos de medidor: el sufijo de la placa y el codigo del reporte. */
const TIPOS = [
  { sufijo: '340', reporte: 'ME1NUM', peso: 5 },
  { sufijo: '530', reporte: 'ME2NUMR', peso: 3 },
  { sufijo: '538', reporte: 'ME2NUMR', peso: 2 },
  { sufijo: '508', reporte: 'ME4NUM', peso: 1 },
  { sufijo: '560', reporte: 'ME5NUM', peso: 1 },
];
const tipoAlAzar = () => {
  let n = r() * TIPOS.reduce((s, t) => s + t.peso, 0);
  for (const t of TIPOS) if ((n -= t.peso) < 0) return t;
  return TIPOS[0]!;
};

/**
 * El catalogo de codigos (textos inventados, con la forma de la planilla y la minuta: "Procedimiento:" solo
 * en su renglon o con el texto al lado, "Multa: ..."). El 23 tiene de todo: el procedimiento con una lista y
 * una NOTA adentro, la multa con un renglon mas y un subtitulo que la termina ("Casos frecuentes").
 */
const CODIGOS: [codigo: string, descripcion: string, titulo: string, texto: string][] = [
  // Nombres y textos inventados: no son los del catalogo real (los numeros si, porque las reglas los usan).
  ['02', 'Visita duplicada', 'Visita cargada dos veces', 'Se usa cuando la misma visita quedo cargada dos veces.\nProcedimiento: dejar una sola y avisar al supervisor.'],
  ['05', 'Gabinete pintado', 'Gabinete con pintura fresca', 'El gabinete esta recien pintado.\nProcedimiento:\nColocar etiqueta 45 o 47.\nMulta: si no se coloca la etiqueta ni se informa por 99.'],
  ['06', 'Revision de digitos', 'Revisar digitos', 'La revision que pide el sistema cuando los digitos no cierran.'],
  ['10', 'Visita en feriado', 'Visita en feriado', 'La visita cayo en un feriado local.\n• Que hacer: pasarla al dia habil siguiente.'],
  [
    '23',
    'Lugar en obra',
    'Lugar en obra',
    'Se informa aclarando la obra con un 99.\nProcedimiento:\nSe informa la obra y por 99 lo que se ve, por ejemplo:\n• Andamio frente al gabinete\n• Vereda levantada\nNOTA: si la obra termina, se vuelve a pasar.\nMulta: si se informa solo el 23, sin el 99.\nTambién si el 99 no dice nada.\nCasos frecuentes\nAndamio con lona y vereda levantada.',
  ],
  ['25', 'Visita fuera de horario', 'Visita fuera de horario', 'Se informa con la hora de la visita ("hv HH:MM").'],
  ['28', 'Etiqueta borrosa', 'Etiqueta borrosa o despegada', 'Se informa 28 y se coloca etiqueta (28/45).\nMulta: omision de la observacion y de la etiqueta.'],
  ['31', 'Revision de valor alto', 'Valor alto', 'Revision que pide el sistema.'],
  ['32', 'Revision de valor bajo', 'Valor bajo', 'Revision que pide el sistema.'],
  ['33', 'Visor rayado', 'Visor rayado', 'Se informa si el visor esta rayado.'],
  ['34', 'Visor empañado', 'Visor empañado', 'Visor empañado que no deja ver.'],
  ['40', 'Gabinete flojo', 'Gabinete flojo', 'Acompañado por 45 o 47 (etiqueta de aviso).'],
  ['45', 'Etiqueta colocada', 'Colocacion de etiqueta', 'Se coloco la etiqueta de aviso.'],
  ['47', 'Etiqueta de cuidado', 'Etiqueta de cuidado', 'Se coloco la etiqueta de cuidado.'],
  ['48', 'Paso cortado', 'Paso cortado por la obra', 'Vallas, conos, pozo abierto.'],
  ['52', 'Dato dictado', 'Dato dictado por telefono', 'Dato que se dicto por telefono.'],
  ['55', 'Gabinete con hojas', 'Gabinete con hojas secas', 'Hojas, ramas y polvo frente al gabinete.'],
  ['60', 'Pantalla apagada', 'Pantalla apagada', 'Informar por 99 que se ve en la pantalla.'],
  ['99', 'Nota libre', 'Nota con texto', 'Texto libre que acompaña a otro codigo.'],
  ['524', 'Revision de dato', 'Revisar dato', 'Revision que pide el sistema.'],
  ['531', 'Rev. valor nulo con o sin uso', 'Valor nulo', 'Revision que pide el sistema.'],
];

// ---------------------------------------------------------------- rutas y medidores

const localidades = PARTIDOS.flatMap((p) => p.localidades.map(([nombre, lat, lng]) => ({ ...p, localidad: nombre, lat, lng })));
const deListado = LECTORES.slice(0, 8);
type Ruta = {
  id: number;
  numero: string;
  ciclo: string;
  lugar: (typeof localidades)[number];
  densidad: string;
  lector: Lector;
  centro: { lat: number; lng: number };
  calles: [string, string];
  /** Como esta (ver abajo) y los dias en que se leyo. */
  estado: 'terminada' | 'hoy' | 'sin empezar';
  dias: string[];
};
const RUTAS: Ruta[] = [];
for (let i = 0; i < 24; i++) {
  const lugar = localidades[i % localidades.length]!;
  RUTAS.push({
    id: 5000 + i,
    numero: String(124230 + i),
    ciclo: ['13', '14', '15'][i % 3]!,
    lugar,
    densidad: ['Alta', 'Media', 'Baja'][i % 3]!,
    // La ruta 17 la leyo alguien que ya no esta en el listado (se ve en Por ruta, no en Por dia).
    lector: i === 17 ? LECTORES[8]! : deListado[i % deListado.length]!,
    centro: { lat: lugar.lat + (i % 4) * 0.004 - 0.006, lng: lugar.lng + Math.floor(i / 4) * 0.003 - 0.008 },
    calles: [uno(CALLES), uno(CALLES)],
    estado: 'sin empezar',
    dias: [],
  });
}
// Como esta cada ruta: las primeras, terminadas en los dias de atras (en dos
// dias seguidos); tres empezadas hoy (en curso) y tres sin empezar (asignadas
// hoy). Cada lector hace una ruta por dia, como en la calle: dos rutas a la
// vez darian pasos imposibles de una a otra y el pipeline tomaria el dia por
// uno con las coordenadas mezcladas (ver diasDudosos en server/pipeline/ubicacion.ts).
const ocupado = new Set<string>();
const PASADOS = DIAS.filter((d) => d !== HOY);
RUTAS.forEach((ruta, i) => {
  ruta.estado = i < 18 ? 'terminada' : i < 21 ? 'hoy' : 'sin empezar';
  if (ruta.estado === 'hoy') ruta.dias = [HOY];
  else if (ruta.estado === 'sin empezar') ruta.dias = [];
  else {
    const libre = (d: number) => d < PASADOS.length && !ocupado.has(`${ruta.lector.nombre}|${d}`);
    let d = (i * 3) % (PASADOS.length - 1);
    while (!(libre(d) && libre(d + 1))) d = (d + 1) % (PASADOS.length - 1);
    ocupado.add(`${ruta.lector.nombre}|${d}`).add(`${ruta.lector.nombre}|${d + 1}`);
    ruta.dias = [PASADOS[d]!, PASADOS[d + 1]!];
  }
});

type Medidor = {
  ruta: Ruta;
  orden: number;
  numero: string;
  sufijo: string;
  reporte: string;
  placa: string;
  calle: string;
  altura: string;
  lat: number;
  lng: number;
  ubicacion: string;
  tarifa: string;
  cliente: string;
  nroCliente: string;
  cuenta: string;
};
const MEDIDORES: Medidor[] = [];
let siguienteNumero = 10002300;
const usados: { numero: string; sufijo: string }[] = [];
for (const ruta of RUTAS) {
  const n = entre(55, 85);
  for (let k = 0; k < n; k++) {
    const tipo = tipoAlAzar();
    // Algunos numeros son de dos medidores (otro tipo, otra direccion), como en la base real.
    const repetido = usados.length > 50 && chance(0.02) ? uno(usados) : null;
    const numero = repetido ? repetido.numero : String(siguienteNumero++);
    const sufijo = repetido ? TIPOS.find((t) => t.sufijo !== repetido.sufijo)!.sufijo : tipo.sufijo;
    // La primera mitad sobre una calle y la otra mitad, de vuelta, por la
    // paralela (a unos 150 m): el lector las recorre en orden, casa por casa.
    const vuelta = k >= n / 2;
    const paso = vuelta ? n - 1 - k : k;
    const calle = ruta.calles[vuelta ? 1 : 0];
    const m: Medidor = {
      ruta,
      orden: k + 1,
      numero,
      sufijo,
      reporte: TIPOS.find((t) => t.sufijo === sufijo)!.reporte,
      placa: `${numero}-${sufijo}`,
      calle,
      altura: String(100 + paso * 12 + entre(0, 8)),
      // La ubicacion de verdad del medidor: unos 12 m de uno a otro.
      lat: ruta.centro.lat + (vuelta ? 0.0015 : 0) + (r() - 0.5) * 0.00008,
      lng: ruta.centro.lng + paso * 0.00011 + (r() - 0.5) * 0.00008,
      ubicacion: uno(['EX', 'EX', 'EX', 'IN', 'VU']),
      tarifa: chance(0.85) ? uno(['T1R', 'T1R', 'T1R_7E', 'T1G']) : 'T2',
      cliente: `CLIENTE DE PRUEBA ${siguienteNumero}`,
      nroCliente: String(900000000 + siguienteNumero),
      cuenta: String(3000000 + siguienteNumero),
    };
    if (!repetido) usados.push({ numero, sufijo });
    MEDIDORES.push(m);
  }
}

// ---------------------------------------------------------------- visitas

const MOTIVOS_99 = ['andamio en la vereda', 'vallas de la obra', 'hojas en el visor', 'nadie en el lugar', 'ver 10002350', 'etiqueta mojada por la lluvia'];
type Visita = {
  m: Medidor;
  dia: string;
  hora: string;
  lector: Lector;
  actividad: string;
  modo: string;
  conValor: boolean;
  kwh: string | null;
  lat: number;
  lng: number;
  ords: string[];
};
const VISITAS: Visita[] = [];
/** Una visita al medidor: su hora, como se cerro (M, A o I), si tuvo valor, sus ordenativos y donde estaba el lector. */
function visitar(m: Medidor, dia: string, segundos: number, lector: Lector, actividad = 'lectura'): Visita {
  const sinLectura = chance(0.07);
  const conI = sinLectura && chance(0.6);
  const ords: string[] = [];
  if (sinLectura) {
    const c = uno(['23', '23', '10', '02', '34', '48']);
    ords.push(c);
    if (c === '23' ? chance(0.5) : chance(0.6)) ords.push('99');
  } else if (chance(0.12)) {
    ords.push(uno(['05', '28', '40', '06', '31', '32', '524', '531', '60', '51', '25', '52', '33']));
    if (chance(0.35)) ords.push(uno(['45', '47', '99', '33']));
  }
  // Donde cerro: casi siempre al lado del medidor; un cierre con I, a veces
  // lejos (a cientos de metros; muy pocos a kilometros, que son pasos imposibles).
  const lejos = conI && chance(0.4);
  const salto = lejos ? (chance(0.85) ? 0.001 + r() * 0.004 : 0.012) : 0.00012;
  const v: Visita = {
    m,
    dia,
    hora: hhmmss(segundos),
    lector,
    actividad,
    modo: conI ? 'I' : chance(0.9) ? 'M' : 'A',
    conValor: !sinLectura,
    kwh: sinLectura ? null : String(entre(20, 900)),
    lat: m.lat + (r() - 0.5) * salto,
    lng: m.lng + (r() - 0.5) * salto,
    ords: [...new Set(ords)],
  };
  VISITAS.push(v);
  return v;
}

for (const ruta of RUTAS) {
  const suyos = MEDIDORES.filter((m) => m.ruta === ruta);
  if (!ruta.dias.length) continue;
  // Terminadas: la mitad el primer dia y el resto el segundo. Hoy: hasta el 60 %.
  const hasta = ruta.estado === 'hoy' ? Math.floor(suyos.length * 0.6) : suyos.length;
  const porDia = ruta.dias.length === 2 ? Math.ceil(hasta / 2) : hasta;
  ruta.dias.forEach((dia, d) => {
    // Llega entre las 8:05 y las 8:45 (algunos tarde) y lee uno tras otro, con alguna pausa.
    let seg = 8 * 3600 + entre(5, ruta.lector.nombre === 'Luis GOMEZ' ? 55 : 18) * 60;
    for (const m of suyos.slice(d * porDia, Math.min(hasta, (d + 1) * porDia))) {
      seg += entre(50, 170);
      if (chance(0.015)) seg += entre(35, 70) * 60; // una pausa de mas de media hora
      visitar(m, dia, seg, ruta.lector);
    }
  });
}
// El ciclo anterior de las primeras rutas, un mes antes: da los consumos entre dos lecturas.
for (const ruta of RUTAS.slice(0, 6)) {
  let seg = 8 * 3600 + entre(5, 15) * 60;
  const dia = sumarDias(ruta.dias[0]!, -30);
  for (const m of MEDIDORES.filter((x) => x.ruta === ruta)) {
    seg += entre(50, 170);
    const v = visitar(m, dia, seg, ruta.lector);
    v.ords = [];
    if (!v.conValor) {
      v.conValor = true;
      v.modo = 'M';
    }
    v.kwh = String(entre(20, 900));
  }
}
// Revisitas: los que no se leyeron vuelven a visitarse otro dia, a la tarde
// (despues de su ruta de ese dia) y de a una cada 10 a 20 minutos; algunos
// tampoco se leen esa vez (Reincidentes).
const revisitas = new Map<string, Visita[]>();
for (const v of [...VISITAS]) {
  if (v.conValor || v.dia === HOY || !DIAS.includes(v.dia)) continue;
  const i = DIAS.indexOf(v.dia);
  const otro = DIAS[Math.min(DIAS.length - 1, i + entre(2, 4))]!;
  if (otro === v.dia) continue;
  const clave = `${v.lector.nombre}|${otro}`;
  if (!revisitas.has(clave)) revisitas.set(clave, []);
  revisitas.get(clave)!.push(v);
}
for (const [clave, lista] of revisitas) {
  const dia = clave.split('|')[1]!;
  let seg = 14 * 3600 + entre(0, 20) * 60;
  for (const v of lista.sort((a, b) => a.m.ruta.numero.localeCompare(b.m.ruta.numero) || a.m.orden - b.m.orden)) {
    seg += entre(10, 20) * 60;
    const nueva = visitar(v.m, dia, seg, v.lector, 'revisita');
    if (chance(0.35)) {
      nueva.conValor = false;
      nueva.kwh = null;
      nueva.ords = ['23', '99'];
      nueva.modo = 'I';
    }
  }
}
VISITAS.sort((a, b) => (a.dia + a.hora).localeCompare(b.dia + b.hora));

// ---------------------------------------------------------------- la base

const db = new DatabaseSync(archivo);
db.exec('PRAGMA journal_mode = WAL;');
const inserts = (tabla: string, columnas: string[]) => db.prepare(`INSERT INTO ${tabla} (${columnas.join(', ')}) VALUES (${columnas.map(() => '?').join(', ')})`);

// El portal (las tablas del extractor, con las mismas columnas).
const CAMPOS_RUTA = [
  'external_id', 'read_cycle', 'route_type', 'zone_name', 'zone_code', 'contractor', 'density', 'risk',
  'district', 'city', 'status', 'assigned_to', 'assigned_to_id', 'future_assigned_to',
  'future_assigned_to_id', 'assignment_status', 'assignment_type', 'life_cycle', 'cycle_end_date',
  'finished_at', 'prorogued', 'telemetry', 'qa_campaign_id', 'mechanical_meters',
  'electronic_t1_meters', 'electronic_t2_t3_meters', 'total_read_requests',
  'finished_read_requests', 'received_meters', 'programmed_meters', 'transmitted_meters',
  'managed_meters',
];
const CAMPOS_PEDIDO = [
  'meter_number', 'routes_to_read_id', 'read_sequence', 'meter_type', 'address', 'city',
  'client_name', 'client_number', 'meter_location', 'request_type', 'request_type_label',
  'status', 'read_cycle', 'read_latitude', 'read_longitude', 'read_at', 'assigned_to',
  'assigned_to_id', 'future_assigned_to', 'future_assigned_to_id', 'assignment_status',
  'probe_identifier', 'probe_firmware_version', 'device_identifier', 'has_observations',
  'has_related_pictures',
];
db.exec(`
  CREATE TABLE rutas (id INTEGER PRIMARY KEY, ${CAMPOS_RUTA.join(', ')}, extra TEXT, corrida TEXT, actualizado TEXT);
  CREATE TABLE pedidos (id INTEGER PRIMARY KEY, route_external_id TEXT, ${CAMPOS_PEDIDO.join(', ')}, fotos INTEGER, extra TEXT, corrida TEXT, actualizado TEXT);
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
`);
db.prepare('INSERT INTO meta VALUES (?, ?)').run(MARCA, `Datos inventados, hasta el ${HOY} (server/test/fixtures/base-prueba.ts).`);
db.prepare('INSERT INTO meta VALUES (?, ?)').run('last_run', CORRIDA);

db.exec('BEGIN');
const ultimaVisita = new Map<string, Visita>();
for (const v of VISITAS) ultimaVisita.set(v.m.placa, v);
const rutaIns = inserts('rutas', ['id', ...CAMPOS_RUTA, 'corrida', 'actualizado']);
for (const ruta of RUTAS) {
  const suyos = MEDIDORES.filter((m) => m.ruta === ruta);
  const leidos = suyos.filter((m) => ultimaVisita.get(m.placa)?.conValor || (ultimaVisita.has(m.placa) && ruta.estado === 'terminada')).length;
  const ultima = VISITAS.filter((v) => v.m.ruta === ruta).at(-1);
  const status = ruta.estado === 'terminada' ? 'finished' : ruta.estado === 'hoy' ? 'in_progress' : 'pending';
  rutaIns.run(
    ruta.id, ruta.numero, ruta.ciclo, 'P', ruta.lugar.zona, ruta.lugar.codZona, 'cont', ruta.densidad, 0,
    ruta.lugar.partido, ruta.lugar.localidad, status, ruta.lector.nombre, Number(ruta.lector.legajo), null,
    null, 'assigned', 'regular', 'active', sumarDias(HOY, 6),
    status === 'finished' && ultima ? momento(ultima.dia, ultima.hora) : null, 0, 0, null, suyos.length, 0, 0, suyos.length,
    leidos, suyos.length, suyos.length, 0, 0, CORRIDA, CORRIDA,
  );
}
const pedidoIns = inserts('pedidos', ['id', 'route_external_id', ...CAMPOS_PEDIDO, 'fotos', 'corrida', 'actualizado']);
let idPedido = 900000;
for (const m of MEDIDORES) {
  // El pedido del ciclo: leido si su ultima visita tuvo valor (o se cerro), pendiente si no.
  const v = ultimaVisita.get(m.placa);
  // Algunos medidores de las rutas de hoy todavia no tienen ninguna lectura con GPS: quedan sin ubicacion.
  const status = v ? 'finished' : 'pending';
  pedidoIns.run(
    idPedido++, m.ruta.numero, m.numero, m.ruta.id, m.orden, m.sufijo, `${m.calle} ${m.altura}`, m.ruta.lugar.localidad,
    m.cliente, m.nroCliente, m.ubicacion, 'P', v?.actividad === 'revisita' ? 'revisita' : 'lectura',
    status, m.ruta.ciclo, v ? v.lat : null, v ? v.lng : null, v ? momento(v.dia, v.hora) : null, m.ruta.lector.nombre,
    Number(m.ruta.lector.legajo), null, null, 'assigned', null, null, null, v && v.ords.length ? 1 : 0, 0, 0, CORRIDA, CORRIDA,
  );
}
db.exec('COMMIT');

// El reporte de lecturas (las columnas que usa el pipeline, como las deja npm run importar).
const ARCHIVO = `Reporte de lecturas de prueba ${HOY}.xlsx`;
db.exec(`
  CREATE TABLE reporte_lecturas (
    placa TEXT, medidor TEXT, tipo_medidor TEXT, lector TEXT, legajo TEXT, fecha_lectura TEXT, horario_lectura TEXT,
    fecha_hora TEXT, tipo_actividad TEXT, modo_lectura TEXT, cuenta TEXT, pto_servicio TEXT, cliente TEXT, calle TEXT,
    numero TEXT, piso TEXT, dpto TEXT, entre_calle_1 TEXT, entre_calle_2 TEXT, localidad TEXT, ciclo TEXT, ruta TEXT,
    recorrido TEXT, zona TEXT, tarifa TEXT, kwh TEXT, kvarh TEXT, latitud TEXT, longitud TEXT, contratista TEXT,
    densidad_ruta TEXT, archivo TEXT, importado TEXT);
  CREATE TABLE reporte_ordenativos (
    medidor TEXT, placa TEXT, fecha_lectura TEXT, horario_lectura TEXT, ordenativo TEXT, orden TEXT, desc_dato TEXT,
    valor TEXT, archivo TEXT, importado TEXT);
`);
db.exec('BEGIN');
const lecturaIns = inserts('reporte_lecturas', [
  'placa', 'medidor', 'tipo_medidor', 'lector', 'legajo', 'fecha_lectura', 'horario_lectura', 'fecha_hora', 'tipo_actividad',
  'modo_lectura', 'cuenta', 'pto_servicio', 'cliente', 'calle', 'numero', 'piso', 'dpto', 'entre_calle_1', 'entre_calle_2',
  'localidad', 'ciclo', 'ruta', 'recorrido', 'zona', 'tarifa', 'kwh', 'kvarh', 'latitud', 'longitud', 'contratista', 'densidad_ruta',
  'archivo', 'importado',
]);
const ordIns = inserts('reporte_ordenativos', ['medidor', 'placa', 'fecha_lectura', 'horario_lectura', 'ordenativo', 'orden', 'desc_dato', 'valor', 'archivo', 'importado']);
for (const v of VISITAS) {
  const m = v.m;
  lecturaIns.run(
    m.placa, m.numero, m.reporte, v.lector.nombre, v.lector.legajo, v.dia, v.hora, momento(v.dia, v.hora), v.actividad, v.modo,
    m.cuenta, String(7000000 + Number(m.numero.slice(-5))), m.cliente, m.calle, m.altura, chance(0.2) ? String(entre(1, 9)) : null,
    chance(0.3) ? uno(['A', 'B', 'C']) : null, uno(CALLES), uno(CALLES), m.ruta.lugar.partido, m.ruta.ciclo, m.ruta.numero,
    String(m.orden), m.ruta.lugar.zona, m.tarifa, v.kwh, v.kwh && chance(0.3) ? String(entre(1, 90)) : null, v.lat.toFixed(7),
    v.lng.toFixed(7), 'cont', m.ruta.densidad, ARCHIVO, CORRIDA,
  );
  v.ords.forEach((codigo, k) => {
    const texto: [string | null, string | null] =
      codigo === '99' ? ['texto_adicional', uno(MOTIVOS_99)] : codigo === '25' ? ['numero_ruta', chance(0.5) ? m.ruta.numero : ''] : [null, null];
    ordIns.run(m.numero, m.placa, v.dia, v.hora, codigo, String(k + 1), texto[0], texto[1] || null, ARCHIVO, CORRIDA);
  });
}
db.exec('COMMIT');

// El catalogo de codigos y los criterios (como los deja npm run codigos).
db.exec(`CREATE TABLE codigos_ordenativos (codigo TEXT PRIMARY KEY, descripcion TEXT, titulo TEXT, texto TEXT, fuente TEXT, actualizado TEXT, agregado TEXT, no_vigente TEXT)`);
const codigoIns = inserts('codigos_ordenativos', ['codigo', 'descripcion', 'titulo', 'texto', 'fuente', 'actualizado', 'agregado', 'no_vigente']);
for (const [codigo, descripcion, titulo, texto] of CODIGOS) {
  const agregado = codigo === '23' ? JSON.stringify([{ titulo: 'Obra en el 99', texto: 'El 99 dice que obra se ve.', fuente: 'Agregado de prueba' }]) : null;
  codigoIns.run(codigo, descripcion, titulo, texto, codigo === '531' ? 'planilla' : 'planilla y minuta', CORRIDA, agregado, null);
}
// Una campaña terminada (correcciones-codigos.json, noVigentes): no va en la lista de Ordenativos.
codigoIns.run('506', 'Campaña de invierno', null, null, 'planilla', CORRIDA, null, 'Fue una campaña de prueba: ya terminó y no está vigente.');
// Las fotos de ejemplo de la minuta (como las deja npm run codigos): unos PNG lisos de 64 x 48, tres del 23 y una del 40,
// con su epigrafe (epigrafes-fotos.json); las dos ultimas del 23 bajo un subtitulo y la del 40 sin epigrafe, como una
// foto que el archivo no tiene. Y una de una auditoria interna del 23 (npm run codigos -- --auditorias), con orden
// desde 1001: va despues de las de la minuta aunque se guarde antes; y dos pares antes/despues del 40.
db.exec(`CREATE TABLE fotos_codigos (codigo TEXT, orden INTEGER, tipo TEXT, ancho INTEGER, alto INTEGER, datos BLOB,
  huella TEXT, grupo TEXT, epigrafe TEXT, origen TEXT, PRIMARY KEY (codigo, orden))`);
const fotoIns = db.prepare('INSERT INTO fotos_codigos VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
(
  [
    ['23', 1001, [120, 120, 120], 'Auditoría interna · No informado', 'Andamio delante del gabinete, sin el 23. Correspondía 23.', 'auditoria'],
    ['23', 1, [200, 80, 40], null, 'Andamio con lona: no se puede llegar al gabinete.', 'minuta'],
    ['23', 2, [40, 120, 200], 'Casos mal informados', 'Gabinete libre desde la vereda: no corresponde 23.', 'minuta'],
    ['23', 3, [60, 160, 80], 'Casos mal informados', 'Vereda levantada, sin el 99 que lo diga.', 'minuta'],
    ['40', 1, [220, 180, 40], null, null, 'minuta'],
    // Dos casos con el antes y el despues (la pagina pone cada antes arriba de su despues).
    ['40', 1001, [150, 60, 60], 'Auditoría interna · No informado: antes y después del arreglo (2 casos)', 'Antes: el gabinete se mueve al tocarlo.', 'auditoria'],
    ['40', 1002, [60, 150, 60], 'Auditoría interna · No informado: antes y después del arreglo (2 casos)', 'Después: el gabinete sujeto con la etiqueta.', 'auditoria'],
    ['40', 1003, [150, 90, 60], 'Auditoría interna · No informado: antes y después del arreglo (2 casos)', 'Antes: una rendija arriba del gabinete.', 'auditoria'],
    ['40', 1004, [60, 150, 90], 'Auditoría interna · No informado: antes y después del arreglo (2 casos)', 'Después: la rendija tapada con la etiqueta.', 'auditoria'],
    // Otra clasificacion de la misma categoria: en la pagina van juntas bajo "Auditoría interna".
    ['40', 1005, [90, 90, 150], 'Auditoría interna · Mal informado', 'Se informó 40, pero el gabinete está firme.', 'auditoria'],
    // Dibujos explicativos del manual de procedimiento (npm run codigos -- --manual, orden desde -99): van tambien en la
    // ficha de cada medidor.
    ['05', -99, [245, 245, 240], 'Dibujo explicativo', null, 'manual'],
    ['31', -99, [240, 245, 250], 'Dibujo explicativo', null, 'manual'],
  ] as const
).forEach(([codigo, orden, color, grupo, epigrafe, origen], i) =>
  fotoIns.run(codigo, orden, 'image/png', 64, 48, pngLiso(64, 48, color), `00000000000${i}`, grupo, epigrafe, origen),
);
db.prepare('INSERT INTO meta VALUES (?, ?)').run('minuta_criterios', 'Criterio general de prueba: cada codigo se informa como dice la guia.\n• Las etiquetas se colocan siempre que corresponda.');
db.prepare('INSERT INTO meta VALUES (?, ?)').run(
  'criterios_agregados',
  JSON.stringify([{ relacionados: ['52'], titulo: 'Dato dictado en gabinete doble', texto: 'Se informa por 99 quien lo dicto.\n• Hasta 2 por dia sin aviso.', fuente: 'Agregado de prueba' }]),
);

// El manual de procedimiento (como lo deja npm run codigos -- --manual): el texto del 34, que la pagina muestra en lugar
// del de la minuta, con sus partes (Contexto, Submotivos...), el glosario y un dibujo explicativo del 34.
db.exec('CREATE TABLE manual_codigos (codigo TEXT PRIMARY KEY, titulo TEXT, texto TEXT)');
db.prepare('INSERT INTO manual_codigos VALUES (?, ?, ?)').run(
  '34',
  'Visor empañado',
  'Contexto: El visor está empañado y no deja ver bien la pantalla.\nSubmotivos:\nCV – Con valor\nSV – Sin valor\nProcedimiento:\nSe informa el 34 y por 99 si se pudo ver.\nMulta: Por omisión.\nDescripción: Lo resuelve el área de mantenimiento ZORZAL.',
);
db.prepare('INSERT INTO meta VALUES (?, ?)').run('manual_nombre', 'Manual de ejemplo v1.2');
db.prepare('INSERT INTO meta VALUES (?, ?)').run('manual_fecha', '2026-11-18');
db.prepare('INSERT INTO meta VALUES (?, ?)').run(
  'manual_glosario',
  JSON.stringify([
    { termino: 'ZORZAL', definicion: 'Área de mantenimiento que arregla los gabinetes.' },
    { termino: 'EQM', definicion: 'Equipo de mano: el celular con la aplicación de visitas.' },
  ]),
);
fotoIns.run('34', -99, 'image/png', 64, 48, pngLiso(64, 48, [30, 30, 30]), '0000000000d1', 'Dibujo explicativo', null, 'manual');

// Las zonas del mapa (como las deja npm run zonas): la mayoria de las rutas tiene su forma.
db.exec(`
  CREATE TABLE zonas (id INTEGER PRIMARY KEY, capa TEXT, nombre TEXT, tipo TEXT, ruta TEXT, ciclo TEXT, poligonos TEXT, actualizado TEXT);
  CREATE INDEX zonas_ruta ON zonas (ruta);
`);
const zonaIns = inserts('zonas', ['capa', 'nombre', 'tipo', 'ruta', 'ciclo', 'poligonos', 'actualizado']);
for (const ruta of RUTAS.slice(0, 20)) {
  const suyos = MEDIDORES.filter((m) => m.ruta === ruta);
  const lats = suyos.map((m) => m.lat);
  const lngs = suyos.map((m) => m.lng);
  const [a, b, c, d] = [Math.min(...lats) - 0.0005, Math.max(...lats) + 0.0005, Math.min(...lngs) - 0.0005, Math.max(...lngs) + 0.0005] as const;
  const anillo = [a, c, b, c, b, d, a, d].map((x) => Math.round(x * 1e6) / 1e6);
  zonaIns.run(ruta.lugar.partido, `${ruta.ciclo}-${ruta.numero}`, 'ruta', ruta.numero, ruta.ciclo, JSON.stringify([anillo]), CORRIDA);
}
zonaIns.run('Arroyo Celeste', 'CB13', 'ciclo', null, '13', JSON.stringify([[-34.7, -66.7, -34.6, -66.7, -34.6, -66.55, -34.7, -66.55]]), CORRIDA);

db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
db.close();

// ---------------------------------------------------------------- lo demas, con el pipeline

// Las vistas, el padron, los ordenativos y las tablas de analisis, como con npm run extraer -- --vistas
// (sin la API: no se conecta a nada).
const t0 = Date.now();
const vistas = spawnSync(process.execPath, [join(raiz, 'server', 'pipeline', 'extraer-medidores.ts'), '--vistas'], { cwd: carpeta, encoding: 'utf8', env: { ...process.env, PORTAL_TOKEN: '', PORTAL_UTILITY_ID: '' } });
if (vistas.status !== 0) {
  console.error(vistas.stdout, vistas.stderr);
  console.error('Fallo el armado de las vistas y los analisis.');
  process.exit(1);
}
console.log(vistas.stdout.trim());
console.log(`Base de prueba: ${MEDIDORES.length} medidores en ${RUTAS.length} rutas, ${VISITAS.length} visitas, hasta el ${HOY} -> ${archivo} (${((Date.now() - t0) / 1000).toFixed(1)} s el pipeline).`);

/** Un PNG de un solo color (RGB, sin filtro), para las fotos de prueba. */
function pngLiso(ancho: number, alto: number, [r, g, b]: readonly [number, number, number]): Buffer {
  const trozo = (tipo: string, datos: Buffer): Buffer => {
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(datos.length);
    const cuerpo = Buffer.concat([Buffer.from(tipo, 'latin1'), datos]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(cuerpo) >>> 0);
    return Buffer.concat([largo, cuerpo, crc]);
  };
  const encabezado = Buffer.alloc(13);
  encabezado.writeUInt32BE(ancho, 0);
  encabezado.writeUInt32BE(alto, 4);
  encabezado.set([8, 2, 0, 0, 0], 8);
  const fila = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: ancho }, () => [r, g, b]).flat())]);
  const pixeles = Buffer.concat(Array.from({ length: alto }, () => fila));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), trozo('IHDR', encabezado), trozo('IDAT', deflateSync(pixeles)), trozo('IEND', Buffer.alloc(0))]);
}
