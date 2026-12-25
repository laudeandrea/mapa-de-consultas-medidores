/*
 * paridad.ts: compara dos servidores del visualizador con la misma base, para
 * ver que el nuevo responde lo mismo que el anterior. Le hace a los dos los
 * mismos pedidos (la vista principal, filtros, el mapa, todas las tablas de
 * analisis, ordenativos, el buscador, el historial de medidores y el CSV) y
 * dice cuales dan distinto. No escribe nada: el cambio de ruta y recargar no se
 * piden.
 *
 * Solo habla con servidores de esta PC (127.0.0.1 o localhost).
 *
 *   node server/herramientas/paridad.ts --vieja http://127.0.0.1:8080 --nueva http://127.0.0.1:8081 [--errores]
 *
 * Por ejemplo, con la base de verdad: en una carpeta con la rama main,
 * `npm start` (puerto 8080); en otra con la rama next, `npm run serve --
 * <la misma medidores.db, con su ruta completa> --port 8081`; y despues este
 * comando. Los dos tienen que abrir el mismo archivo: meta dice cual es.
 */

type Json = unknown;

interface Pedido {
  nombre: string;
  metodo: 'GET' | 'POST';
  ruta: string;
  datos: Record<string, unknown>;
  /** El CSV: se compara como texto, sin la primera linea (quien lo bajo y cuando). */
  csv?: boolean;
}

const args = process.argv.slice(2);
const opcion = (nombre: string): string => {
  const i = args.indexOf(nombre);
  return i >= 0 ? (args[i + 1] ?? '') : '';
};

function servidorLocal(url: string, cual: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    console.error(`--${cual} tiene que ser una direccion, como http://127.0.0.1:8080`);
    process.exit(1);
  }
  if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) {
    console.error(`--${cual}: solo servidores de esta PC (http://127.0.0.1:puerto). Dice ${url}.`);
    process.exit(1);
  }
  return u.origin;
}

const vieja = servidorLocal(opcion('--vieja'), 'vieja');
const nueva = servidorLocal(opcion('--nueva'), 'nueva');

/** Lo que cambia de una vez a otra aunque los datos sean los mismos. */
const VARIABLES = new Set(['tookMs', 'loadedAt', 'loadMs']);

async function pedir(origen: string, p: Pedido): Promise<{ status: number; cuerpo: Json }> {
  const url = new URL(`/api/${p.ruta}`, origen);
  let res: Response;
  if (p.metodo === 'GET') {
    for (const [k, v] of Object.entries(p.datos)) url.searchParams.set(k, typeof v === 'string' ? v : JSON.stringify(v));
    res = await fetch(url);
  } else {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p.datos) });
  }
  if (p.csv) {
    const texto = new TextDecoder().decode(await res.arrayBuffer());
    return { status: res.status, cuerpo: texto.split('\r\n').slice(1).join('\r\n') };
  }
  const texto = await res.text();
  try {
    return { status: res.status, cuerpo: JSON.parse(texto, (k, v: unknown) => (VARIABLES.has(k) ? undefined : v)) };
  } catch {
    return { status: res.status, cuerpo: texto };
  }
}

/** Donde difieren dos respuestas (la primera diferencia), o null si son iguales. */
function diferencia(a: Json, b: Json, donde = ''): string | null {
  if (a === b) return null;
  if (typeof a === 'string' && typeof b === 'string') {
    // Textos largos (el CSV): desde el primer caracter distinto.
    let i = 0;
    while (a[i] === b[i]) i++;
    const desde = Math.max(0, i - 40);
    return `${donde || '(todo)'}, caracter ${i}: ${JSON.stringify(a.slice(desde, i + 80))} <> ${JSON.stringify(b.slice(desde, i + 80))}`;
  }
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    return `${donde || '(todo)'}: ${JSON.stringify(a)?.slice(0, 120)} <> ${JSON.stringify(b)?.slice(0, 120)}`;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return `${donde}: una es lista y la otra no`;
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return `${donde}: ${a.length} elementos <> ${b.length}`;
  const oa = a as Record<string, unknown>;
  const ob = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(oa), ...Object.keys(ob)])) {
    const d = diferencia(oa[k], ob[k], `${donde}.${k}`);
    if (d) return d;
  }
  return null;
}

/** Los pedidos a comparar, armados con lo que tiene la base (sus columnas, tablas y algunos valores). */
async function pedidos(): Promise<Pedido[]> {
  const meta = (await pedir(vieja, { nombre: 'meta', metodo: 'GET', ruta: 'meta', datos: {} })).cuerpo as {
    columns: Array<{ name: string; distinct: number; kind: string }>;
    analisis?: string[];
    ordenativos?: boolean;
    lat: string;
    lng: string;
  };
  const cols = meta.columns;
  const chicas = cols.filter((c) => c.distinct > 0 && c.distinct <= 300).map((c) => c.name);
  const hay = (c: string): boolean => cols.some((x) => x.name === c);
  const lista: Pedido[] = [
    { nombre: 'meta', metodo: 'GET', ruta: 'meta', datos: {} },
    { nombre: 'codigos', metodo: 'GET', ruta: 'codigos', datos: {} },
    { nombre: 'fotos de un codigo', metodo: 'GET', ruta: 'fotos-codigo', datos: { codigo: '23' } },
    // Solo ver (cambio-ruta escribe: no se compara).
    { nombre: 'cambio de ruta a mano de un medidor', metodo: 'GET', ruta: 'cambio-ruta/ver', datos: { placa: '1000234-340' } },
    { nombre: 'filas', metodo: 'POST', ruta: 'rows', datos: { offset: 0, limit: 200 } },
    { nombre: 'filas desde la 1000', metodo: 'POST', ruta: 'rows', datos: { offset: 1000, limit: 100 } },
    { nombre: 'mapa: densidad', metodo: 'POST', ruta: 'map', datos: {} },
    { nombre: 'mapa: puntos', metodo: 'POST', ruta: 'points', datos: { bbox: { minLat: -35.2, maxLat: -34.2, minLng: -59.2, maxLng: -58.2 }, limit: 20000, ...(hay('estado_ruta') ? { colorBy: 'estado_ruta' } : {}) } },
    { nombre: 'mapa: zonas', metodo: 'POST', ruta: 'areas', datos: { by: hay('ruta') ? 'ruta' : cols[0]!.name, cols: ['ciclo', 'estado_ruta', 'lector'].filter(hay) } },
    { nombre: 'grupos por ruta', metodo: 'POST', ruta: 'groups', datos: { by: hay('ruta') ? 'ruta' : cols[0]!.name, cols: ['ciclo', 'estado_ruta'].filter(hay) } },
  ];
  for (const c of cols.slice(0, 12)) {
    lista.push({ nombre: `orden por ${c.name}`, metodo: 'POST', ruta: 'rows', datos: { offset: 0, limit: 50, sort: [{ col: c.name, dir: 'asc' }] } });
    lista.push({ nombre: `orden por ${c.name} (al reves)`, metodo: 'POST', ruta: 'rows', datos: { offset: 0, limit: 50, sort: [{ col: c.name, dir: 'desc' }] } });
  }
  for (const c of chicas) {
    lista.push({ nombre: `valores de ${c}`, metodo: 'POST', ruta: 'facets', datos: { col: c, limit: 300 } });
    // El valor mas comun, como filtro y como busqueda.
    const valores = (await pedir(vieja, { nombre: '', metodo: 'POST', ruta: 'facets', datos: { col: c, limit: 1, includeEmpty: false } })).cuerpo as { values: Array<{ value: string }> };
    const v = valores.values[0]?.value;
    if (!v) continue;
    lista.push({ nombre: `filtro ${c}=${v}`, metodo: 'POST', ruta: 'rows', datos: { offset: 0, limit: 100, filters: [{ col: c, kind: 'in', values: [v] }] } });
    lista.push({ nombre: `busqueda "${v}"`, metodo: 'POST', ruta: 'rows', datos: { offset: 0, limit: 100, search: v } });
  }
  for (const texto of ['ombu', '1000', 'rivadavia 12', 'lector:', 'en curso', '23', 'calle falsa 123']) {
    lista.push({ nombre: `sugerencias "${texto}"`, metodo: 'POST', ruta: 'suggest', datos: { text: texto } });
    lista.push({ nombre: `direcciones "${texto}"`, metodo: 'POST', ruta: 'direcciones', datos: { text: texto } });
  }
  if (hay('fecha_lectura')) {
    lista.push({ nombre: 'fecha de lectura (septiembre)', metodo: 'POST', ruta: 'rows', datos: { offset: 0, limit: 100, filters: [{ col: 'fecha_lectura', kind: 'fecha', desde: '2026-09-01', hasta: '2026-09-30' }] } });
  }
  for (let id = 0; id < 5; id++) lista.push({ nombre: `fila ${id}`, metodo: 'GET', ruta: 'row', datos: { id: String(id) } });

  // Cada tabla de analisis: las primeras filas, con sus conteos por columna.
  for (const tabla of meta.analisis ?? []) {
    const cabeza = (await pedir(vieja, { nombre: '', metodo: 'POST', ruta: 'analisis', datos: { tabla, limit: 1 } })).cuerpo as { columnas: Array<{ name: string }> };
    const nombres = cabeza.columnas.map((c) => c.name);
    lista.push({ nombre: `analisis ${tabla}`, metodo: 'POST', ruta: 'analisis', datos: { tabla, limit: 300, facetas: nombres.slice(0, 6) } });
    lista.push({ nombre: `analisis ${tabla} ordenada`, metodo: 'POST', ruta: 'analisis', datos: { tabla, limit: 100, sort: [{ col: nombres[1] ?? nombres[0], dir: 'desc' }] } });
    if (nombres.includes('dia')) {
      lista.push({ nombre: `analisis ${tabla} en septiembre`, metodo: 'POST', ruta: 'analisis', datos: { tabla, limit: 100, filters: [{ col: 'dia', kind: 'fecha', desde: '2026-09-01', hasta: '2026-09-30' }] } });
    }
  }

  // El historial de algunos medidores.
  const placas = ((await pedir(vieja, { nombre: '', metodo: 'POST', ruta: 'rows', datos: { offset: 0, limit: 5, sort: hay('fecha_lectura') ? [{ col: 'fecha_lectura', dir: 'desc' }] : [] } })).cuerpo as { rows: string[][] }).rows;
  const iPlaca = cols.findIndex((c) => c.name === 'placa');
  if (iPlaca >= 0) for (const f of placas) lista.push({ nombre: `historial ${f[iPlaca]}`, metodo: 'POST', ruta: 'lecturas', datos: { placa: f[iPlaca] } });
  if (meta.ordenativos) {
    lista.push({ nombre: 'ordenativos', metodo: 'POST', ruta: 'ordenativos', datos: { offset: 0, limit: 40 } });
    lista.push({ nombre: 'ordenativos 23', metodo: 'POST', ruta: 'ordenativos', datos: { offset: 0, limit: 40, codes: ['23'] } });
    lista.push({ nombre: 'cuenta de ordenativos', metodo: 'POST', ruta: 'conteo-ordenativos', datos: { desde: '', hasta: '' } });
    lista.push({ nombre: 'cuenta de ordenativos (septiembre)', metodo: 'POST', ruta: 'conteo-ordenativos', datos: { desde: '2026-09-01', hasta: '2026-09-30' } });
    lista.push({ nombre: 'medidores con el 23', metodo: 'POST', ruta: 'lista-ordenativo', datos: { codigo: '23' } });
    if (iPlaca >= 0) for (const f of placas.slice(0, 3)) lista.push({ nombre: `ordenativos de ${f[iPlaca]}`, metodo: 'POST', ruta: 'ordenativos', datos: { placa: f[iPlaca] } });
  }
  // Pedidos mal hechos: tienen que fallar igual.
  lista.push({ nombre: 'puntos sin rectangulo', metodo: 'POST', ruta: 'points', datos: {} });
  lista.push({ nombre: 'tabla que no existe', metodo: 'POST', ruta: 'analisis', datos: { tabla: 'nada' } });
  lista.push({ nombre: 'ruta que no existe', metodo: 'POST', ruta: 'nada', datos: {} });
  // El CSV de la vista principal, entero (sin la linea de quien lo bajo, que dice la hora).
  lista.push({ nombre: 'CSV entero', metodo: 'GET', ruta: 'export', datos: { spec: '{}' }, csv: true });
  return lista;
}

const t0 = Date.now();
const lista = await pedidos();
let distintos = 0;
let conError = 0;
for (const p of lista) {
  const [a, b] = await Promise.all([pedir(vieja, p), pedir(nueva, p)]);
  const d = a.status !== b.status ? `codigo ${a.status} <> ${b.status}` : diferencia(a.cuerpo, b.cuerpo);
  if (d) {
    distintos++;
    console.log(`DISTINTO  ${p.nombre}: ${d}`);
  } else if (a.status !== 200) {
    conError++;
    if (args.includes('--errores')) console.log(`error ${a.status} en los dos  ${p.nombre}: ${JSON.stringify(a.cuerpo).slice(0, 120)}`);
  }
}
const iguales = lista.length - distintos;
console.log(
  `\n${lista.length} pedidos en ${((Date.now() - t0) / 1000).toFixed(1)} s: ${iguales} iguales` +
    `${conError ? ` (${conError} de ellos con el mismo error del pedido; --errores los muestra)` : ''}, ${distintos} distintos.`,
);
process.exit(distintos ? 1 : 0);
