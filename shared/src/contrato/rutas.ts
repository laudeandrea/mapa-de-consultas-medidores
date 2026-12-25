import type * as T from './tipos.js';

/*
 * El contrato de la API: cada ruta con su metodo HTTP, lo que se pide y lo que
 * se responde. Lo usan los dos lados: el servidor de la PC arma sus rutas con
 * esto y la pagina arma sus pedidos, vayan por HTTP (la PC) o al motor que
 * corre en el navegador (la pagina web, sin servidor). El motor
 * (motor/motor.ts) tiene un manejador por cada ruta de aca y el compilador
 * controla que cada uno responda lo que dice el contrato.
 *
 * Los pedidos GET llevan sus datos en la direccion (?lector=...&dia=...), asi
 * que llegan como texto; el motor los convierte y los controla igual que los
 * de un POST.
 */

/** Un pedido sin datos. */
export type SinDatos = Record<string, never>;

export interface Rutas {
  /** La vista principal (columnas, filas, archivo) y lo que hay para consultar. */
  meta: { metodo: 'GET'; pedido: SinDatos; respuesta: T.Meta };
  /** Una pagina de filas de la vista principal, con la busqueda, los filtros y el orden. */
  rows: { metodo: 'POST'; pedido: T.RowsRequest; respuesta: T.RowsResponse };
  /** Todos los valores de una fila de la vista principal. */
  row: { metodo: 'GET'; pedido: T.RowRequest; respuesta: T.RowResponse };
  /** Los valores de una columna con cuantas filas tiene cada uno (listas de filtros). */
  facets: { metodo: 'POST'; pedido: T.FacetsRequest; respuesta: T.FacetsResponse };
  /** Una entrada por valor de una columna (por ejemplo, por ruta) con los valores mas comunes de otras. */
  groups: { metodo: 'POST'; pedido: T.GroupsRequest; respuesta: T.GroupsResponse };
  /** El autocompletado del buscador. */
  suggest: { metodo: 'POST'; pedido: T.SuggestRequest; respuesta: T.SuggestResponse };
  /** Direcciones parecidas a la escrita ("rivadavia 1200"). */
  direcciones: { metodo: 'POST'; pedido: T.DireccionesRequest; respuesta: T.DireccionesResponse };
  /** La grilla de densidad del mapa. */
  map: { metodo: 'POST'; pedido: T.MapRequest; respuesta: T.MapResponse };
  /** Los puntos de un rectangulo del mapa (o null si son demasiados). */
  points: { metodo: 'POST'; pedido: T.PointsRequest; respuesta: T.PointsResponse };
  /** Las zonas de las rutas: la forma del mapa de zonas o el contorno de sus lecturas. */
  areas: { metodo: 'POST'; pedido: T.AreasRequest; respuesta: T.AreasResponse };
  /** Una tabla de analisis (dia_rutas, medidores_problema). */
  analisis: { metodo: 'POST'; pedido: T.AnalisisRequest; respuesta: T.AnalisisResponse };
  /** El historial de visitas de un medidor. */
  lecturas: { metodo: 'POST'; pedido: T.LecturasRequest; respuesta: T.LecturasResponse };
  /** La visita mas nueva de un medidor cargada desde la pagina (Cargar reportes), para "Ultima lectura"; en la PC, ninguna. */
  'ultima-lectura': { metodo: 'POST'; pedido: T.LecturasRequest; respuesta: T.UltimaLecturaResponse };
  /** Guarda (o deshace) un cambio de ruta o secuencia hecho a mano; solo la PC (en la pagina web va a Firestore). */
  'cambio-ruta': { metodo: 'POST'; pedido: T.CambioRutaRequest; respuesta: T.CambioRutaResponse };
  /** El cambio de ruta o secuencia hecho a mano de un medidor, si tiene. */
  'cambio-ruta/ver': { metodo: 'GET'; pedido: T.CambioRutaVerRequest; respuesta: T.CambioRutaResponse };
  /** El catalogo de codigos de ordenativos (planilla, minuta y criterios agregados). */
  codigos: { metodo: 'GET'; pedido: SinDatos; respuesta: T.CodigosResponse };
  /** Los ordenativos del reporte, agrupados por medidor. */
  ordenativos: { metodo: 'POST'; pedido: T.OrdenativosRequest; respuesta: T.OrdenativosResponse };
  /** Los medidores con un codigo en un periodo, como lista del motor para filtrar el mapa. */
  'lista-ordenativo': { metodo: 'POST'; pedido: T.ListaOrdenativoRequest; respuesta: T.ListaOrdenativoResponse };
  /** Cuantas veces aparece cada codigo en un periodo. */
  'conteo-ordenativos': { metodo: 'POST'; pedido: T.ConteoOrdenativosRequest; respuesta: T.ConteoOrdenativosResponse };
  /** Las fotos de ejemplo de un codigo, de la minuta. */
  'fotos-codigo': { metodo: 'GET'; pedido: T.FotosCodigoRequest; respuesta: T.FotosCodigoResponse };
}

export type Ruta = keyof Rutas;
export type Pedido<R extends Ruta> = Rutas[R]['pedido'];
export type Respuesta<R extends Ruta> = Rutas[R]['respuesta'];

/** El metodo HTTP de cada ruta: con esto el servidor arma sus rutas y el cliente sus pedidos. */
export const METODOS: { readonly [R in Ruta]: Rutas[R]['metodo'] } = {
  meta: 'GET',
  rows: 'POST',
  row: 'GET',
  facets: 'POST',
  groups: 'POST',
  suggest: 'POST',
  direcciones: 'POST',
  map: 'POST',
  points: 'POST',
  areas: 'POST',
  analisis: 'POST',
  lecturas: 'POST',
  'ultima-lectura': 'POST',
  'cambio-ruta': 'POST',
  'cambio-ruta/ver': 'GET',
  codigos: 'GET',
  ordenativos: 'POST',
  'lista-ordenativo': 'POST',
  'conteo-ordenativos': 'POST',
  'fotos-codigo': 'GET',
};

/** Todas las rutas del motor. */
export const RUTAS = Object.keys(METODOS) as Ruta[];

/** Si un nombre ("rows", "analisis"...) es una ruta del motor (sin confundirse con "constructor" y parecidos). */
export function esRuta(nombre: string): nombre is Ruta {
  return Object.prototype.hasOwnProperty.call(METODOS, nombre);
}

/** Las rutas que escriben algo: el servidor solo las acepta en JSON (otra pagina no puede mandarlas). */
export const ESCRIBEN: readonly Ruta[] = ['cambio-ruta'];

/*
 * Lo que atiende solo el servidor de la PC, sin pasar por el motor: volver a
 * leer la base despues de actualizarla y bajar el CSV entero (se pide con un
 * formulario, asi la consulta no tiene limite de largo). En la pagina web,
 * Recargar vuelve a cargar la pagina y el CSV lo arma el motor en el navegador.
 */
export interface RutasServidor {
  reload: { metodo: 'POST'; pedido: SinDatos; respuesta: { rows: number } };
  /** `spec` es el QuerySpec en JSON y `cols`, las columnas separadas por comas (todas si no viene). */
  export: { metodo: 'GET' | 'POST'; pedido: { spec: string; cols?: string }; respuesta: string };
}

