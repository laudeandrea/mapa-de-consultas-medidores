/*
 * Lo generado antes en las pestanas de informes (el usuario, 2026-11-09:
 * "cada vez que utilice la parte de Errores de bolson o Auditorias internas,
 * aparezca algo asi", con la lista de las auditorias como ejemplo): cada vez
 * que "Generar" termina bien se anota un resumen de lo generado, y la pestana
 * lo muestra abajo, aunque se cierre la pagina. De cada uno se baja el
 * resumen en PDF (resumen.ts; el usuario, 2026-11-10: "tiene que ser un
 * archivo", para pasarlo al grupo de calidad), el de recien generado o uno de
 * antes.
 *
 *   - Auditorias internas: lector, legajo, ruta, fechas de lectura y de
 *     auditoria, quien la audito, muestra, errores (y cuantos de cada tipo),
 *     fotos y el % contra el maximo que se uso.
 *   - Errores de bolson: lector, legajo, casos, cuantos de cada tipo de multa
 *     y de cada detalle (el motivo), y el acumulado del anio.
 *
 * Lo agregado el 2026-11-10 (muestra, tipos, detalles...) es opcional: lo
 * anotado antes se sigue leyendo, y su PDF dice "-" donde falta.
 *
 * Donde se guarda (useRegistro.ts): en la pagina web, entrando con una cuenta
 * de administrador, en Firestore (el usuario, 2026-11-10: "algo que pueda
 * consultar desde cualquier navegador con rol de admin ... tenerlo solo en la
 * pc del trabajo es un limitante"; antes habia elegido solo el navegador), en
 * informes/{tipo}/usos/{idDeUso}; en la PC (npm start) y en la pagina de
 * prueba, en este navegador (localStorage). Lo de este navegador tambien es lo
 * que falta subir: lo de antes del 2026-11-10 y lo que no se pudo subir sin
 * conexion se sube la proxima vez. Sin datos de clientes: ni cuentas, ni
 * medidores, ni direcciones. Los ultimos MAX usos de cada pestana; generar de
 * nuevo el mismo Excel, solapa y periodo reemplaza al anterior (en la nube,
 * el mismo documento). Las funciones de las listas son puras
 * (web/test/registro.test.ts); las del almacenamiento no fallan si el
 * navegador no deja guardar.
 */

export interface FilaAuditoria {
  nombre: string;
  legajo: string;
  ruta: string;
  /** La fecha de la auditoria, dd/mm/aaaa. */
  fecha: string;
  /** Los multables (lo anotado antes del 2026-12-24: todos). */
  errores: number;
  /** Los NO MULTABLES; sin ninguno (o lo anotado antes), no esta. */
  noMultables?: number;
  fotos: number;
  /** De 0 a 1, como en DatosAuditorias. */
  porcentaje: number;
  excedido: boolean;
  /** La fecha en que se leyo la ruta (Fecha realizada), dd/mm/aaaa. */
  lectura?: string;
  /** Las lecturas auditadas. */
  muestra?: number;
  /** Los errores de cada tipo ("Omisión"...), en el orden del Word, solo los que tiene. Lo anotado antes del 2026-12-24, con otros nombres (../resumen.ts, DE_ANTES). */
  tipos?: [string, number][];
  /** Quien la audito (el usuario, 2026-12-10); lo anotado antes no lo tiene. */
  auditor?: string;
}

export interface FilaBolson {
  nombre: string;
  legajo: string;
  casos: number;
  /** Cada tipo de multa con sus casos, en el orden del informe. */
  tipos: [string, number][];
  /** Cada detalle de multa (el motivo) con sus casos, el de mas casos primero. */
  detalles?: [string, number][];
  /** Los errores del lector en el anio (la solapa anual). */
  acumulado?: number;
}

/** Un "Generar" que termino bien. */
export interface Uso<F> {
  /** Cuando, ISO. */
  cuando: string;
  /** El nombre del Excel. */
  archivo: string;
  solapa: string;
  /** El periodo que dice el Word ("OCTUBRE 16-09 al 15-10", "05-10 al 15-10"). */
  periodo: string;
  /** Auditorias: el maximo permitido que se uso (%). */
  maximo?: number;
  /** Bolson: quien lo elaboro, las fechas de las penalizaciones ("21/09/2026 al 25/09/2026") y el anio del acumulado. */
  elaborado?: string;
  penalizaciones?: string;
  anio?: number;
  filas: F[];
}

/** Las dos pestanas: el nombre de su coleccion en la nube (informes/{tipo}/usos) y de lo guardado en el navegador. */
export type Tipo = 'auditorias' | 'bolson';
export interface FilasDe {
  auditorias: FilaAuditoria;
  bolson: FilaBolson;
}

export const CLAVES: Record<Tipo, string> = {
  auditorias: 'visualizador.informes.registro.auditorias',
  bolson: 'visualizador.informes.registro.bolson',
};

/** Cuantos usos se recuerdan por pestana. */
export const MAX = 50;

const esTexto = (v: unknown): v is string => typeof v === 'string';
const esNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** [["Error de lectura", 3], ...]. */
const esCuentas = (v: unknown): v is [string, number][] => Array.isArray(v) && v.every((t) => Array.isArray(t) && esTexto(t[0]) && esNumero(t[1]));
/** Un campo opcional: que no este o que sea de su tipo. */
const opcional = <T>(v: unknown, es: (v: unknown) => v is T): boolean => v === undefined || es(v);

function esFilaAuditoria(f: unknown): f is FilaAuditoria {
  const o = f as Partial<FilaAuditoria> | null;
  return Boolean(o) && esTexto(o!.nombre) && esTexto(o!.legajo) && esTexto(o!.ruta) && esTexto(o!.fecha) && esNumero(o!.errores) && esNumero(o!.fotos) && esNumero(o!.porcentaje) && typeof o!.excedido === 'boolean' && opcional(o!.lectura, esTexto) && opcional(o!.muestra, esNumero) && opcional(o!.tipos, esCuentas) && opcional(o!.auditor, esTexto) && opcional(o!.noMultables, esNumero);
}

function esFilaBolson(f: unknown): f is FilaBolson {
  const o = f as Partial<FilaBolson> | null;
  return Boolean(o) && esTexto(o!.nombre) && esTexto(o!.legajo) && esNumero(o!.casos) && esCuentas(o!.tipos) && opcional(o!.detalles, esCuentas) && opcional(o!.acumulado, esNumero);
}

/** Como es una fila de cada pestana. */
export const ES_FILA: { [T in Tipo]: (f: unknown) => f is FilasDe[T] } = { auditorias: esFilaAuditoria, bolson: esFilaBolson };

/** Los usos guardados (el JSON de localStorage), sin los que no tengan la forma esperada. */
export function leerUsos<F>(raw: string | null, esFila: (f: unknown) => f is F): Uso<F>[] {
  let lista: unknown;
  try {
    lista = raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
  return usosDe(lista, esFila);
}

/** Los usos de una lista (lo guardado en el navegador o lo leido de la nube), sin los que no tengan la forma esperada. */
export function usosDe<F>(lista: unknown, esFila: (f: unknown) => f is F): Uso<F>[] {
  if (!Array.isArray(lista)) return [];
  return lista
    .filter((u): u is Uso<F> => {
      const o = u as Partial<Uso<F>> | null;
      return Boolean(o) && esTexto(o!.cuando) && esTexto(o!.archivo) && esTexto(o!.solapa) && esTexto(o!.periodo) && opcional(o!.maximo, esNumero) && opcional(o!.elaborado, esTexto) && opcional(o!.penalizaciones, esTexto) && opcional(o!.anio, esNumero) && Array.isArray(o!.filas);
    })
    .map((u) => ({ ...u, filas: u.filas.filter(esFila) }))
    .slice(0, MAX);
}

/** Agrega un uso al principio; el que tenia el mismo Excel, solapa y periodo se va (queda el nuevo). */
export function agregarUso<F>(lista: Uso<F>[], uso: Uso<F>): Uso<F>[] {
  const id = idDeUso(uso);
  return [uso, ...lista.filter((u) => idDeUso(u) !== id)].slice(0, MAX);
}

/**
 * El id de un uso: el mismo Excel, solapa y periodo dan el mismo (en la nube,
 * generar de nuevo reemplaza el documento). 16 cifras hexadecimales de dos
 * FNV-1a de 32 bits sobre el texto.
 */
export function idDeUso(u: { archivo: string; solapa: string; periodo: string }): string {
  const texto = [u.archivo, u.solapa, u.periodo].join('\u0000');
  const fnv = (semilla: number): string => {
    let h = semilla >>> 0;
    for (let i = 0; i < texto.length; i++) {
      h ^= texto.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  };
  return fnv(0x811c9dc5) + fnv(0x2f6b3d1a);
}

/** Cuantos casos de cada tipo de multa, en el orden dado (los tipos del informe). */
export function contarTipos(tipos: string[], casos: { tipoMulta: string }[]): [string, number][] {
  const n = new Map<string, number>();
  for (const c of casos) n.set(c.tipoMulta, (n.get(c.tipoMulta) ?? 0) + 1);
  const orden = [...tipos, ...[...n.keys()].filter((t) => !tipos.includes(t))];
  return orden.filter((t) => n.has(t)).map((t) => [t, n.get(t)!]);
}

/** Cuantas veces esta cada valor, el de mas veces primero (el mismo numero, por orden alfabetico). */
export function contarValores(valores: string[]): [string, number][] {
  const n = new Map<string, number>();
  for (const v of valores) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'));
}

/** "06/11/2026 14:32". */
export function cuandoTexto(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const dos = (n: number): string => String(n).padStart(2, '0');
  return `${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
}

// ---------- en este navegador (localStorage) ----------

/** Lo guardado en este navegador de una pestana (en la nube: lo que falta subir). */
export function locales<T extends Tipo>(tipo: T): Uso<FilasDe[T]>[] {
  try {
    return leerUsos(localStorage.getItem(CLAVES[tipo]), ES_FILA[tipo]);
  } catch {
    return [];
  }
}

/** Guarda la lista en este navegador (vacia: borra la clave). */
export function guardarLocales<T extends Tipo>(tipo: T, lista: Uso<FilasDe[T]>[]): void {
  try {
    if (lista.length) localStorage.setItem(CLAVES[tipo], JSON.stringify(lista));
    else localStorage.removeItem(CLAVES[tipo]);
  } catch {
    /* sin almacenamiento (o lleno): queda solo mientras la pagina este abierta */
  }
}
