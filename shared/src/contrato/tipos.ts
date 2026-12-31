/**
 * Los pedidos y las respuestas de la API, compartidos entre el servidor (la
 * PC) y la pagina (el navegador). Que ruta lleva cada uno esta en rutas.ts.
 * Este archivo es solo de tipos: se importa siempre con `import type`, por lo
 * que no genera codigo en tiempo de ejecucion.
 */

export type ColumnKind = 'text' | 'number' | 'geo';

export interface ColumnMeta {
  /** Nombre tal cual aparece en el encabezado del CSV. */
  name: string;
  /** Posicion de la columna en el archivo y en las filas devueltas. */
  index: number;
  /** Etiqueta legible para la interfaz. */
  label: string;
  kind: ColumnKind;
  /** Cantidad de valores distintos no vacios. */
  distinct: number;
  /** Cantidad de filas con el campo vacio. */
  empty: number;
  /** Proporcion de valores distintos que son numeros (0..1). */
  numericRatio: number;
  /** Minimo y maximo numericos, si la columna es interpretable como numero. */
  min: number | null;
  max: number | null;
}

export interface DatasetMeta {
  file: string;
  fileSize: number;
  rows: number;
  loadedAt: string;
  loadMs: number;
  columns: ColumnMeta[];
  /** Columnas con pocos valores distintos: la UI las muestra como lista de casillas. */
  smallDictLimit: number;
}

/** Lo que responde /api/meta: la vista principal y lo que hay para consultar. */
export interface Meta extends DatasetMeta {
  delimiter: string;
  warnings: string[];
  lat: string;
  lng: string;
  /** La base tiene los ordenativos del reporte mensual (npm run importar). */
  ordenativos?: boolean;
  /** La base tiene el catalogo de codigos de ordenativos (npm run codigos). */
  codigos?: boolean;
  /** Tablas de analisis que tiene la base (dia_rutas, precontrol, lectores...). */
  analisis?: string[];
  /** En la pagina web: cuando se publicaron los datos (ISO). */
  publicado?: string;
  /** Hasta cuando llegan los datos: la lectura mas nueva o la ultima corrida del extractor (ISO; AAAA-MM-DD si solo se sabe el dia). */
  datosAl?: string | null;
}

export type TextOp = 'contains' | 'equals' | 'starts' | 'ends' | 'regex';

export type Filter =
  | { col: string; kind: 'in'; values: string[]; negate?: boolean }
  | { col: string; kind: 'text'; op: TextOp; value: string; caseSensitive?: boolean; negate?: boolean }
  | { col: string; kind: 'range'; min?: number | null; max?: number | null }
  | { col: string; kind: 'empty'; only: 'empty' | 'filled' }
  /** El dia del valor (sus primeros 10 caracteres, AAAA-MM-DD) entre desde y hasta, inclusive; sin uno de los dos, sin limite. */
  | { col: string; kind: 'fecha'; desde?: string; hasta?: string }
  /** Los valores de una lista guardada en el motor (los medidores con un ordenativo, por ejemplo): ver /api/lista-ordenativo. */
  | { col: string; kind: 'lista'; lista: string };

export interface SortSpec {
  col: string;
  dir: 'asc' | 'desc';
}

/**
 * Deja solo las filas de los grupos (por ejemplo, cada asignacion: ruta +
 * ciclo + tipo) que tienen al menos una fila que cumple alguna de las
 * condiciones de `any`. Asi entran todos los medidores de una ruta aunque la
 * condicion la cumplan solo algunos. Con `none`, ademas, se descartan los
 * grupos que tienen alguna fila que cumple alguna de esas condiciones. Con `by`
 * vacio cada fila va sola: queda si cumple alguna condicion (un "o" entre filtros).
 */
export interface ScopeSpec {
  by: string[];
  any: Filter[];
  none?: Filter[];
}

export interface QuerySpec {
  filters?: Filter[];
  scope?: ScopeSpec | null;
  /**
   * Busqueda global: cada palabra tiene que aparecer en alguna columna, sin
   * distinguir mayusculas ni acentos. Admite "frases entre comillas" y
   * `columna:valor` para buscar en una sola columna.
   */
  search?: string;
  sort?: SortSpec[];
}

export interface RowsRequest extends QuerySpec {
  offset: number;
  limit: number;
}

export interface RowsResponse {
  total: number;
  offset: number;
  /** Filas como arreglos de strings, en el orden de `DatasetMeta.columns`. */
  rows: string[][];
  /** Indice original (0-based) de cada fila dentro del CSV. */
  rowIds: number[];
  tookMs: number;
}

/** Una fila de la vista principal, por su numero (el de `RowsResponse.rowIds`). */
export interface RowRequest {
  id: number;
}

export interface RowResponse {
  id: number;
  /** Los valores, en el orden de `DatasetMeta.columns`. */
  values: string[];
}

export interface FacetsRequest extends QuerySpec {
  col: string;
  /** Filtra los valores listados por subcadena. */
  q?: string;
  limit?: number;
  offset?: number;
  order?: 'count' | 'value';
  /** Incluir el conteo de vacios como una entrada mas. */
  includeEmpty?: boolean;
}

export interface FacetValue {
  value: string;
  count: number;
}

/** Un ordenativo de una lectura: el codigo y sus datos ("situacion detectada: Industrial"). */
export interface OrdItem {
  ordenativo: string;
  /** Que significa el codigo, del catalogo ('' si no esta). */
  descripcion: string;
  detalle: string;
}

/** Consulta a una tabla de analisis (dia a dia, precontrol, lectores...). */
export interface AnalisisRequest extends QuerySpec {
  tabla: string;
  offset?: number;
  limit?: number;
  /** Columnas de las que se quieren los valores mas comunes (para las fichas de arriba). */
  facetas?: string[];
  /** Columnas numericas a sumar sobre todo lo que cumple (para los totales de la franja). */
  sumar?: string[];
  /**
   * Solo estas columnas en las filas (en este orden; las que la tabla no
   * tiene, no). Sin esto, todas. Las marcas del mapa leen asi dos columnas de
   * miles de filas al arrancar, sin pasar las demas al hilo de la pagina.
   */
  columnas?: string[];
}

export interface AnalisisResponse {
  /** La base tiene esa tabla (se armo con npm run importar o npm run extraer). */
  available: boolean;
  columnas: Array<{ name: string; label: string }>;
  total: number;
  offset: number;
  /** Las filas de la pagina, con los valores en el orden de `columnas`. */
  filas: string[][];
  facetas: Record<string, FacetValue[]>;
  sumas: Record<string, number>;
  tookMs: number;
}

/**
 * Un cambio de ruta o de secuencia hecho a mano por un admin (el usuario,
 * 2026-11-16: medidores mal secuenciados o seccionados por la distribuidora). Ver
 * reglas/cambios.ts.
 */
export interface CambioRuta {
  placa: string;
  ruta: string;
  /** La secuencia nueva (null: queda la que tenia). */
  secuencia: number | null;
  nota: string;
  /** Quien lo hizo: el mail, o "PC". */
  usuario: string;
  /** Cuando (ISO). */
  cuando: string;
  /** Lo que tenia el padron al hacerlo. */
  rutaAntes: string;
  secuenciaAntes: number | null;
  /** Deshecho: queda guardado; el padron vuelve a lo del portal y el reporte. */
  deshecho: boolean;
}

export interface CambioRutaRequest {
  placa: string;
  ruta: string;
  secuencia: number | null;
  nota?: string;
  rutaAntes?: string;
  secuenciaAntes?: number | null;
  /** Deshace el cambio que tenga el medidor (ruta y secuencia no cuentan). */
  deshacer?: boolean;
}

export interface CambioRutaVerRequest {
  placa: string;
}

export interface CambioRutaResponse {
  /** El cambio del medidor (null: no tiene). */
  cambio: CambioRuta | null;
  /** Ya esta en el padron (en la PC se ve al Recargar). */
  aplicado: boolean;
}

/** Un codigo del catalogo de ordenativos (la planilla y la minuta juntas). */
export interface CodigoOrdenativo {
  codigo: string;
  /** De la planilla ("anomalias ord"). */
  descripcion: string;
  /** Titulo en la minuta de controles de calidad. */
  titulo: string;
  /** Texto de la minuta: uso, procedimiento, multa... (un parrafo por linea; "• " al principio es un item). */
  texto: string;
  /** 'planilla', 'minuta', 'planilla y minuta' o 'agregado' ('' si solo aparece en el reporte). */
  fuente: string;
  /** Criterios que no estan en la planilla ni en la minuta, agregados a mano (criterios-agregados.json). */
  agregados: CriterioAgregado[];
  /** Cuantas veces aparece en los ordenativos del reporte importado. */
  veces: number;
  /** Cuantas fotos de ejemplo tiene en la minuta (se piden con fotos-codigo; lo publicado antes no lo dice). */
  fotos?: number;
  /**
   * Cuantas de esas fotos son dibujos explicativos del manual de procedimiento (grupo DIBUJO_EXPLICATIVO). Del
   * 2026-12-03 al 2026-12-08 la ficha de cada medidor los mostraba todos; hoy solo la pestana Ordenativos, entre las
   * fotos de cada codigo. Lo publicado antes no lo dice.
   */
  dibujos?: number;
  /**
   * Por que ya no se usa (correcciones-codigos.json, "noVigentes"; el usuario, 2026-10-14: las campañas de la distribuidora
   * terminadas, el 900 y el 999). No va en la lista de Ordenativos; donde aparece, su nombre dice "(ya no vigente)".
   */
  noVigente?: string;
  /** El texto es el del manual de procedimiento (CodigosResponse.manual), no el de la minuta. */
  deManual?: boolean;
}

/** Un criterio agregado a mano: titulo, texto (como el de la minuta) y de donde sale. */
export interface CriterioAgregado {
  titulo: string;
  texto: string;
  fuente: string;
  /** En un criterio general: los codigos con los que suele ir (por ejemplo, el 52). */
  relacionados?: string[];
}

export interface CodigosResponse {
  codigos: CodigoOrdenativo[];
  /** Criterios generales de la minuta (un parrafo por linea). */
  criterios: string;
  /** Criterios generales agregados a mano (no son de ningun codigo). */
  generales: CriterioAgregado[];
  /** De que manual de procedimiento salen los textos de los codigos con deManual ("Manual de procedimiento de lectura v1.2"). */
  manual?: string;
  /** El glosario del manual: siglas y terminos, en orden alfabetico. */
  glosario?: Array<{ termino: string; definicion: string }>;
}

/** Una lectura del reporte mensual con sus ordenativos. */
export interface OrdLectura {
  fecha: string;
  hora: string;
  lector: string;
  actividad: string;
  items: OrdItem[];
}

/** Un medidor con su historial de ordenativos, de la lectura mas nueva a la mas vieja. */
export interface OrdMedidor {
  medidor: string;
  placa: string;
  direccion: string;
  partido: string;
  ruta: string;
  secuencia: string;
  ciclo: string;
  zona: string;
  /** Esta en la vista principal: se pueden abrir todos sus datos. */
  enPortal?: boolean;
  lecturas: OrdLectura[];
}

export interface OrdenativosRequest extends QuerySpec {
  /** Solo estos codigos de ordenativo (vacio: todos). */
  codes?: string[];
  /** Un solo medidor (el detalle): ignora la busqueda y los filtros. */
  medidor?: string;
  /** Mejor que el numero: la placa completa (el numero puede ser de dos medidores). */
  placa?: string;
  offset?: number;
  limit?: number;
}

export interface OrdenativosResponse {
  /** Hay ordenativos en la base (se importo algun reporte mensual). */
  available: boolean;
  /** Ordenativos, medidores y lecturas que cumplen la busqueda y los codigos elegidos. */
  total: number;
  medidores: number;
  lecturas: number;
  /** Los codigos mas comunes con la busqueda, sin el filtro de codigo. */
  codigos: FacetValue[];
  /** La pagina de medidores pedida. */
  items: OrdMedidor[];
  offset: number;
  tookMs: number;
}

/** Una sugerencia del autocompletado del buscador. */
export interface Suggestion {
  /**
   * Un valor de una columna, la columna sola (para seguir escribiendo el
   * valor) o todas las direcciones cercanas a la escrita (`valores`).
   */
  kind: 'valor' | 'columna' | 'cercanas';
  col: string;
  label: string;
  /** Valor sugerido ('' si se sugiere la columna). */
  value: string;
  /** Filas con ese valor, en todo el archivo. */
  count: number;
  /** Texto que va en el buscador en lugar de lo escrito desde `from` hasta el final. */
  insert: string;
  from: number;
  /** Lo escrito que coincide, en minusculas y sin acentos (para resaltarlo). */
  typed: string;
  /** Para un medidor o una placa: donde esta (y, si el numero es de varios, cuales son). */
  detalle?: string;
  /** Con 'cercanas': las direcciones, para filtrar la Lista con ellas. */
  valores?: string[];
}

/** Lo que se esta escribiendo en el buscador (hasta 500 letras). */
export interface SuggestRequest {
  text: string;
  /** Cuantas sugerencias, como mucho (1 a 20; 8 si no se dice). */
  limit?: number;
}

export interface SuggestResponse {
  suggestions: Suggestion[];
  tookMs: number;
}

/** Una direccion parecida a la buscada ("rivadavia 1200" -> RIVADAVIA 1190). */
export interface DireccionParecida {
  direccion: string;
  /** Donde queda (las localidades de sus medidores). */
  localidad: string;
  medidores: number;
  /** Cuantos numeros de diferencia con la altura buscada (null sin altura). */
  diferencia: number | null;
}

/** Una direccion escrita ("rivadavia 1200"), hasta 200 letras. */
export interface DireccionesRequest {
  text: string;
  /** Cuantas direcciones parecidas, como mucho (1 a 50; 10 si no se dice). */
  limit?: number;
}

export interface DireccionesResponse {
  /** Las mas parecidas, de la mas cercana a la mas lejana. */
  items: DireccionParecida[];
  /** Todas las que estan cerca (hasta 500), para filtrar la Lista con ellas. */
  valores: string[];
  /** Medidores en todas esas direcciones. */
  total: number;
  /** Donde empieza la direccion en lo escrito (lo anterior es otra busqueda). */
  desde: number;
  altura: number | null;
  tookMs: number;
}

export interface FacetsResponse {
  col: string;
  /** Total de filas consideradas (el conjunto filtrado). */
  selected: number;
  /** Cantidad de valores distintos que cumplen `q`. */
  distinct: number;
  values: FacetValue[];
  tookMs: number;
}

export interface MapRequest extends QuerySpec {
  /** Ancho y alto de la grilla de densidad. */
  grid?: number;
  bbox?: { minLat: number; maxLat: number; minLng: number; maxLng: number } | null;
}

export interface MapResponse {
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number } | null;
  grid: number;
  /** Celdas no vacias, aplanadas como [x, y, cantidad, ...]. */
  cells: number[];
  maxCount: number;
  points: number;
  /** Filas del conjunto sin coordenadas validas. */
  missing: number;
  tookMs: number;
}

export interface PointsRequest extends QuerySpec {
  bbox: { minLat: number; maxLat: number; minLng: number; maxLng: number };
  /** Maximo de puntos a devolver; si hay mas, `points` viene en null. */
  limit?: number;
  /** Columna por la que se colorean los puntos (por ejemplo, el estado de la ruta). */
  colorBy?: string;
  /**
   * Con `colorBy`: la categoria de cada valor de esa columna (por ejemplo,
   * placa -> "Multable"); los que no estan quedan sin categoria ('').
   */
  grupos?: Record<string, string>;
}

export interface PointsResponse {
  /** Puntos aplanados como [lat, lng, fila, ...], o null si superan el limite. */
  points: number[] | null;
  /** Puntos dentro del rectangulo (si se paso el limite, cuenta hasta ahi). */
  count: number;
  /** Con `colorBy`: la categoria de cada punto, como indice en `categories`. */
  cats?: number[];
  categories?: string[];
  tookMs: number;
}

export interface GroupsRequest extends QuerySpec {
  /** Columna por la que se agrupa (por ejemplo, la ruta). */
  by: string;
  /** Columnas de las que se informa el valor mas frecuente de cada grupo. */
  cols: string[];
}

export interface GroupsResponse {
  /** Filas del conjunto filtrado. */
  selected: number;
  groups: Array<{ key: string; count: number; values: string[] }>;
  tookMs: number;
}

export interface AreasRequest extends QuerySpec {
  /** Columna que define cada zona (por ejemplo, la ruta). */
  by: string;
  /** Columnas de las que se informa el valor mas frecuente de cada zona. */
  cols: string[];
}

export interface Area {
  key: string;
  /** Filas de la zona (con o sin coordenadas). */
  count: number;
  /** Valor mas frecuente de cada columna pedida, en el mismo orden. */
  values: string[];
  /** Contornos, cada uno como [lat, lng, lat, lng, ...]. */
  rings: number[][];
  /**
   * `mapa`: la forma del mapa de zonas (tabla `zonas` de la base);
   * `lecturas`: el contorno de las coordenadas de sus medidores.
   */
  source: 'mapa' | 'lecturas';
  /** Con forma del mapa: proporcion (0 a 1) de sus medidores con coordenadas que caen adentro. */
  inside: number | null;
}

export interface AreasResponse {
  areas: Area[];
  tookMs: number;
}

/** Los medidores que tuvieron un ordenativo (en un periodo), para verlos en el mapa. */
export interface ListaOrdenativoRequest {
  codigo: string;
  /** AAAA-MM-DD; vacio, sin limite. */
  desde?: string;
  hasta?: string;
}

export interface ListaOrdenativoResponse {
  /** Nombre de la lista en el motor: se usa en un filtro `{ kind: 'lista' }` sobre la placa. */
  lista: string;
  /** Medidores distintos con ese codigo (esten o no en la vista principal). */
  medidores: number;
  /** Lecturas con ese codigo. */
  lecturas: number;
  /**
   * AAAA-MM-DD: el primer dia con ordenativos cargados (en la pagina web, los
   * ordenativos enteros son de los ultimos meses: ver MESES_ENTEROS en
   * server/pipeline/publicar.ts). Vacio si no hay ninguno.
   */
  desdeDatos?: string;
}

/** El periodo (AAAA-MM-DD, inclusive; vacio, sin limite) de la cuenta de ordenativos. */
export interface ConteoOrdenativosRequest {
  desde: string;
  hasta: string;
}

/** Cuantas veces aparece cada codigo de ordenativo en un periodo (Consulta de ordenativos). */
export interface ConteoOrdenativosResponse {
  veces: Record<string, number>;
  lecturas: number;
}

export interface FotosCodigoRequest {
  codigo: string;
}

/** Una foto de ejemplo de un codigo, sacada de la minuta o de una auditoria interna (JPEG, ya achicada al importarla). */
export interface FotoCodigo {
  /** "image/jpeg" (o el tipo original, si no se pudo convertir). */
  tipo: string;
  ancho: number;
  alto: number;
  /** La imagen en base64. */
  datos: string;
  /**
   * El subtitulo de la minuta bajo el que esta ("Comercial · Comercio en local activo bueno",
   * "Casos mal informados") o el de una auditoria ("Auditoría interna · Mal informado"); las
   * seguidas con el mismo van juntas. Sin el, no se pone titulo.
   */
  grupo?: string;
  /** Que muestra la foto (epigrafes-fotos.json o fotos-auditorias.json); lo publicado antes del 2026-10-07 no lo trae. */
  epigrafe?: string;
}

/** Las fotos de ejemplo de un codigo: las de la minuta, en su orden, y despues las de las auditorias (Consulta de ordenativos). */
export interface FotosCodigoResponse {
  codigo: string;
  fotos: FotoCodigo[];
}

/** Una visita a un medidor (su historial de lecturas, en el detalle). */
export interface LecturaMedidor {
  dia: string;
  hora: string;
  lector: string;
  /** Se leyo el estado (no fue una visita sin lectura). */
  conValor: boolean;
  actividad: string;
  /** Los codigos de ordenativos de esa visita ("06 · 99"). */
  ordenativos: string;
  /** El "Modo Lectura" del reporte: I es un cierre con imposibilidad de lectura; vacio si no se sabe (la API no lo trae). */
  modo?: string;
}

/** El historial de un medidor, por su placa completa ("1000234-340"). */
export interface LecturasRequest {
  placa: string;
}

export interface LecturasResponse {
  /** De la mas nueva a la mas vieja (hasta 100). */
  lecturas: LecturaMedidor[];
}

/** La visita mas nueva de un medidor cargada desde la pagina ('' si no hay ninguna, y siempre en la PC). */
export interface UltimaLecturaResponse {
  /** AAAA-MM-DD. */
  dia: string;
  /** hh:mm:ss. */
  hora: string;
}
