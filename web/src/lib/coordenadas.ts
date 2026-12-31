/*
 * Coordenadas pegadas en el buscador (el usuario, 2026-12-18: "que se puedan
 * pegar coordenadas y las marque adentro, sin necesidad de marcar un
 * medidor"). Entiende lo que se suele copiar:
 *
 *   -34.6497, -58.6199                  la ficha del medidor, Google Maps
 *   -34.6497 -58.6199 / (-34.6497; -58.6199) / lat: -34.6497 lng: -58.6199
 *   -34,6497 -58,6199                   con coma decimal (separadas por espacio o ;)
 *   34°38'59.0"S 58°37'11.6"W           grados, minutos y segundos (O de oeste tambien)
 *   34.6497° S, 58.6199° W              grados con decimales y hemisferio
 *   https://www.google.com/maps/...     links largos de Maps (?q=, ?query=, @lat,lng, !3d!4d), geo:lat,lng
 *
 * Los links cortos (maps.app.goo.gl) no traen los numeros: para leerlos
 * habria que preguntarle a Google, y el punto no sale de la pagina.
 *
 * Toda Argentina tiene latitud y longitud negativas: si vienen al reves
 * (longitud, latitud) o sin el signo menos, se acomodan. Lo que no cae en
 * Argentina vuelve con `fuera` (si parece una coordenada de verdad, con 3
 * decimales o mas) para avisar en vez de mover el mapa a cualquier lado; dos
 * numeros cualquiera (alturas, rutas) no son coordenadas.
 */

export interface Coordenadas {
  lat: number;
  lng: number;
  /** No cae en Argentina: no se marca, se avisa. */
  fuera: boolean;
}

/** Argentina, con margen (Tierra del Fuego, la Puna, Misiones): para saber el orden y si falta el signo menos. */
const ARGENTINA = { minLat: -56, maxLat: -21, minLng: -74, maxLng: -53 };

const enArgentina = (lat: number, lng: number): boolean => lat >= ARGENTINA.minLat && lat <= ARGENTINA.maxLat && lng >= ARGENTINA.minLng && lng <= ARGENTINA.maxLng;

/** Cuantas cifras decimales tiene un numero escrito ("-34.6497" -> 4). */
const decimales = (s: string): number => s.split(/[.,]/)[1]?.length ?? 0;

/**
 * Dos numeros a latitud y longitud: en el orden en que vinieron, al reves o sin el signo menos, lo primero que caiga
 * en Argentina. Si nada cae y `verosimil` (parece una coordenada de verdad), vuelve como vino, `fuera`.
 */
function orientar(a: number, b: number, verosimil: boolean): Coordenadas | null {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const candidatos: Array<[number, number]> = [
    [a, b],
    [b, a],
    // Sin el signo menos (o con uno solo): en Argentina las dos son negativas.
    [-Math.abs(a), -Math.abs(b)],
    [-Math.abs(b), -Math.abs(a)],
  ];
  for (const [lat, lng] of candidatos) if (enArgentina(lat, lng)) return { lat, lng, fuera: false };
  if (verosimil && Math.abs(a) <= 90 && Math.abs(b) <= 180) return { lat: a, lng: b, fuera: true };
  return null;
}

/** Un link de Google Maps (o geo:) con las coordenadas adentro, solo o dentro de un mensaje ("Mi ubicación: https://..."). */
function deEnlace(t: string): Coordenadas | null {
  const enlace = /(?:https?:\/\/|www\.|maps\.google\.)\S+|geo:\S+/i.exec(t)?.[0];
  if (!enlace) return null;
  let u = enlace;
  try {
    u = decodeURIComponent(enlace.replace(/\+/g, ' '));
  } catch {
    /* un % suelto: se lee tal cual */
  }
  const num = '([+-]?\\d{1,3}\\.\\d+)';
  // El lugar marcado (en /place/... va al final, !3d lat !4d lng) antes que el centro de la vista (@lat,lng).
  const patrones = [
    new RegExp(`!3d${num}!4d${num}`),
    new RegExp(`[?&](?:q|query|ll|daddr|destination|center)=(?:loc:)?\\s*${num}\\s*,\\s*${num}`, 'i'),
    new RegExp(`/maps/(?:search|place|dir)/+${num}\\s*,\\s*${num}`, 'i'),
    new RegExp(`@${num},${num}`),
    new RegExp(`^geo:${num},${num}`, 'i'),
  ];
  for (const re of patrones) {
    const m = re.exec(u);
    if (m) return orientar(Number(m[1]), Number(m[2]), true);
  }
  return null;
}

/** Grados (con minutos y segundos, o con decimales) y el hemisferio: 34°38'59.0"S 58°37'11.6"W. */
function deGrados(t: string): Coordenadas | null {
  if (!t.includes('°') && !/º/.test(t)) return null;
  const s = t.replace(/º/g, '°').replace(/,(?=\d)/g, '.');
  const re = /(-)?\s*([NSEWO])?\s*(\d{1,3}(?:\.\d+)?)\s*°\s*(?:(\d{1,2}(?:\.\d+)?)\s*['′’]\s*)?(?:(\d{1,2}(?:\.\d+)?)\s*(?:"|″|”|''|′′)\s*)?([NSEWO])?/gi;
  const partes: Array<{ valor: number; eje: 'lat' | 'lng' | null }> = [];
  for (const m of s.matchAll(re)) {
    const [, menos, antes, g, mi, se, despues] = m;
    const hemisferio = (despues ?? antes ?? '').toUpperCase();
    const minutos = Number(mi ?? 0);
    const segundos = Number(se ?? 0);
    if (minutos >= 60 || segundos >= 60) return null;
    let valor = Number(g) + minutos / 60 + segundos / 3600;
    if (menos || hemisferio === 'S' || hemisferio === 'W' || hemisferio === 'O') valor = -valor;
    partes.push({ valor, eje: hemisferio === 'N' || hemisferio === 'S' ? 'lat' : hemisferio ? 'lng' : null });
  }
  if (partes.length !== 2) return null;
  const [p, q] = partes as [(typeof partes)[number], (typeof partes)[number]];
  // El hemisferio dice cual es cual; sin el, primero la latitud (orientar acomoda el resto).
  const [lat, lng] = p.eje === 'lng' || q.eje === 'lat' ? [q.valor, p.valor] : [p.valor, q.valor];
  if (p.eje && q.eje) return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng, fuera: !enArgentina(lat, lng) } : null;
  return orientar(lat, lng, true);
}

/** Dos numeros con decimales: "-34.6497, -58.6199", "-34,6497 -58,6199", "lat: -34.6497 lng: -58.6199". */
function deNumeros(t: string): Coordenadas | null {
  const s = t
    .replace(/\b(?:lat(?:itud)?|lng|lon(?:g(?:itud)?)?)\b\s*[:=]?/gi, ' ')
    .replace(/^[\s([{]+|[\s)\]}]+$/g, '')
    .trim();
  let a: string | undefined;
  let b: string | undefined;
  // Con punto decimal, separadas por coma, punto y coma o espacios.
  let m = /^([+-]?\d{1,3}\.\d+)\s*(?:[,;]\s*|\s+)([+-]?\d{1,3}\.\d+)$/.exec(s);
  if (m) [, a, b] = m;
  // Con coma decimal, separadas por punto y coma o espacios.
  if (!m && (m = /^([+-]?\d{1,3},\d+)\s*(?:;\s*|\s+)([+-]?\d{1,3},\d+)$/.exec(s))) [, a, b] = m;
  // Con coma decimal y coma entre las dos: "-34,6497,-58,6199" (o con espacio despues de la del medio).
  if (!m && (m = /^([+-]?\d{1,3}),(\d+)\s*,\s*([+-]?\d{1,3}),(\d+)$/.exec(s))) [a, b] = [`${m[1]}.${m[2]}`, `${m[3]}.${m[4]}`];
  if (!a || !b) return null;
  const da = decimales(a);
  const db = decimales(b);
  // Con un decimal la precision es de 10 km: no es una coordenada que alguien pegue.
  if (da < 2 || db < 2) return null;
  return orientar(Number(a.replace(',', '.')), Number(b.replace(',', '.')), da >= 3 && db >= 3);
}

/** Lo escrito es una coordenada (o un link con una): donde cae, o null si es otra cosa. */
export function leerCoordenadas(texto: string): Coordenadas | null {
  const t = texto
    .replace(/[−‒–—]/g, '-')
    .replace(/ /g, ' ')
    .trim();
  if (!t || t.length > 2000) return null;
  return deEnlace(t) ?? deGrados(t) ?? deNumeros(t);
}

/** Lo escrito es una coordenada que se marca en el mapa (cae en Argentina). */
export function esPunto(texto: string): Coordenadas | null {
  const c = leerCoordenadas(texto);
  return c && !c.fuera ? c : null;
}

/**
 * Que probar cuando lo buscado no encontro nada y parecia una coordenada: si cae fuera de Argentina, o si es un
 * link corto de Google Maps (no trae los numeros). null si no es nada de eso.
 */
export function consejoCoordenadas(texto: string): string | null {
  const t = texto.trim();
  if (/(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(t) && !leerCoordenadas(t)) return 'Ese link corto no trae las coordenadas: en Google Maps, tocá el punto y copiá los números (por ejemplo: -34.6497, -58.6199).';
  if (leerCoordenadas(t)?.fuera) return 'Esa coordenada queda fuera de Argentina: revisá que tenga la latitud y la longitud completas (por ejemplo: -34.6497, -58.6199).';
  return null;
}

/** Como se muestra un punto: "-34.64970, -58.61990" (5 decimales: un metro, como en el padron). */
export const textoDePunto = (lat: number, lng: number): string => `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

/** Que decirle cuando el navegador no da la ubicacion. */
export const sinUbicacion = (err: GeolocationPositionError): string =>
  err.code === err.PERMISSION_DENIED
    ? 'Para ver dónde estás, permití la ubicación para esta página (tocá el candado de la barra de direcciones > Permisos).'
    : 'No se pudo saber dónde estás: revisá que la ubicación del celular esté prendida y probá de nuevo.';
