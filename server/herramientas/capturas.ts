#!/usr/bin/env node
// capturas.ts
//
// Las capturas y el GIF de demo del README de la copia publica, en
// docs/capturas/: copia la base de PRUEBA (npm run base-prueba) en
// dist/base-demo/ y le cambia al azar todo lo que se parece a lo real (los
// numeros de codigo, de ruta, de medidor y de tipo, los ciclos, las tarifas y
// las calles), levanta el servidor local con esa copia, la abre con el Edge instalado (sin
// ventana, perfil nuevo y vacio) y saca cada captura a 1280 x 800 (las del
// celular a 390 px), a doble resolucion. El recorrido de la demo se graba (demo.webm) y se pasa a
// GIF con ffmpeg (paleta, 10 fps, 960 px de ancho).
//
//   npm run base-prueba
//   node server/herramientas/capturas.ts                (en la copia publica)
//   node server/herramientas/capturas.ts --sin-gif      (solo las capturas)
//
// Solo con la base de prueba y solo en la copia publica: si el titulo de la
// pagina no es el generico ("Mapa de consultas", sin el nombre de la empresa),
// corta sin guardar nada. Como probar-pagina, todo pedido que no sea al
// servidor local se corta: el fondo del mapa no se baja, se dibuja. Cada
// partido pasa a ser un pueblo inventado (ver armarPueblos), con las zonas
// de sus rutas pegadas y los medidores sobre sus calles. ffmpeg se busca
// en el PATH o en la variable FFMPEG.

import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AddressInfo } from 'node:net';
import type { Browser, BrowserContextOptions, Page } from 'playwright-core';

const raiz = resolve('.');
const BASE = join('dist', 'base-prueba', 'medidores.db');
const SALIDA = join(raiz, 'docs', 'capturas');
const TITULO = 'Mapa de consultas';
const PC = { width: 1280, height: 800 };
const conGif = !process.argv.includes('--sin-gif');

if (!existsSync(BASE)) {
  console.error(`No existe ${BASE}: npm run base-prueba la arma.`);
  process.exit(1);
}
if (!existsSync(join(raiz, 'server', 'dist', 'main.js')) || !existsSync(join(raiz, 'dist', 'public', 'index.html'))) {
  console.error('Falta armar: npm run build');
  process.exit(1);
}
const ffmpeg = process.env['FFMPEG'] ?? 'ffmpeg';
if (conGif && spawnSync(ffmpeg, ['-version']).status !== 0) {
  console.error('Falta ffmpeg (en el PATH o en FFMPEG), o usa --sin-gif.');
  process.exit(1);
}
const { chromium } = await import('playwright-core');

const DEMO = join('dist', 'base-demo', 'medidores.db');
/** Numeros al azar, siempre los mismos para una semilla (mulberry32). */
function azarDesde(semilla: number): () => number {
  return () => {
    semilla = (semilla + 0x6d2b79f5) | 0;
    let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Calles inventadas: reemplazan a las de la base de prueba, que son nombres de calles reales (y son las de los pueblos de la demo). */
const CALLES_DEMO = ['LOS JILGUEROS', 'LAS CALANDRIAS', 'EL ZORZAL', 'LOS HORNEROS', 'LAS TACUARAS', 'EL ESPINILLO', 'LOS TALAS', 'LAS CORTADERAS', 'EL CARDAL', 'LOS CEIBOS', 'LAS ACHIRAS', 'EL MISTOL', 'LOS AROMITOS', 'EL CHAÑAR', 'LOS SAUCES', 'LAS TOTORAS', 'LAS GARZAS', 'LOS TEROS', 'LAS RETAMAS', 'EL ALGARROBO', 'LOS MOLLES', 'LAS AZUCENAS', 'LAS MALVAS', 'LOS ALISOS', 'LAS PALMERAS', 'LOS NOGALES', 'LAS GOLONDRINAS', 'LOS PARAISOS', 'LAS LILAS', 'LOS CARDOS', 'LAS MARGARITAS', 'LOS ARRAYANES', 'EL CARDENAL', 'LOS LAPACHOS', 'LAS ACACIAS', 'EL JUNCAL'];
/** Columnas con numeros de codigo de ordenativo (sueltos, "06-99" o dentro de un texto). */
const CON_CODIGOS = new Set(['codigo', 'ordenativo', 'ordenaterr', 'codigo_minuta', 'ordenativos', 'motivo', 'codigos', 'descripcion', 'titulo', 'texto', 'agregado', 'epigrafe', 'grupo', 'que_es', 'minuta', 'por_que', 'sugerencia', 'texto_99', 'valor', 'detalle']);
const META_CON_CODIGOS = new Set(['criterios_agregados', 'minuta_criterios', 'manual_glosario']);

/**
 * La base de la demo: una copia de la de prueba con los numeros de codigo, ruta, medidor y tipo, los ciclos, las
 * tarifas y las calles cambiados al azar (siempre los mismos: semilla fija), en todas las tablas por igual para que
 * todo siga cruzando. Devuelve lo que se cambio, para buscar en la demo lo que corresponde.
 */
function armarDemo(): { codigo: Map<string, string>; medidor: Map<string, string> } {
  mkdirSync(dirname(DEMO), { recursive: true });
  for (const f of [DEMO, `${DEMO}-wal`, `${DEMO}-shm`]) rmSync(f, { force: true });
  copyFileSync(BASE, DEMO);
  const db = new DatabaseSync(DEMO);
  const azar = azarDesde(20261221);
  const entre = (a: number, b: number) => a + Math.floor(azar() * (b - a + 1));
  const valores = (sql: string) => [...new Set(db.prepare(sql).all().map((r) => String(Object.values(r)[0] ?? '')).filter(Boolean))];
  /** Cada valor a uno nuevo al azar, distinto de los de antes y de los otros nuevos. */
  const mapa = (viejos: string[], nuevo: (v: string) => string) => {
    const usados = new Set(viejos);
    const m = new Map<string, string>();
    for (const v of viejos) {
      let n: string;
      do n = nuevo(v);
      while (usados.has(n));
      usados.add(n);
      m.set(v, n);
    }
    return m;
  };
  // Tambien los que estan en el reporte sin estar en el catalogo.
  const codigo = mapa(valores('SELECT codigo FROM codigos_ordenativos UNION SELECT ordenativo FROM reporte_ordenativos'), (c) => String(c.length === 3 ? entre(100, 999) : entre(10, 98)));
  const ruta = mapa(valores('SELECT ruta FROM padron UNION SELECT external_id FROM rutas'), () => String(entre(20000, 89999)));
  const medidor = mapa(valores('SELECT medidor FROM padron'), () => String(entre(200000, 999999)));
  const tipo = mapa(valores('SELECT tipo_medidor FROM padron'), () => String(entre(11, 98)));
  const ciclo = mapa(valores('SELECT ciclo FROM padron'), () => String(entre(1, 9)));
  const tarifa = mapa(valores('SELECT tarifa FROM lecturas_todas'), () => `T${String.fromCharCode(entre(65, 90))}${entre(1, 9)}`);
  const calles = valores("SELECT DISTINCT upper(trim(rtrim(direccion, '0123456789'))) FROM padron");
  if (calles.length > CALLES_DEMO.length) throw new Error(`La base de prueba tiene ${calles.length} calles y hay ${CALLES_DEMO.length} inventadas.`);
  const calle = new Map(calles.map((c, i) => [c, CALLES_DEMO[i]!]));

  const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const reMedidor = new RegExp(`\\b(${[...medidor.keys()].join('|')})(?:-(\\d+))?\\b`, 'g');
  const reRuta = new RegExp(`\\b(${[...ruta.keys()].join('|')})\\b`, 'g');
  const reCodigo = new RegExp(`\\b(${[...codigo.keys()].join('|')})\\b`, 'g');
  const reCalle = new RegExp(`(?<![\\p{L}])(${[...calle.keys()].sort((a, b) => b.length - a.length).map(escapar).join('|')})(?![\\p{L}])`, 'giu');
  /** La calle nueva con las mayusculas de la vieja ("SAN MARTIN", "San Martin"). */
  const comoLaVieja = (vieja: string, nueva: string) =>
    vieja === vieja.toUpperCase() ? nueva : vieja === vieja.toLowerCase() ? nueva.toLowerCase() : nueva.toLowerCase().replace(/(^|\s)\p{L}/gu, (l) => l.toUpperCase());
  const cambiar = (tabla: string, col: string, v: unknown, clave: string): unknown => {
    if (typeof v === 'number' || typeof v === 'bigint') {
      const n = medidor.get(String(v)) ?? ruta.get(String(v));
      return n === undefined ? v : Number(n);
    }
    if (typeof v !== 'string') return v;
    let t = v.replace(reMedidor, (_, m: string, s?: string) => medidor.get(m)! + (s ? `-${tipo.get(s) ?? s}` : '')).replace(reRuta, (r: string) => ruta.get(r)!);
    t = t.replace(reCalle, (c: string) => comoLaVieja(c, calle.get(c.toUpperCase())!));
    if (CON_CODIGOS.has(col) || (tabla === 'meta' && META_CON_CODIGOS.has(clave))) t = t.replace(reCodigo, (c: string) => codigo.get(c)!);
    if (col === 'ciclo' || col === 'read_cycle' || (tabla === 'zonas' && col === 'nombre')) t = t.replace(/^(CB)?(\d+)(?=-|$)/, (x, cb?: string, n?: string) => (ciclo.has(n!) ? `${cb ? 'C' : ''}${ciclo.get(n!)}` : x));
    if (col === 'tarifa') t = tarifa.get(t) ?? t;
    if (col === 'tipo_medidor' || col === 'meter_type') t = tipo.get(t) ?? t;
    return t;
  };
  db.exec('BEGIN');
  for (const { name: tabla } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]) {
    const filas = db.prepare(`SELECT rowid AS _fila, * FROM "${tabla}"`).all() as Record<string, unknown>[];
    for (const fila of filas) {
      const cambios: [string, unknown][] = [];
      for (const [col, v] of Object.entries(fila)) {
        if (col === '_fila') continue;
        const n = cambiar(tabla, col, v, String(fila['key'] ?? ''));
        if (n !== v) cambios.push([col, n]);
      }
      if (cambios.length)
        db.prepare(`UPDATE "${tabla}" SET ${cambios.map(([c]) => `"${c}" = ?`).join(', ')} WHERE rowid = ?`).run(...(cambios.map(([, n]) => n) as (string | number | null)[]), fila['_fila'] as number);
    }
  }
  db.exec('COMMIT');
  db.close();
  return { codigo, medidor };
}
const demo = armarDemo();

type Punto = [x: number, y: number];
/** Un pueblo del fondo: su centro, sus manzanas (en metros desde el centro, x al este, y al norte) y su caja en grados. */
type Pueblo = { lat0: number; lng0: number; kx: number; caja: [minLat: number, maxLat: number, minLng: number, maxLng: number]; manzanas: { centro: Punto[]; cordon: Punto[]; calle: Punto[]; tierra: Punto[]; plaza: boolean }[] };
const KY = 111320; // metros por grado de latitud

/** El cuadrilatero (en contra del reloj) corrido d metros hacia adentro (afuera si d < 0): cada esquina, donde se cortan sus dos lados corridos. */
function achicar(q: Punto[], d: number): Punto[] {
  const adentro = ([ax, ay]: Punto, [bx, by]: Punto): Punto => {
    const l = Math.hypot(bx - ax, by - ay);
    return [(-(by - ay) / l) * d, ((bx - ax) / l) * d];
  };
  return q.map((b, k) => {
    const a = q[(k + q.length - 1) % q.length]!;
    const c = q[(k + 1) % q.length]!;
    const [n1, n2] = [adentro(a, b), adentro(b, c)];
    const p1: Punto = [b[0] + n1[0], b[1] + n1[1]];
    const p2: Punto = [b[0] + n2[0], b[1] + n2[1]];
    const d1: Punto = [b[0] - a[0], b[1] - a[1]];
    const d2: Punto = [c[0] - b[0], c[1] - b[1]];
    const s = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / (d1[0] * d2[1] - d1[1] * d2[0]);
    return [p1[0] + s * d1[0], p1[1] + s * d1[1]];
  });
}

/**
 * Los pueblos de la demo, parecidos a los del mapa de verdad sin copiar ninguno: por partido, un damero torcido (ni al
 * norte ni en escuadra, con las calles rectas pero no del todo paralelas) de manzanas de 70 a 140 m, con las esquinas
 * corridas unos metros y el borde redondeado. Las localidades se reparten el pueblo y cada una sus rutas, en zonas de
 * varias cuadras que se tocan, como las de verdad. El lector da la vuelta a cada manzana: los medidores van sobre el
 * frente de las casas, con lados vacios (un baldio, una fabrica) y alguno pegado a otro (un PH), con la direccion de la
 * calle en que estan (la altura sube 100 por cuadra, pares de un lado). Cambia en la base de la demo las coordenadas
 * (cada visita queda donde estaba respecto de su medidor), las direcciones y las zonas de las rutas.
 */
function armarPueblos(): Pueblo[] {
  const db = new DatabaseSync(DEMO);
  const azar = azarDesde(20261222);
  const entre = (a: number, b: number) => a + azar() * (b - a);
  type Fila = { placa: string; partido: string; localidad: string; ruta: string; latitud: number; longitud: number };
  const filas = db.prepare('SELECT placa, partido, localidad, ruta, latitud, longitud FROM padron WHERE latitud IS NOT NULL ORDER BY partido, localidad, ruta, CAST(secuencia AS INTEGER)').all() as Fila[];
  // Partido > localidad > ruta > sus medidores, en el orden en que se leen.
  const arbol = new Map<string, Map<string, Map<string, Fila[]>>>();
  for (const f of filas) {
    if (!arbol.has(f.partido)) arbol.set(f.partido, new Map());
    const localidades = arbol.get(f.partido)!;
    if (!localidades.has(f.localidad)) localidades.set(f.localidad, new Map());
    const rutas = localidades.get(f.localidad)!;
    if (!rutas.has(f.ruta)) rutas.set(f.ruta, []);
    rutas.get(f.ruta)!.push(f);
  }
  const viejo = new Map(filas.map((f) => [f.placa, f]));
  const nuevo = new Map<string, { lat: number; lng: number; calle: string; numero: string; entre: string[] }>();
  const pueblos: Pueblo[] = [];
  const media = (fs: Fila[], c: 'latitud' | 'longitud') => fs.reduce((s, f) => s + f[c], 0) / fs.length;
  type Rect = [i0: number, j0: number, w: number, h: number];
  /** El rectangulo de manzanas repartido segun los pesos, cortando siempre el lado mas largo: zonas mas o menos cuadradas. */
  const partir = (pesos: number[], [i0, j0, w, h]: Rect): Rect[] => {
    if (pesos.length === 1) return [[i0, j0, w, h]];
    const total = pesos.reduce((s, x) => s + x, 0);
    let n = 1;
    let antes = pesos[0]!;
    while (n < pesos.length - 1 && antes + pesos[n]! / 2 < total / 2) antes += pesos[n++]!;
    const vertical = w > h || (w === h && azar() < 0.5);
    const lado = vertical ? w : h;
    if (lado < 2) throw new Error('Pocas manzanas para tantas rutas.');
    const a = Math.min(lado - 1, Math.max(1, Math.round((lado * antes) / total)));
    const [r1, r2]: [Rect, Rect] = vertical ? [[i0, j0, a, h], [i0 + a, j0, w - a, h]] : [[i0, j0, w, a], [i0, j0 + a, w, h - a]];
    return [...partir(pesos.slice(0, n), r1), ...partir(pesos.slice(n), r2)];
  };
  const zona = db.prepare("UPDATE zonas SET poligonos = ? WHERE tipo = 'ruta' AND ruta = ?");
  db.exec('BEGIN');
  for (const localidades of arbol.values()) {
    const porLocalidad = [...localidades.values()].map((rutas) => [...rutas.values()]);
    const todas = porLocalidad.flat(2);
    let lat0 = media(todas, 'latitud');
    let lng0 = media(todas, 'longitud');
    const kx = KY * Math.cos((lat0 * Math.PI) / 180);
    // Dos pueblos a menos de 3 km se pisarian: el nuevo se aleja del que tiene cerca.
    for (const o of pueblos) {
      const [dx, dy] = [(lng0 - o.lng0) * kx, (lat0 - o.lat0) * KY];
      const lejos = Math.hypot(dx, dy);
      if (lejos < 3000) [lng0, lat0] = [o.lng0 + (dx * 3000) / lejos / kx, o.lat0 + (dy * 3000) / lejos / KY];
    }
    const aLatLng = ([x, y]: Punto): [number, number] => [lat0 + y / KY, lng0 + x / kx];

    // Unos 13 medidores por manzana (en las de verdad hay mas, pero las rutas son mas grandes): el rectangulo de las
    // rutas, para las localidades y en cada una para sus rutas.
    const pesos = porLocalidad.map((rutas) => rutas.map((fs) => fs.length));
    const area = Math.max(4 * pesos.flat().length, Math.round(todas.length / 13));
    const ch = Math.max(2, Math.round(Math.sqrt(area / 1.3)));
    const cw = Math.max(2, Math.ceil(area / ch));
    const M = 3; // cuadras de pueblo alrededor de las de las rutas
    const rects = partir(pesos.map((p) => p.reduce((s, x) => s + x, 0)), [M, M, cw, ch]).flatMap((r, l) => partir(pesos[l]!, r));

    // Las calles: cuadras de largo distinto, el damero girado, sus ejes no del todo en escuadra y abierto un poco hacia un
    // lado (bilineal: las calles siguen rectas), las esquinas corridas.
    const [W, H] = [cw + 2 * M, ch + 2 * M];
    const U = [0];
    for (let i = 0; i < W; i++) U.push(U[i]! + entre(90, 140));
    const V = [0];
    for (let j = 0; j < H; j++) V.push(V[j]! + entre(70, 110));
    const giro = entre(-0.7, 0.7);
    const otro = giro + Math.PI / 2 + entre(-0.1, 0.1);
    const [ex, ey]: Punto[] = [[Math.cos(giro), Math.sin(giro)], [Math.cos(otro), Math.sin(otro)]];
    const [abreU, abreV] = [entre(-2e-4, 2e-4), entre(-2e-4, 2e-4)];
    const corrida = Array.from({ length: (W + 1) * (H + 1) }, (): Punto => [entre(-3, 3), entre(-3, 3)]);
    const [cu, cv] = [(U[M]! + U[M + cw]!) / 2, (V[M]! + V[M + ch]!) / 2];
    const esquina = (i: number, j: number): Punto => {
      const [u0, v0] = [U[i]! - cu, V[j]! - cv];
      const [u, v] = [u0 * (1 + abreU * v0), v0 * (1 + abreV * u0)];
      const [jx, jy] = corrida[j * (W + 1) + i]!;
      return [u * ex![0] + v * ey![0] + jx, u * ex![1] + v * ey![1] + jy];
    };
    const celda = (i: number, j: number): Punto[] => [esquina(i, j), esquina(i + 1, j), esquina(i + 1, j + 1), esquina(i, j + 1)];
    const nombres = [...CALLES_DEMO];
    if (W + H + 2 > nombres.length) throw new Error(`Un pueblo de la demo tiene ${W + H + 2} calles y hay ${nombres.length} nombres.`);
    for (let i = nombres.length - 1; i > 0; i--) {
      const j = Math.floor(azar() * (i + 1));
      [nombres[i], nombres[j]] = [nombres[j]!, nombres[i]!];
    }
    const deLasJ = (j: number) => nombres[j]!; // las calles a lo largo del damero (j fijo)
    const deLasI = (i: number) => nombres[H + 1 + i]!; // las que las cruzan

    // Las manzanas del pueblo: un ovalo de borde desparejo (afuera, campo) que siempre tiene las de las rutas y una
    // vuelta mas, y una plaza pegada a ellas.
    const plaza: Punto = [M + Math.floor(azar() * cw), azar() < 0.5 ? M - 1 : M + ch];
    const manzanas: Pueblo['manzanas'] = [];
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const [a, b] = [(i + 0.5 - W / 2) / (W / 2), (j + 0.5 - H / 2) / (H / 2)];
        const cerca = i >= M - 1 && i <= M + cw && j >= M - 1 && j <= M + ch;
        if (!cerca && a * a + b * b > entre(0.75, 1.05)) continue;
        const q = celda(i, j);
        manzanas.push({ centro: q, cordon: achicar(q, -6), calle: achicar(q, -5), tierra: achicar(q, 5), plaza: i === plaza[0] && j === plaza[1] });
      }
    const grados = manzanas.flatMap((m) => m.cordon.map(aLatLng));
    pueblos.push({
      lat0,
      lng0,
      kx,
      caja: [Math.min(...grados.map((g) => g[0])), Math.max(...grados.map((g) => g[0])), Math.min(...grados.map((g) => g[1])), Math.max(...grados.map((g) => g[1]))],
      manzanas,
    });

    porLocalidad.flat().forEach((fs, r) => {
      const [i0, j0, w, h] = rects[r]!;
      // Las manzanas en serpentina (una columna para un lado, la siguiente para el otro); la vuelta a cada una
      // empieza en la esquina mas cerca de donde termino la anterior.
      const cuadras: Punto[] = [];
      for (let a = 0; a < w; a++) for (let b = 0; b < h; b++) cuadras.push([i0 + a, j0 + (a % 2 ? h - 1 - b : b)]);
      // Cada lado del frente de las casas, en el orden en que se camina: su calle, la cuadra (la altura), si sube en el
      // sentido de la vuelta, si es la mano par y cuantas casas con medidor tiene (alguno ninguna).
      const lados: { a: Punto; c: Punto; calle: string; cuadra: number; sube: boolean; par: boolean; entre: string[]; peso: number }[] = [];
      let ultimo = esquina(i0, j0);
      for (const [i, j] of cuadras) {
        const frente = achicar(celda(i, j), 11);
        const deLaManzana = [
          { calle: deLasJ(j), cuadra: i, sube: true, par: true, entre: [deLasI(i), deLasI(i + 1)] },
          { calle: deLasI(i + 1), cuadra: j, sube: true, par: false, entre: [deLasJ(j), deLasJ(j + 1)] },
          { calle: deLasJ(j + 1), cuadra: i, sube: false, par: false, entre: [deLasI(i), deLasI(i + 1)] },
          { calle: deLasI(i), cuadra: j, sube: false, par: true, entre: [deLasJ(j), deLasJ(j + 1)] },
        ];
        const lejos = (p: Punto) => Math.hypot(p[0] - ultimo[0], p[1] - ultimo[1]);
        const inicio = [0, 1, 2, 3].reduce((m, x) => (lejos(frente[x]!) < lejos(frente[m]!) ? x : m), 0);
        for (let s = 0; s < 4; s++) {
          const l = (inicio + s) % 4;
          lados.push({ a: frente[l]!, c: frente[(l + 1) % 4]!, ...deLaManzana[l]!, peso: azar() < 0.25 ? 0 : entre(0.5, 1.5) });
        }
        ultimo = frente[inicio]!;
      }
      // Cuantos en cada lado (mayor resto).
      const suma = lados.reduce((s, l) => s + l.peso, 0);
      const cuantos = lados.map((l) => Math.floor((fs.length * l.peso) / suma));
      const resto = lados.map((l, k) => [(fs.length * l.peso) / suma - cuantos[k]!, k] as const).sort((a, c) => c[0] - a[0]);
      const faltan = fs.length - cuantos.reduce((s, x) => s + x, 0);
      for (let f = 0; f < faltan; f++) cuantos[resto[f]![1]]!++;
      const lugares: { p: Punto; calle: string; numero: string; entre: string[] }[] = [];
      lados.forEach((lado, k) => {
        const [a, c] = [lado.a, lado.c];
        const largo = Math.hypot(c[0] - a[0], c[1] - a[1]);
        const ts = Array.from({ length: cuantos[k]! }, () => entre(0.05, 0.95)).sort((x, y) => x - y);
        for (let t = 1; t < ts.length; t++) if (azar() < 0.1) ts[t] = ts[t - 1]! + 0.006; // un PH: dos medidores juntos
        ts.sort((x, y) => x - y);
        for (const t of ts) {
          const atras = entre(-2.5, 2.5); // no todas las casas en la linea
          const f = lado.sube ? t : 1 - t;
          lugares.push({
            p: [a[0] + (c[0] - a[0]) * t - ((c[1] - a[1]) / largo) * atras, a[1] + (c[1] - a[1]) * t + ((c[0] - a[0]) / largo) * atras],
            calle: lado.calle,
            numero: String(100 * (lado.cuadra + 1) + 2 * Math.floor(f * 49) + (lado.par ? 0 : 1)),
            entre: lado.entre,
          });
        }
      });
      fs.forEach((f, m) => {
        const l = lugares[m]!;
        const [lat, lng] = aLatLng(l.p);
        nuevo.set(f.placa, { lat, lng, calle: l.calle, numero: l.numero, entre: l.entre });
      });
      // La zona: el borde de sus manzanas por el medio de las calles, esquina por esquina (las calles no son del todo
      // rectas); la de al lado comparte ese borde.
      const borde: Punto[] = [];
      for (let a = 0; a < w; a++) borde.push(esquina(i0 + a, j0));
      for (let b = 0; b < h; b++) borde.push(esquina(i0 + w, j0 + b));
      for (let a = w; a > 0; a--) borde.push(esquina(i0 + a, j0 + h));
      for (let b = h; b > 0; b--) borde.push(esquina(i0, j0 + b));
      zona.run(JSON.stringify([borde.flatMap((p) => aLatLng(p).map((g) => Math.round(g * 1e6) / 1e6))]), fs[0]!.ruta);
    });
  }

  // Cada medidor a su lugar nuevo, en todas las tablas que lo nombran: sus visitas se corren igual que el.
  for (const { name: tabla } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]) {
    const cols = (db.prepare(`PRAGMA table_info("${tabla}")`).all() as { name: string }[]).map((c) => c.name);
    const clave = cols.includes('placa') ? 'placa' : cols.includes('meter_number') && cols.includes('meter_type') ? "meter_number || '-' || meter_type" : null;
    const [la, lo] = cols.includes('latitud') ? ['latitud', 'longitud'] : cols.includes('read_latitude') ? ['read_latitude', 'read_longitude'] : [null, null];
    const cambiar = [...(la && lo ? [la, lo] : []), ...['direccion', 'address', 'calle', 'numero', 'entre_calle_1', 'entre_calle_2'].filter((c) => cols.includes(c))];
    if (!clave || !cambiar.length) continue;
    const poner = db.prepare(`UPDATE "${tabla}" SET ${cambiar.map((c) => `"${c}" = ?`).join(', ')} WHERE rowid = ?`);
    for (const f of db.prepare(`SELECT rowid AS _fila, ${clave} AS _placa, ${cambiar.map((c) => `"${c}"`).join(', ')} FROM "${tabla}"`).all() as Record<string, unknown>[]) {
      const [n, v] = [nuevo.get(String(f['_placa'])), viejo.get(String(f['_placa']))];
      if (!n || !v) continue;
      const correr = (x: unknown, antes: number, despues: number) => (x === null || x === '' ? x : typeof x === 'string' ? (Number(x) - antes + despues).toFixed(7) : (x as number) - antes + despues);
      const valor = (c: string): unknown =>
        c === la ? correr(f[c], v.latitud, n.lat) : c === lo ? correr(f[c], v.longitud, n.lng) : c === 'calle' ? n.calle : c === 'numero' ? n.numero : c === 'entre_calle_1' ? n.entre[0] : c === 'entre_calle_2' ? n.entre[1] : `${n.calle} ${n.numero}`;
      poner.run(...(cambiar.map(valor) as (string | number | null)[]), f['_fila'] as number);
    }
  }
  db.exec('COMMIT');
  db.close();
  return pueblos;
}
const pueblos = armarPueblos();
// La calle del medidor de la demo, para la captura de la busqueda.
const calleDelMedidor = ((db) => {
  const { calle } = db.prepare('SELECT calle FROM padron WHERE medidor = ?').get(demo.medidor.get('10002303')!) as { calle: string };
  db.close();
  return calle;
})(new DatabaseSync(DEMO, { readOnly: true }));

/** El fondo del mapa, dibujado (SVG) con los pueblos de la demo: el de verdad no se baja y sin el las capturas quedaban en gris liso. */
function armarFondo(): (z: number, x: number, y: number) => string {
  return (z, x, y) => {
    const s = 256 * 2 ** z;
    const X = (lng: number) => ((lng + 180) / 360) * s - x * 256;
    const Y = (lat: number) => {
      const la = (lat * Math.PI) / 180;
      return ((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * s - y * 256;
    };
    const metro = 2 ** z / (156543 * Math.cos((-34.65 * Math.PI) / 180)); // pixeles por metro a esta latitud
    let svg = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e6e9da"/>';
    for (const p of pueblos) {
      const [la0, la1, lo0, lo1] = p.caja;
      if (X(lo1) < 0 || X(lo0) > 256 || Y(la1) > 256 || Y(la0) < 0) continue;
      const pol = (q: Punto[], color: string, borde = '') =>
        `<polygon points="${q.map(([a, b]) => `${X(p.lng0 + a / p.kx).toFixed(1)},${Y(p.lat0 + b / KY).toFixed(1)}`).join(' ')}" fill="${color}"${borde}/>`;
      const verde = (m: Pueblo['manzanas'][number]) => (m.plaza ? '#cfe2bd' : '#f1eee8');
      // De lejos, las manzanas sin calles; de cerca, el cordon, la calle y la manzana.
      if (10 * metro < 1.5) svg += p.manzanas.map((m) => pol(m.centro, verde(m))).join('');
      else
        svg +=
          p.manzanas.map((m) => pol(m.cordon, '#d9d3c6')).join('') +
          p.manzanas.map((m) => pol(m.calle, '#fdfdfb')).join('') +
          p.manzanas.map((m) => pol(m.tierra, verde(m), ' stroke="#e2dccf" stroke-width="0.6"')).join('');
    }
    return `${svg}</svg>`;
  };
}
const fondo = armarFondo();

const puerto = await new Promise<number>((ok, mal) => {
  const s = createServer();
  s.once('error', mal);
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address() as AddressInfo;
    s.close(() => ok(port));
  });
});
const base = `http://127.0.0.1:${puerto}/`;
const servidor = spawn(process.execPath, ['server/dist/main.js', DEMO, '--port', String(puerto), '--no-open'], { cwd: raiz, stdio: ['ignore', 'pipe', 'pipe'] });
let salidaServidor = '';
servidor.stdout.on('data', (d) => (salidaServidor += d));
servidor.stderr.on('data', (d) => (salidaServidor += d));
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** El cursor y el clic, dibujados: sin ventana el navegador no muestra el puntero, y en la demo se tiene que ver donde se toca. */
const CURSOR = `addEventListener('DOMContentLoaded', () => {
  const c = document.createElement('div');
  c.style.cssText = 'position:fixed;left:-40px;top:-40px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(255,193,7,.45);border:2px solid #e65100;z-index:2147483647;pointer-events:none;transition:transform .12s';
  document.body.appendChild(c);
  addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
  addEventListener('mousedown', () => (c.style.transform = 'scale(.6)'), true);
  addEventListener('mouseup', () => (c.style.transform = ''), true);
});`;

let navegador: Browser | undefined;
try {
  for (let i = 0; ; i++) {
    if (i > 600 || servidor.exitCode !== null) throw new Error(`El servidor no arrancó:\n${salidaServidor}`);
    if (await fetch(`${base}api/meta`).then((r) => r.ok, () => false)) break;
    await esperar(500);
  }
  navegador = await chromium.launch({ channel: 'msedge', headless: true, args: ['--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run', '--no-default-browser-check'] });
  mkdirSync(SALIDA, { recursive: true });

  /** Una pagina nueva que solo habla con el servidor local, ya cargada y revisada. */
  async function abrir(opts: BrowserContextOptions, inicio?: string): Promise<Page> {
    const ctx = await navegador!.newContext({ locale: 'es-AR', colorScheme: 'light', ...opts });
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (url.startsWith(base)) return r.continue();
      // Los mosaicos del mapa (World_Topo_Map/MapServer/tile/z/y/x) salen del fondo dibujado; lo demas se corta.
      const t = /World_Topo_Map\/MapServer\/tile\/(\d+)\/(\d+)\/(\d+)$/.exec(url);
      return t ? r.fulfill({ contentType: 'image/svg+xml', body: fondo(Number(t[1]), Number(t[3]), Number(t[2])) }) : r.abort();
    });
    if (inicio) await ctx.addInitScript(inicio);
    const p = await ctx.newPage();
    desde = Date.now();
    await p.goto(base, { waitUntil: 'load' });
    await p.waitForSelector('#vista-bar', { timeout: 120000 });
    await p.waitForTimeout(1500);
    const titulo = await p.title();
    if (titulo !== TITULO) throw new Error(`La página se llama "${titulo}", no "${TITULO}": las capturas se sacan solo en la copia pública.`);
    return p;
  }
  /** Cuando se abrio la ultima pagina: lo que tarda en cargar se corta del video. */
  let desde = 0;
  /** Guarda la captura si en la pagina no hay ningun mail (los datos de prueba no traen). */
  async function foto(p: Page, nombre: string): Promise<void> {
    const texto = await p.locator('body').innerText();
    const mail = /[\w.+-]+@[\w-]+\.[\w.]+/.exec(texto);
    if (mail) throw new Error(`${nombre}: la página muestra un mail (${mail[0]}); no se guardó.`);
    // El puntero, fuera de todo: que no quede un cartelito de ayuda abierto.
    if (!p.viewportSize() || p.viewportSize()!.width > 760) await p.mouse.move(PC.width - 5, 65);
    await p.waitForTimeout(300);
    await p.screenshot({ path: join(SALIDA, `${nombre}.png`) });
    console.log(`  ${nombre}.png`);
  }
  const abrirSeccion = async (p: Page, nombre: RegExp) => {
    const b = p.locator('#detail button[aria-expanded]', { hasText: nombre }).first();
    await b.waitFor({ timeout: 20000 });
    if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click();
    await p.waitForTimeout(800);
  };
  /** Quita la busqueda y los filtros. */
  const limpiar = async (p: Page) => {
    const quitar = p.locator('#btn-quitar-filtros');
    if (await quitar.isVisible().catch(() => false)) await quitar.click();
    await p.waitForTimeout(800);
  };
  const ir = async (p: Page, tab: string) => {
    await p.click(`nav[aria-label="Pestañas"] [data-tab="${tab}"]`);
    await p.waitForTimeout(1200);
  };
  /** Busca un medidor por su numero y abre su ficha desde la sugerencia. */
  const abrirMedidor = async (p: Page, numero: string, demora = 0) => {
    await p.locator('#global-search').click();
    await p.locator('#global-search').pressSequentially(numero, { delay: demora });
    await p.locator('#sugerencias [role="option"]', { hasText: /medidor/i }).first().click();
    await p.locator('#detail').getByText('Datos principales').waitFor({ timeout: 20000 });
  };
  // Un medidor con varias visitas, para que el historial tenga que mostrar (su numero en la demo).
  const MEDIDOR = demo.medidor.get('10002303')!;

  // ---------------- PC ----------------
  console.log('PC:');
  // A 2x: en el README se ven achicadas y, al abrirlas, nitidas.
  const pc = await abrir({ viewport: PC, deviceScaleFactor: 2 });
  // Un partido entero: el mapa se acerca a sus rutas y se ven las zonas.
  await pc.click('#vista-bar button:has-text("Filtros")');
  await pc.locator('[role="dialog"]:visible').getByRole('button', { name: /^Arroyo Celeste\b/ }).first().click();
  await pc.locator('[role="dialog"]:visible').getByRole('button', { name: 'Listo' }).click();
  await pc.waitForTimeout(1500);
  await foto(pc, 'mapa-general');
  await limpiar(pc);

  // La ruta del medidor, buscada: el mapa encuadra su zona y, al tocarla, abre su ficha con todos sus medidores
  // (desde la ficha del medidor quedaba acercado a el, con la ruta cortada).
  await abrirMedidor(pc, MEDIDOR);
  const ruta = /Ruta (\d+)/.exec(await pc.locator('#ficha-ver-ruta').innerText())![1]!;
  await pc.locator('#detail button[aria-label="Cerrar la ficha"]').click();
  await limpiar(pc);
  await pc.locator('#global-search').fill(`ruta:${ruta}`);
  await pc.keyboard.press('Enter');
  await pc.waitForTimeout(2000);
  const mapa = (await pc.locator('.mapa').first().boundingBox())!;
  await pc.mouse.click(mapa.x + mapa.width / 2, mapa.y + mapa.height / 2);
  await pc.locator('#detail .route-rows .ruta-medidor').first().waitFor({ timeout: 30000 });
  await pc.waitForTimeout(2000);
  await foto(pc, 'ficha-ruta');
  // El medidor desde la lista de la ruta: tocarlo lo marca en el mapa (alfiler grande, sin cambiar el zoom) y
  // "Más datos" abre su ficha.
  const fila = pc.locator('#detail .ruta-medidor', { hasText: MEDIDOR });
  await fila.locator('button').first().click();
  await pc.waitForTimeout(800);
  await fila.getByRole('button', { name: /Más datos/ }).click();
  await pc.locator('#detail').getByText('Datos principales').waitFor({ timeout: 20000 });
  await abrirSeccion(pc, /^Historial/i);
  await foto(pc, 'ficha-medidor');
  await pc.locator('#detail button[aria-label="Cerrar la ficha"]').click();
  await limpiar(pc);

  await pc.locator('#global-search').click();
  // Una calle y una localidad: el mapa se acerca a esa calle (con la calle sola salian todas las rutas, de lejos). Solo
  // en la direccion: suelta tambien trae los medidores de las cuadras que la tienen de entre calle.
  await pc.locator('#global-search').pressSequentially(`direccion:"${calleDelMedidor.toLowerCase()}"`, { delay: 30 });
  await pc.keyboard.press('Enter');
  await pc.waitForTimeout(1000);
  await pc.click('#vista-bar button:has-text("Filtros")');
  await pc.locator('[role="dialog"]:visible').getByRole('button', { name: /^Arroyo Celeste\b/ }).last().click();
  await pc.waitForTimeout(800);
  await pc.locator('[role="dialog"]:visible').getByRole('button', { name: 'Listo' }).click();
  await pc.waitForTimeout(1500);
  await foto(pc, 'busqueda-filtros');
  await pc.click('#vista-bar button:has-text("Lista")');
  await pc.waitForTimeout(1500);
  await foto(pc, 'modo-lista');
  await limpiar(pc);

  await ir(pc, 'consulta');
  const ord = pc.locator('#panel-consulta');
  // El 23 de la base de prueba (el que tiene de todo), con su numero de la demo.
  const codigo = demo.codigo.get('23')!;
  await ord.locator('#cons-buscar').fill(codigo);
  await pc.waitForTimeout(500);
  await ord.locator('[role="option"]').filter({ hasText: new RegExp(`^\\s*${codigo}(?!\\d)`) }).first().click();
  await ord.locator('.bloque-procedimiento').waitFor({ timeout: 10000 });
  await pc.waitForTimeout(600);
  await foto(pc, 'ordenativos');
  await ord.locator('#cons-buscar').fill('');
  await pc.waitForTimeout(400);
  await ord.locator('[role="option"]').first().click();
  const asistente = ord.locator('#asistente-codigo');
  await asistente.locator('.asistente-opcion', { hasText: 'No: algo en el camino' }).click();
  await pc.waitForTimeout(800);
  await foto(pc, 'que-codigo-uso');

  await ir(pc, 'informes');
  await foto(pc, 'informes');
  await pc.context().close();

  // ---------------- celular ----------------
  console.log('Celular:');
  const cel = await abrir({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  // Una localidad: con todo el padron (o un partido) el mapa queda de lejos, con puntos sueltos.
  await cel.locator('#vista-bar button:has-text("Filtros")').tap();
  await cel.locator('[role="dialog"]:visible').getByRole('button', { name: /^Arroyo Celeste\b/ }).last().tap();
  await cel.locator('[role="dialog"]:visible').getByRole('button', { name: 'Listo' }).tap();
  await cel.waitForTimeout(1500);
  await foto(cel, 'celular-mapa');
  await limpiar(cel);
  await cel.locator('#global-search').tap();
  await cel.keyboard.type(MEDIDOR);
  await cel.locator('#sugerencias [role="option"]', { hasText: /medidor/i }).first().tap();
  await cel.locator('#detail').getByText('Datos principales').waitFor({ timeout: 20000 });
  // El toque en la sugerencia deja el puntero sobre "Sec. 5" de la ficha, con su cartelito abierto: al titulo.
  await cel.mouse.move(200, 30);
  await cel.waitForTimeout(1200);
  await foto(cel, 'celular-ficha');
  await cel.context().close();

  // ---------------- demo ----------------
  if (conGif) {
    console.log('Demo:');
    const temporal = join(SALIDA, '.video');
    rmSync(temporal, { recursive: true, force: true });
    const demo = await abrir({ viewport: PC, recordVideo: { dir: temporal, size: PC } }, CURSOR);
    // Arranca en una localidad (con todo el padron eran puntos sueltos, de lejos): se elige antes del corte del GIF.
    await demo.click('#vista-bar button:has-text("Filtros")');
    await demo.locator('[role="dialog"]:visible').getByRole('button', { name: /^Arroyo Celeste\b/ }).last().click();
    await demo.locator('[role="dialog"]:visible').getByRole('button', { name: 'Listo' }).click();
    // El cursor arranca en la franja de la fecha: sobre el mapa caia en un medidor y abria su cartelito.
    await demo.mouse.move(PC.width / 2, 60);
    await demo.waitForTimeout(1500);
    const carga = ((Date.now() - desde) / 1000).toFixed(1);
    const pausa = () => demo.waitForTimeout(800);
    /** Lleva el cursor dibujado hasta el elemento (en pasos, para que se vea moverse) y hace clic. */
    const tocar = async (sel: ReturnType<Page['locator']>) => {
      const caja = await sel.boundingBox();
      if (!caja) throw new Error('demo: no encuentro dónde hacer clic');
      await demo.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2, { steps: 15 });
      await demo.waitForTimeout(250);
      await demo.mouse.down();
      await demo.mouse.up();
    };
    await demo.mouse.move(PC.width / 2, 60);
    await demo.waitForTimeout(1000);
    await tocar(demo.locator('#global-search'));
    await demo.locator('#global-search').pressSequentially(MEDIDOR, { delay: 160 });
    await pausa();
    await tocar(demo.locator('#sugerencias [role="option"]', { hasText: /medidor/i }).first());
    await demo.locator('#detail').getByText('Datos principales').waitFor({ timeout: 20000 });
    await demo.waitForTimeout(1200);
    const historial = demo.locator('#detail button[aria-expanded]', { hasText: /^Historial/i }).first();
    if ((await historial.getAttribute('aria-expanded')) !== 'true') await tocar(historial);
    await pausa();
    for (let i = 0; i < 6; i++) {
      await demo.mouse.wheel(0, 120);
      await demo.waitForTimeout(250);
    }
    await pausa();
    await tocar(demo.locator('#ficha-ver-ruta'));
    await demo.locator('#detail .route-rows .ruta-medidor, #detail button[aria-expanded]').first().waitFor({ timeout: 30000 });
    await demo.waitForTimeout(1500);
    // Desde la ficha el mapa queda pegado al medidor: alejando se ve la ruta entera, en su pueblo.
    for (let i = 0; i < 2; i++) {
      await tocar(demo.getByRole('button', { name: 'Alejar' }).first());
      await demo.waitForTimeout(700);
    }
    await demo.waitForTimeout(2000);
    const video = demo.video()!;
    await demo.context().close();
    const webm = join(SALIDA, 'demo.webm');
    renameSync(await video.path(), webm);
    rmSync(temporal, { recursive: true, force: true });
    console.log('  demo.webm');

    // El GIF: paleta propia del video y, si pasa de 8 MB, menos cuadros o menos ancho.
    const gif = join(SALIDA, 'demo.gif');
    for (const [fps, ancho] of [[10, 960], [8, 960], [8, 800], [6, 720]] as const) {
      const filtro = `fps=${fps},scale=${ancho}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`;
      const r = spawnSync(ffmpeg, ['-y', '-loglevel', 'error', '-ss', carga, '-i', webm, '-vf', filtro, '-loop', '0', gif], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`);
      const mb = statSync(gif).size / 2 ** 20;
      console.log(`  demo.gif: ${fps} fps, ${ancho} px, ${mb.toFixed(1)} MB`);
      if (mb < 8) break;
    }
  }
  console.log(`Listo: ${SALIDA}`);
} finally {
  await navegador?.close();
  servidor.kill();
}
