import { pedir } from '../api/api';
import { tieneColumna } from '../estado/estado';

/*
 * Un color por ciclo, para distinguirlos de un vistazo en la tabla, el
 * resumen, la ficha y el mapa (el mismo reparto de la version anterior,
 * src/client/cycles.ts, y la misma clave en el navegador: cada ciclo
 * conserva su color).
 *
 * Hay mas ciclos (unos 50) que colores distinguibles, asi que el reparto mira
 * los datos: los ciclos con mas medidores (los que estan en curso, que son los
 * que aparecen juntos) reciben un color propio, sin repetir; los demas
 * comparten el que menos se use.
 */

/**
 * 20 colores pensados para diferenciarse entre si (paleta de Sasha Trubetskoy),
 * de los mas marcados a los mas apagados: los primeros van a los ciclos mas grandes.
 */
export const PALETA = [
  '#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231',
  '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#469990',
  '#9a6324', '#fabed4', '#dcbeff', '#800000', '#808000',
  '#000075', '#aaffc3', '#ffd8b1', '#fffac8', '#a9a9a9',
];

const COL = 'ciclo';
const CLAVE = 'visualizador.ciclos';

/** Ciclo -> indice en PALETA. */
const asignados = new Map<string, number>();

/** Reparte los colores segun los ciclos que hay. Una vez, al arrancar. */
export async function iniciarColoresDeCiclos(): Promise<void> {
  if (!tieneColumna(COL)) return;
  const res = await pedir('facets', { col: COL, limit: 5000, order: 'count', includeEmpty: false });
  const ranking = res.values.map((v) => v.value); // de mas a menos medidores

  let guardados: Record<string, number> = {};
  try {
    guardados = JSON.parse(localStorage.getItem(CLAVE) ?? '{}') as Record<string, number>;
  } catch {
    /* sin almacenamiento: se reparte de cero */
  }
  const valido = (i: unknown): i is number => typeof i === 'number' && i >= 0 && i < PALETA.length;

  // Los principales (tantos como colores) no pueden repetir color entre si.
  const principales = ranking.slice(0, PALETA.length);
  const resto = ranking.slice(PALETA.length);
  const tomados = new Set<number>();
  const pendientes: string[] = [];
  for (const c of principales) {
    const s = guardados[c];
    if (valido(s) && !tomados.has(s)) {
      asignados.set(c, s);
      tomados.add(s);
    } else pendientes.push(c);
  }
  // Los nuevos, del mas grande al mas chico, toman los colores libres: primero
  // los que no tenga guardados otro ciclo y, entre esos, los mas marcados.
  const reservados = new Set(Object.values(guardados));
  const libres = PALETA.map((_, i) => i).filter((i) => !tomados.has(i));
  libres.sort((a, b) => Number(reservados.has(a)) - Number(reservados.has(b)) || a - b);
  for (const c of pendientes) {
    const i = libres.shift()!;
    asignados.set(c, i);
    tomados.add(i);
  }

  // El resto comparte: conserva el suyo o toma el menos usado, empezando por
  // el final de la paleta (los de ciclos chicos) para no chocar con los grandes.
  const usos: number[] = PALETA.map((_, i) => (tomados.has(i) ? 1 : 0));
  for (const c of resto) {
    const s = guardados[c];
    const i = valido(s) ? s : usos.lastIndexOf(Math.min(...usos));
    asignados.set(c, i);
    usos[i]!++;
  }

  try {
    localStorage.setItem(CLAVE, JSON.stringify({ ...guardados, ...Object.fromEntries(asignados) }));
  } catch {
    /* no se pudo guardar: el reparto vale igual para esta sesion */
  }
}

/** Indice fijo para un ciclo que no estaba al arrancar. */
function deRepuesto(valor: string): number {
  let h = 0;
  for (let i = 0; i < valor.length; i++) h = (h * 31 + valor.charCodeAt(i)) | 0;
  return Math.abs(h) % PALETA.length;
}

export const esColumnaCiclo = (nombre: string): boolean => nombre === COL;

/** Color del ciclo (`#rrggbb`), el mismo en las etiquetas y en las zonas del mapa. */
export const colorDeCiclo = (valor: string): string => PALETA[asignados.get(valor) ?? deRepuesto(valor)]!;
