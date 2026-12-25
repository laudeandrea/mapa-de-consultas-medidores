import { Analisis } from './analisis.js';
import type { Column, Dataset } from './dataset.js';
import { Ordenativos } from './ordenativos.js';
import { HttpError, QueryEngine } from './query.js';
import type { Selection } from './query.js';
import { suggest } from './suggest.js';
import { direccionesParecidas } from './direcciones.js';
import { esDia } from '../reglas/fechas.js';
import { validarCambioRuta } from '../reglas/cambios.js';
import { sinFormula } from '../reglas/exportacion.js';
import { esRuta } from '../contrato/rutas.js';
import type { Pedido, Respuesta, Ruta } from '../contrato/rutas.js';
import type {
  CambioRutaRequest,
  CambioRutaResponse,
  CodigosResponse,
  ConteoOrdenativosResponse,
  FotoCodigo,
  Filter,
  LecturaMedidor,
  MapResponse,
  Meta,
  PointsRequest,
  QuerySpec,
  RowsResponse,
  ScopeSpec,
  SortSpec,
} from '../contrato/tipos.js';

/*
 * El motor del visualizador: responde cada pedido de la API (/api/rows,
 * /api/map, /api/analisis...) con los datos en memoria. Es el mismo en los dos
 * lados:
 *
 *   la PC           el servidor le pasa los pedidos HTTP; los datos salen de
 *                   medidores.db (la fuente SQLite del servidor).
 *   pagina web      la pagina le pasa los pedidos sin red, en el navegador;
 *                   los datos salen de lo publicado en Firebase (npm run publicar).
 *
 * Lo que cambia entre uno y otro (de donde se leen las tablas y donde se
 * guarda un cambio de ruta) lo da la Fuente. Cada ruta del contrato
 * (contrato/rutas.ts) tiene su manejador aca, y el compilador controla que
 * responda lo que el contrato dice.
 */

export interface Fuente {
  /** La vista principal: un medidor por fila. */
  principal: Dataset;
  /** Tablas de analisis que hay (dia_rutas, medidores_problema). */
  tablas: string[];
  /** Hay ordenativos del reporte mensual. */
  hayOrdenativos: boolean;
  /** Catalogo de codigos de ordenativos, si lo hay. */
  codigos: CodigosResponse | null;
  leerAnalisis(tabla: string): Promise<Dataset>;
  leerOrdenativos(): Promise<Dataset>;
  /** Guarda (o deshace) un cambio de ruta o secuencia hecho a mano. Solo la PC: sin esto, no se puede. */
  guardarCambioRuta?(req: CambioRutaRequest): Promise<CambioRutaResponse>;
  /** El cambio de ruta o secuencia hecho a mano de un medidor (sin esto, ninguno). */
  cambioRutaDe?(placa: string): Promise<CambioRutaResponse>;
  /** Las visitas a un medidor (por placa), de la mas nueva a la mas vieja, hasta 100. */
  lecturas(placa: string): Promise<LecturaMedidor[]>;
  /** La visita mas nueva de un medidor cargada desde la pagina (Cargar reportes); sin esto, ninguna. */
  ultimaLecturaWeb?(placa: string): Promise<{ dia: string; hora: string } | null>;
  /**
   * Los ordenativos de un solo medidor sin cargar todos (la PC los busca en la
   * base; la pagina web los tiene repartidos por placa, ver paqueteFicha); sin
   * esto, de la tabla entera.
   */
  ordenativosDe?(placa: string): Promise<Dataset | null>;
  /** Cuantas veces aparece cada codigo en un periodo, sin cargar todos los ordenativos (null: no se puede). */
  conteoOrdenativos?(desde: string, hasta: string): ConteoOrdenativosResponse | null | Promise<ConteoOrdenativosResponse | null>;
  /**
   * El catalogo con las veces de cada codigo al dia (la pagina web les suma lo cargado desde la pagina, que baja
   * recien aca); sin esto, `codigos`.
   */
  codigosAlDia?(): Promise<CodigosResponse | null>;
  /** Las fotos de ejemplo de un codigo, de la minuta (sin esto, ninguna). */
  fotosDe?(codigo: string): Promise<FotoCodigo[]>;
  /** Algo mas para /api/meta (la pagina web dice cuando se publico). */
  extraMeta?(): Partial<Meta>;
  /**
   * Despues de cuantos ms sin usarlos se sueltan los ordenativos enteros (la
   * pagina web: armados son unos 100 MB y se vuelven a leer de lo guardado en
   * el navegador). Sin esto quedan cargados (la PC).
   */
  soltarOrdenativosTras?: number;
}

/** Lo que llega en un pedido: el cuerpo JSON (POST) o los parametros de la direccion (GET). */
export type Cuerpo = Record<string, unknown>;

export function asSpec(body: unknown): QuerySpec {
  const b = (body ?? {}) as Record<string, unknown>;
  return {
    filters: Array.isArray(b['filters']) ? (b['filters'] as Filter[]) : [],
    scope: asScope(b['scope']),
    search: typeof b['search'] === 'string' ? b['search'] : '',
    sort: Array.isArray(b['sort']) ? (b['sort'] as SortSpec[]) : [],
  };
}

function asScope(v: unknown): ScopeSpec | null {
  const s = v as { by?: unknown; any?: unknown; none?: unknown } | null | undefined;
  if (!s || !Array.isArray(s.by) || !Array.isArray(s.any) || s.any.length === 0) return null;
  const filters = (f: unknown): Filter[] => (Array.isArray(f) ? f : []);
  return { by: s.by.map(String), any: filters(s.any), none: filters(s.none) };
}

/** Una fecha AAAA-MM-DD de un pedido, o '' si no viene o no es una fecha. */
function fechaDe(v: unknown): string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export function csvEscape(texto: string, delimiter: string): string {
  if (texto === '') return '';
  const value = sinFormula(texto);
  if (value.includes('"')) return '"' + value.replace(/"/g, '""') + '"';
  if (value.includes(delimiter) || value.includes('\n') || value.includes('\r')) {
    return '"' + value + '"';
  }
  return value;
}

const ahora = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * Lo que hace el motor con un pedido de una ruta: recibe el cuerpo tal cual
 * llego (sin confiar en el: lo controla y lo acota) y cuanto va desde que
 * llego, y responde lo que dice el contrato para esa ruta.
 */
type Manejador<R extends Ruta> = (cuerpo: Cuerpo, took: () => number) => Respuesta<R> | Promise<Respuesta<R>>;
type Manejadores = { readonly [R in Ruta]: Manejador<R> };

export class Motor {
  readonly ds: Dataset;
  readonly engine: QueryEngine;
  readonly analisis: Analisis;
  readonly latName: string;
  readonly lngName: string;
  private ordLoad: Promise<Ordenativos> | null = null;
  private soltarOrd: ReturnType<typeof setTimeout> | undefined;
  /** Medidores de la vista principal, para saber cuales se pueden abrir desde Ordenativos. */
  private portal: Set<string> | null = null;
  private datosAlCache: string | null | undefined;

  constructor(readonly fuente: Fuente) {
    this.ds = fuente.principal;
    this.engine = new QueryEngine(this.ds);
    const geoCols = this.ds.columns.filter((c) => c.kind === 'geo').map((c) => c.name);
    this.latName = geoCols.find((n) => /^lat/i.test(n)) ?? '';
    this.lngName = geoCols.find((n) => /^(lon|lng|long)/i.test(n)) ?? '';
    this.analisis = new Analisis(fuente.tablas, (tabla) => fuente.leerAnalisis(tabla));
  }

  private ordenativos(): Promise<Ordenativos> {
    // Con soltarOrdenativosTras, un rato despues del ultimo uso se sueltan (un pedido en curso conserva los suyos).
    const tras = this.fuente.soltarOrdenativosTras;
    if (tras) {
      clearTimeout(this.soltarOrd);
      this.soltarOrd = setTimeout(() => {
        this.ordLoad = null;
      }, tras);
    }
    return (this.ordLoad ??= this.fuente.leerOrdenativos().then(
      (ds) => new Ordenativos(ds),
      (err: unknown) => {
        this.ordLoad = null;
        throw err;
      },
    ));
  }

  /**
   * Hasta cuando llegan los datos: la lectura mas nueva o la ultima corrida del
   * extractor (lo que sea mas reciente), en ISO. Si lo mas nuevo es un dia solo
   * (el `fecha_lectura` de vista_consulta, "2026-10-06"), ese dia tal cual: es un
   * dia de Argentina, y Date.parse lo tomaria como la medianoche en UTC (el dia
   * anterior a las 21 en Argentina). Null si la vista no tiene esas columnas.
   */
  private datosAl(): string | null {
    if (this.datosAlCache !== undefined) return this.datosAlCache;
    let max = -Infinity;
    let dia: string | null = null;
    for (const nombre of ['fecha_lectura', 'actualizado']) {
      const col = this.ds.byName.get(nombre);
      if (!col) continue;
      for (const v of col.dict) {
        const solo = !!v && esDia(v);
        const t = v ? Date.parse(solo ? `${v}T00:00:00-03:00` : v) : NaN;
        if (t > max) {
          max = t;
          dia = solo ? v : null;
        }
      }
    }
    this.datosAlCache = Number.isFinite(max) ? (dia ?? new Date(max).toISOString()) : null;
    return this.datosAlCache;
  }

  /** Responde un pedido de la API. `ruta` sin el /api/ de adelante ("rows", "map"...). */
  async api(ruta: string, body: Cuerpo = {}): Promise<unknown> {
    if (!esRuta(ruta)) throw new HttpError(404, 'Ruta no encontrada');
    const t0 = ahora();
    const took = (): number => Math.round(ahora() - t0);
    return this.manejadores[ruta](body, took);
  }

  /** Lo mismo, con los tipos del contrato: para quien arma el pedido en el codigo (el cliente, las pruebas). */
  async pedir<R extends Ruta>(ruta: R, pedido: Pedido<R>): Promise<Respuesta<R>> {
    return (await this.api(ruta, pedido as unknown as Cuerpo)) as Respuesta<R>;
  }

  /** Un manejador por cada ruta del contrato (contrato/rutas.ts). */
  private readonly manejadores: Manejadores = {
    meta: () => ({
      ...this.ds.meta(),
      delimiter: this.ds.delimiter,
      warnings: this.ds.warnings,
      lat: this.latName,
      lng: this.lngName,
      ordenativos: this.fuente.hayOrdenativos,
      codigos: !!this.fuente.codigos,
      analisis: this.analisis.tablas,
      datosAl: this.datosAl(),
      ...(this.fuente.extraMeta?.() ?? {}),
    }),

    rows: (body, took) => {
      const spec = asSpec(body);
      const offset = clampInt(body['offset'], 0, 2 ** 31 - 1, 0);
      const limit = clampInt(body['limit'], 1, 2000, 200);
      const { rows } = this.engine.resolveSorted(spec);
      const page: string[][] = [];
      const rowIds: number[] = [];
      const end = Math.min(offset + limit, rows.length);
      for (let i = offset; i < end; i++) {
        const r = rows[i]!;
        rowIds.push(r);
        page.push(this.ds.row(r));
      }
      const payload: RowsResponse = { total: rows.length, offset, rows: page, rowIds, tookMs: took() };
      return payload;
    },

    // Tablas de analisis: dia a dia, precontrol, lectores, reincidentes, consumos.
    analisis: async (body, took) => {
      const spec = asSpec(body);
      const tabla = String(body['tabla'] ?? '');
      if (!this.analisis.tablas.includes(tabla)) {
        return { available: false, columnas: [], total: 0, offset: 0, filas: [], facetas: {}, sumas: {}, tookMs: 0 };
      }
      const out = await this.analisis.consultar({
        ...spec,
        tabla,
        offset: clampInt(body['offset'], 0, 2 ** 31 - 1, 0),
        limit: clampInt(body['limit'], 1, 5000, 100),
        facetas: Array.isArray(body['facetas']) ? body['facetas'].map(String) : [],
        sumar: Array.isArray(body['sumar']) ? body['sumar'].map(String) : [],
        columnas: Array.isArray(body['columnas']) ? body['columnas'].map(String) : [],
      });
      return { ...out, tookMs: took() };
    },

    // Un cambio de ruta o secuencia hecho a mano (la PC; en la pagina web, la ficha lo guarda en Firestore).
    'cambio-ruta': async (body) => {
      if (!this.fuente.guardarCambioRuta) throw new HttpError(403, 'En la página web el cambio se guarda en la nube.');
      let pedido: CambioRutaRequest;
      try {
        pedido = validarCambioRuta(body as Partial<CambioRutaRequest>);
      } catch (err) {
        throw new HttpError(400, (err as Error).message);
      }
      return this.fuente.guardarCambioRuta(pedido);
    },
    'cambio-ruta/ver': async (body) => {
      const placa = String(body['placa'] ?? '').trim();
      if (!placa) throw new HttpError(400, 'Falta la placa del medidor.');
      return this.fuente.cambioRutaDe ? this.fuente.cambioRutaDe(placa) : { cambio: null, aplicado: false };
    },

    // Las visitas a un medidor (su historial, en el detalle).
    lecturas: async (body) => {
      const placa = String(body['placa'] ?? '').trim();
      if (!placa) throw new HttpError(400, 'Falta la placa del medidor.');
      return { lecturas: await this.fuente.lecturas(placa) };
    },

    // La visita mas nueva cargada desde la pagina (para "Ultima lectura" de la ficha).
    'ultima-lectura': async (body) => {
      const placa = String(body['placa'] ?? '').trim();
      if (!placa) throw new HttpError(400, 'Falta la placa del medidor.');
      return (await this.fuente.ultimaLecturaWeb?.(placa)) ?? { dia: '', hora: '' };
    },

    // Catalogo de codigos de ordenativos (pestana Consulta de ordenativos).
    codigos: async () => (await this.fuente.codigosAlDia?.()) ?? this.fuente.codigos ?? { codigos: [], criterios: '', generales: [] },

    // Ordenativos del reporte mensual por medidor (pestana Ordenativos y detalle).
    ordenativos: async (body, took) => {
      if (!this.fuente.hayOrdenativos) {
        return { available: false, total: 0, medidores: 0, lecturas: 0, codigos: [], items: [], offset: 0, tookMs: 0 };
      }
      const spec = asSpec(body);
      // La ficha de un medidor (por placa): solo sus ordenativos, si la fuente los tiene sueltos.
      const placaPedida = typeof body['placa'] === 'string' ? body['placa'].trim() : '';
      const sueltos = placaPedida && this.fuente.ordenativosDe ? await this.fuente.ordenativosDe(placaPedida) : null;
      const ords = sueltos ? new Ordenativos(sueltos) : await this.ordenativos();
      const out = ords.query({
        search: spec.search ?? '',
        filters: spec.filters ?? [],
        codes: Array.isArray(body['codes']) ? body['codes'].map(String) : [],
        medidor: typeof body['medidor'] === 'string' ? body['medidor'].trim() : '',
        placa: typeof body['placa'] === 'string' ? body['placa'].trim() : '',
        offset: clampInt(body['offset'], 0, 2 ** 31 - 1, 0),
        // La pantalla pide de a pocos; para exportar se piden hasta 5000 medidores por vez.
        limit: clampInt(body['limit'], 1, 5000, 40),
      });
      // Se abre por placa: el numero puede ser de dos medidores.
      const porPlaca = this.ds.byName.has('placa');
      this.portal ??= new Set(this.ds.byName.get(porPlaca ? 'placa' : 'medidor')?.dict ?? []);
      for (const m of out.items) m.enPortal = this.portal.has(porPlaca ? m.placa : m.medidor);
      return { ...out, tookMs: took() };
    },

    // Los medidores que tuvieron un codigo (en un periodo): quedan como lista en el
    // motor, para filtrar el mapa con { kind: 'lista' } sin mandar miles de placas.
    'lista-ordenativo': async (body) => {
      const codigo = String(body['codigo'] ?? '').trim();
      if (!codigo) throw new HttpError(400, 'Falta el código.');
      if (!this.fuente.hayOrdenativos) throw new HttpError(404, 'La base no tiene los ordenativos del reporte.');
      const desde = fechaDe(body['desde']);
      const hasta = fechaDe(body['hasta']);
      const ords = await this.ordenativos();
      const { placas, lecturas } = ords.placasCon(codigo, desde, hasta);
      const lista = `ordenativo:${codigo}:${desde}:${hasta}`;
      this.engine.listas.set(lista, placas);
      // Desde cuando hay ordenativos: en la pagina web, los enteros son de los ultimos meses (el Mapa lo avisa).
      return { lista, medidores: placas.size, lecturas, desdeDatos: ords.primerDia() };
    },

    // Cuantas veces aparece cada codigo en un periodo (la Consulta de ordenativos).
    'conteo-ordenativos': async (body) => {
      if (!this.fuente.hayOrdenativos) return { veces: {}, lecturas: 0 };
      // Ya contado por dia (la pagina web): no hace falta bajar todos los ordenativos.
      const contado = await this.fuente.conteoOrdenativos?.(fechaDe(body['desde']), fechaDe(body['hasta']));
      if (contado) return contado;
      return (await this.ordenativos()).conteo(fechaDe(body['desde']), fechaDe(body['hasta']));
    },

    // Las fotos de ejemplo de un codigo, de la minuta (la Consulta de ordenativos): las ven todos.
    'fotos-codigo': async (body) => {
      const codigo = String(body['codigo'] ?? '').trim();
      if (!/^\d{1,3}$/.test(codigo)) throw new HttpError(400, 'Falta el código.');
      return { codigo, fotos: (await this.fuente.fotosDe?.(codigo)) ?? [] };
    },

    // Autocompletado del buscador: en que columna esta lo que se escribe.
    suggest: (body, took) => {
      const text = typeof body['text'] === 'string' ? body['text'].slice(0, 500) : '';
      return { suggestions: suggest(this.ds, text, clampInt(body['limit'], 1, 20, 8)), tookMs: took() };
    },

    // Direcciones parecidas a lo escrito ("rivadavia 1200" -> RIVADAVIA 1190, 1215...).
    direcciones: (body, took) => {
      const text = typeof body['text'] === 'string' ? body['text'].slice(0, 200) : '';
      return { ...direccionesParecidas(this.ds, text, clampInt(body['limit'], 1, 50, 10)), tookMs: took() };
    },

    facets: (body, took) => {
      const spec = asSpec(body);
      const col = String(body['col'] ?? '');
      const { rows } = this.engine.resolve(spec);
      const { values, distinct } = this.engine.facets(rows, col, {
        q: typeof body['q'] === 'string' ? body['q'] : '',
        limit: clampInt(body['limit'], 1, 5000, 200),
        offset: clampInt(body['offset'], 0, 2 ** 31 - 1, 0),
        order: body['order'] === 'value' ? 'value' : 'count',
        includeEmpty: body['includeEmpty'] !== false,
      });
      return { col, selected: rows.length, distinct, values, tookMs: took() };
    },

    groups: (body, took) => {
      const spec = asSpec(body);
      const by = String(body['by'] ?? '');
      const cols = Array.isArray(body['cols']) ? body['cols'].map(String) : [];
      const { rows } = this.engine.resolve(spec);
      return { selected: rows.length, groups: this.engine.groups(rows, by, cols), tookMs: took() };
    },

    areas: (body, took) => {
      const spec = asSpec(body);
      const by = String(body['by'] ?? '');
      const cols = Array.isArray(body['cols']) ? body['cols'].map(String) : [];
      const { rows } = this.engine.resolve(spec);
      return { areas: this.engine.areas(rows, this.latName, this.lngName, by, cols), tookMs: took() };
    },

    map: (body, took) => {
      const spec = asSpec(body);
      const { rows } = this.engine.resolve(spec);
      const grid = clampInt(body['grid'], 8, 600, 260);
      const bbox = (body['bbox'] as MapResponse['bounds']) ?? null;
      const d = this.engine.density(rows, this.latName, this.lngName, grid, bbox);
      return { bounds: d.bounds, grid, cells: d.cells, maxCount: d.maxCount, points: d.points, missing: d.missing, tookMs: took() };
    },

    points: (body, took) => {
      const spec = asSpec(body);
      const bbox = body['bbox'] as PointsRequest['bbox'] | undefined;
      if (!bbox || ![bbox.minLat, bbox.maxLat, bbox.minLng, bbox.maxLng].every(Number.isFinite)) {
        throw new HttpError(400, 'Falta el rectángulo (bbox).');
      }
      const limit = clampInt(body['limit'], 1, 20000, 4000);
      const { rows } = this.engine.resolve(spec);
      const colorBy = typeof body['colorBy'] === 'string' ? body['colorBy'] : undefined;
      const g = body['grupos'];
      const grupos = g && typeof g === 'object' && !Array.isArray(g) ? (g as Record<string, string>) : undefined;
      const p = this.engine.pointsIn(rows, this.latName, this.lngName, bbox, limit, colorBy, grupos);
      return { ...p, tookMs: took() };
    },

    row: (body) => {
      const id = clampInt(body['id'], 0, this.ds.rowCount - 1, -1);
      if (id < 0) throw new HttpError(400, 'Fila inválida.');
      return { id, values: this.ds.row(id) };
    },
  };

  /** Lo que se exporta a CSV: las filas de la consulta, en orden, y las columnas pedidas (todas si no se piden). */
  exportar(spec: QuerySpec, soloCols: string[]): { filas: Selection; columnas: Column[] } {
    const columnas = soloCols.length > 0 ? soloCols.map((c) => this.ds.column(c)) : this.ds.columns;
    return { filas: this.engine.resolveSorted(spec).rows, columnas };
  }

  /** El CSV de una exportacion, por bloques de 5000 filas (con BOM, para Excel); con `marca`, quien lo bajo, en la primera linea. */
  *csv(filas: Selection, columnas: Column[], marca = ''): Generator<string> {
    const d = this.ds.delimiter;
    yield '\uFEFF' + (marca ? csvEscape(marca, d) + '\r\n' : '') + columnas.map((c) => csvEscape(c.name, d)).join(d) + '\r\n';
    const CHUNK = 5000;
    for (let i = 0; i < filas.length; ) {
      const end = Math.min(i + CHUNK, filas.length);
      const parts: string[] = [];
      for (; i < end; i++) {
        const r = filas[i]!;
        const line: string[] = [];
        for (const c of columnas) line.push(csvEscape(c.value(r), d));
        parts.push(line.join(d));
      }
      yield parts.join('\r\n') + '\r\n';
    }
  }
}
