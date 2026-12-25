import { create } from 'zustand';
import type { Filter, QuerySpec, ScopeSpec } from '@visualizador/shared/contrato';
import { hoyAR } from '@visualizador/shared/reglas/fechas';
import { pedir } from '../../api/api';
import { estado, tieneColumna, useEstado } from '../../estado/estado';
import { tonoDe } from '../../lib/estados';

/*
 * Lo asignado hoy (como en src/client/today.ts y pending.ts). La API no dice
 * que dia se asigno cada ruta (ni el listado ni el detalle traen esa fecha),
 * asi que se deduce: una asignacion (ruta + ciclo + tipo, P lectura o R
 * revisita; en la base, `id_ruta`) es de hoy si empezo hoy (su primera
 * lectura es de hoy, aunque ya se haya terminado) o si todavia no empezo (sin
 * ninguna lectura y con medidores por leer). Las que tuvieron alguna lectura
 * antes de hoy se asignaron otro dia y quedan afuera, aunque sigan abiertas.
 * De cada asignacion de hoy van todos sus medidores. Si hoy todavia no hay
 * lecturas (no se trajeron los datos), se toma el ultimo dia que tenga.
 *
 * Es la vista "Asignado hoy" del Mapa (en el mapa y en la lista) y la base de
 * "Sin leer" (lo asignado que todavia no se completo; antes, la pestana "No
 * leidos").
 */

/** La columna de la fecha de lectura (AAAA-MM-DD al principio, como en la base). */
export const COL_FECHA = 'fecha_lectura';
const COL_CICLO = 'ciclo';
/** Estado del pedido ya leido (el motor lo pasa a castellano); lo demas esta por leer. */
const LEIDO = ['Completado'];

export interface InfoHoy {
  dia: string;
  esHoy: boolean;
  scope: ScopeSpec;
  ciclos: string[];
  rutas: number;
  medidores: number;
  /** Rutas por estado (en curso, completado...), de lo asignado. */
  estadosDeRutas: Array<[string, number]>;
}

export const useHoy = create<{ info: InfoHoy | null }>()(() => ({ info: null }));

const natural = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

/** "miércoles, 23/09/2026" */
export function diaLargo(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString('es-AR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Las filas con lectura ese dia. */
const filtroDelDia = (dia: string): Filter => ({ col: COL_FECHA, kind: 'text', op: 'starts', value: dia });

/** El dia mas nuevo con lecturas en lo que deja `spec` (el ultimo valor en orden). */
async function ultimoDiaConDatos(spec: QuerySpec): Promise<string | null> {
  const primero = await pedir('facets', { ...spec, col: COL_FECHA, limit: 1, order: 'value', includeEmpty: false });
  if (primero.distinct === 0) return null;
  const fin = await pedir('facets', { ...spec, col: COL_FECHA, limit: 1, offset: primero.distinct - 1, order: 'value', includeEmpty: false });
  const valor = fin.values[0]?.value ?? '';
  return /^\d{4}-\d{2}-\d{2}/.test(valor) ? valor.slice(0, 10) : null;
}

/**
 * Asignaciones con alguna lectura ese dia o algun medidor por leer, y sin
 * ninguna lectura de un dia anterior.
 */
function alcanceDelDia(dia: string): ScopeSpec {
  const any: Filter[] = [filtroDelDia(dia)];
  if (tieneColumna('estado')) any.push({ col: 'estado', kind: 'in', values: [...LEIDO, ''], negate: true });
  // Leido otro dia: fecha no vacia que no empieza con `dia`.
  const leidoAntes: Filter = { col: COL_FECHA, kind: 'text', op: 'regex', value: `^(?!${dia})[0-9]` };
  // Cada asignacion del portal tiene su id; en bases de antes se aproxima.
  const by = tieneColumna('id_ruta') ? ['id_ruta'] : ['ruta', COL_CICLO, 'tipo_ruta', 'fin_ciclo'].filter(tieneColumna);
  return { by, any, none: [leidoAntes] };
}

const ORDEN_TONO: Record<string, number> = { run: 0, todo: 1, ok: 2, mal: 3, neu: 4 };

/** Calcula lo asignado del dia. Una vez al arrancar, antes de la primera consulta de la lista. */
export async function iniciarHoy(): Promise<void> {
  // Sin el estado de cada pedido del portal no hay asignacion que deducir: la
  // vista del Mapa de consulta (el padron) no la tiene a proposito (el
  // usuario, 2026-10-02: la pagina es de consulta, sin lo del dia). Sin esto
  // no aparecen Asignado hoy, Sin leer ni el Parte del dia.
  if (!tieneColumna('ruta') || !tieneColumna(COL_FECHA) || !tieneColumna('estado')) return;
  const ahora = hoyAR();
  let dia = ahora;
  const leidoHoy = await pedir('rows', { filters: [filtroDelDia(ahora)], offset: 0, limit: 1 });
  if (leidoHoy.total === 0) dia = (await ultimoDiaConDatos({})) ?? ahora;

  const scope = alcanceDelDia(dia);
  const [rutas, ciclos, grupos] = await Promise.all([
    pedir('facets', { scope, col: 'ruta', limit: 1, includeEmpty: false }),
    tieneColumna(COL_CICLO) ? pedir('facets', { scope, col: COL_CICLO, limit: 5000, includeEmpty: false }) : null,
    tieneColumna('estado_ruta') ? pedir('groups', { scope, by: 'ruta', cols: ['estado_ruta'] }) : null,
  ]);
  if (rutas.selected === 0) return;
  const estados = new Map<string, number>();
  for (const g of grupos?.groups ?? []) estados.set(g.values[0] ?? '', (estados.get(g.values[0] ?? '') ?? 0) + 1);
  const info: InfoHoy = {
    dia,
    esHoy: dia === ahora,
    scope,
    ciclos: (ciclos?.values.map((v) => v.value) ?? []).sort(natural.compare),
    rutas: rutas.distinct,
    medidores: rutas.selected,
    estadosDeRutas: [...estados].sort((a, b) => ORDEN_TONO[tonoDe(a[0])]! - ORDEN_TONO[tonoDe(b[0])]! || b[1] - a[1]),
  };
  useHoy.setState({ info });
  // Lo elegido otro dia puede no estar entre los ciclos de hoy.
  const sel = estado().dayCycleSel;
  const quedan = sel.filter((c) => info.ciclos.includes(c));
  if (quedan.length !== sel.length) useEstado.setState({ dayCycleSel: quedan });
}

/** El dia de "Asignado hoy" (AAAA-MM-DD): hoy o, si hoy no hay lecturas, el ultimo con datos. */
export const diaAsignado = (): string | null => useHoy.getState().info?.dia ?? null;

/** La consulta de "Asignado hoy": las asignaciones del dia y los ciclos elegidos. */
export function aplicarHoy(spec: QuerySpec, info: InfoHoy | null, ciclosElegidos: string[]): QuerySpec {
  if (!info) return spec;
  const out: QuerySpec = { ...spec, scope: info.scope };
  if (ciclosElegidos.length) out.filters = [...(spec.filters ?? []), { col: COL_CICLO, kind: 'in', values: ciclosElegidos }];
  return out;
}

/** La consulta de "Sin leer": lo asignado hoy y sin completar. */
export function aplicarSinLeer(spec: QuerySpec, info: InfoHoy | null): QuerySpec {
  const out: QuerySpec = { ...spec, filters: [...(spec.filters ?? [])] };
  if (tieneColumna('estado')) out.filters!.push({ col: 'estado', kind: 'in', values: [...LEIDO, ''], negate: true });
  if (info) out.scope = info.scope;
  return out;
}

/**
 * Un clic en un ciclo de lo asignado: se ve solo ese ciclo; otro clic en el
 * mismo vuelve a todo lo de hoy. Con Ctrl (o Shift, o en el celular) se suma
 * o se saca.
 */
export function elegirCiclo(ciclo: string, sumar: boolean): void {
  const sel = estado().dayCycleSel;
  const nuevo = sumar ? (sel.includes(ciclo) ? sel.filter((c) => c !== ciclo) : [...sel, ciclo]) : sel.length === 1 && sel[0] === ciclo ? [] : [ciclo];
  useEstado.setState({ dayCycleSel: nuevo });
}
