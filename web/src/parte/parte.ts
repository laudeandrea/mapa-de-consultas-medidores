import { cuandoAR, diaCorto } from '@visualizador/shared/reglas/fechas';
import { pedir } from '../api/api';
import { avisar } from '../estado/avisos';
import { compartirPdf } from '../exportar/exportar';
import type { TablaExportable } from '../exportar/exportar';
import { fmt } from '../lib/formato';
import { aplicarSinLeer, diaLargo, useHoy } from '../pestanas/mapa/hoy';

/*
 * Parte del dia (como src/client/parte.ts): una pagina con lo que paso en el
 * dia, para mandar (por WhatsApp, mail...) sin armar nada a mano. El dia es el
 * de "Asignado hoy" (si hoy todavia no hay lecturas, el ultimo con datos).
 * Junta:
 *
 *   rutas y medidores asignados, cuantos se leyeron y cuantos faltan (y en que rutas).
 *
 * Solo cuenta lo que ya esta en el Mapa (las multas y las jornadas se sacaron
 * con sus pestanas, el usuario, 2026-12-21). En el celular se comparte con el menu de Android; en la PC se
 * descarga. Lleva al pie quien lo genero (como todo lo que se exporta).
 */

const TOP = 6;


/** "ruta 124120 (5) · 437245 (4) · ..." de los valores mas comunes. */
const losQueMas = (vals: Array<{ value: string; count: number }>, n = TOP): string =>
  vals
    .slice(0, n)
    .map((v) => `${v.value} (${fmt(v.count)})`)
    .join(' · ') + (vals.length > n ? ` y ${fmt(vals.length - n)} más` : '');

const pct = (a: number, b: number): string => (b ? ` (${Math.round((a / b) * 100)} %)` : '');

export async function armarParte(datosAl: string | null | undefined): Promise<TablaExportable> {
  const info = useHoy.getState().info;
  if (!info) throw new Error('No hay lecturas de ningún día para armar el parte.');
  const { dia, scope } = info;

  const [asignado, sinLeer, estados] = await Promise.all([
    pedir('facets', { scope, col: 'ruta', limit: 5000, includeEmpty: false }),
    pedir('facets', { ...aplicarSinLeer({}, info), col: 'ruta', limit: 5000, order: 'count', includeEmpty: false }),
    pedir('groups', { scope, by: 'ruta', cols: ['estado_ruta'] }).catch(() => null),
  ]);

  const filas: string[][] = [];
  const fila = (tema: string, cuanto: string, detalle = ''): void => void filas.push([tema, cuanto, detalle]);

  // Lo asignado y lo leido (los estados de las rutas, contando rutas).
  const rutasEstado = new Map<string, number>();
  for (const x of estados?.groups ?? []) rutasEstado.set(x.values[0] ?? '', (rutasEstado.get(x.values[0] ?? '') ?? 0) + 1);
  fila('Rutas asignadas', fmt(asignado.distinct), [...rutasEstado].map(([e, n]) => `${e || '(sin estado)'}: ${fmt(n)}`).join(' · '));
  fila('Medidores asignados', fmt(asignado.selected));
  const leidos = asignado.selected - sinLeer.selected;
  fila('Leídos', `${fmt(leidos)}${pct(leidos, asignado.selected)}`);
  fila('Sin leer', fmt(sinLeer.selected), sinLeer.selected ? `en ${fmt(sinLeer.distinct)} ${sinLeer.distinct === 1 ? 'ruta' : 'rutas'}: ${losQueMas(sinLeer.values)}` : '');

  const cuando = info.esHoy ? `hoy, ${diaLargo(dia)}` : diaLargo(dia) || diaCorto(dia);
  return {
    nombre: `parte-${dia}`,
    titulo: `Parte del día: ${cuando}`,
    detalle: [datosAl ? `Datos al ${cuandoAR(datosAl)}.` : '', 'Solo cuenta lo que muestra el Mapa.'].filter(Boolean),
    columnas: [
      { titulo: 'Tema', ancho: 170 },
      { titulo: 'Cuánto', ancho: 110, num: true },
      { titulo: 'Detalle', ancho: 540 },
    ],
    filas,
  };
}

/** Arma el parte y lo comparte (celular) o lo descarga (PC). */
export async function parteDelDia(datosAl: string | null | undefined): Promise<void> {
  avisar('Armando el parte del día…');
  try {
    const t = await armarParte(datosAl);
    const como = await compartirPdf(t);
    avisar(como === 'compartido' ? 'Parte compartido.' : 'Parte descargado.');
  } catch (err) {
    avisar(`No se pudo armar el parte: ${(err as Error).message}`, true);
  }
}
