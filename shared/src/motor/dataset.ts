import type { ColumnKind, ColumnMeta, DatasetMeta } from '../contrato/tipos.js';

/*
 * La tabla en memoria, por columnas: cada columna es un diccionario de valores
 * distintos mas un codigo entero por fila. No usa nada de Node: la usan el
 * servidor local (que la llena desde la base o un CSV, ver
 * server/src/datos/fuente-sqlite.ts) y la pagina web (que la arma con lo publicado
 * en Firebase, ver paquete.ts).
 */

/** Arreglo de enteros que crece solo, para no pasar por un `number[]` intermedio (tambien lo usa query.ts). */
export class IntVec {
  private buf: Int32Array;
  length = 0;
  constructor(capacity = 1 << 16) {
    this.buf = new Int32Array(capacity);
  }
  push(v: number): void {
    if (this.length === this.buf.length) {
      const next = new Int32Array(this.buf.length * 2);
      next.set(this.buf);
      this.buf = next;
    }
    this.buf[this.length++] = v;
  }
  /** Una copia del largo justo: lo que se guarda no retiene el buffer de mas. */
  finish(): Int32Array {
    return this.buf.slice(0, this.length);
  }
}

const NUMERIC_RE = /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/;

/** Convierte a numero admitiendo coma decimal. Devuelve NaN si no es un numero. */
export function parseNumeric(value: string): number {
  const s = value.trim();
  if (s === '' || !NUMERIC_RE.test(s)) return NaN;
  return Number(s.replace(',', '.'));
}

const LABELS: Record<string, string> = {
  medidor: 'Medidor',
  placa: 'Placa',
  tipo_medidor: 'Tipo de medidor',
  direccion: 'Dirección',
  partido: 'Partido',
  cliente: 'Cliente',
  nro_cliente: 'Nro. cliente',
  fin_ciclo: 'Fin del ciclo',
  id_ruta: 'ID de asignación',
  orden: 'Secuencia',
  hora_lectura: 'Hora de lectura',
  tipo_actividad: 'Tipo de actividad',
  ultima_lectura: 'Última lectura',
  ultima_vez: 'Última vez',
  cod_zona: 'Cód. zona',
  lector: 'Lector',
  tipo_ruta: 'Tipo de ruta',
  estado_ruta: 'Estado de la ruta',
  estado: 'Estado',
  fecha_lectura: 'Fecha de lectura',
  ubicacion_medidor: 'Ubicación del medidor',
  telemetria: 'Telemetría',
  calle: 'Calle',
  numero: 'Número',
  piso: 'Piso',
  dpto: 'Depto',
  entre_calle_1: 'Entre calle 1',
  entre_calle_2: 'Entre calle 2',
  localidad: 'Localidad',
  ciclo: 'Ciclo',
  recorrido: 'Recorrido',
  ruta: 'Ruta',
  zona: 'Zona',
  tarifa: 'Tarifa',
  latitud: 'Latitud',
  longitud: 'Longitud',
  revision: 'Revisión',
  nota_revision: 'Nota de revisión',
  revisado: 'Revisado',
  legajo: 'Legajo',
  convenio: 'Convenio',
  ingreso: 'Hora de ingreso',
  salida: 'Hora de salida',
  limite_llegada: 'A horario hasta',
  llegada: 'Llegada',
  tarde_min: 'Minutos tarde',
  dias_tarde: 'Días tarde',
  minimo: 'Mínimo',
  jornada: 'Jornada',
  estado_jornada: 'Jornada',
  falta: 'Le faltó',
  pausas: 'Pausas',
  tiempo_pausas: 'Tiempo en pausas',
  detalle_pausas: 'Pausas de más de 30 min',
  jornada_prom: 'Jornada promedio',
  dias_no_cumple: 'Días sin el mínimo',
  dias_con_pausas: 'Días con pausas',
  desvio: 'Desvío',
  desvios_no_informados: 'Desvíos no informados',
  nombre: 'Lecturista',
  dni: 'DNI',
  legajo_distribuidora: 'Legajo distribuidora',
  en_listado: 'En el listado',
  ultimo_dia: 'Último día con lecturas',
};

/**
 * Minusculas y sin acentos ("PÁEZ" -> "paez"), con el mismo largo que el
 * original: asi la busqueda ignora tildes y el cliente puede resaltar la
 * coincidencia en el texto tal cual.
 */
export function fold(value: string): string {
  const lower = value.toLowerCase();
  let i = 0;
  while (i < lower.length && lower.charCodeAt(i) < 0xc0) i++;
  if (i === lower.length) return lower; // lo habitual: sin letras acentuadas
  let out = lower.slice(0, i);
  for (; i < lower.length; i++) {
    const code = lower.charCodeAt(i);
    out += code >= 0xc0 && code <= 0x24f ? lower[i]!.normalize('NFD').charAt(0) : lower[i];
  }
  return out;
}

/** Columnas de estado (de la ruta y del pedido de lectura), que se muestran en castellano. */
const STATUS_COLUMNS = new Set(['estado', 'estado_ruta']);

/**
 * Estado de la API (o de una vista vieja) a castellano. En masculino, porque
 * concuerda con "estado": Completado, Pendiente... Lo que no este en la lista
 * queda tal cual.
 */
const STATUS_LABELS: Record<string, string> = {
  finished: 'Completado',
  completed: 'Completado',
  finalizada: 'Completado',
  finalizado: 'Completado',
  completada: 'Completado',
  completado: 'Completado',
  in_progress: 'En curso',
  en_curso: 'En curso',
  pending: 'Pendiente',
  pendiente: 'Pendiente',
  not_started: 'Sin iniciar',
  sin_iniciar: 'Sin iniciar',
  assigned: 'Asignado',
  asignada: 'Asignado',
  asignado: 'Asignado',
  unassigned: 'Sin asignar',
  sin_asignar: 'Sin asignar',
  paused: 'Pausado',
  pausada: 'Pausado',
  pausado: 'Pausado',
  cancelled: 'Cancelado',
  canceled: 'Cancelado',
  cancelada: 'Cancelado',
  cancelado: 'Cancelado',
  expired: 'Vencido',
  vencida: 'Vencido',
  vencido: 'Vencido',
};

function statusLabel(value: string): string {
  return STATUS_LABELS[fold(value).trim().replace(/[\s-]+/g, '_')] ?? value;
}

function labelFor(name: string): string {
  const known = LABELS[name];
  if (known) return known;
  const spaced = name.replace(/[_-]+/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Los codigos por fila de una columna: de 1 byte si tiene hasta 256 valores
 * distintos (ciclo, zona, estado...), de 2 hasta 65.536 (ruta, orden...) y de
 * 4 si son mas (placa, direccion). Antes eran siempre de 4: con 535 mil
 * medidores, el paquete principal ocupaba 14 MB mas de memoria (2026-11-06).
 */
export type Codigos = Uint8Array | Uint16Array | Int32Array;

/** Codigos vacios (todos 0) para `filas` filas, en el ancho justo para `distintos` valores. */
export function codigosPara(distintos: number, filas: number): Codigos {
  return distintos <= 256 ? new Uint8Array(filas) : distintos <= 65536 ? new Uint16Array(filas) : new Int32Array(filas);
}

/** Los codigos en el ancho justo para `distintos` valores (los mismos si ya lo estan). */
export function angostar(codes: Codigos, distintos: number): Codigos {
  if (distintos <= 256) return codes instanceof Uint8Array ? codes : Uint8Array.from(codes);
  if (distintos <= 65536) return codes instanceof Uint16Array ? codes : Uint16Array.from(codes);
  if (!(codes instanceof Int32Array)) return Int32Array.from(codes);
  // Una vista de un arreglo mas grande (el que crece de a doble al cargar la base en la PC): una copia justa, asi
  // no queda reservado el doble (2026-11-06).
  return codes.byteLength < codes.buffer.byteLength ? codes.slice() : codes;
}

/**
 * Una columna guardada por diccionario: `dict` tiene los valores distintos
 * (siempre con la cadena vacia en la posicion 0) y `codes` un indice por fila.
 *
 * Asi, evaluar "contiene TAL" cuesta una pasada por el diccionario (miles de
 * valores) y no una por fila (cientos de miles).
 */
export class Column {
  readonly label: string;
  kind: ColumnKind = 'text';
  numericRatio = 0;
  min: number | null = null;
  max: number | null = null;
  emptyCount = 0;

  private _lower: string[] | null = null;
  private _numbers: Float64Array | null = null;
  private _counts: Int32Array | null = null;
  private _rank: Int32Array | null = null;
  private _blanks: Uint8Array | null = null;

  readonly codes: Codigos;

  /**
   * El diccionario se armo pegando partes (las direcciones del paquete: la
   * calle, el numero y lo que sigue). El navegador guarda cada pegado con sus
   * piezas y, al buscar, ademas una copia entera: se rearma de una vez como
   * textos simples al preparar la busqueda (lower), en un rato libre y no al
   * arrancar. Con las 362 mil direcciones, 8,5 MB menos (2026-11-06).
   */
  aplanar = false;

  constructor(
    readonly name: string,
    readonly index: number,
    readonly dict: string[],
    codes: Codigos,
  ) {
    this.label = labelFor(name);
    this.codes = angostar(codes, dict.length);
  }

  get rows(): number {
    return this.codes.length;
  }

  /** Cantidad de valores distintos sin contar el vacio. */
  get distinct(): number {
    return this.dict.length - 1;
  }

  value(row: number): string {
    return this.dict[this.codes[row]!]!;
  }

  /** Diccionario en minusculas y sin acentos, para buscar sin distinguir ni una cosa ni la otra. */
  /** Rearma el diccionario como textos simples, si se armo pegando partes (ver aplanar). */
  aplanarYa(): void {
    if (!this.aplanar) return;
    // Pasados por JSON quedan como textos simples; el mismo arreglo, con los mismos valores.
    const planos = JSON.parse(JSON.stringify(this.dict)) as string[];
    for (let i = 0; i < planos.length; i++) this.dict[i] = planos[i]!;
    this.aplanar = false;
  }

  lower(): string[] {
    if (!this._lower) {
      this.aplanarYa();
      const out = this.dict.map(fold);
      // Si no cambio ninguno (placas, numeros, fechas), el mismo diccionario: en el navegador, unos MB menos por columna.
      this._lower = out.every((v, i) => v === this.dict[i]) ? this.dict : out;
    }
    return this._lower;
  }

  /** Cuantas filas tiene cada valor del diccionario (en todo el archivo). */
  counts(): Int32Array {
    if (!this._counts) {
      const out = new Int32Array(this.dict.length);
      for (let i = 0; i < this.codes.length; i++) out[this.codes[i]!]!++;
      this._counts = out;
    }
    return this._counts;
  }

  /** Valor numerico de cada entrada del diccionario (NaN si no aplica). */
  numbers(): Float64Array {
    if (!this._numbers) {
      const out = new Float64Array(this.dict.length);
      for (let i = 0; i < this.dict.length; i++) out[i] = parseNumeric(this.dict[i]!);
      out[0] = NaN;
      this._numbers = out;
    }
    return this._numbers;
  }

  /**
   * Marca los valores que al ordenar deben ir siempre al final: el vacio y,
   * en una columna numerica, lo que no es un numero (por ejemplo "156*").
   * Sin esto, al ordenar de mayor a menor esos valores encabezarian la tabla.
   */
  blanks(): Uint8Array {
    if (!this._blanks) {
      const out = new Uint8Array(this.dict.length);
      out[0] = 1;
      if (this.numericRatio >= 0.95) {
        const nums = this.numbers();
        for (let i = 1; i < this.dict.length; i++) if (Number.isNaN(nums[i]!)) out[i] = 1;
      }
      this._blanks = out;
    }
    return this._blanks;
  }

  /**
   * Posicion de cada codigo en el orden de la columna. Se calcula una sola vez
   * y queda cacheada; ordenar filas pasa a ser comparar enteros.
   */
  rank(): Int32Array {
    if (this._rank) return this._rank;
    const n = this.dict.length;
    const arr: number[] = new Array(n);
    for (let i = 0; i < n; i++) arr[i] = i;
    const dict = this.dict;

    if (this.numericRatio >= 0.95) {
      const nums = this.numbers();
      arr.sort((a, b) => {
        const na = nums[a]!;
        const nb = nums[b]!;
        const aNaN = Number.isNaN(na);
        const bNaN = Number.isNaN(nb);
        if (aNaN || bNaN) {
          if (aNaN && bNaN) return dict[a]! < dict[b]! ? -1 : dict[a]! > dict[b]! ? 1 : 0;
          return aNaN ? 1 : -1;
        }
        return na - nb;
      });
    } else if (n <= 100000) {
      // Orden natural en castellano: respeta acentos y numeros embebidos.
      const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'variant' });
      arr.sort((a, b) => collator.compare(dict[a]!, dict[b]!));
    } else {
      // Diccionarios enormes: comparacion simple, la unica barata a esta escala.
      arr.sort((a, b) => (dict[a]! < dict[b]! ? -1 : dict[a]! > dict[b]! ? 1 : 0));
    }

    const rank = new Int32Array(n);
    for (let i = 0; i < n; i++) rank[arr[i]!] = i;
    this._rank = rank;
    return rank;
  }

  meta(): ColumnMeta {
    return {
      name: this.name,
      index: this.index,
      label: this.label,
      kind: this.kind,
      distinct: this.distinct,
      empty: this.emptyCount,
      numericRatio: this.numericRatio,
      min: this.min,
      max: this.max,
    };
  }
}

export const SMALL_DICT_LIMIT = 300;

export class Dataset {
  readonly byName = new Map<string, Column>();
  /**
   * Forma de cada ruta: numero de ruta -> contornos [lat, lng, ...]. La armada
   * con sus medidores (tabla `zonas_rutas`, server/pipeline/zonas-rutas.ts) o,
   * si no tiene, la del mapa de My Maps (tabla `zonas`, bajar-zonas.ts). Los
   * contornos de una ruta se cuentan juntos: uno adentro de otro es un hueco.
   */
  routeShapes = new Map<string, number[][]>();
  /**
   * Solo las de My Maps (tabla `zonas`), para el paquete de la pagina web en el
   * formato de antes (`zonas`): la pagina de antes del 2026-11-16 no lee las
   * calculadas (`zonasD`) y asi sigue dibujando lo de siempre hasta que se
   * actualiza. Solo la llena la PC al leer la base.
   */
  routeShapesMapa: Map<string, number[][]> | null = null;

  constructor(
    readonly path: string,
    readonly delimiter: string,
    readonly columns: Column[],
    readonly rowCount: number,
    readonly fileSize: number,
    readonly loadMs: number,
    readonly loadedAt: Date,
    readonly warnings: string[],
  ) {
    for (const c of columns) this.byName.set(c.name, c);
  }

  column(name: string): Column {
    const c = this.byName.get(name);
    if (!c) throw new Error(`Columna desconocida: ${name}`);
    return c;
  }

  row(index: number): string[] {
    return this.columns.map((c) => c.value(index));
  }

  meta(): DatasetMeta {
    return {
      file: this.path.split(/[\\/]/).pop() ?? this.path,
      fileSize: this.fileSize,
      rows: this.rowCount,
      loadedAt: this.loadedAt.toISOString(),
      loadMs: this.loadMs,
      columns: this.columns.map((c) => c.meta()),
      smallDictLimit: SMALL_DICT_LIMIT,
    };
  }
}

/**
 * Arma las columnas fila por fila: cada una es un diccionario de valores
 * distintos mas un codigo entero por fila. Lo usan la carga de CSV y la de
 * SQLite del servidor, y la pagina web para las tablas que se revisan a mano.
 */
export class Builder {
  private header: string[] = [];
  private dicts: Map<string, number>[] = [];
  private values: string[][] = [];
  private codes: IntVec[] = [];
  private ncols = 0;
  private rowCount = 0;
  private ragged = 0;
  /** Columnas cuyos valores se pasan a castellano al cargar (ver STATUS_LABELS). */
  private status: boolean[] = [];

  constructor(private readonly onProgress?: (rows: number) => void) {}

  setHeader(names: string[]): void {
    const raw = names.map((h, i) => {
      const clean = h.trim();
      return clean === '' ? `columna_${i + 1}` : clean;
    });
    // Evita nombres repetidos en el encabezado.
    const seen = new Map<string, number>();
    this.header = raw.map((h) => {
      const n = seen.get(h) ?? 0;
      seen.set(h, n + 1);
      return n === 0 ? h : `${h}_${n + 1}`;
    });
    this.ncols = this.header.length;
    this.status = this.header.map((h) => STATUS_COLUMNS.has(h));
    this.dicts = this.header.map(() => new Map<string, number>([['', 0]]));
    this.values = this.header.map(() => ['']);
    this.codes = this.header.map(() => new IntVec());
  }

  addRow(row: string[]): void {
    const ncols = this.ncols;
    if (row.length !== ncols) this.ragged++;
    for (let c = 0; c < ncols; c++) {
      const raw = c < row.length ? row[c]! : '';
      let v = raw.length > 0 && (raw.charCodeAt(0) === 32 || raw.charCodeAt(raw.length - 1) === 32)
        ? raw.trim()
        : raw;
      if (this.status[c] && v !== '') v = statusLabel(v);
      const dict = this.dicts[c]!;
      let code = dict.get(v);
      if (code === undefined) {
        code = this.values[c]!.length;
        dict.set(v, code);
        this.values[c]!.push(v);
      }
      this.codes[c]!.push(code);
    }
    this.rowCount++;
    if (this.onProgress && this.rowCount % 100000 === 0) this.onProgress(this.rowCount);
  }

  finish(): { cols: Column[]; rowCount: number; warnings: string[] } {
    if (this.ncols === 0) throw new Error('El archivo no tiene ninguna fila.');
    const warnings: string[] = [];
    if (this.ragged > 0) {
      warnings.push(
        `${this.ragged} fila(s) con distinta cantidad de columnas que el encabezado (se completaron con vacío).`,
      );
    }
    const cols = this.header.map((name, i) => {
      const col = new Column(name, i, this.values[i]!, this.codes[i]!.finish());
      describe(col);
      return col;
    });
    // Los diccionarios de construccion ya no hacen falta: liberan mucha memoria.
    this.dicts.length = 0;
    return { cols, rowCount: this.rowCount, warnings };
  }
}

/** Completa tipo, proporcion numerica, rango y conteo de vacios de una columna. */
/** Lo que describe() calcula leyendo cada valor distinto: el paquete lo trae hecho. */
export interface Descripcion {
  numericRatio: number;
  min: number | null;
  max: number | null;
}

export function describe(col: Column, sabido?: Descripcion): void {
  if (sabido) {
    // Ya calculado (al publicar el paquete): no hace falta leer cada valor.
    col.numericRatio = sabido.numericRatio;
    col.min = sabido.min;
    col.max = sabido.max;
  } else {
    const n = col.dict.length;
    let numeric = 0;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 1; i < n; i++) {
      const v = parseNumeric(col.dict[i]!);
      if (!Number.isNaN(v)) {
        numeric++;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    const distinct = n - 1;
    col.numericRatio = distinct === 0 ? 0 : numeric / distinct;
    if (numeric > 0) {
      col.min = min;
      col.max = max;
    }
  }

  const name = col.name.toLowerCase();
  const isGeo = /^(lat|latitud|latitude|lon|lng|long|longitud|longitude)$/.test(name);
  col.kind = isGeo ? 'geo' : col.numericRatio >= 0.95 ? 'number' : 'text';

  let empty = 0;
  const codes = col.codes;
  for (let i = 0; i < codes.length; i++) if (codes[i] === 0) empty++;
  col.emptyCount = empty;
}
