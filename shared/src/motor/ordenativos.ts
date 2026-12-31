import type { Dataset } from './dataset.js';
import { QueryEngine } from './query.js';
import type { Selection } from './query.js';
import type { Filter, OrdLectura, OrdMedidor, OrdenativosResponse, QuerySpec } from '../contrato/tipos.js';

/*
 * Ordenativos del reporte mensual, por medidor. Salen de la tabla
 * `ordenativos` de medidores.db (la arma server/pipeline/ordenativos.ts al importar
 * un reporte): una fila por codigo de cada lectura. Se cargan en memoria la
 * primera vez que se piden (del disco en el servidor local, de lo publicado en
 * la pagina web), con el mismo motor de busqueda que la vista principal, y se
 * devuelven agrupados: cada medidor con sus lecturas de la mas nueva a la mas
 * vieja y los ordenativos de cada una. Los medidores van del que tuvo la
 * lectura mas reciente al que la tuvo hace mas tiempo.
 */

export const TABLA = 'ordenativos';

/** De la lectura mas nueva a la mas vieja; dentro de cada una, por codigo. */
const ORDEN: NonNullable<QuerySpec['sort']> = [
  { col: 'fecha_lectura', dir: 'desc' },
  { col: 'hora_lectura', dir: 'desc' },
  { col: 'medidor', dir: 'asc' },
  { col: 'ordenativo', dir: 'asc' },
];

export interface OrdenativosQuery {
  search: string;
  filters: Filter[];
  /** Solo estos codigos (vacio: todos). */
  codes: string[];
  /** Un solo medidor, exacto (para el detalle): ignora la busqueda y los filtros. */
  medidor: string;
  /** Mejor que el numero: la placa completa (el numero puede ser de dos medidores). */
  placa: string;
  offset: number;
  limit: number;
}

interface Grouped {
  rows: Selection;
  /** Codigo de cada medidor en el diccionario de la columna, en el orden en que se muestran. */
  meters: Int32Array;
  readings: number;
}

export class Ordenativos {
  private readonly engine: QueryEngine;
  private readonly grouped = new Map<string, Grouped>();

  constructor(readonly ds: Dataset) {
    this.engine = new QueryEngine(ds);
  }

  /** El periodo (AAAA-MM-DD, inclusive) como filtro de la fecha de la lectura; sin fechas, ninguno. */
  private periodo(desde: string, hasta: string): Filter[] {
    return desde || hasta ? [{ col: 'fecha_lectura', kind: 'fecha', desde, hasta }] : [];
  }

  /** Los medidores (placas) que tuvieron un codigo en el periodo, y en cuantas lecturas aparece. */
  placasCon(codigo: string, desde: string, hasta: string): { placas: Set<string>; lecturas: number } {
    const sel = this.engine.filter({ filters: [{ col: 'ordenativo', kind: 'in', values: [codigo] }, ...this.periodo(desde, hasta)], search: '' });
    const col = this.ds.column(this.ds.byName.has('placa') ? 'placa' : 'medidor');
    const placas = new Set<string>();
    for (let i = 0; i < sel.length; i++) placas.add(col.dict[col.codes[sel[i]!]!]!);
    placas.delete('');
    return { placas, lecturas: sel.length };
  }

  private primero: string | null = null;

  /** El primer dia (AAAA-MM-DD) con ordenativos cargados; '' si no hay. Se mira el diccionario, no las filas. */
  primerDia(): string {
    if (this.primero === null) {
      let min = '';
      if (this.ds.byName.has('fecha_lectura')) {
        for (const v of this.ds.column('fecha_lectura').dict) {
          const dia = v.slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(dia) && (!min || dia < min)) min = dia;
        }
      }
      this.primero = min;
    }
    return this.primero;
  }

  /** Cuantas veces aparece cada codigo en el periodo (como la cuenta del catalogo, pero de esas fechas). */
  conteo(desde: string, hasta: string): { veces: Record<string, number>; lecturas: number } {
    const sel = this.engine.filter({ filters: this.periodo(desde, hasta), search: '' });
    const { values } = this.engine.facets(sel, 'ordenativo', { limit: 100000, order: 'count', includeEmpty: false });
    return { veces: Object.fromEntries(values.map((v) => [v.value, v.count])), lecturas: sel.length };
  }

  query(q: OrdenativosQuery): Omit<OrdenativosResponse, 'tookMs'> {
    const has = (col: string): boolean => this.ds.byName.has(col);
    const base: QuerySpec = q.placa
      ? { filters: [{ col: 'placa', kind: 'in', values: [q.placa] }], search: '', sort: [] }
      : q.medidor
        ? { filters: [{ col: 'medidor', kind: 'in', values: [q.medidor] }], search: '', sort: [] }
        : { filters: q.filters.filter((f) => has(f.col)), search: q.search, sort: [] };

    // Los codigos mas comunes, sin el filtro de codigo: para poder elegir otros.
    const codigos = this.engine.facets(this.engine.filter(base), 'ordenativo', {
      limit: 15,
      order: 'count',
      includeEmpty: false,
    }).values;

    const spec: QuerySpec = {
      ...base,
      filters: q.codes.length ? [...(base.filters ?? []), { col: 'ordenativo', kind: 'in', values: q.codes }] : (base.filters ?? []),
      sort: ORDEN,
    };
    const g = this.group(spec);
    const page = g.meters.subarray(q.offset, q.offset + q.limit);
    return {
      available: true,
      total: g.rows.length,
      medidores: g.meters.length,
      lecturas: g.readings,
      codigos,
      items: this.build(g.rows, page),
      offset: q.offset,
    };
  }

  /** Medidores en orden (el de la lectura mas reciente primero) y cuantas lecturas hay. */
  private group(spec: QuerySpec): Grouped {
    const key = JSON.stringify(spec);
    const hit = this.grouped.get(key);
    if (hit) return hit;

    const rows = this.engine.resolveSorted(spec).rows;
    const med = this.ds.column('medidor').codes;
    const fecha = this.ds.column('fecha_lectura').codes;
    const hora = this.ds.column('hora_lectura').codes;
    const seen = new Uint8Array(this.ds.column('medidor').dict.length);
    const meters: number[] = [];
    let readings = 0;
    let prev = -1;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      const m = med[r]!;
      if (!seen[m]) {
        seen[m] = 1;
        meters.push(m);
      }
      // Las filas de una misma lectura quedan juntas (el codigo es el ultimo criterio del orden).
      if (prev < 0 || med[prev] !== m || fecha[prev] !== fecha[r] || hora[prev] !== hora[r]) readings++;
      prev = r;
    }
    const out = { rows, meters: Int32Array.from(meters), readings };
    // Pocas consultas distintas a la vez: la busqueda actual y el detalle de algun medidor.
    if (this.grouped.size >= 8) this.grouped.delete(this.grouped.keys().next().value!);
    this.grouped.set(key, out);
    return out;
  }

  /** Arma cada medidor de la pagina con sus lecturas y ordenativos. */
  private build(rows: Selection, page: Int32Array): OrdMedidor[] {
    const medCol = this.ds.column('medidor');
    const slot = new Map<number, OrdMedidor>();
    const out: OrdMedidor[] = [];
    const get = (name: string, r: number): string => (this.ds.byName.has(name) ? this.ds.column(name).value(r) : '');
    for (const code of page) {
      const m: OrdMedidor = { medidor: medCol.dict[code]!, placa: '', direccion: '', partido: '', ruta: '', secuencia: '', ciclo: '', zona: '', lecturas: [] };
      slot.set(code, m);
      out.push(m);
    }
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      const m = slot.get(medCol.codes[r]!);
      if (!m) continue;
      const fecha = get('fecha_lectura', r);
      const hora = get('hora_lectura', r);
      let last: OrdLectura | undefined = m.lecturas[m.lecturas.length - 1];
      if (!last || last.fecha !== fecha || last.hora !== hora) {
        last = { fecha, hora, lector: get('lector', r), actividad: get('tipo_actividad', r), items: [] };
        m.lecturas.push(last);
        // Los datos del medidor, de su lectura mas reciente.
        if (m.lecturas.length === 1) {
          m.placa = get('placa', r);
          m.direccion = get('direccion', r);
          m.partido = get('partido', r);
          m.ruta = get('ruta', r);
          m.secuencia = get('secuencia', r);
          m.ciclo = get('ciclo', r);
          m.zona = get('zona', r);
        }
      }
      last.items.push({ ordenativo: get('ordenativo', r), descripcion: get('descripcion', r), detalle: get('detalle', r) });
    }
    return out;
  }
}
