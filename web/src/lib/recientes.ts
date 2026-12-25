/*
 * Los ultimos medidores consultados (los ultimos 8 que se abrieron), para
 * volver a uno sin tipearlo: aparecen al tocar el buscador vacio. Se guardan
 * solo en este navegador (la placa, el numero y la direccion) y se borran al
 * cerrar la sesion, junto con los datos bajados. La misma clave de siempre
 * (visualizador.recientes).
 */

export interface Reciente {
  placa: string;
  medidor: string;
  texto: string;
}

const CLAVE = 'visualizador.recientes';
const MAX = 8;

export function recientes(): Reciente[] {
  try {
    const raw = localStorage.getItem(CLAVE);
    const lista = raw ? (JSON.parse(raw) as Reciente[]) : [];
    return Array.isArray(lista) ? lista.filter((r) => r && typeof r.medidor === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

/** Anota un medidor abierto: queda primero (sin repetirse). */
export function anotarReciente(r: Reciente): void {
  if (!r.medidor && !r.placa) return;
  const id = r.placa || r.medidor;
  const lista = [r, ...recientes().filter((x) => (x.placa || x.medidor) !== id)].slice(0, MAX);
  try {
    localStorage.setItem(CLAVE, JSON.stringify(lista));
  } catch {
    /* sin almacenamiento: no se recuerdan */
  }
}

export function borrarRecientes(): void {
  try {
    localStorage.removeItem(CLAVE);
  } catch {
    /* nada que borrar */
  }
}
