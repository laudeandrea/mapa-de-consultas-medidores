#!/usr/bin/env node
// zonas-rutas.ts
//
// La forma de cada ruta en el mapa, armada con sus propios medidores (el
// usuario, 2026-11-16: "corregir del mapa los poligonos erroneos y saber por
// que no estan exactos", "que los poligonos se actualicen en base a esos
// cambios", "mejorar lo mayor posible la geo y los poligonos").
//
// Por que los de My Maps no eran exactos (medido el 16/11 con el padron
// triangulado): son de otra persona y estan dibujados a mano, con 9 vertices
// por ruta en promedio; el 94,7 % de los medidores cae adentro del de su
// ruta, y de los que quedan afuera el 97 % esta a menos de 10 m del borde: el
// borde va por la linea de las casas (o por la calle cuando la ruta toma las
// dos veredas), no son errores de GPS ni rutas cambiadas. Ademas no siguen los
// cambios de ruta, y una ruta sin poligono (como la 131423, de 3 medidores) se
// dibujaba con el contorno que une sus medidores: un triangulo cruzado sobre
// las rutas vecinas.
//
// Como se arma (calcularZonas, sin base, con su prueba en pipeline.test.ts):
//
//   1. un punto por medidor ubicado (padron, triangulado: ubicacion.ts); los
//      aislados (sin otro de su ruta a menos de AISLADO_M, en una ruta de al
//      menos 5) no cuentan: son ubicaciones dudosas que harian islas;
//   2. una grilla de CELDA_M; cada celda es de la ruta del medidor mas
//      cercano, si esta a menos del radio de esa ruta (de RADIO_MIN_M en una
//      ruta de casas pegadas a RADIO_MAX_M en una de quintas: 3 veces la
//      distancia tipica entre sus medidores). Entre dos rutas, el borde queda
//      a mitad de camino (en una calle, por el medio); sin vecinas, a ese radio;
//   3. el contorno de las celdas de cada ruta (con sus huecos si adentro hay
//      otra ruta; los huecos vacios, como el centro de una manzana, se
//      rellenan), simplificado a SIMPLIFICAR_M.
//
// Cada ruta queda con todos sus medidores adentro (menos los aislados), sin
// pisar a las vecinas, y se rehace en cada rearmado del padron (con los
// cambios de ruta del reporte, el Nuevo Recorrido y los cambios hechos a
// mano). Va a la tabla zonas_rutas; el visualizador y la pagina la prefieren a
// la de My Maps (tabla zonas), que queda para las rutas sin ningun medidor
// ubicado y como referencia para triangular (ubicacion.ts).
//
// Uso: se corre solo al final de actualizarPadron (padron.ts). A mano (pone
// en el padron los cambios de ruta hechos a mano y rehace las formas, en
// segundos, sin rearmar todo):
//
//   npm run poligonos

import { DatabaseSync } from 'node:sqlite';
import type { DatabaseSync as Base } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Lado de cada celda de la grilla, en metros. */
export const CELDA_M = 5;
/** Radio de una ruta de casas pegadas: cubre la vereda, la calle y medio fondo de la manzana. */
export const RADIO_MIN_M = 45;
/** Radio de una ruta de quintas o de pocos medidores desparramados. */
export const RADIO_MAX_M = 150;
/** Con menos medidores que esto, la ruta va con el radio chico (RADIO_MIN_M). */
export const MIN_PARA_RADIO = 10;
/** Un medidor sin otro de su ruta a menos de esto (en una ruta de 5 o mas) no da forma: su ubicacion es dudosa. */
export const AISLADO_M = 250;
/** Tolerancia de la simplificacion del contorno (Douglas-Peucker): las escaleras de la grilla se vuelven rectas. */
export const SIMPLIFICAR_M = 4;

/** Un medidor ubicado de una ruta. */
export interface PuntoRuta {
  ruta: string;
  lat: number;
  lng: number;
}

/** Lo que salio de una ruta: sus anillos [lat, lng, ...] (los huecos, al reves) y cuantos medidores le dieron forma. */
export interface ZonaRuta {
  anillos: number[][];
  medidores: number;
  aislados: number;
  radio: number;
}

/** Celdas de nucleo de cada pedazo de la grilla (el calculo del mas cercano se hace de a pedazos). */
const PEDAZO = 400;

/**
 * Las zonas de todas las rutas a partir de sus medidores. Pura (sin base):
 * la usa armarZonasRutas y su prueba.
 */
export function calcularZonas(puntos: PuntoRuta[], celda = CELDA_M, tolerancia = SIMPLIFICAR_M): Map<string, ZonaRuta> {
  const out = new Map<string, ZonaRuta>();
  if (!puntos.length) return out;
  // Metros en un plano local (equirectangular alrededor del centro: en 50 km el error es despreciable).
  let sLat = 0;
  let sLng = 0;
  for (const p of puntos) {
    sLat += p.lat;
    sLng += p.lng;
  }
  const lat0 = sLat / puntos.length;
  const lng0 = sLng / puntos.length;
  const KY = 110574;
  const KX = 111320 * Math.cos((lat0 * Math.PI) / 180);

  // Las rutas y sus puntos.
  const rutas: string[] = [];
  const indice = new Map<string, number>();
  const porRuta: number[][] = [];
  const xs = new Float64Array(puntos.length);
  const ys = new Float64Array(puntos.length);
  puntos.forEach((p, i) => {
    xs[i] = (p.lng - lng0) * KX;
    ys[i] = (p.lat - lat0) * KY;
    let r = indice.get(p.ruta);
    if (r === undefined) {
      r = rutas.length;
      indice.set(p.ruta, r);
      rutas.push(p.ruta);
      porRuta.push([]);
    }
    porRuta[r]!.push(i);
  });

  // 1. Sin los aislados; 2. el radio de cada ruta (3 veces la mediana de la distancia al mas cercano de su ruta).
  const radio = new Float64Array(rutas.length);
  const semillas: number[] = [];
  const rutaDe = new Int32Array(puntos.length).fill(-1);
  const aislados = new Int32Array(rutas.length);
  for (let r = 0; r < rutas.length; r++) {
    const ids = [...porRuta[r]!].sort((a, b) => xs[a]! - xs[b]!);
    const cercano = ids.map((i, k) => {
      let mejor = Infinity;
      for (let d = 1; ; d++) {
        const izq = ids[k - d];
        const der = ids[k + d];
        if (izq === undefined && der === undefined) break;
        let sigue = false;
        for (const j of [izq, der]) {
          if (j === undefined) continue;
          const dx = Math.abs(xs[j]! - xs[i]!);
          if (dx >= mejor) continue;
          sigue = true;
          const m = Math.hypot(dx, ys[j]! - ys[i]!);
          if (m < mejor) mejor = m;
        }
        if (!sigue) break;
      }
      return mejor;
    });
    const conVecino = ids.length < 5 ? ids : ids.filter((_, k) => cercano[k]! <= AISLADO_M);
    aislados[r] = ids.length - conVecino.length;
    const distancias = ids.map((_, k) => cercano[k]!).filter((m) => Number.isFinite(m) && m <= AISLADO_M).sort((a, b) => a - b);
    const mediana = distancias.length ? distancias[Math.floor(distancias.length / 2)]! : RADIO_MAX_M;
    // Una ruta de pocos medidores (como la 131423, de 3, desparramados entre otras rutas) no es de quintas: el radio
    // chico, si no se queda con todo lo vacio de alrededor.
    radio[r] = ids.length < MIN_PARA_RADIO ? RADIO_MIN_M : Math.min(RADIO_MAX_M, Math.max(RADIO_MIN_M, 3 * mediana));
    for (const i of conVecino) {
      semillas.push(i);
      rutaDe[i] = r;
    }
  }
  if (!semillas.length) return out;

  // La grilla: la caja de las semillas con el radio mas grande de margen.
  const margen = RADIO_MAX_M + 2 * celda;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const i of semillas) {
    x0 = Math.min(x0, xs[i]!);
    x1 = Math.max(x1, xs[i]!);
    y0 = Math.min(y0, ys[i]!);
    y1 = Math.max(y1, ys[i]!);
  }
  x0 -= margen;
  y0 -= margen;
  const W = Math.ceil((x1 + margen - x0) / celda);
  const H = Math.ceil((y1 + margen - y0) / celda);
  // Cada celda: 0 sin ruta, si no la ruta + 1.
  const etiquetas = new Uint16Array(W * H);
  // La semilla en unidades de celda.
  const cx = new Float64Array(puntos.length);
  const cy = new Float64Array(puntos.length);
  for (const i of semillas) {
    cx[i] = (xs[i]! - x0) / celda;
    cy[i] = (ys[i]! - y0) / celda;
  }
  const radio2 = Float64Array.from(radio, (m) => (m / celda) ** 2);

  // Cada semilla, en los pedazos cuyo nucleo con margen la contiene.
  const MG = Math.ceil(RADIO_MAX_M / celda) + 2;
  const PW = Math.ceil(W / PEDAZO);
  const PH = Math.ceil(H / PEDAZO);
  const enPedazo = new Map<number, number[]>();
  for (const i of semillas) {
    const gx = Math.floor(cx[i]!);
    const gy = Math.floor(cy[i]!);
    for (let py = Math.max(0, Math.floor((gy - MG) / PEDAZO)); py <= Math.min(PH - 1, Math.floor((gy + MG) / PEDAZO)); py++) {
      for (let px = Math.max(0, Math.floor((gx - MG) / PEDAZO)); px <= Math.min(PW - 1, Math.floor((gx + MG) / PEDAZO)); px++) {
        const k = py * PW + px;
        let l = enPedazo.get(k);
        if (!l) enPedazo.set(k, (l = []));
        l.push(i);
      }
    }
  }
  // El mas cercano, de a pedazos: dos pasadas de propagacion (Danielsson, 8 vecinos) sobre el pedazo con su margen.
  const EW = PEDAZO + 2 * MG;
  const cual = new Int32Array(EW * EW);
  const dist = new Float64Array(EW * EW);
  for (const [k, ids] of enPedazo) {
    const px = k % PW;
    const py = Math.floor(k / PW);
    const ox = px * PEDAZO - MG;
    const oy = py * PEDAZO - MG;
    cual.fill(-1);
    dist.fill(Infinity);
    for (const i of ids) {
      const lx = Math.floor(cx[i]!) - ox;
      const ly = Math.floor(cy[i]!) - oy;
      if (lx < 0 || ly < 0 || lx >= EW || ly >= EW) continue;
      const c = ly * EW + lx;
      const d = (lx + ox + 0.5 - cx[i]!) ** 2 + (ly + oy + 0.5 - cy[i]!) ** 2;
      if (d < dist[c]!) {
        dist[c] = d;
        cual[c] = i;
      }
    }
    const probar = (c: number, lx: number, ly: number, v: number): void => {
      const s = cual[v]!;
      if (s < 0) return;
      const d = (lx + ox + 0.5 - cx[s]!) ** 2 + (ly + oy + 0.5 - cy[s]!) ** 2;
      if (d < dist[c]!) {
        dist[c] = d;
        cual[c] = s;
      }
    };
    for (let ly = 0; ly < EW; ly++) {
      const fila = ly * EW;
      for (let lx = 0; lx < EW; lx++) {
        const c = fila + lx;
        if (lx > 0) probar(c, lx, ly, c - 1);
        if (ly > 0) {
          probar(c, lx, ly, c - EW);
          if (lx > 0) probar(c, lx, ly, c - EW - 1);
          if (lx < EW - 1) probar(c, lx, ly, c - EW + 1);
        }
      }
      for (let lx = EW - 2; lx >= 0; lx--) probar(fila + lx, lx, ly, fila + lx + 1);
    }
    for (let ly = EW - 1; ly >= 0; ly--) {
      const fila = ly * EW;
      for (let lx = EW - 1; lx >= 0; lx--) {
        const c = fila + lx;
        if (lx < EW - 1) probar(c, lx, ly, c + 1);
        if (ly < EW - 1) {
          probar(c, lx, ly, c + EW);
          if (lx < EW - 1) probar(c, lx, ly, c + EW + 1);
          if (lx > 0) probar(c, lx, ly, c + EW - 1);
        }
      }
      for (let lx = 1; lx < EW; lx++) probar(fila + lx, lx, ly, fila + lx - 1);
    }
    // El nucleo del pedazo, a la grilla de todo.
    for (let ly = MG; ly < MG + PEDAZO; ly++) {
      const gy = ly + oy;
      if (gy < 0 || gy >= H) continue;
      for (let lx = MG; lx < MG + PEDAZO; lx++) {
        const gx = lx + ox;
        if (gx < 0 || gx >= W) continue;
        const c = ly * EW + lx;
        const s = cual[c]!;
        if (s >= 0 && dist[c]! <= radio2[rutaDe[s]!]!) etiquetas[gy * W + gx] = rutaDe[s]! + 1;
      }
    }
  }

  // 3. Los bordes de cada ruta: cada lado de celda entre una celda de la ruta y otra que no lo es, con la ruta a la
  // derecha al recorrerlo. Primero se cuentan (para guardarlos de corrido, por ruta) y despues se anotan.
  const AV = W + 1;
  const vecinaDe = (gx: number, gy: number): number => (gx < 0 || gy < 0 || gx >= W || gy >= H ? 0 : etiquetas[gy * W + gx]!);
  const cuantos = new Int32Array(rutas.length + 2);
  const recorrer = (anotar: (l: number, desde: number, hasta: number, vecina: number) => void): void => {
    for (let gy = 0; gy < H; gy++) {
      for (let gx = 0; gx < W; gx++) {
        const l = etiquetas[gy * W + gx]!;
        if (!l) continue;
        let v = vecinaDe(gx, gy - 1);
        if (v !== l) anotar(l, gy * AV + gx, gy * AV + gx + 1, v);
        v = vecinaDe(gx + 1, gy);
        if (v !== l) anotar(l, gy * AV + gx + 1, (gy + 1) * AV + gx + 1, v);
        v = vecinaDe(gx, gy + 1);
        if (v !== l) anotar(l, (gy + 1) * AV + gx + 1, (gy + 1) * AV + gx, v);
        v = vecinaDe(gx - 1, gy);
        if (v !== l) anotar(l, (gy + 1) * AV + gx, gy * AV + gx, v);
      }
    }
  };
  recorrer((l) => cuantos[l + 1]!++);
  for (let l = 1; l < cuantos.length; l++) cuantos[l]! += cuantos[l - 1]!;
  const total = cuantos[cuantos.length - 1]!;
  const desdeV = new Int32Array(total);
  const hastaV = new Int32Array(total);
  const vecinaV = new Uint16Array(total);
  const lugar = Int32Array.from(cuantos);
  recorrer((l, desde, hasta, vecina) => {
    const k = lugar[l]!++;
    desdeV[k] = desde;
    hastaV[k] = hasta;
    vecinaV[k] = vecina;
  });

  // Los anillos de cada ruta: los vertices de la grilla y, por cada lado, la ruta de la otra celda (0: ninguna).
  const vxDe = (v: number): number => v % AV;
  const vyDe = (v: number): number => Math.floor(v / AV);
  const tolCeldas = tolerancia / celda;
  const aLatLng = (gx: number, gy: number): [number, number] => [redondear((y0 + gy * celda) / KY + lat0), redondear((x0 + gx * celda) / KX + lng0)];
  for (let r = 0; r < rutas.length; r++) {
    const L = r + 1;
    const ini = cuantos[L]!;
    const fin = cuantos[L + 1]!;
    const anillos: number[][] = [];
    if (fin > ini) {
      // Los lados que salen de cada vertice.
      const salen = new Map<number, number[]>();
      for (let k = ini; k < fin; k++) {
        const l = salen.get(desdeV[k]!);
        if (l) l.push(k);
        else salen.set(desdeV[k]!, [k]);
      }
      const usado = new Uint8Array(fin - ini);
      for (let k0 = ini; k0 < fin; k0++) {
        if (usado[k0 - ini]) continue;
        const vertices: number[] = [];
        const vecinas: number[] = [];
        let k = k0;
        while (!usado[k - ini]) {
          usado[k - ini] = 1;
          vertices.push(desdeV[k]!);
          vecinas.push(vecinaV[k]!);
          const v = hastaV[k]!;
          const opciones = (salen.get(v) ?? []).filter((j) => !usado[j - ini]);
          if (!opciones.length) break;
          if (opciones.length === 1) {
            k = opciones[0]!;
            continue;
          }
          // Dos celdas de la ruta que se tocan solo en una punta: se dobla hacia la ruta (las separa).
          const dx = vxDe(hastaV[k]!) - vxDe(desdeV[k]!);
          const dy = vyDe(hastaV[k]!) - vyDe(desdeV[k]!);
          const giro = (j: number): number => {
            const ex = vxDe(hastaV[j]!) - vxDe(desdeV[j]!);
            const ey = vyDe(hastaV[j]!) - vyDe(desdeV[j]!);
            if (ex === -dy && ey === dx) return 0; // hacia adentro
            if (ex === dx && ey === dy) return 1; // derecho
            return 2;
          };
          k = opciones.sort((a, b) => giro(a) - giro(b))[0]!;
        }
        if (vertices.length < 4) continue;
        const area = areaDeVertices(vertices, AV);
        // Un hueco (va al reves) que solo toca celdas sin ruta (el fondo de una manzana): se rellena.
        if (area < 0 && vecinas.every((v) => v === 0)) continue;
        if (Math.abs(area) < 2) continue;
        const simple = simplificarAnillo(vertices, vecinas, L, AV, tolCeldas);
        if (simple.length < 6) continue;
        const anillo: number[] = [];
        for (let i = 0; i < simple.length; i += 2) anillo.push(...aLatLng(simple[i]!, simple[i + 1]!));
        anillos.push(anillo);
      }
    }
    out.set(rutas[r]!, { anillos, medidores: porRuta[r]!.length - aislados[r]!, aislados: aislados[r]!, radio: Math.round(radio[r]!) });
  }
  return out;
}

/** Area con signo de un anillo de vertices de la grilla (positiva: con la ruta a la derecha, como se recorren). */
function areaDeVertices(v: number[], AV: number): number {
  let s = 0;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) s += (v[j]! % AV) * Math.floor(v[i]! / AV) - (v[i]! % AV) * Math.floor(v[j]! / AV);
  return s / 2;
}

/**
 * Simplifica un anillo de la ruta L sin abrir huecos ni pisar a las vecinas:
 * se parte en tramos, cada uno con una sola ruta del otro lado, y cada tramo
 * compartido se simplifica igual desde las dos rutas (en el sentido de la de
 * numero menor, con las puntas fijas), asi el borde entre dos rutas es la
 * misma linea en las dos. Devuelve [x, y, ...] en unidades de la grilla.
 */
function simplificarAnillo(vertices: number[], vecinas: number[], L: number, AV: number, tol: number): number[] {
  const n = vertices.length;
  const xy = (v: number): [number, number] => [v % AV, Math.floor(v / AV)];
  const alVerse = (p: number[]): number[] => {
    const r: number[] = [];
    for (let i = p.length - 2; i >= 0; i -= 2) r.push(p[i]!, p[i + 1]!);
    return r;
  };
  // Un anillo con una sola vecina en todo el borde (una isla, o una ruta sola): cerrado, desde su vertice menor.
  if (vecinas.every((v) => v === vecinas[0])) {
    const otra = vecinas[0]!;
    const alReves = otra !== 0 && L > otra;
    let seq = alReves ? [...vertices].reverse() : vertices;
    let min = 0;
    for (let i = 1; i < n; i++) if (seq[i]! < seq[min]!) min = i;
    seq = [...seq.slice(min), ...seq.slice(0, min)];
    const simple = simplificar(seq.flatMap(xy), tol);
    return alReves ? alVerse(simple) : simple;
  }
  // Los tramos: donde cambia la ruta de enfrente.
  let cero = 0;
  while (vecinas[cero] === vecinas[(cero + n - 1) % n]) cero++;
  const out: number[] = [];
  let i = 0;
  while (i < n) {
    const otra = vecinas[(cero + i) % n]!;
    let j = i + 1;
    while (j < n && vecinas[(cero + j) % n] === otra) j++;
    // El tramo va del primer vertice al del final (incluido: es la punta del tramo siguiente).
    const tramo: number[] = [];
    for (let t = i; t <= j; t++) tramo.push(vertices[(cero + t) % n]!);
    const alReves = otra !== 0 && L > otra;
    const pts = (alReves ? [...tramo].reverse() : tramo).flatMap(xy);
    const simple = alReves ? alVerse(simplificarAbierta(pts, tol)) : simplificarAbierta(pts, tol);
    // Sin la ultima punta: la pone el tramo siguiente.
    for (let q = 0; q < simple.length - 2; q++) out.push(simple[q]!);
    i = j;
  }
  return out;
}

/** Douglas-Peucker de una linea abierta [x, y, ...], con las dos puntas fijas. */
export function simplificarAbierta(p: number[], tol: number): number[] {
  const n = p.length / 2;
  if (n <= 2) return p;
  const queda = new Uint8Array(n);
  queda[0] = 1;
  queda[n - 1] = 1;
  const pila: Array<[number, number]> = [[0, n - 1]];
  const tol2 = tol * tol;
  while (pila.length) {
    const [a, b] = pila.pop()!;
    const ax = p[2 * a]!;
    const ay = p[2 * a + 1]!;
    const dx = p[2 * b]! - ax;
    const dy = p[2 * b + 1]! - ay;
    const l2 = dx * dx + dy * dy;
    let peor = -1;
    let dmax = tol2;
    for (let i = a + 1; i < b; i++) {
      const px = p[2 * i]! - ax;
      const py = p[2 * i + 1]! - ay;
      const t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      if (d > dmax) {
        dmax = d;
        peor = i;
      }
    }
    if (peor >= 0) {
      queda[peor] = 1;
      pila.push([a, peor], [peor, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (queda[i]) out.push(p[2 * i]!, p[2 * i + 1]!);
  return out;
}

/** 5 decimales: un metro (las celdas son de 5). */
const redondear = (v: number): number => Math.round(v * 1e5) / 1e5;

/** Douglas-Peucker sobre un anillo cerrado [x, y, ...]: parte en el vertice mas lejano al primero. */
export function simplificar(p: number[], tol: number): number[] {
  const n = p.length / 2;
  if (n <= 4) return p;
  let lejos = 0;
  let max = -1;
  for (let i = 1; i < n; i++) {
    const d = (p[2 * i]! - p[0]!) ** 2 + (p[2 * i + 1]! - p[1]!) ** 2;
    if (d > max) {
      max = d;
      lejos = i;
    }
  }
  const queda = new Uint8Array(n);
  queda[0] = 1;
  queda[lejos] = 1;
  const pila: Array<[number, number]> = [
    [0, lejos],
    [lejos, n],
  ];
  const tol2 = tol * tol;
  while (pila.length) {
    const [a, b] = pila.pop()!;
    const ax = p[2 * a]!;
    const ay = p[2 * a + 1]!;
    const bx = p[2 * (b % n)]!;
    const by = p[2 * (b % n) + 1]!;
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let peor = -1;
    let dmax = tol2;
    for (let i = a + 1; i < b; i++) {
      const px = p[2 * i]! - ax;
      const py = p[2 * i + 1]! - ay;
      const t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      if (d > dmax) {
        dmax = d;
        peor = i;
      }
    }
    if (peor >= 0) {
      queda[peor] = 1;
      pila.push([a, peor], [peor, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (queda[i]) out.push(p[2 * i]!, p[2 * i + 1]!);
  return out;
}

/** Las columnas de zonas_rutas. */
const CREAR = `CREATE TABLE zonas_rutas (
  ruta        TEXT PRIMARY KEY,
  ciclo       TEXT,
  poligonos   TEXT,    -- JSON: [[lat, lng, lat, lng, ...], ...]; los huecos, recorridos al reves
  medidores   INTEGER, -- los que le dieron forma
  aislados    INTEGER, -- los que no (lejos de los demas de su ruta)
  radio       INTEGER, -- metros alrededor de cada medidor, si no hay otra ruta mas cerca
  vertices    INTEGER,
  actualizado TEXT
)`;

/**
 * Rehace la tabla zonas_rutas desde el padron (ver arriba). Devuelve cuantas
 * rutas y vertices quedaron. La llama actualizarPadron (padron.ts).
 */
export function armarZonasRutas(db: Base): { rutas: number; vertices: number; aislados: number; ms: number } {
  const t0 = Date.now();
  const filas = db
    .prepare(
      `SELECT CAST(ruta AS TEXT) AS ruta, ciclo, latitud AS lat, longitud AS lng FROM padron
       WHERE ruta IS NOT NULL AND TRIM(ruta) <> '' AND latitud IS NOT NULL AND longitud IS NOT NULL`,
    )
    .all() as Array<{ ruta: string; ciclo: string | null; lat: number; lng: number }>;
  const puntos = filas.filter((f) => Number.isFinite(f.lat) && Number.isFinite(f.lng) && f.lat !== 0 && f.lng !== 0);
  const zonas = calcularZonas(puntos);
  // El ciclo mas comun de cada ruta.
  const ciclos = new Map<string, Map<string, number>>();
  for (const f of puntos) {
    if (!f.ciclo) continue;
    const m = ciclos.get(f.ruta) ?? new Map<string, number>();
    m.set(f.ciclo, (m.get(f.ciclo) ?? 0) + 1);
    ciclos.set(f.ruta, m);
  }
  const ciclo = (ruta: string): string | null => [...(ciclos.get(ruta) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const ahora = new Date().toISOString();
  let vertices = 0;
  let aislados = 0;
  db.exec('DROP TABLE IF EXISTS zonas_rutas');
  db.exec(CREAR);
  const insertar = db.prepare('INSERT INTO zonas_rutas (ruta, ciclo, poligonos, medidores, aislados, radio, vertices, actualizado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const [ruta, z] of zonas) {
    if (!z.anillos.length) continue;
    const v = z.anillos.reduce((n, a) => n + a.length / 2, 0);
    vertices += v;
    aislados += z.aislados;
    insertar.run(ruta, ciclo(ruta), JSON.stringify(z.anillos), z.medidores, z.aislados, z.radio, v, ahora);
  }
  const rutas = (db.prepare('SELECT count(*) AS n FROM zonas_rutas').get() as { n: number }).n;
  return { rutas, vertices, aislados, ms: Date.now() - t0 };
}

// A mano: npm run poligonos (rehace zonas_rutas con el padron como esta).
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (!existsSync('medidores.db')) {
    console.error('No esta medidores.db en esta carpeta.');
    process.exit(1);
  }
  const { cerrarBase } = await import('./base.ts');
  const { aplicarCambiosRuta } = await import('./padron.ts');
  const db = new DatabaseSync('medidores.db');
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('BEGIN');
  // Primero los cambios de ruta hechos a mano (la ficha del medidor, o los traidos de la pagina por npm run publicar).
  const aMano = aplicarCambiosRuta(db);
  const r = armarZonasRutas(db);
  db.exec('COMMIT');
  cerrarBase(db);
  if (aMano) console.log(`Cambios de ruta o secuencia hechos a mano: ${aMano}, puestos en el padron.`);
  console.log(`Formas de las rutas: ${r.rutas} rutas, ${r.vertices.toLocaleString('es-AR')} vertices, ${r.aislados} medidores aislados sin contar, en ${(r.ms / 1000).toFixed(1)} s.`);
  console.log('En el visualizador, apreta Recargar para verlas; en la pagina, npm run publicar.');
}
