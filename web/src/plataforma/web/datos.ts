import { FORMATO_DATOS, formatoDe, paginaLee } from '@visualizador/shared/reglas/formato';
import type { ConfigWeb } from './config';
import { borrarRutas } from '../../lib/misRutas';
import { leer } from './firestore';
import { conHistorial, leerIndiceHistorial } from './historial-indice';
import { SinConexion } from './sesion';
import type { Manifiesto } from './tipos';

/*
 * Los datos publicados (como src/client/web/datos.ts): cada paquete se baja
 * una vez por version y queda guardado en el navegador (IndexedDB
 * "visualizador-web", la misma base de siempre: quien ya entro no vuelve a
 * bajar nada), asi volver a entrar no lo baja de nuevo; Cerrar sesion lo
 * borra. En modo prueba se leen de dist/paquetes, sin Firebase.
 *
 * El ultimo manifiesto leido tambien se guarda, con cuando se leyo: sin
 * conexion, la pagina arranca con lo guardado (ver arranque.ts).
 */

const BASE = 'visualizador-web';
const ALMACEN = 'paquetes';

let cfg: ConfigWeb;

export function iniciarDatos(c: ConfigWeb): void {
  cfg = c;
}

export async function leerManifiesto(): Promise<Manifiesto> {
  if (cfg.prueba) {
    let res: Response;
    try {
      res = await fetch('paquetes/manifiesto.json', { cache: 'no-store' });
    } catch {
      throw new SinConexion('Sin conexión con la página de prueba.');
    }
    if (!res.ok) throw new Error('Falta dist/paquetes: corré npm run publicar -- --probar.');
    const man = controlarFormato((await res.json()) as Manifiesto);
    await guardarManifiesto(man);
    return man;
  }
  // El historial cargado desde la pagina va aparte (datos/historial): se lee a la vez y se suma.
  const [m, idx] = await Promise.all([
    leer('datos/manifiesto'),
    leerIndiceHistorial().catch((err: unknown) => {
      console.warn('No se pudo leer el historial cargado desde la página:', (err as Error).message);
      return null;
    }),
  ]);
  if (!m) throw new Error('Todavía no se publicó nada: corré npm run publicar en la PC.');
  const man = conHistorial(controlarFormato(m as unknown as Manifiesto), idx);
  await guardarManifiesto(man);
  return man;
}

/** Lo que dice la pagina cuando lo publicado es mas nuevo que ella (la recarga trae la pagina nueva). */
export const AVISO_PAGINA_VIEJA = 'Hay una versión nueva de la página. Tocá «Volver a intentar» para cargarla.';

/**
 * Datos de un formato que esta pagina no sabe leer (se publicaron con una
 * pagina mas nueva): se pide recargar en vez de romperse despues con un error
 * raro. No se guarda ese manifiesto (sin conexion se sigue con el anterior).
 */
export function controlarFormato(man: Manifiesto): Manifiesto {
  if (!paginaLee(FORMATO_DATOS, formatoDe(man))) throw new Error(AVISO_PAGINA_VIEJA);
  return man;
}

/**
 * Falta una parte de un paquete: se publico de nuevo mientras la pagina estaba
 * abierta y esas partes ya se borraron (publicar las guarda una publicacion
 * mas, asi que pasa solo si la pagina quedo abierta durante dos). Recargando
 * se leen los datos nuevos.
 */
export const AVISO_DATOS_NUEVOS = 'Se publicaron datos nuevos mientras tenías la página abierta. Recargala para verlos.';

/**
 * Falta una parte y lo publicado sigue siendo lo mismo: no es que se
 * publico de nuevo, la publicacion quedo incompleta. Recargar no lo arregla:
 * hay que volver a publicar (el consejo de revision, 2026-11-21: antes decia
 * "recargala" y se quedaba en eso).
 */
export const avisoFaltaParte = (nombre: string): string =>
  `Faltan datos publicados (${nombre}): recargar no lo arregla. Avisale al administrador para que vuelva a publicar.`;

/** El aviso cuando falta una parte: datos nuevos (el manifiesto cambio) o una publicacion incompleta. */
async function avisoSinParte(man: Manifiesto, nombre: string): Promise<string> {
  try {
    const ahora = await leer('datos/manifiesto');
    if (ahora && ahora['version'] === man.version) return avisoFaltaParte(nombre);
  } catch {
    // Sin conexion o sin permiso: lo de siempre.
  }
  return AVISO_DATOS_NUEVOS;
}

const MANIFIESTO = '__manifiesto';

/** Guarda el manifiesto que se acaba de leer (para arrancar sin conexion). */
async function guardarManifiesto(man: Manifiesto): Promise<void> {
  try {
    const db = await abrirBase();
    await new Promise<void>((ok, mal) => {
      const t = db.transaction(ALMACEN, 'readwrite');
      t.objectStore(ALMACEN).put({ man, visto: Date.now() }, MANIFIESTO);
      t.oncomplete = () => ok();
      t.onerror = () => mal(t.error);
    });
  } catch {
    /* sin IndexedDB: sin conexion no va a poder arrancar */
  }
}

/** El ultimo manifiesto leido con conexion y cuando (ms), o null. */
export async function manifiestoGuardado(): Promise<{ man: Manifiesto; visto: number } | null> {
  try {
    const db = await abrirBase();
    const v = await new Promise<{ man: Manifiesto; visto: number } | undefined>((ok, mal) => {
      const p = db.transaction(ALMACEN).objectStore(ALMACEN).get(MANIFIESTO);
      p.onsuccess = () => ok(p.result as { man: Manifiesto; visto: number } | undefined);
      p.onerror = () => mal(p.error);
    });
    return v?.man ? v : null;
  } catch {
    return null;
  }
}

/**
 * Lo publicado es exactamente lo mismo: cada paquete con su hash, partes,
 * version y coleccion, y el historial cargado desde la pagina. Asi el arranque
 * sabe si el motor armado con lo guardado (arranque.ts, anticipar) sirve.
 */
export function mismoManifiesto(a: Manifiesto, b: Manifiesto): boolean {
  if (a.version !== b.version || a.publicado !== b.publicado || (a.historial ?? 0) !== (b.historial ?? 0)) return false;
  const nombres = Object.keys(a.paquetes);
  if (nombres.length !== Object.keys(b.paquetes).length) return false;
  return nombres.every((n) => {
    const x = a.paquetes[n]!;
    const y = b.paquetes[n];
    return !!y && x.hash === y.hash && x.partes === y.partes && (x.version ?? '') === (y.version ?? '') && (x.coleccion ?? '') === (y.coleccion ?? '');
  });
}

// ---------- cache en el navegador ----------

/**
 * La base del navegador, abierta una sola vez por carga de la pagina (abrirla
 * en cada lectura sumaba esperas al arranque del celular). Si otra pestana la
 * borra (Cerrar sesion) o la cambia, esta conexion se suelta y la proxima
 * lectura la vuelve a abrir.
 */
let abierta: Promise<IDBDatabase> | null = null;

function abrirBase(): Promise<IDBDatabase> {
  abierta ??= new Promise<IDBDatabase>((ok, mal) => {
    const pedido = indexedDB.open(BASE, 1);
    pedido.onupgradeneeded = () => pedido.result.createObjectStore(ALMACEN);
    pedido.onsuccess = () => {
      const db = pedido.result;
      db.onversionchange = () => {
        db.close();
        abierta = null;
      };
      db.onclose = () => {
        abierta = null;
      };
      ok(db);
    };
    pedido.onerror = () => mal(pedido.error);
  }).catch((err: unknown) => {
    abierta = null;
    throw err;
  });
  return abierta;
}

/** Cierra la conexion (antes de borrar la base: si quedara abierta, el borrado esperaria). */
async function cerrarBase(): Promise<void> {
  const db = abierta;
  abierta = null;
  if (!db) return;
  try {
    (await db).close();
  } catch {
    /* no se habia podido abrir: no hay nada que cerrar */
  }
}

async function deCache(nombre: string, hash: string): Promise<Blob | null> {
  try {
    const db = await abrirBase();
    const v = await new Promise<{ hash: string; gz: Blob } | undefined>((ok, mal) => {
      const p = db.transaction(ALMACEN).objectStore(ALMACEN).get(nombre);
      p.onsuccess = () => ok(p.result as { hash: string; gz: Blob } | undefined);
      p.onerror = () => mal(p.error);
    });
    return v && v.hash === hash ? v.gz : null;
  } catch {
    return null;
  }
}

async function aCache(nombre: string, hash: string, gz: Blob): Promise<void> {
  try {
    const db = await abrirBase();
    await new Promise<void>((ok, mal) => {
      const t = db.transaction(ALMACEN, 'readwrite');
      t.objectStore(ALMACEN).put({ hash, gz }, nombre);
      t.oncomplete = () => ok();
      t.onerror = () => mal(t.error);
    });
  } catch {
    /* sin IndexedDB (ventana privada, sin lugar): se vuelve a bajar la proxima vez */
  }
}

/**
 * Borra del navegador algunos paquetes guardados: los de gestion, si la cuenta
 * es de un lector (por ejemplo, un supervisor que paso a lector).
 */
export async function olvidarPaquetes(nombres: string[]): Promise<void> {
  try {
    const db = await abrirBase();
    await new Promise<void>((ok, mal) => {
      const t = db.transaction(ALMACEN, 'readwrite');
      for (const n of nombres) t.objectStore(ALMACEN).delete(n);
      t.oncomplete = () => ok();
      t.onerror = () => mal(t.error);
    });
  } catch {
    /* sin IndexedDB: no hay nada guardado */
  }
}

/**
 * Borra del navegador los paquetes que ya no estan en lo publicado (de una
 * publicacion anterior, como las fichas del reparto viejo): no se van a usar
 * mas y ocupaban lugar en el celular.
 */
export async function podarCache(man: Manifiesto): Promise<void> {
  try {
    const db = await abrirBase();
    await new Promise<void>((ok, mal) => {
      const t = db.transaction(ALMACEN, 'readwrite');
      const almacen = t.objectStore(ALMACEN);
      const claves = almacen.getAllKeys();
      claves.onsuccess = () => {
        for (const k of claves.result) if (typeof k === 'string' && k !== MANIFIESTO && !man.paquetes[k]) almacen.delete(k);
      };
      t.oncomplete = () => ok();
      t.onerror = () => mal(t.error);
    });
  } catch {
    /* sin IndexedDB: no hay nada guardado */
  }
}

/** Borra los datos guardados en el navegador (al cerrar sesion). */
export async function borrarCache(): Promise<void> {
  borrarRutas();
  await cerrarBase();
  await new Promise<void>((ok) => {
    try {
      const p = indexedDB.deleteDatabase(BASE);
      p.onsuccess = p.onerror = p.onblocked = () => ok();
    } catch {
      ok();
    }
  });
}

// ---------- bajar y armar ----------

/** Las partes de un paquete, de a cuatro a la vez; `avance` recibe los bytes que llegaron. */
async function bajar(man: Manifiesto, nombre: string, avance: (bytes: number) => void): Promise<Blob> {
  const info = man.paquetes[nombre]!;
  if (cfg.prueba) {
    const res = await fetch(`paquetes/${nombre}.gz`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Falta dist/paquetes/${nombre}.gz.`);
    const gz = await res.blob();
    avance(gz.size);
    return gz;
  }
  const partes: Uint8Array[] = new Array<Uint8Array>(info.partes);
  let siguiente = 0;
  const trabajar = async (): Promise<void> => {
    for (let i = siguiente++; i < info.partes; i = siguiente++) {
      const doc = await leer(`${info.coleccion ?? 'partes'}/${info.version ?? man.version}-${nombre}-${i}`);
      const datos = doc?.['datos'];
      if (!(datos instanceof Uint8Array)) throw new Error(await avisoSinParte(man, nombre));
      partes[i] = datos;
      avance(datos.length);
    }
  };
  await Promise.all([trabajar(), trabajar(), trabajar(), trabajar()]);
  return new Blob(partes as BlobPart[]);
}

async function descomprimir(gz: Blob): Promise<Uint8Array> {
  const flujo = gz.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}

/** El hash de un paquete comprimido, como lo pone npm run publicar en el manifiesto (sha256, los primeros 32 hex). */
export async function hashDe(b: Uint8Array | Blob): Promise<string> {
  const datos = b instanceof Blob ? await b.arrayBuffer() : b;
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', datos as BufferSource));
  return Array.from(h, (x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/**
 * Los bytes de un paquete (descomprimidos, sin armar las tablas): del
 * navegador si ya se bajo esta version, si no de Firebase. `avance` recibe los
 * bytes bajados (para la barra de carga). Las tablas las arma el motor, en
 * segundo plano (motor-worker.ts).
 */
export async function bytesPaquete(man: Manifiesto, nombre: string, avance: (bytes: number) => void = () => {}): Promise<Uint8Array> {
  const info = man.paquetes[nombre];
  if (!info) throw new Error(`Lo publicado no tiene ${nombre}.`);
  // En modo prueba tambien se guarda, como en la pagina: asi se prueba igual (con y sin conexion).
  const guardado = await deCache(nombre, info.hash);
  if (guardado) {
    // Lo guardado puede no leerse (el navegador borro el archivo del Blob para hacer lugar, o quedo roto): antes la
    // pagina fallaba en cada arranque hasta cerrar la sesion; ahora se baja de nuevo y se reemplaza.
    const bytes = await descomprimir(guardado).catch(() => null);
    if (bytes) {
      avance(info.bytes);
      return bytes;
    }
  }
  const gz = await bajar(man, nombre, avance);
  // Solo se guarda lo que es exactamente lo publicado (el hash del manifiesto); si no, el aviso de siempre.
  if ((await hashDe(gz)) !== info.hash) throw new Error(await avisoSinParte(man, nombre));
  await aCache(nombre, info.hash, gz);
  return descomprimir(gz);
}

/**
 * Los bytes de un paquete si ya estan en el navegador con ese hash (null si
 * no): para adelantar el arranque con lo guardado mientras se consulta si hay
 * una publicacion nueva. Nunca baja nada.
 */
export async function bytesGuardados(man: Manifiesto, nombre: string): Promise<Uint8Array | null> {
  const info = man.paquetes[nombre];
  if (!info) return null;
  const gz = await deCache(nombre, info.hash);
  return gz ? descomprimir(gz).catch(() => null) : null;
}
