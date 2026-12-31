/*
 * Fechas, siempre en dias de Argentina y como van en la base: AAAA-MM-DD
 * ("2026-09-24"), con o sin la hora ("2026-09-22T13:55:20.000-03:00"). Las
 * usan los dos lados: el servidor (la marca de quien exporto y cuando) y la
 * pagina (los filtros por fecha, los periodos rapidos, lo que se muestra).
 * Solo Intl y Date: nada propio de Node ni del navegador.
 */

export interface Rango {
  desde: string;
  hasta: string;
}

export const SIN_FECHAS: Rango = { desde: '', hasta: '' };

export const ZONA_AR = 'America/Argentina/Buenos_Aires';

const aDia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_AR, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Hoy en Argentina (AAAA-MM-DD). */
export const hoyAR = (): string => aDia.format(new Date());

/** El dia de una fecha y hora cualquiera (ISO), en Argentina; un dia solo (AAAA-MM-DD) queda igual. */
export const diaAR = (iso: string): string => (esDia(iso) ? iso : aDia.format(new Date(iso)));

const aCuando = new Intl.DateTimeFormat('es-AR', {
  timeZone: ZONA_AR,
  weekday: 'long',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Las partes de una fecha formateada (dia, mes, hora...), por nombre. */
const partes = (formato: Intl.DateTimeFormat, fecha: Date): Record<string, string> =>
  Object.fromEntries(formato.formatToParts(fecha).map((x) => [x.type, x.value]));

/**
 * "jueves 24/09, 13:28" (en Argentina) de una fecha y hora ISO; de un dia solo
 * (AAAA-MM-DD), "jueves 24/09", sin hora: new Date('2026-10-06') es la
 * medianoche en UTC, que en Argentina es el 05/10 a las 21.
 */
export function cuandoAR(iso: string): string {
  if (esDia(iso)) {
    const d = partes(aCuando, new Date(`${iso}T12:00:00-03:00`));
    return `${d['weekday']} ${d['day']}/${d['month']}`;
  }
  const p = partes(aCuando, new Date(iso));
  return `${p['weekday']} ${p['day']}/${p['month']}, ${p['hour']}:${p['minute']}`;
}

const aFechaHora = new Intl.DateTimeFormat('es-AR', {
  timeZone: ZONA_AR,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** "26/09/2026 10:15", en hora de Argentina. */
export function fechaHoraAR(fecha: Date): string {
  const p = partes(aFechaHora, fecha);
  return `${p['day']}/${p['month']}/${p['year']} ${p['hour']}:${p['minute']}`;
}

/** El valor parece una fecha (AAAA-MM-DD, con o sin hora). */
export const esFecha = (v: string): boolean => /^\d{4}-\d{2}-\d{2}(?:$|[T ])/.test(v);

/** Es un dia solo, sin hora (AAAA-MM-DD). */
export const esDia = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * Una fecha para leer: "2026-10-02" -> "02/10/2026"; "2026-09-22T13:55:20.000-03:00"
 * -> "22/09/2026 13:55" (la hora como viene, que ya es la de Argentina); una
 * en UTC ("...Z"), en hora de Argentina. Lo que no es una fecha queda igual.
 */
export function fechaVisible(v: string): string {
  if (!esFecha(v)) return v;
  if (v.length === 10) return diaCorto(v);
  if (/[zZ]$/.test(v)) return fechaHoraAR(new Date(v));
  return `${diaCorto(v.slice(0, 10))} ${v.slice(11, 16)}`;
}

/** Un dia mas o menos `n` dias. */
export function sumarDias(dia: string, n: number): string {
  const [y, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}

/** El mismo dia `meses` antes; si ese mes es mas corto, su ultimo dia (setUTCMonth solo pasa del 31/08 al 03/03). */
export function mesesAntes(hasta: string, meses: number): string {
  const m = new Date(`${hasta}T12:00:00Z`);
  const finDeEseMes = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() - meses + 1, 0)).toISOString().slice(0, 10);
  m.setUTCMonth(m.getUTCMonth() - meses);
  return [m.toISOString().slice(0, 10), finDeEseMes].sort()[0]!;
}

/** Dias entre dos fechas (b - a). */
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** "2026-09-24" -> "24/09/2026". */
export const diaCorto = (d: string): string => (esDia(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : d);

export interface Periodo {
  nombre: string;
  rango: () => Rango;
}

/** Los periodos rapidos, en el orden en que se muestran. */
export const PERIODOS: Periodo[] = [
  { nombre: 'Todo', rango: () => SIN_FECHAS },
  { nombre: 'Hoy', rango: () => ({ desde: hoyAR(), hasta: hoyAR() }) },
  { nombre: 'Ayer', rango: () => ({ desde: sumarDias(hoyAR(), -1), hasta: sumarDias(hoyAR(), -1) }) },
  { nombre: 'Últimos 7 días', rango: () => ({ desde: sumarDias(hoyAR(), -6), hasta: hoyAR() }) },
  { nombre: 'Este mes', rango: () => ({ desde: `${hoyAR().slice(0, 8)}01`, hasta: hoyAR() }) },
  {
    nombre: 'Mes pasado',
    rango: () => {
      const primero = `${hoyAR().slice(0, 8)}01`;
      const fin = sumarDias(primero, -1);
      return { desde: `${fin.slice(0, 8)}01`, hasta: fin };
    },
  },
];

/** Los dos rangos son el mismo. */
export const mismoRango = (a: Rango, b: Rango): boolean => a.desde === b.desde && a.hasta === b.hasta;

/** Hay alguna fecha puesta. */
export const conFechas = (r: Rango): boolean => !!(r.desde || r.hasta);

/** "últimos 7 días", "del 01/09/2026 al 24/09/2026", "desde el 01/09/2026"... */
export function rangoEnTexto(desde: string, hasta: string): string {
  const r = { desde, hasta };
  const p = PERIODOS.find((x) => x.nombre !== 'Todo' && mismoRango(x.rango(), r));
  if (p) return p.nombre.toLowerCase();
  if (desde && hasta) return desde === hasta ? `el ${diaCorto(desde)}` : `del ${diaCorto(desde)} al ${diaCorto(hasta)}`;
  if (desde) return `desde el ${diaCorto(desde)}`;
  if (hasta) return `hasta el ${diaCorto(hasta)}`;
  return 'todas';
}
