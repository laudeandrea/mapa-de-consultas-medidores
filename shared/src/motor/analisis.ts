import type { Dataset } from './dataset.js';
import { HttpError, QueryEngine } from './query.js';
import type { AnalisisRequest, AnalisisResponse, QuerySpec } from '../contrato/tipos.js';

/*
 * Tablas de analisis de medidores.db (las arma server/pipeline/analisis.ts):
 * los dias que se trabajo cada ruta (la ficha de la ruta) y los medidores sin
 * lectura repetida (la vista Reincidentes del Mapa y la ficha). Cada una se
 * carga en memoria la primera vez que se pide (quien usa el motor dice como:
 * del disco en el servidor local, de lo publicado en la pagina web), con el
 * mismo motor de busqueda que la vista principal, y se consulta con busqueda,
 * filtros, orden y conteos por columna.
 *
 * Las de las pestanas que se borraron el 2026-12-21 (precontrol, lectores,
 * jornadas, rendimiento, consumos, errores) ya no se sirven.
 */

export const TABLAS = ['dia_rutas', 'medidores_problema'];

type Cargada = { ds: Dataset; engine: QueryEngine };

export class Analisis {
  private readonly cargas = new Map<string, Promise<Cargada>>();

  constructor(
    /** Las tablas que se pueden consultar: las de la base. */
    readonly tablas: string[],
    private readonly leer: (tabla: string) => Promise<Dataset>,
  ) {}

  private cargar(tabla: string): Promise<Cargada> {
    let p = this.cargas.get(tabla);
    if (!p) {
      p = this.leer(tabla).then((ds) => ({ ds, engine: new QueryEngine(ds) }));
      p.catch(() => this.cargas.delete(tabla));
      this.cargas.set(tabla, p);
    }
    return p;
  }

  async consultar(req: AnalisisRequest): Promise<Omit<AnalisisResponse, 'tookMs'>> {
    if (!this.tablas.includes(req.tabla)) throw new HttpError(404, `No hay una tabla de análisis llamada ${req.tabla}.`);
    const { ds, engine } = await this.cargar(req.tabla);
    const has = (c: string): boolean => ds.byName.has(c);
    // Los filtros que esta tabla no tiene se ignoran.
    const filters = (req.filters ?? []).filter((f) => has(f.col));
    const spec: QuerySpec = { filters, search: req.search ?? '', sort: (req.sort ?? []).filter((s) => has(s.col)) };
    const { rows } = engine.resolveSorted(spec);
    const offset = Math.max(0, req.offset ?? 0);
    const limit = Math.max(1, Math.min(req.limit ?? 100, 5000));
    // Solo las columnas pedidas (las que hay), o todas.
    const elegidas = req.columnas?.length ? req.columnas.filter(has).map((c) => ds.column(c)) : null;
    const filas: string[][] = [];
    for (let i = offset; i < Math.min(rows.length, offset + limit); i++) {
      const r = rows[i]!;
      filas.push(elegidas ? elegidas.map((c) => c.value(r)) : ds.row(r));
    }

    // Conteos por columna, sin su propio filtro: asi se pueden elegir otros valores.
    const facetas: AnalisisResponse['facetas'] = {};
    for (const col of req.facetas ?? []) {
      if (!has(col)) continue;
      const base = engine.filter({ ...spec, filters: filters.filter((f) => f.col !== col), sort: [] });
      facetas[col] = engine.facets(base, col, { limit: 40, order: 'count', includeEmpty: false }).values;
    }
    // Totales de columnas numericas sobre todo lo que cumple.
    const sumas: AnalisisResponse['sumas'] = {};
    for (const col of req.sumar ?? []) {
      if (!has(col)) continue;
      const c = ds.column(col);
      const nums = c.numbers();
      let s = 0;
      for (let i = 0; i < rows.length; i++) {
        const v = nums[c.codes[rows[i]!]!]!;
        if (!Number.isNaN(v)) s += v;
      }
      sumas[col] = s;
    }
    return {
      available: true,
      columnas: (elegidas ?? ds.columns).map((c) => ({ name: c.name, label: c.label })),
      total: rows.length,
      offset,
      filas,
      facetas,
      sumas,
    };
  }
}
