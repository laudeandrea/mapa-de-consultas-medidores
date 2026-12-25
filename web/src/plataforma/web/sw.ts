// Service worker de la pagina web (Firebase), como src/client/sw.js: guarda
// la pagina en el celular (el html, los modulos, los estilos y
// config-web.json) para que abra aunque no haya conexion. El html y
// config-web.json se piden primero a la red, asi no queda una version
// vieja: lo guardado se usa solo si no hay internet o la red no contesta en
// unos segundos (senal colgada; ESPERA_RED_MS). Los modulos y estilos de
// assets/ llevan su huella en el nombre (otra version, otro nombre): salen de
// lo guardado sin esperar a la red (deAssets). Los datos no pasan por aca: los
// baja la pagina de Firestore y los guarda en el navegador (IndexedDB,
// plataforma/web/datos.ts); Firestore no se toca.
//
// Tambien guarda los mosaicos del fondo del mapa (Esri) que ya se vieron, asi
// sin senal se ve el mapa de la zona y no solo los puntos: primero lo
// guardado, y se piden a Esri los que faltan. Como mucho MAX_MOSAICOS (unos
// 60 MB; se recorta cada RECORTAR_CADA guardados); pasado eso se borran los
// mas viejos. Un mosaico es solo una imagen
// del mapa: no lleva datos. Lo registra plataforma/web/arranque.ts y el
// armado de la pagina web (vite.config.ts) lo deja como sw.js, sin los tipos;
// en la PC no se usa.
//
// Es un script comun, no un modulo (sin import ni export): asi lo carga el
// navegador. Se revisa aparte, con los tipos de un service worker
// (tsconfig.sw.json).

/** El service worker (self, con sus tipos: el instalar, activar y los pedidos). */
const sw = self as unknown as ServiceWorkerGlobalScope;

const CACHE = 'visualizador-pagina-v1';
const MOSAICOS = 'visualizador-mosaicos-v1';
const MAX_MOSAICOS = 2500;
const ESRI = 'https://server.arcgisonline.com/';

/** Cada cuantos mosaicos guardados se recorta lo guardado (recorrer las 2500 claves con cada uno trababa el mapa). */
const RECORTAR_CADA = 60;
let guardadosSinRecortar = RECORTAR_CADA;
let recortando: Promise<void> = Promise.resolve();

/** Deja como mucho MAX_MOSAICOS: se borran los mas viejos (en el orden en que se guardaron). */
async function recortarMosaicos(cache: Cache): Promise<void> {
  const claves = await cache.keys();
  for (const k of claves.slice(0, Math.max(0, claves.length - MAX_MOSAICOS))) await cache.delete(k);
}

/**
 * Un mosaico del fondo: lo guardado primero; si no esta, se pide (con CORS,
 * para poder guardarlo). Llega al mapa apenas llega de la red: guardarlo (y
 * de vez en cuando recortar lo guardado) va despues, sin hacerlo esperar.
 */
async function mosaico(ev: FetchEvent): Promise<Response> {
  const pedido = ev.request;
  const cache = await caches.open(MOSAICOS);
  const guardado = await cache.match(pedido.url);
  if (guardado) return guardado;
  let res: Response;
  try {
    res = await fetch(pedido.url, { mode: 'cors', credentials: 'omit' });
  } catch {
    // Sin CORS o sin conexion: como lo pidio la pagina, sin guardarlo.
    return fetch(pedido);
  }
  if (res.ok) {
    const copia = res.clone();
    ev.waitUntil(
      (async () => {
        await cache.put(pedido.url, copia);
        if (++guardadosSinRecortar < RECORTAR_CADA) return;
        guardadosSinRecortar = 0;
        recortando = recortando.then(() => recortarMosaicos(cache)).catch(() => {});
        await recortando;
      })().catch(() => {}),
    );
  }
  return res;
}

/**
 * Los archivos de assets/ llevan su huella en el nombre (Vite): el mismo
 * nombre es siempre el mismo contenido. Van primero de lo guardado, sin
 * preguntar a la red ni volver a guardarlos en cada arranque (asi el
 * navegador conserva lo ya compilado de los modulos y la pagina abre antes);
 * uno nuevo (despues de desplegar) se baja y se guarda la primera vez.
 */
async function deAssets(ev: FetchEvent, cache: Cache): Promise<Response> {
  const pedido = ev.request;
  const guardado = await cache.match(pedido);
  if (guardado) return guardado;
  const res = await fetch(pedido);
  if (res.ok && res.type === 'basic') {
    ev.waitUntil(
      cache
        .put(pedido, res.clone())
        .then(() => limpiarAssets(cache))
        .catch(() => {}),
    );
  }
  return res;
}

/** Las librerias de los informes: no estan en archivos-web.json (se bajan al usarlas) y no se borran. */
const LIBRERIAS = /\/assets\/(xlsx|jszip)-\d/;
let limpieza: Promise<void> | null = null;

/**
 * Un archivo de assets/ que no estaba guardado es de una version nueva de la
 * pagina: una vez, se borran los de versiones anteriores que ya no estan en
 * archivos-web.json (si no, se juntaban con cada despliegue).
 */
function limpiarAssets(cache: Cache): Promise<void> {
  limpieza ??= (async () => {
    const res = await fetch('archivos-web.json', { cache: 'no-store' });
    if (!res.ok) return;
    const vigentes = new Set(((await res.json()) as string[]).map((a) => new URL(a, sw.registration.scope).href));
    for (const k of await cache.keys()) {
      const ruta = new URL(k.url).pathname;
      if (ruta.includes('/assets/') && !vigentes.has(k.url) && !LIBRERIAS.test(ruta)) await cache.delete(k);
    }
  })().catch(() => {
    limpieza = null;
  });
  return limpieza;
}

sw.addEventListener('install', (ev) => {
  ev.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        // La lista de archivos la escribe el armado de la pagina web (vite.config.ts).
        const res = await fetch('archivos-web.json', { cache: 'no-store' });
        const lista = res.ok ? ((await res.json()) as string[]) : [];
        await cache.addAll(['./', ...lista]);
      } catch {
        /* sin la lista: se guardan a medida que se piden */
      }
      await sw.skipWaiting();
    })(),
  );
});

sw.addEventListener('activate', (ev) => {
  ev.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== CACHE && k !== MOSAICOS) await caches.delete(k);
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener('fetch', (ev) => {
  const pedido = ev.request;
  if (pedido.method !== 'GET') return;
  if (pedido.url.startsWith(ESRI) && pedido.url.includes('/tile/')) {
    ev.respondWith(mosaico(ev));
    return;
  }
  const url = new URL(pedido.url);
  if (url.origin !== sw.location.origin) return;
  ev.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      if (url.pathname.includes('/assets/')) {
        try {
          return await deAssets(ev, cache);
        } catch {
          /* sin conexion y sin guardar: como los demas, abajo */
        }
      }
      return primeroLaRed(ev, cache);
    })(),
  );
});

/**
 * Cuanto se espera a la red, habiendo algo guardado. Con la senal colgada
 * ("rayitas" sin datos) los pedidos no fallan: quedan esperando, y la pagina
 * no se veia (revision de rendimiento, 2026-11-26: nada en 20 s; sin red, el
 * mapa en 0,2 s).
 */
const ESPERA_RED_MS = 3000;

/**
 * El html, config-web.json y lo demas que no es de assets/: primero la red,
 * asi no queda una version vieja. Si la red falla, o no contesta en
 * ESPERA_RED_MS, lo guardado; lo que llegue tarde se guarda igual para la
 * proxima vez.
 */
async function primeroLaRed(ev: FetchEvent, cache: Cache): Promise<Response> {
  const pedido = ev.request;
  const guardado = (await cache.match(pedido, { ignoreSearch: true })) ?? (pedido.mode === 'navigate' ? await cache.match('./') : undefined);
  const red = fetch(pedido);
  // Se copia antes de que la pagina lea la respuesta (este then va primero).
  ev.waitUntil(
    red
      .then((res) => (res.ok && res.type === 'basic' ? cache.put(pedido.mode === 'navigate' ? './' : pedido, res.clone()) : undefined))
      .catch(() => {}),
  );
  if (!guardado) return red;
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const tope = new Promise<null>((listo) => {
    reloj = setTimeout(() => listo(null), ESPERA_RED_MS);
  });
  try {
    return (await Promise.race([red, tope])) ?? guardado;
  } catch {
    return guardado;
  } finally {
    clearTimeout(reloj);
  }
}
