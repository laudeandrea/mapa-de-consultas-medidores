import type { QuerySpec } from '@visualizador/shared/contrato';
import type { Dataset } from '@visualizador/shared/motor/dataset';
import { Motor } from '@visualizador/shared/motor/motor';
import { desempaquetar } from '@visualizador/shared/motor/paquete';
import { abrirFuenteWeb } from './fuente-web';
import type { Manifiesto, Paquete } from './tipos';

/*
 * El motor de la pagina web en segundo plano (un web worker, como
 * src/client/web/motor-worker.ts): arma las tablas de los paquetes y responde
 * cada consulta sin trabar la pantalla, que sigue respondiendo al dedo aunque
 * el celular sea lento. No baja nada: los bytes de cada paquete se los pide a
 * la pagina (arranque.ts), que los toma del navegador o de Firebase con la
 * sesion. Mensajes:
 *
 *   de la pagina      iniciar (manifiesto), api (una consulta), csv (una exportacion),
 *                     paquete-listo (bytes pedidos)
 *   a la pagina       respuesta (de iniciar, api o csv), paquete (pide bytes)
 */

interface Pedido {
  tipo: 'iniciar' | 'api' | 'csv' | 'paquete-listo';
  id: number;
  man?: Manifiesto;
  /** Es supervisor: el motor abre lo de gestion (ver fuente-web.ts). */
  supervisor?: boolean;
  /** Es el admin: suma lo cargado desde la pagina (ver fuente-web.ts). */
  admin?: boolean;
  ruta?: string;
  cuerpo?: Record<string, unknown>;
  spec?: QuerySpec;
  cols?: string[];
  marca?: string;
  bytes?: Uint8Array;
  error?: string;
}

const pagina = self as unknown as {
  postMessage(m: unknown, transferir?: Transferable[]): void;
  addEventListener(tipo: 'message', fn: (ev: MessageEvent<Pedido>) => void): void;
};

let motor: Motor | null = null;
let siguiente = 0;
const esperando = new Map<number, { ok: (b: Uint8Array) => void; mal: (e: Error) => void }>();

/** Pide a la pagina los bytes de un paquete y arma sus tablas aca. */
function traer(nombre: string): Promise<Paquete> {
  const id = ++siguiente;
  pagina.postMessage({ tipo: 'paquete', id, nombre });
  return new Promise<Uint8Array>((ok, mal) => esperando.set(id, { ok, mal })).then(desempaquetar);
}

/**
 * Despues de arrancar, en los ratos libres, lo que arma la primera busqueda:
 * cada columna en minusculas y sin tildes (en un celular eran unos 300 ms la
 * primera vez que se buscaba algo). De a una columna, asi una consulta que
 * llega en el medio no espera a todas.
 */
function prepararBusqueda(ds: Dataset): void {
  const columnas = [...ds.columns];
  const siguiente = (): void => {
    const c = columnas.shift();
    if (!c) return;
    c.lower();
    setTimeout(siguiente, 0);
  };
  empezarPreparacion = siguiente;
  esperarRatoLibre();
}

/**
 * Lo que arma prepararBusqueda empieza recien tras RATO_LIBRE ms sin consultas:
 * primero lo del arranque (el mapa, las zonas). Con un tiempo fijo desde que
 * el motor esta listo, cuando se arma con lo guardado (arranque.ts,
 * anticipar) quedaba listo antes que la pantalla y caia encima de las
 * primeras consultas del mapa (2026-11-19).
 */
const RATO_LIBRE = 1500;
let empezarPreparacion: (() => void) | null = null;
let relojPreparacion: ReturnType<typeof setTimeout> | undefined;
function esperarRatoLibre(): void {
  if (!empezarPreparacion) return;
  clearTimeout(relojPreparacion);
  relojPreparacion = setTimeout(() => {
    const empezar = empezarPreparacion;
    empezarPreparacion = null;
    empezar?.();
  }, RATO_LIBRE);
}

const responder = (id: number, valor: unknown): void => pagina.postMessage({ tipo: 'respuesta', id, ok: true, valor });
const fallar = (id: number, err: unknown): void =>
  pagina.postMessage({ tipo: 'respuesta', id, ok: false, error: (err as Error)?.message ?? String(err), status: (err as { status?: number })?.status ?? 500 });

pagina.addEventListener('message', (ev) => {
  const m = ev.data;
  if (m.tipo === 'paquete-listo') {
    const e = esperando.get(m.id);
    esperando.delete(m.id);
    if (!e) return;
    if (m.bytes) e.ok(m.bytes);
    else e.mal(new Error(m.error ?? 'No se pudo leer el paquete.'));
    return;
  }
  void (async () => {
    try {
      if (m.tipo === 'iniciar') {
        const fuente = await abrirFuenteWeb(m.man!, traer, m.supervisor !== false, m.admin === true);
        motor = new Motor(fuente);
        responder(m.id, true);
        prepararBusqueda(fuente.principal);
      } else if (m.tipo === 'api') {
        // Una consulta: lo que prepara la busqueda espera otro rato libre (si todavia no empezo).
        esperarRatoLibre();
        if (!motor) throw new Error('El motor todavía no arrancó.');
        responder(m.id, await motor.api(m.ruta ?? '', m.cuerpo ?? {}));
      } else if (m.tipo === 'csv') {
        if (!motor) throw new Error('El motor todavía no arrancó.');
        const { filas, columnas } = motor.exportar(m.spec ?? {}, m.cols ?? []);
        responder(m.id, [...motor.csv(filas, columnas, m.marca ?? '')].join(''));
      }
    } catch (err) {
      fallar(m.id, err);
    }
  })();
});
