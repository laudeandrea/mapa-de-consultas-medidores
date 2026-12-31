import { useMemo } from 'react';
import { create } from 'zustand';
import type { Filter, QuerySpec } from '@visualizador/shared/contrato';
import { conFechas, rangoEnTexto } from '@visualizador/shared/reglas/fechas';
import type { Rango } from '@visualizador/shared/reglas/fechas';
import { MESES_REINCIDENTES_LECTOR } from '@visualizador/shared/reglas/formato';
import { pedir } from '../../api/api';
import { avisar } from '../../estado/avisos';
import { armarConsulta, conReincidentes, estado, filtroVacio, ponerFiltro, tieneColumna, useEstado, verEnElMapa, VISTAS } from '../../estado/estado';
import { fmt } from '../../lib/formato';
import type { ColFilter, Estado, Vista } from '../../estado/estado';
import { aplicarHoy, aplicarSinLeer, COL_FECHA, useHoy } from './hoy';
import type { InfoHoy } from './hoy';

/*
 * Las vistas del Mapa (como en src/client/vista.ts): que medidores muestra,
 * en el mapa, en la lista y en lo que se exporta.
 *
 *   Todo           todos los medidores.
 *   Asignado hoy   las rutas que empezaron hoy o que todavia no empezaron,
 *                  con todos sus medidores (y los ciclos elegidos).
 *   Sin leer       lo asignado hoy que todavia no se completo (antes, la
 *                  pestana "No leidos").
 *   Reincidentes   los medidores con mas de una visita sin lectura.
 *
 * Desde la consulta de ordenativos se puede sumar "los medidores con este codigo":
 * queda como una ficha en la franja, hasta que se quita.
 */

/** Los medidores con un ordenativo (desde la consulta de ordenativos), mientras no se quite. */
export interface PorCodigo {
  codigo: string;
  nombre: string;
  rango: Rango;
  lista: string;
  /** AAAA-MM-DD: desde cuando hay ordenativos (en la pagina web, los ultimos meses); '' si no se sabe. */
  desdeDatos: string;
}

/**
 * El periodo pedido empieza antes de los ordenativos que hay (o es "Todo"): en
 * la pagina web los ordenativos enteros son de los ultimos meses, y el Mapa
 * muestra solo los medidores desde ese dia aunque la cuenta sea del periodo entero.
 */
export const antesDeLosDatos = (p: PorCodigo): boolean => !!p.desdeDatos && (!p.rango.desde || p.rango.desde < p.desdeDatos);

interface EstadoVistas {
  /** Medidores (por placa) con visitas repetidas sin lectura: la vista Reincidentes del Mapa. */
  reincidentes: Set<string>;
  hay: { reincidentes: boolean };
  /** Cuantos reincidentes estan en las rutas que se ven (los casos viejos pueden ser de otros). */
  reincidentesEnRutas: number;
  /** Cuantas visitas sin lectura tuvo cada reincidente. */
  vecesDe: Map<string, number>;
  porCodigo: PorCodigo | null;
}

export const useVistas = create<EstadoVistas>()(() => ({
  reincidentes: new Set(),
  hay: { reincidentes: false },
  reincidentesEnRutas: 0,
  vecesDe: new Map(),
  porCodigo: null,
}));

/** La columna que identifica al medidor: la placa (el numero solo puede ser de dos medidores). */
export const colId = (): string => (tieneColumna('placa') ? 'placa' : 'medidor');

/**
 * Todas las filas de una tabla de analisis (de a 5000), como columna -> valor.
 * Con `columnas`, solo esas: el motor no manda las demas (al arrancar, las
 * marcas leen asi la placa y un dato de unas 16 mil filas, no sus 13 a 29
 * columnas).
 */
export async function filasDe(tabla: string, spec: QuerySpec = {}, columnas?: string[]): Promise<Array<Record<string, string>>> {
  const out: Array<Record<string, string>> = [];
  for (let offset = 0; ; ) {
    const res = await pedir('analisis', { tabla, filters: [], search: '', sort: [], ...spec, offset, limit: 5000, ...(columnas ? { columnas } : {}) });
    if (!res.available) break;
    const nombres = res.columnas.map((c) => c.name);
    for (const f of res.filas) out.push(Object.fromEntries(nombres.map((n, i) => [n, f[i] ?? ''])));
    offset += res.filas.length;
    if (!res.filas.length || offset >= res.total) break;
  }
  return out;
}

/** Cuantos medidores deja una consulta. */
export async function contar(spec: QuerySpec, signal?: AbortSignal): Promise<number> {
  const res = await pedir('facets', { ...spec, sort: [], col: colId(), limit: 1, includeEmpty: false }, signal);
  return res.selected;
}

/** Deja solo los medidores de una lista (placas); con la lista vacia, ninguno. */
function soloEstos(spec: QuerySpec, placas: Set<string>): QuerySpec {
  const filtro: Filter = { col: colId(), kind: 'in', values: placas.size ? [...placas] : ['\u0000ninguno'] };
  return { ...spec, filters: [...(spec.filters ?? []), filtro] };
}

/** La tabla de los reincidentes: entera (con el motivo) o, a un lector, la que tiene solo las fechas; undefined si no hay. */
export const tablaReincidentes = (tablas: string[]): string | undefined => ['medidores_problema', 'reincidentes'].find((t) => tablas.includes(t));

/** De cuantos meses son los reincidentes que se ven (el usuario: 6, 2026-12-08; un lector, 4, 2026-12-28). */
export const mesesReincidentes = (): number => (estado().rol === 'lector' ? MESES_REINCIDENTES_LECTOR : 6);

/** Arma la lista de los reincidentes, si la base tiene su tabla. Una vez, al arrancar. */
export async function cargarMarcas(tablas: string[]): Promise<void> {
  const id = colId();
  const v: Partial<EstadoVistas> = { hay: { ...useVistas.getState().hay } };
  const tabla = tablaReincidentes(tablas);
  if (tabla) {
    v.hay!.reincidentes = true;
    const reincidentes = new Set<string>();
    const vecesDe = new Map<string, number>();
    for (const f of await filasDe(tabla, {}, [id, 'veces'])) {
      const placa = f[id];
      if (!placa) continue;
      reincidentes.add(placa);
      vecesDe.set(placa, Number(f['veces']) || 2);
    }
    v.reincidentes = reincidentes;
    v.vecesDe = vecesDe;
    v.reincidentesEnRutas = await contar(soloEstos({}, reincidentes));
  }
  useVistas.setState(v);
}

export const esReincidente = (placa: string): boolean => useVistas.getState().reincidentes.has(placa);

export interface InfoVista {
  id: Vista;
  nombre: string;
  ayuda: string;
}

/*
 * La vista Reincidentes, escondida para todos (el usuario, 2026-11-24: "saca la parte de Reincidentes de este menu
 * superior"). Esconder, nunca borrar: su codigo sigue; volver a true la trae. Lo que la pida (un link, lo guardado en
 * el celular) queda en Todo por vistaVigente. Las marcas y el aviso de reincidencia de las fichas no cambian.
 */
const CON_VISTA_REINCIDENTES = false;

/** Las vistas que se pueden usar con los datos que hay (y el rol: un lector no tiene Reincidentes). */
export function vistasDisponibles(hoy: InfoHoy | null = useHoy.getState().info, hayReincidentes = useVistas.getState().hay.reincidentes): InfoVista[] {
  const out: InfoVista[] = [{ id: 'todo', nombre: 'Todo', ayuda: 'Todos los medidores' }];
  if (hoy) {
    out.push({ id: 'hoy', nombre: 'Asignado hoy', ayuda: 'Las rutas que empezaron hoy o que todavía no empezaron, con todos sus medidores' });
    out.push({ id: 'sinleer', nombre: 'Sin leer', ayuda: 'Lo asignado hoy que todavía no se completó' });
  }
  if (CON_VISTA_REINCIDENTES && hayReincidentes && conReincidentes()) out.push({ id: 'reincidentes', nombre: 'Reincidentes', ayuda: 'Medidores con más de una visita sin lectura en los últimos 6 meses' });
  return out;
}

/** La vista elegida, si se puede usar con estos datos (si no, Todo). */
export function vistaVigente(vista: Vista, hoy: InfoHoy | null, v: Pick<EstadoVistas, 'hay'>): Vista {
  return vistasDisponibles(hoy, v.hay.reincidentes).some((x) => x.id === vista) ? vista : 'todo';
}

/** La consulta con la vista elegida, sin el ordenativo. */
function conVista(spec: QuerySpec, e: Pick<Estado, 'vista' | 'dayCycleSel'>, hoy: InfoHoy | null, v: EstadoVistas): QuerySpec {
  switch (vistaVigente(e.vista, hoy, v)) {
    case 'hoy':
      return aplicarHoy(spec, hoy, e.dayCycleSel);
    case 'sinleer':
      return aplicarSinLeer(spec, hoy);
    case 'reincidentes':
      return soloEstos(spec, v.reincidentes);
    default:
      return spec;
  }
}

/** Solo los medidores con el ordenativo sumado desde la consulta, si hay uno. */
function conCodigo(spec: QuerySpec, porCodigo: PorCodigo | null): QuerySpec {
  if (!porCodigo) return spec;
  return { ...spec, filters: [...(spec.filters ?? []), { col: colId(), kind: 'lista', lista: porCodigo.lista }] };
}

/** Una consulta cualquiera con la vista del Mapa y, si hay, el ordenativo. */
export function aplicarVista(spec: QuerySpec, e: Pick<Estado, 'vista' | 'dayCycleSel'> = estado(), hoy: InfoHoy | null = useHoy.getState().info, v: EstadoVistas = useVistas.getState()): QuerySpec {
  return conCodigo(conVista(spec, e, hoy, v), v.porCodigo);
}

/** La consulta del Mapa (mapa, lista y exportar): los filtros de la pantalla con la vista elegida. */
export const consultaDelMapa = (): QuerySpec => aplicarVista(armarConsulta(estado()));

/**
 * Lo mismo, dentro de un componente: cambia cuando cambia algo de lo que
 * depende. `sinColumna` saca los filtros de esa columna (los valores de su
 * lista desplegable se cuentan sin el propio filtro, para poder sumar otros).
 */
export function useConsultaDelMapa(o: { sinColumna?: string; sinOrden?: boolean } = {}): QuerySpec {
  const cols = useEstado((e) => e.cols);
  const search = useEstado((e) => e.search);
  const sort = useEstado((e) => e.sort);
  const vista = useEstado((e) => e.vista);
  const dayCycleSel = useEstado((e) => e.dayCycleSel);
  const hoy = useHoy((h) => h.info);
  const v = useVistas();
  const { sinColumna, sinOrden } = o;
  return useMemo(() => {
    const base = armarConsulta({ cols, search, sort: sinOrden ? [] : sort });
    const spec = sinColumna ? { ...base, filters: (base.filters ?? []).filter((f) => f.col !== sinColumna) } : base;
    return aplicarVista(spec, { vista, dayCycleSel }, hoy, v);
  }, [cols, search, sort, vista, dayCycleSel, hoy, v, sinColumna, sinOrden]);
}

/** El Mapa muestra algo mas que todos los medidores (una vista o un ordenativo). */
export const vistaActiva = (): boolean => vistaVigente(estado().vista, useHoy.getState().info, useVistas.getState()) !== 'todo' || useVistas.getState().porCodigo !== null;

/** La vista en palabras, para el PDF ("Vista: Sin leer", "Con el ordenativo 23..."). */
export function describirVista(): string[] {
  const out: string[] = [];
  const e = estado();
  const v = vistasDisponibles().find((x) => x.id === e.vista);
  if (v && v.id !== 'todo') out.push(`Vista: ${v.nombre}`);
  const p = useVistas.getState().porCodigo;
  if (p) out.push(`Con el ordenativo ${p.codigo}${conFechas(p.rango) ? ` (${rangoEnTexto(p.rango.desde, p.rango.hasta)})` : ''}`);
  return out;
}

/** Suma al Mapa "los medidores con este ordenativo" (en el periodo), desde la consulta de ordenativos. */
export async function verCodigoEnMapa(codigo: string, nombre: string, rango: Rango): Promise<void> {
  const r = await pedir('lista-ordenativo', { codigo, desde: rango.desde, hasta: rango.hasta });
  useVistas.setState({ porCodigo: { codigo, nombre, rango, lista: r.lista, desdeDatos: r.desdeDatos ?? '' } });
}

export const quitarCodigo = (): void => useVistas.setState({ porCodigo: null });

/** Colores de los alfileres segun la vista: en Reincidentes, cuantas visitas sin lectura. */
export interface GruposPuntos {
  col: string;
  titulo: string;
  grupos: Record<string, string>;
  colores: Record<string, string>;
}

const ROJO = '#d93025';
const AMBAR = '#f9ab00';

export function gruposDeVista(): GruposPuntos | null {
  const v = useVistas.getState();
  if (estado().vista === 'reincidentes' && v.hay.reincidentes) {
    const grupos: Record<string, string> = {};
    for (const [placa, veces] of v.vecesDe) grupos[placa] = veces >= 3 ? '3 visitas o más' : '2 visitas';
    return { col: colId(), titulo: 'Visitas sin lectura', grupos, colores: { '3 visitas o más': ROJO, '2 visitas': AMBAR } };
  }
  return null;
}

/*
 * Compartir la vista: un link (#ver=...) con la vista, Mapa | Lista y los
 * filtros de zona, partido, localidad, ciclo, estados, lector, ruta y fecha de
 * lectura. No lleva la busqueda ni otros filtros (podrian ser una direccion o
 * un nombre de cliente); quien lo abre entra con su cuenta.
 */
const COMPARTIBLES = ['zona', 'partido', 'localidad', 'ciclo', 'estado_ruta', 'estado', 'lector', 'ruta', COL_FECHA];

interface VistaCompartida {
  v?: string;
  m?: string;
  f?: Record<string, { x?: string[]; d?: string; h?: string; e?: string }>;
}

const aB64 = (s: string): string => {
  let bin = '';
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const deB64 = (s: string): string => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

/** El link de la vista que se esta viendo. */
export function linkDeVista(): string {
  const e = estado();
  const f: NonNullable<VistaCompartida['f']> = {};
  for (const c of [...COMPARTIBLES, e.meta.lat]) {
    if (!c || !tieneColumna(c)) continue;
    const cf = e.cols[c];
    if (!cf) continue;
    const o: { x?: string[]; d?: string; h?: string; e?: string } = {};
    if (cf.values.length && c !== e.meta.lat) o.x = cf.values;
    if (cf.desde) o.d = cf.desde;
    if (cf.hasta) o.h = cf.hasta;
    if (c === e.meta.lat && cf.empty === 'empty') o.e = 'empty';
    if (Object.keys(o).length) f[c] = o;
  }
  const datos: VistaCompartida = { v: e.vista, m: e.modo, f };
  return `${location.origin}${location.pathname}#ver=${aB64(JSON.stringify(datos))}`;
}

/** Pone la vista de un link compartido (lo que no se entiende o no esta permitido, se ignora). Devuelve si se pudo leer. */
export function aplicarVistaCompartida(codigo: string): boolean {
  let datos: VistaCompartida;
  try {
    datos = JSON.parse(deB64(codigo)) as VistaCompartida;
  } catch {
    return false;
  }
  if (!datos || typeof datos !== 'object') return false;
  const texto = (v: unknown): v is string => typeof v === 'string' && v.length <= 120;
  const dia = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const e = estado();
  const cols: Record<string, ColFilter> = {};
  for (const [c, o] of Object.entries(datos.f ?? {})) {
    if (!(COMPARTIBLES.includes(c) || c === e.meta.lat) || !tieneColumna(c) || !o || typeof o !== 'object') continue;
    const cf = filtroVacio();
    if (Array.isArray(o.x) && c !== e.meta.lat) cf.values = o.x.filter(texto).slice(0, 60);
    if (dia(o.d)) cf.desde = o.d;
    if (dia(o.h)) cf.hasta = o.h;
    if (c === e.meta.lat && o.e === 'empty') cf.empty = 'empty';
    cols[c] = cf;
  }
  const cambios: Partial<Estado> = { cols, search: '', tab: 'mapa' };
  if (VISTAS.includes(datos.v as Vista)) cambios.vista = datos.v as Vista;
  if (datos.m === 'mapa' || datos.m === 'lista') cambios.modo = datos.m;
  useVistas.setState({ porCodigo: null });
  useEstado.setState(cambios);
  return true;
}

/**
 * Direcciones cercanas a la buscada (sugerencias o la Lista vacia): quedan
 * como filtro de la direccion y la busqueda sigue con lo escrito antes.
 */
export function verDireccionesCercanas(valores: string[], resto: string): void {
  if (!valores.length) return;
  ponerFiltro('direccion', { values: valores });
  useEstado.setState({ search: resto });
  verEnElMapa();
  avisar(valores.length === 1 ? `Dirección: ${valores[0]}` : `${fmt(valores.length)} direcciones cercanas.`);
}
