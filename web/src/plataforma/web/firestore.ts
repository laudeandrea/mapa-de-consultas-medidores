import { SIN_INTERNET, SinConexion, token } from './sesion';

/*
 * Firestore por su API REST, con el token de la sesion: leer un documento,
 * listar una coleccion, crear uno con la hora del servidor (los registros de
 * accesos y de errores, la sesion abierta), y lo que escribe el admin (los
 * informes generados, los cambios de ruta, el historial de Cargar reportes;
 * firestore.rules no deja escribir nada mas desde la pagina).
 */

export class SinPermiso extends Error {}

/** El evento de `window` cuando Firestore no deja leer o escribir algo (403/401). */
export const SIN_PERMISO = 'visualizador:sin-permiso';

/** Otro cambio el documento despues de leerlo (escribir con `siNoCambioDesde`): no se escribio nada. */
export class Conflicto extends Error {}

type Valor = Record<string, unknown>;

let docs = '';
/** El nombre de la base para los documentos de un :commit ("projects/p/databases/(default)/documents"). */
let base = '';

export function iniciarFirestore(proyecto: string): void {
  base = `projects/${proyecto}/databases/(default)/documents`;
  docs = `https://firestore.googleapis.com/v1/${base}`;
}

/** Bytes a base64, de a pedazos (String.fromCharCode con un arreglo grande desborda la pila). */
function aBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

function aValor(v: unknown): Valor {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (v instanceof Uint8Array) return { bytesValue: aBase64(v) };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(aValor) } };
  return { mapValue: { fields: aCampos(v as Record<string, unknown>) } };
}

const aCampos = (o: Record<string, unknown>): Record<string, Valor> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, aValor(v)]));

/** El decodificador del navegador (Chrome 140, Safari 18.2, Firefox 133): 7 veces mas rapido que el bucle. */
const deBase64Nativo = (Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array }).fromBase64;

/**
 * Base64 a bytes (las partes de los paquetes llegan asi, de 900 KB: con el
 * bucle, unos 14 ms cada una en un celular lento; con el del navegador, 2).
 */
function deBase64(b64: string): Uint8Array {
  if (deBase64Nativo) return deBase64Nativo.call(Uint8Array, b64);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function deValor(v: Valor | undefined): unknown {
  if (!v || 'nullValue' in v) return null;
  if ('stringValue' in v) return v['stringValue'];
  if ('integerValue' in v) return Number(v['integerValue']);
  if ('doubleValue' in v) return v['doubleValue'];
  if ('booleanValue' in v) return v['booleanValue'];
  if ('timestampValue' in v) return v['timestampValue'];
  if ('bytesValue' in v) return deBase64(String(v['bytesValue']));
  if ('arrayValue' in v) return ((v['arrayValue'] as { values?: Valor[] }).values ?? []).map(deValor);
  if ('mapValue' in v) return deCampos((v['mapValue'] as { fields?: Record<string, Valor> }).fields);
  return null;
}

const deCampos = (c: Record<string, Valor> | undefined): Record<string, unknown> => Object.fromEntries(Object.entries(c ?? {}).map(([k, v]) => [k, deValor(v)]));

/** Se corto al pedir o a mitad de la respuesta (o contesto otro: un wifi con portal); lo cancelado a proposito pasa tal cual. */
function seCorto(err: unknown): never {
  if ((err as Error).name === 'AbortError') throw err;
  throw new SinConexion(SIN_INTERNET);
}

async function pedir(metodo: string, ruta: string, cuerpo?: unknown, signal?: AbortSignal): Promise<Record<string, unknown> | null> {
  // La sesion vencida o sin conexion ya viene con su mensaje (sesion.ts): se deja pasar tal cual.
  const autorizacion = `Bearer ${await token()}`;
  // ":commit" va pegado a la base; lo demas, como una ruta debajo.
  const res = await fetch(ruta.startsWith(':') ? `${docs}${ruta}` : `${docs}/${ruta}`, {
    method: metodo,
    headers: { authorization: autorizacion, ...(cuerpo ? { 'content-type': 'application/json' } : {}) },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
    ...(signal ? { signal } : {}),
  }).catch(seCorto);
  // Caido (5xx) o sin cupo (429: el plan gratis corta hasta el dia siguiente): como en sesion.ts, es estar sin conexion.
  if (res.status >= 500 || res.status === 429) throw new SinConexion(`Sin conexión con los datos (Firestore respondió ${res.status}): probá de nuevo más tarde.`);
  if (res.status === 404 && metodo === 'GET') return null;
  if (res.status === 403 || res.status === 401) {
    // Firestore dijo que no: la sesion de un lector puede haber dejado de ser la de su cuenta (sesionUnica.ts lo
    // revisa en el momento, en vez de esperar a su proxima consulta).
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(SIN_PERMISO));
    throw new SinPermiso(
      metodo === 'GET'
        ? 'Tu cuenta no tiene permiso para ver estos datos: pedile al administrador que te agregue.'
        : // Tambien una pagina que quedo abierta de una version anterior: las reglas nuevas ya no aceptan lo que manda.
          'No se pudo guardar: tu cuenta no tiene permiso, o la página quedó abierta de una versión anterior. Recargala y probá de nuevo.',
    );
  }
  if (!res.ok) {
    const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; status?: string } };
    // Un :commit con condicion (siNoCambioDesde) que no se cumplio: otro escribio el documento mientras tanto.
    if (ruta === ':commit' && ['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'NOT_FOUND'].includes(json.error?.status ?? '')) {
      throw new Conflicto('Mientras se guardaba, alguien más cambió estos datos: no se guardó nada. Probá de nuevo.');
    }
    throw new Error(`Firestore respondió ${res.status}: ${json.error?.message ?? ''}`.trim());
  }
  return (await res.json().catch(seCorto)) as Record<string, unknown>;
}

/** Un documento ("datos/manifiesto"), o null si no existe. */
export async function leer(ruta: string, signal?: AbortSignal): Promise<Record<string, unknown> | null> {
  const doc = await pedir('GET', ruta, undefined, signal);
  return doc ? deCampos(doc['fields'] as Record<string, Valor>) : null;
}

/** Un documento y su hora de ultima escritura (para escribirlo despues solo si nadie lo cambio: `siNoCambioDesde`), o null. */
export async function leerConHora(ruta: string): Promise<{ datos: Record<string, unknown>; hora: string } | null> {
  const doc = await pedir('GET', ruta);
  return doc ? { datos: deCampos(doc['fields'] as Record<string, Valor>), hora: String(doc['updateTime'] ?? '') } : null;
}

/** Todos los documentos de una coleccion, con su id. */
export async function listar(coleccion: string): Promise<Array<{ id: string; datos: Record<string, unknown> }>> {
  const out: Array<{ id: string; datos: Record<string, unknown> }> = [];
  let pagina = '';
  do {
    const q = new URLSearchParams({ pageSize: '300' });
    if (pagina) q.set('pageToken', pagina);
    const res = await pedir('GET', `${coleccion}?${q}`);
    for (const d of (res?.['documents'] as Array<{ name: string; fields?: Record<string, Valor> }> | undefined) ?? []) {
      out.push({ id: d.name.slice(d.name.lastIndexOf('/') + 1), datos: deCampos(d.fields) });
    }
    pagina = String(res?.['nextPageToken'] ?? '');
  } while (pagina);
  return out;
}


/** Un id al azar como los de Firestore (20 letras y numeros). */
function idAlAzar(): string {
  const letras = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => letras[b % letras.length]).join('');
}

/**
 * Escribe un documento con `campoHora` = la hora del servidor (como el
 * serverTimestamp del SDK: un :commit con REQUEST_TIME), asi las reglas pueden
 * exigir que sea exactamente request.time. `nuevo`: solo si no existe (un
 * registro); si no, lo crea o lo reemplaza.
 */
async function escribirConHora(ruta: string, datos: Record<string, unknown>, campoHora: string, nuevo: boolean): Promise<void> {
  await pedir('POST', ':commit', { writes: [escrituraConHora({ ruta, datos, campoHora }, nuevo)] });
}

/** Un documento a escribir con `campoHora` = la hora del servidor. */
export interface EscrituraConHora {
  ruta: string;
  datos: Record<string, unknown>;
  campoHora: string;
  /**
   * Solo si nadie lo cambio desde que se leyo: la hora de leerConHora, o null si no existia (entonces, solo si
   * sigue sin existir). Si no se cumple, no se escribe nada y se lanza Conflicto.
   */
  siNoCambioDesde?: string | null;
}

const escrituraConHora = ({ ruta, datos, campoHora, siNoCambioDesde }: EscrituraConHora, nuevo = false): Record<string, unknown> => {
  const condicion = nuevo || siNoCambioDesde === null ? { exists: false } : siNoCambioDesde ? { updateTime: siNoCambioDesde } : null;
  return {
    update: { name: `${base}/${ruta}`, fields: aCampos(datos) },
    updateTransforms: [{ fieldPath: campoHora, setToServerValue: 'REQUEST_TIME' }],
    ...(condicion ? { currentDocument: condicion } : {}),
  };
};

/**
 * Crea o reemplaza varios documentos de una vez (se escriben todos o ninguno), cada uno con su `campoHora` = la hora
 * del servidor. Con `siNoCambioDesde` en alguno que otro cambio mientras tanto, no se escribe ninguno (Conflicto).
 */
export async function reemplazarVariosConHora(escrituras: EscrituraConHora[]): Promise<void> {
  await pedir('POST', ':commit', { writes: escrituras.map((e) => escrituraConHora(e)) });
}

/** Crea un documento nuevo (con id al azar) en una coleccion, con `campoHora` = la hora del servidor. */
export async function crearConHora(coleccion: string, datos: Record<string, unknown>, campoHora: string): Promise<void> {
  await escribirConHora(`${coleccion}/${idAlAzar()}`, datos, campoHora, true);
}

/** Crea o reemplaza el documento de esa ruta, con `campoHora` = la hora del servidor. */
export async function reemplazarConHora(ruta: string, datos: Record<string, unknown>, campoHora: string): Promise<void> {
  await escribirConHora(ruta, datos, campoHora, false);
}

/** Crea o reemplaza el documento de esa ruta ("informes/bolson/usos/<id>"): lo de los informes, solo el admin. */
export async function escribir(ruta: string, datos: Record<string, unknown>): Promise<void> {
  await pedir('PATCH', ruta, { fields: aCampos(datos) });
}

/** Borra el documento de esa ruta (si no existe, nada). */
export async function borrar(ruta: string): Promise<void> {
  await pedir('DELETE', ruta);
}

/** Los ultimos documentos de una subcoleccion (padre "informes/bolson", coleccion "usos") por un campo, del mayor al menor. */
export async function ultimos(padre: string, coleccion: string, campo: string, limite: number): Promise<Array<{ id: string; datos: Record<string, unknown> }>> {
  const res = (await pedir('POST', `${padre}:runQuery`, {
    structuredQuery: { from: [{ collectionId: coleccion }], orderBy: [{ field: { fieldPath: campo }, direction: 'DESCENDING' }], limit: limite },
  })) as unknown as Array<{ document?: { name: string; fields?: Record<string, Valor> } }> | null;
  return (res ?? []).flatMap((r) => (r.document ? [{ id: r.document.name.slice(r.document.name.lastIndexOf('/') + 1), datos: deCampos(r.document.fields) }] : []));
}
