import { create } from 'zustand';
import type { Filter, Meta, QuerySpec, SortSpec, TextOp } from '@visualizador/shared/contrato';
import { fold } from '../lib/formato';
import { esMovil, esPantallaAncha, usePantallaAncha } from '../lib/movil';

/*
 * El estado de la pantalla: la busqueda, los filtros por columna, el orden, las
 * columnas de la Lista, la pestana, el tema, el Mapa (mapa o lista, y la
 * vista) y el riel. Se guarda en el navegador con la misma clave y la misma
 * forma de siempre (visualizador.v2, ver src/client/state.ts), asi quien ya
 * usaba la pagina encuentra sus preferencias; el riel elegido se suma.
 */

/** Filtro sobre una columna (se agregan desde la Lista, la ficha o el mapa, y se ven como fichas). */
export interface ColFilter {
  /** Valores elegidos (coincidencia exacta). */
  values: string[];
  op: TextOp;
  text: string;
  negate: boolean;
  min: string;
  max: string;
  empty: '' | 'empty' | 'filled';
  /** Fechas (AAAA-MM-DD, inclusive): el dia del valor entre desde y hasta. */
  desde: string;
  hasta: string;
}

export const filtroVacio = (): ColFilter => ({ values: [], op: 'contains', text: '', negate: false, min: '', max: '', empty: '', desde: '', hasta: '' });

/** Cuantas condiciones activas tiene una columna. */
export function cuentaActivos(f: ColFilter | undefined): number {
  if (!f) return 0;
  let n = 0;
  if (f.values.length) n++;
  if (f.text.trim() !== '') n++;
  if (f.min.trim() !== '' || f.max.trim() !== '') n++;
  if (f.empty !== '') n++;
  if (f.desde || f.hasta) n++;
  return n;
}

export type TabName =
  | 'mapa'
  | 'rutas'
  | 'consulta'
  | 'informes'
  | 'auditoria'
  | 'cargar';

/**
 * Que medidores muestra el Mapa (en el mapa o en la lista): todos, lo asignado
 * hoy, lo que falta leer de hoy o los que tuvieron mas de una visita sin
 * lectura. Una vista guardada de antes ("multa", "errores") vuelve a Todo.
 */
export type Vista = 'todo' | 'hoy' | 'sinleer' | 'reincidentes';
export const VISTAS: Vista[] = ['todo', 'hoy', 'sinleer', 'reincidentes'];

/** admin: ve todo (tambien los informes); supervisor: todo menos los informes; lector: sus rutas, el Mapa y los Ordenativos, solo para consultar (el usuario, 2026-10-07 y 2026-12-28). */
export type Rol = 'admin' | 'supervisor' | 'lector';

/**
 * Coordenadas pegadas en el buscador (el usuario, 2026-12-18): se marcan en el mapa sin filtrar nada. `texto` es lo
 * que se pego (el buscador lo sigue mostrando). No se guarda: al recargar no esta.
 */
export interface Punto {
  lat: number;
  lng: number;
  texto: string;
}

export interface Estado {
  meta: Meta;
  search: string;
  /** El punto pegado en el buscador, en lugar de una busqueda (ver Punto). */
  punto: Punto | null;
  cols: Record<string, ColFilter>;
  sort: SortSpec[];
  /** Columnas visibles de la Lista (y del PDF y el Excel). */
  visible: string[];
  widths: Record<string, number>;
  tab: TabName;
  theme: 'dark' | 'light';
  /** El tema se eligio a mano: si no, el celular arranca en el claro (se lee mejor al sol; el usuario, 2026-10-15). */
  temaElegido: boolean;
  /** El Mapa se ve como mapa o como lista. */
  modo: 'mapa' | 'lista';
  vista: Vista;
  /** Ciclos elegidos de lo asignado hoy; vacio es todos los de hoy. */
  dayCycleSel: string[];
  /**
   * El riel de la PC con los nombres de las pestanas (el menu de la barra de
   * arriba); null mientras no se toque: desplegado en una pantalla ancha
   * (useRielAbierto).
   */
  riel: boolean | null;
  /**
   * La leyenda del mapa (los colores por ciclo) desplegada o no, si el usuario la toco (el usuario, 2026-11-11:
   * "que el usuario pueda elegir si mostrar o no eso"); null: abierta en la PC y cerrada en el celular, como antes.
   */
  leyenda: boolean | null;
  /**
   * Las secciones de la ficha del medidor que el usuario dejo abiertas (por su nombre: "ordenativos", "datos"...):
   * la proxima ficha las abre igual (el usuario, 2026-11-25: lo mas pedido, ordenativos y coordenadas, quedaba
   * cerrado en cada ficha). De entrada, todas cerradas (el usuario, 2026-11-16: "que el usuario ELIJA").
   */
  abiertas: string[];
  /** Supervisor (ve todo) o lector (solo consulta). En la PC, siempre supervisor. */
  rol: Rol;
}

/** Guardado de antes: la v1 tenia todas las columnas visibles. */
const CLAVE = 'visualizador.v2';
const CLAVES_VIEJAS = ['visualizador.v1'];

/** Columnas de la Lista de entrada (y los datos principales de la ficha). */
// Sin partido ni zona desde el 2026-10-15 (el usuario: la localidad lleva el partido si es otro; la zona repetia lo mismo).
export const KEY_COLUMNS = ['medidor', 'direccion', 'entre_calles', 'localidad', 'ruta', 'ciclo', 'lector', 'estado_ruta', 'estado', 'fecha_lectura'];

/** Las de entrada de antes (la mas vieja primero): quien no las toco pasa a las nuevas. */
const KEY_COLUMNS_ANTES = [
  ['medidor', 'tipo_medidor', 'direccion', 'localidad', 'partido', 'ruta', 'ciclo', 'fin_ciclo', 'zona', 'lector', 'estado_ruta'],
  // Hasta 2026-10-02, sin las entre calles (las trae la vista de consulta).
  ['medidor', 'direccion', 'localidad', 'partido', 'ruta', 'ciclo', 'zona', 'lector', 'estado_ruta', 'estado', 'fecha_lectura'],
  // Hasta 2026-10-15, con el partido y la zona.
  ['medidor', 'direccion', 'entre_calles', 'localidad', 'partido', 'ruta', 'ciclo', 'zona', 'lector', 'estado_ruta', 'estado', 'fecha_lectura'],
];

/** Anchos pensados para las columnas conocidas de la base de medidores. */
const ANCHOS: Record<string, number> = {
  medidor: 92,
  tipo_medidor: 108,
  direccion: 200,
  entre_calles: 220,
  localidad: 120,
  partido: 100,
  cliente: 220,
  ruta: 76,
  ciclo: 78,
  fin_ciclo: 104,
  zona: 96,
  lector: 190,
  estado_ruta: 108,
  estado: 108,
  fecha_lectura: 130,
};

function anchoInicial(nombre: string, etiqueta: string, tipo: string, distintos: number): number {
  const conocido = ANCHOS[nombre];
  if (conocido) return conocido;
  if (tipo === 'geo') return 108;
  if (tipo === 'number') return 96;
  if (distintos <= 12) return 120;
  return Math.min(240, Math.max(96, etiqueta.length * 9 + 34));
}

/** Columnas principales presentes en el archivo; si no hay, todas. */
export function visiblesDeEntrada(meta: Meta): string[] {
  const nombres = new Set(meta.columns.map((c) => c.name));
  const claves = KEY_COLUMNS.filter((n) => nombres.has(n));
  return claves.length >= 3 ? claves : meta.columns.map((c) => c.name);
}

interface Guardado {
  theme?: 'dark' | 'light';
  /** Desde el 2026-10-15: el tema se toco (antes se guardaba siempre, aunque no se eligiera). */
  temaElegido?: boolean;
  visible?: string[];
  widths?: Array<[string, number]>;
  sort?: SortSpec[];
  search?: string;
  cols?: Array<[string, ColFilter]>;
  modo?: 'mapa' | 'lista';
  vista?: Vista;
  dayCycleSel?: string[];
  /** Hasta el 2026-10-07 se guardaba siempre (false sin tocarlo): solo vale si es true. */
  riel?: boolean;
  /** El riel, solo si se toco el menu (si no, depende del ancho de la pantalla). */
  rielElegido?: boolean | null;
  /** La leyenda del mapa, si se toco (desde el 2026-11-11). */
  leyenda?: boolean | null;
  /** Las secciones de la ficha abiertas (desde el 2026-11-25). */
  abiertas?: string[];
}

function leerGuardado(): Guardado | null {
  try {
    for (const k of CLAVES_VIEJAS) localStorage.removeItem(k);
    const raw = localStorage.getItem(CLAVE);
    return raw ? (JSON.parse(raw) as Guardado) : null;
  } catch {
    return null;
  }
}

/** El estado de entrada para estos datos, con lo guardado en el navegador (lo que sigue valiendo). */
function inicial(meta: Meta): Estado {
  const e: Estado = {
    meta,
    search: '',
    punto: null,
    cols: {},
    sort: [],
    visible: visiblesDeEntrada(meta),
    widths: Object.fromEntries(meta.columns.map((c) => [c.name, anchoInicial(c.name, c.label, c.kind, c.distinct)])),
    tab: 'mapa',
    theme: esMovil() ? 'light' : 'dark',
    temaElegido: false,
    modo: 'mapa',
    vista: 'todo',
    dayCycleSel: [],
    riel: null,
    leyenda: null,
    abiertas: [],
    rol: 'admin',
  };
  const g = leerGuardado();
  if (!g) return e;
  const conocidas = new Set(meta.columns.map((c) => c.name));
  // En el celular, el tema guardado vale solo si se eligio a mano; en la PC, siempre (como antes).
  if ((g.theme === 'light' || g.theme === 'dark') && (g.temaElegido === true || !esMovil())) e.theme = g.theme;
  if (g.temaElegido === true) e.temaElegido = true;
  if (g.modo === 'mapa' || g.modo === 'lista') e.modo = g.modo;
  if (g.vista && VISTAS.includes(g.vista)) e.vista = g.vista;
  if (Array.isArray(g.dayCycleSel)) e.dayCycleSel = g.dayCycleSel.filter((c) => typeof c === 'string');
  if (typeof g.rielElegido === 'boolean') e.riel = g.rielElegido;
  else if (g.riel === true) e.riel = true;
  if (typeof g.leyenda === 'boolean') e.leyenda = g.leyenda;
  if (Array.isArray(g.abiertas)) e.abiertas = g.abiertas.filter((s) => typeof s === 'string').slice(0, 20);
  if (g.visible?.length) {
    const vis = g.visible.filter((c) => conocidas.has(c));
    const igualAntes = KEY_COLUMNS_ANTES.some((antes) => {
      const deAntes = antes.filter((c) => conocidas.has(c));
      return vis.length === deAntes.length && deAntes.every((c) => vis.includes(c));
    });
    if (vis.length && !igualAntes) e.visible = vis;
  }
  for (const [nombre, w] of g.widths ?? []) if (conocidas.has(nombre) && w > 30) e.widths[nombre] = w;
  if (g.sort) e.sort = g.sort.filter((s) => conocidas.has(s.col));
  if (typeof g.search === 'string') e.search = g.search;
  for (const [nombre, f] of g.cols ?? []) if (conocidas.has(nombre)) e.cols[nombre] = { ...filtroVacio(), ...f };
  return e;
}

/** Guarda las preferencias (la misma forma que la version anterior, mas el riel si se eligio). */
function guardar(e: Estado): void {
  try {
    const datos: Guardado = {
      theme: e.theme,
      ...(e.temaElegido ? { temaElegido: true } : {}),
      visible: e.visible,
      widths: Object.entries(e.widths),
      sort: e.sort,
      search: e.search,
      cols: Object.entries(e.cols).filter(([, f]) => cuentaActivos(f) > 0),
      modo: e.modo,
      vista: e.vista,
      dayCycleSel: e.dayCycleSel,
      rielElegido: e.riel,
      leyenda: e.leyenda,
      abiertas: e.abiertas,
    };
    localStorage.setItem(CLAVE, JSON.stringify(datos));
  } catch {
    /* sin almacenamiento disponible: no es critico */
  }
}

/** Al cerrar la sesion: lo ultimo que se busco y los filtros no quedan guardados (el tema, las columnas y lo demas, si). */
export function olvidarBusqueda(): void {
  const g = leerGuardado();
  if (!g) return;
  delete g.search;
  delete g.cols;
  try {
    localStorage.setItem(CLAVE, JSON.stringify(g));
  } catch {
    /* sin almacenamiento disponible: no habia nada guardado */
  }
}

/** El estado de la pantalla (se crea con los datos: ver iniciarEstado). */
export const useEstado = create<Estado>()(() => ({}) as Estado);

/**
 * El Mapa (con el buscador y las fichas de los medidores): lo ven todos (el usuario, 2026-12-28; del 24 al 28/12 los
 * lectores no). Para sacarselo a los lectores: que de false con su rol, y sin `principal` en paraElRol (arranque.ts) y
 * en leeLaParte (firestore.rules, la que manda).
 */
export const conMapa = (_e: Pick<Estado, 'rol'> = useEstado.getState()): boolean => true;

/*
 * Los lectores, solo el mapa (el usuario, 2026-11-05: "para los lectores
 * sacar la opcion de consulta de Reincidentes. Tambien sacar la opcion de
 * Lista"): sin Mapa | Lista ni la vista Reincidentes. Lo que pida otra cosa (un
 * link compartido, lo guardado en el celular de antes, "Ver medidores en la
 * lista" del mapa) queda en el mapa con Todo: lo corrige soloLoDelRol en cada
 * cambio, asi no hay que cuidarlo en cada boton.
 */
export const conLista = (e: Pick<Estado, 'rol'> = useEstado.getState()): boolean => e.rol !== 'lector';
export const conReincidentes = (e: Pick<Estado, 'rol'> = useEstado.getState()): boolean => e.rol !== 'lector';

/** Lo que hay que corregir para este rol (null si nada). */
function soloLoDelRol(e: Estado): Partial<Estado> | null {
  const c: Partial<Estado> = {};
  if (!conMapa(e) && e.tab === 'mapa') c.tab = 'rutas';
  if (!conLista(e) && e.modo !== 'mapa') c.modo = 'mapa';
  if (!conReincidentes(e) && e.vista === 'reincidentes') c.vista = 'todo';
  // El orden es de la Lista: sin ella, no ordena nada (y quedaba como filtro puesto).
  if (!conLista(e) && e.sort.length) c.sort = [];
  return Object.keys(c).length ? c : null;
}

let guardando = false;

/** Arma el estado para estos datos (una vez, al arrancar) y lo guarda en cada cambio. El rol lo da la pagina web (en la PC, admin: es la del usuario). */
export function iniciarEstado(meta: Meta, rol: Rol = 'admin'): void {
  const e: Estado = { ...inicial(meta), rol };
  // Un lector entra a sus rutas del dia; el Mapa, en la pestana de al lado.
  if (rol === 'lector') e.tab = 'rutas';
  const c = soloLoDelRol(e);
  useEstado.setState({ ...e, ...c }, true);
  // Lo corregido tambien queda guardado.
  if (c) guardar(useEstado.getState());
  if (guardando) return;
  guardando = true;
  useEstado.subscribe((e) => {
    const c = soloLoDelRol(e);
    // Corregido, vuelve a pasar por aca y se guarda lo corregido.
    if (c) useEstado.setState(c);
    else guardar(e);
  });
}

/** Lo de ahora, fuera de React. */
export const estado = (): Estado => useEstado.getState();

export const tieneColumna = (nombre: string): boolean => estado().meta.columns.some((c) => c.name === nombre);

// ------------------------------------------------------------------ acciones

/** Cambia el filtro de una columna (lo que no se pasa queda como estaba). */
export function ponerFiltro(col: string, cambios: Partial<ColFilter>): void {
  useEstado.setState((e) => ({ cols: { ...e.cols, [col]: { ...(e.cols[col] ?? filtroVacio()), ...cambios } } }));
}

/** Una busqueda (saca el punto pegado, si habia: el buscador muestra una cosa o la otra). */
export function ponerBusqueda(texto: string): void {
  const e = estado();
  if (e.search === texto && !e.punto) return;
  useEstado.setState({ search: texto, punto: null });
}

/**
 * Coordenadas pegadas en el buscador: el mapa va al punto y lo marca, sin filtrar nada (la busqueda de antes se
 * saca: lo pegado la reemplazo en el buscador). Siempre un punto nuevo, asi Enter vuelve a centrar el mapa.
 */
export function ponerPunto(p: Punto): void {
  useEstado.setState({ punto: { ...p }, search: '', tab: 'mapa', modo: 'mapa' });
}

/** Saca la busqueda (o el punto pegado) y los filtros de las columnas. */
export function quitarFiltros(): void {
  useEstado.setState({ cols: {}, search: '', punto: null });
}

export function ponerOrden(sort: SortSpec[]): void {
  useEstado.setState({ sort });
}

/** Alterna el orden de una columna: ascendente -> descendente -> sin orden. */
export function alternarOrden(col: string, sumar: boolean): void {
  const sort = estado().sort;
  const i = sort.findIndex((s) => s.col === col);
  if (i < 0) {
    const nuevo: SortSpec = { col, dir: 'asc' };
    ponerOrden(sumar ? [...sort, nuevo] : [nuevo]);
    return;
  }
  const actual = sort[i]!;
  if (actual.dir === 'asc') {
    const sig = [...sort];
    sig[i] = { col, dir: 'desc' };
    ponerOrden(sumar ? sig : [sig[i]!]);
  } else ponerOrden(sort.filter((s) => s.col !== col));
}

/** Deja una columna filtrada por un unico valor (desde la ficha de una fila). */
export const filtrarPorValor = (col: string, valor: string): void => ponerFiltro(col, { values: [valor] });

/** Cambia la vista o el modo del Mapa (lo que se pase) y lo muestra. */
export function verEnElMapa(cambios: { vista?: Vista; modo?: 'mapa' | 'lista' } = {}): void {
  useEstado.setState({ ...cambios, tab: 'mapa' });
}

export const ponerVisibles = (visible: string[]): void => useEstado.setState({ visible });
export const ponerAncho = (col: string, w: number): void => useEstado.setState((e) => ({ widths: { ...e.widths, [col]: w } }));
export const alternarTema = (): void => useEstado.setState((e) => ({ theme: e.theme === 'dark' ? 'light' : 'dark', temaElegido: true }));
export const alternarRiel = (): void => useEstado.setState((e) => ({ riel: !(e.riel ?? esPantallaAncha()) }));

/** Si el riel muestra los nombres: lo elegido con el menu o, sin elegir, si la pantalla es ancha. */
export function useRielAbierto(): boolean {
  const elegido = useEstado((e) => e.riel);
  const ancha = usePantallaAncha();
  return elegido ?? ancha;
}

// ------------------------------------------------------------- la consulta

/** La consulta de la vista principal con los filtros de la pantalla. */
export function armarConsulta(e: Pick<Estado, 'cols' | 'search' | 'sort'>): QuerySpec {
  const filters: Filter[] = [];
  for (const [name, f] of Object.entries(e.cols)) {
    if (f.values.length) filters.push({ col: name, kind: 'in', values: f.values });
    const text = f.text.trim();
    if (text !== '') filters.push({ col: name, kind: 'text', op: f.op, value: text, negate: f.negate });
    const min = f.min.trim();
    const max = f.max.trim();
    if (min !== '' || max !== '') {
      filters.push({ col: name, kind: 'range', min: min === '' ? null : Number(min.replace(',', '.')), max: max === '' ? null : Number(max.replace(',', '.')) });
    }
    if (f.empty !== '') filters.push({ col: name, kind: 'empty', only: f.empty });
    if (f.desde || f.hasta) filters.push({ col: name, kind: 'fecha', desde: f.desde, hasta: f.hasta });
  }
  return { filters, search: e.search.trim(), sort: e.sort };
}

export function hayFiltros(e: Pick<Estado, 'cols' | 'search'>): boolean {
  if (e.search.trim() !== '') return true;
  return Object.values(e.cols).some((f) => cuentaActivos(f) > 0);
}

/** Nombre o etiqueta de columna reducido a letras y numeros, como en el motor. */
const claveColumna = (nombre: string): string => fold(nombre).replace(/[^a-z0-9]/g, '');

/**
 * Textos a resaltar en la Lista: las palabras de la busqueda, sin comillas ni
 * el prefijo `columna:` (la misma separacion que hace el motor).
 */
export function palabrasBuscadas(e: Pick<Estado, 'meta' | 'search'>): string[] {
  const claves = new Set(e.meta.columns.flatMap((c) => [claveColumna(c.name), claveColumna(c.label)]));
  const out: string[] = [];
  for (const m of e.search.matchAll(/(?:([^\s:"]+):)?(?:"([^"]*)"?|(\S+))/g)) {
    const prefijo = m[1];
    const crudo = m[2] ?? m[3] ?? '';
    const texto = prefijo && claves.has(claveColumna(prefijo)) ? crudo : (prefijo ? `${prefijo}:` : '') + crudo;
    if (texto.trim() !== '') out.push(texto.trim());
  }
  return out;
}
