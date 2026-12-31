#!/usr/bin/env node
// Plano de todas las rutas y ciclos (el usuario, 2026-12-10: "arma un plano de
// todas las rutas y ciclos y mantenelo en el proyecto, actualizalo cuando
// cambiemos el mapa"). Es plano-rutas.kml en la raiz (gitignored como todos los
// .kml): se abre con Google Earth o se importa en un mapa nuevo de My Maps.
//
// Sale de la tabla zonas (npm run zonas: el mapa de My Maps con las
// correcciones propias y los nombres mal escritos corregidos) y del padron
// (vista_consulta): una carpeta por ciclo con sus rutas, del color del ciclo,
// cada una con su ciclo, localidad, medidores y cuantos caen adentro; los
// contornos de los ciclos; las rutas del padron sin zona (un punto donde estan
// sus medidores) y las zonas del mapa sin medidores en el padron.
//
// Se rehace solo al final de cada npm run zonas. A mano (por ejemplo, despues
// de un rearmado del padron, para que las cuentas esten al dia):
//
//   npm run plano

import { DatabaseSync } from 'node:sqlite';
import { existsSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const PLANO = 'plano-rutas.kml';

/** La misma paleta de 20 colores de la pagina (web/src/lib/ciclos.ts), repartida por orden de ciclo. */
const PALETA = [
  '#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231',
  '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#469990',
  '#9a6324', '#fabed4', '#dcbeff', '#800000', '#808000',
  '#000075', '#aaffc3', '#ffd8b1', '#fffac8', '#a9a9a9',
];

type FilaZona = { capa: string; nombre: string; tipo: string; ruta: string | null; ciclo: string | null; poligonos: string };
type Origen = { nombre_mapa: string; origen: string };
type DePadron = { ciclo: string; cicloPadron?: string; localidad: string; medidores: number; ubicados: number; adentro: number; la: number[]; lo: number[] };

const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const miles = (n: number): string => n.toLocaleString('es-AR');
const plural = (n: number, uno: string, varios: string): string => `${miles(n)} ${n === 1 ? uno : varios}`;

/** #rrggbb -> aabbggrr de KML. */
function kmlColor(hex: string, alfa: string): string {
  return `${alfa}${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`;
}

function adentro(la: number, lo: number, ring: number[]): boolean {
  let ok = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ai = ring[i]!, oi = ring[i + 1]!, aj = ring[j]!, oj = ring[j + 1]!;
    if (ai > la !== aj > la && lo < ((oj - oi) * (la - ai)) / (aj - ai) + oi) ok = !ok;
  }
  return ok;
}

const mediana = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

/** Ciclos en orden: CB01..CB38, despues CM01..., despues lo demas. */
function ordenCiclo(a: string, b: string): number {
  const k = (c: string) => [c.startsWith('CB') ? 0 : c.startsWith('CM') ? 1 : 2, Number(c.replace(/\D/g, '')) || 0, c] as const;
  const [x, y] = [k(a), k(b)];
  return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0);
}

function poligonoKml(rings: number[][]): string {
  const uno = (r: number[]) => {
    const pts: string[] = [];
    for (let i = 0; i < r.length; i += 2) pts.push(`${r[i + 1]},${r[i]},0`);
    if (r[0] !== r[r.length - 2] || r[1] !== r[r.length - 1]) pts.push(`${r[1]},${r[0]},0`);
    return `<Polygon><outerBoundaryIs><LinearRing><coordinates>${pts.join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
  };
  return rings.length === 1 ? uno(rings[0]!) : `<MultiGeometry>${rings.map(uno).join('')}</MultiGeometry>`;
}

/** Escribe el plano con lo que hay en la base. Devuelve los numeros para el aviso. */
export function escribirPlano(db: DatabaseSync, archivo = PLANO): { rutas: number; ciclos: number; sinZona: number; sinMedidores: number } {
  const hay = (t: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(t);
  if (!hay('zonas')) throw new Error('La base no tiene zonas: corre primero npm run zonas.');
  const zonas = db.prepare('SELECT capa, nombre, tipo, ruta, ciclo, poligonos FROM zonas ORDER BY id').all() as FilaZona[];
  const origenes = new Map<string, Origen>();
  if (hay('zonas_nombres')) {
    for (const r of db.prepare('SELECT nombre, nombre_mapa, origen FROM zonas_nombres').all() as Array<Origen & { nombre: string }>) {
      origenes.set(r.nombre, r);
    }
  }

  // Una forma por ruta (un nombre puede venir en varios placemarks: se juntan).
  const formas = new Map<string, { nombres: Set<string>; capa: string; cicloMapa: string | null; rings: number[][] }>();
  for (const z of zonas) {
    if (z.tipo !== 'ruta' || !z.ruta) continue;
    let f = formas.get(z.ruta);
    if (!f) formas.set(z.ruta, (f = { nombres: new Set(), capa: z.capa, cicloMapa: z.ciclo, rings: [] }));
    f.nombres.add(z.nombre);
    try {
      f.rings.push(...(JSON.parse(z.poligonos) as number[][]).filter((r) => r.length >= 6));
    } catch {
      /* poligono ilegible */
    }
  }

  // Del padron: ciclo y localidad mas frecuentes, medidores y cuantos caen en la forma de su ruta.
  const padron = new Map<string, DePadron>();
  if (hay('vista_consulta')) {
    const cuentas = new Map<string, { ciclos: Map<string, number>; locs: Map<string, number>; d: DePadron }>();
    const filas = db
      .prepare("SELECT ruta, ciclo, localidad, latitud AS la, longitud AS lo FROM vista_consulta WHERE ruta IS NOT NULL AND ruta <> ''")
      .iterate() as Iterable<{ ruta: string; ciclo: string | null; localidad: string | null; la: number | string | null; lo: number | string | null }>;
    for (const f of filas) {
      let c = cuentas.get(f.ruta);
      if (!c) cuentas.set(f.ruta, (c = { ciclos: new Map(), locs: new Map(), d: { ciclo: '', localidad: '', medidores: 0, ubicados: 0, adentro: 0, la: [], lo: [] } }));
      c.d.medidores++;
      if (f.ciclo) c.ciclos.set(f.ciclo, (c.ciclos.get(f.ciclo) ?? 0) + 1);
      if (f.localidad) c.locs.set(f.localidad, (c.locs.get(f.localidad) ?? 0) + 1);
      const la = Number(f.la), lo = Number(f.lo);
      if (!f.la || !Number.isFinite(la) || !Number.isFinite(lo) || la === 0) continue;
      c.d.ubicados++;
      c.d.la.push(la);
      c.d.lo.push(lo);
      const rings = formas.get(f.ruta)?.rings;
      if (rings?.some((r) => adentro(la, lo, r))) c.d.adentro++;
    }
    const masFrecuente = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    // El ciclo bimestral (CB) mas frecuente: una ruta del mapa con un medidor mensual (CM) suelto es de su CB.
    const cb = (m: Map<string, number>) => masFrecuente(new Map([...m].filter(([c]) => c.startsWith('CB'))));
    for (const [ruta, c] of cuentas) padron.set(ruta, { ...c.d, ciclo: cb(c.ciclos), cicloPadron: masFrecuente(c.ciclos), localidad: masFrecuente(c.locs) });
  }

  // El ciclo de cada ruta: el CB del padron; si no tiene medidores de un CB, el del nombre en el mapa; si tampoco, el del padron.
  const cicloDe = (ruta: string): string => {
    const p = padron.get(ruta);
    const delMapa = formas.get(ruta)?.cicloMapa;
    return p?.ciclo || (delMapa ? `CB${delMapa}` : '') || p?.cicloPadron || 'Sin ciclo';
  };
  const conMedidores = [...formas.keys()].filter((r) => padron.has(r));
  const sinMedidores = [...formas.keys()].filter((r) => !padron.has(r));
  const sinZona = [...padron.keys()].filter((r) => !formas.has(r) && padron.get(r)!.ubicados > 0);
  const ciclos = [...new Set([...conMedidores, ...sinZona].map(cicloDe))].sort(ordenCiclo);
  const ciclosConZona = new Set(conMedidores.map(cicloDe)).size;
  const color = new Map(ciclos.map((c, i) => [c, PALETA[i % PALETA.length]!]));

  const hoy = new Date().toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
  const mapa = (db.prepare("SELECT value FROM meta WHERE key = 'mapa_zonas'").get() as { value: string } | undefined)?.value ?? '';
  const out: string[] = [];
  const linea = (s: string) => out.push(s);

  linea('<?xml version="1.0" encoding="UTF-8"?>');
  linea('<kml xmlns="http://www.opengis.net/kml/2.2">');
  linea('<Document>');
  linea(`<name>Plano de rutas y ciclos (${xml(hoy)})</name>`);
  linea(
    `<description>${xml(
      `Armado el ${hoy} con el mapa de zonas${mapa ? ` (${mapa})` : ''} y el padrón. ` +
        `${plural(conMedidores.length, 'ruta', 'rutas')} con zona en ${plural(ciclosConZona, 'ciclo', 'ciclos')}; ` +
        `${plural(sinZona.length, 'ruta', 'rutas')} del padrón sin zona; ` +
        `${plural(sinMedidores.length, 'zona', 'zonas')} del mapa sin medidores en el padrón.`,
    )}</description>`,
  );
  for (const [c, hex] of color) {
    linea(
      `<Style id="c-${xml(c)}"><LineStyle><color>${kmlColor(hex, 'ff')}</color><width>1.5</width></LineStyle>` +
        `<PolyStyle><color>${kmlColor(hex, '59')}</color></PolyStyle><LabelStyle><scale>0.8</scale></LabelStyle></Style>`,
    );
  }
  linea('<Style id="ciclo"><LineStyle><color>ff000000</color><width>3</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>');
  linea('<Style id="sin-medidores"><LineStyle><color>ff808080</color><width>1</width></LineStyle><PolyStyle><color>40808080</color></PolyStyle></Style>');
  linea('<Style id="sin-zona"><IconStyle><color>ff0000ff</color><scale>0.9</scale></IconStyle></Style>');

  const porCiclo = new Map<string, string[]>();
  for (const r of conMedidores) {
    const c = cicloDe(r);
    porCiclo.set(c, [...(porCiclo.get(c) ?? []), r]);
  }
  for (const c of ciclos) {
    const rutas = (porCiclo.get(c) ?? []).sort();
    if (!rutas.length) continue;
    const medidores = rutas.reduce((s, r) => s + padron.get(r)!.medidores, 0);
    linea(`<Folder><name>${xml(`${c} (${plural(rutas.length, 'ruta', 'rutas')}, ${plural(medidores, 'medidor', 'medidores')})`)}</name>`);
    for (const r of rutas) {
      const f = formas.get(r)!;
      const p = padron.get(r)!;
      const notas: string[] = [];
      for (const n of f.nombres) {
        const o = origenes.get(n);
        if (o?.origen === 'nombre corregido') notas.push(`En My Maps figura como "${o.nombre_mapa}": el nombre está mal escrito (los medidores que caen adentro son de la ${r}).`);
        if (o?.origen === 'correccion') notas.push('Forma corregida a mano (zonas-correcciones.kml), no la del mapa.');
      }
      if (f.nombres.size > 1) notas.push(`En el mapa está en ${f.nombres.size} zonas: ${[...f.nombres].join(', ')}.`);
      const desc = [
        `Ruta ${r} - ciclo ${c}`,
        p.localidad ? `Localidad: ${p.localidad}` : '',
        `Medidores en el padrón: ${miles(p.medidores)}`,
        p.ubicados ? `Adentro de la zona: ${miles(p.adentro)} de ${miles(p.ubicados)} ubicados (${Math.round((100 * p.adentro) / p.ubicados)} %)` : '',
        `Capa del mapa: ${f.capa}`,
        ...notas,
      ].filter(Boolean);
      linea(
        `<Placemark><name>${xml(r)}</name><description>${xml(desc.join('\n'))}</description><styleUrl>#c-${xml(c)}</styleUrl>${poligonoKml(f.rings)}</Placemark>`,
      );
    }
    linea('</Folder>');
  }

  const deCiclo = zonas.filter((z) => z.tipo === 'ciclo').sort((a, b) => ordenCiclo(a.nombre, b.nombre));
  if (deCiclo.length) {
    linea('<Folder><name>Contornos de los ciclos (del mapa)</name>');
    for (const z of deCiclo) {
      let rings: number[][] = [];
      try {
        rings = (JSON.parse(z.poligonos) as number[][]).filter((r) => r.length >= 6);
      } catch {
        continue;
      }
      if (rings.length) linea(`<Placemark><name>${xml(z.nombre)}</name><description>${xml(`Capa del mapa: ${z.capa}`)}</description><styleUrl>#ciclo</styleUrl>${poligonoKml(rings)}</Placemark>`);
    }
    linea('</Folder>');
  }

  if (sinZona.length) {
    linea(`<Folder><name>${xml(`Rutas del padrón sin zona (${sinZona.length})`)}</name>`);
    for (const r of sinZona.sort()) {
      const p = padron.get(r)!;
      const desc = `Ruta ${r} - ciclo ${p.ciclo || p.cicloPadron}\n${p.localidad ? `Localidad: ${p.localidad}\n` : ''}Medidores en el padrón: ${miles(p.medidores)}\nNo está en el mapa de zonas: el punto es el centro de sus medidores.`;
      linea(
        `<Placemark><name>${xml(r)}</name><description>${xml(desc)}</description><styleUrl>#sin-zona</styleUrl>` +
          `<Point><coordinates>${mediana(p.lo)},${mediana(p.la)},0</coordinates></Point></Placemark>`,
      );
    }
    linea('</Folder>');
  }

  if (sinMedidores.length) {
    linea(`<Folder><name>${xml(`Zonas del mapa sin medidores en el padrón (${sinMedidores.length})`)}</name>`);
    for (const r of sinMedidores.sort()) {
      const f = formas.get(r)!;
      const desc = `${[...f.nombres].join(', ')}\nCapa del mapa: ${f.capa}\nNinguna ruta del padrón tiene este número.`;
      linea(`<Placemark><name>${xml([...f.nombres].join(', '))}</name><description>${xml(desc)}</description><styleUrl>#sin-medidores</styleUrl>${poligonoKml(f.rings)}</Placemark>`);
    }
    linea('</Folder>');
  }

  linea('</Document>');
  linea('</kml>');
  writeFileSync(archivo, out.join('\n') + '\n', 'utf8');
  return { rutas: conMedidores.length, ciclos: ciclosConZona, sinZona: sinZona.length, sinMedidores: sinMedidores.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (!existsSync('medidores.db')) {
    console.error('No esta medidores.db en esta carpeta: corre el comando desde la raiz del proyecto.');
    process.exit(1);
  }
  const db = new DatabaseSync('medidores.db', { readOnly: true });
  try {
    const r = escribirPlano(db);
    console.log(
      `Plano en ${PLANO}: ${r.rutas} rutas en ${r.ciclos} ciclos, ${r.sinZona} rutas sin zona, ${r.sinMedidores} zonas del mapa sin medidores.`,
    );
  } finally {
    db.close();
  }
}
