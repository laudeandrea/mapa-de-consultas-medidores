/*
 * Inicio de sesion con mail y contrasena (Firebase Authentication), por su API
 * REST: sin el SDK de Firebase ni nada que venga de otro sitio (como
 * src/client/web/sesion.ts). Las cuentas las crea el administrador con npm
 * run usuario, que ademas agrega el mail a `permitidos`: firestore.rules solo
 * deja leer los datos a esos mails.
 *
 * Se guarda en el navegador el token para renovar la sesion (asi no hay que
 * entrar cada vez); Cerrar sesion lo borra, junto con los datos bajados. Si la
 * pagina no se usa en VENCE_SIN_USO, la sesion vence sola: un celular perdido
 * o prestado no queda con acceso para siempre (para un lector lo controla
 * ademas Firestore: sesionUnica.ts; aca solo se borra lo guardado antes).
 *
 * Lo que dice la pantalla cuando no se puede entrar (el usuario, 2026-12-20:
 * "que no de info sobre si ese mail esta registrado"): siempre lo mismo
 * (MAL_MAIL_O_CLAVE), sea un mail sin cuenta, una contrasena equivocada, una
 * cuenta deshabilitada o cualquier otra respuesta de Google; solo se distingue
 * lo que no depende de la cuenta (sin conexion, demasiados intentos desde este
 * equipo). La pagina no valida nada por su cuenta: lo decide Google, que
 * ademas tiene la proteccion contra la enumeracion de mails (npm run usuario
 * avisa si se apaga) y frena los intentos seguidos.
 */

/** 30 dias sin abrir la pagina (con conexion): hay que volver a entrar. */
const VENCE_SIN_USO = 30 * 86_400_000;

const GUARDADA = 'visualizador.sesion';
const AUTH = 'https://identitytoolkit.googleapis.com/v1/accounts';
const RENOVAR = 'https://securetoken.googleapis.com/v1/token';

interface Guardada {
  email: string;
  refresh: string;
  /** Ultima vez que se uso con conexion (ms). */
  usado?: number;
  /** El uid de la cuenta en Authentication (las sesiones de antes no lo tienen: llega al renovar el token). */
  uid?: string;
}

let apiKey = '';
let guardada: Guardada | null = null;
let vigente: { token: string; vence: number } | null = null;
/** La renovacion en curso: al arrancar se piden varias cosas a la vez y todas esperan la misma (una sola ida a Google). */
let renovando: Promise<string> | null = null;
let vencida = false;
/** Se acaba de entrar con mail y contrasena (no es una sesion guardada): lo toma arranque.ts. */
let entradaNueva = false;

export class SinSesion extends Error {}

/** La red, Google o Firestore no contestan: no es un problema de la cuenta y se sigue con lo guardado (arranque.ts). */
export class SinConexion extends Error {}

export const SIN_INTERNET = 'Sin conexión a internet: revisá la señal o el wifi y probá de nuevo.';

/** Lo unico que dice la pantalla de entrada cuando Google no deja entrar con ese mail y esa contrasena. */
export const MAL_MAIL_O_CLAVE = 'El mail o la contraseña no son correctos.';
/** Google frena los intentos seguidos desde un equipo (no depende de que el mail tenga cuenta). */
export const DEMASIADOS_INTENTOS = 'Demasiados intentos seguidos: esperá unos minutos y probá de nuevo.';
export const SESION_VENCIDA = 'La sesión venció: entrá de nuevo.';

/** Google contesto que no (un 4xx), con su codigo ("INVALID_LOGIN_CREDENTIALS", "TOKEN_EXPIRED"...). */
class RespuestaDeGoogle extends Error {
  readonly codigo: string;
  constructor(codigo: string) {
    super(codigo);
    this.codigo = codigo;
  }
}

/**
 * Lo que se muestra al entrar con mail y contrasena, segun el codigo de Google:
 * todo lo que tiene que ver con la cuenta (que no exista, que la contrasena este
 * mal, que este deshabilitada, un mail mal escrito o cualquier codigo nuevo) da
 * el mismo mensaje.
 */
export function mensajeAlEntrar(codigo: string): string {
  return codigo.split(' ')[0]?.startsWith('TOO_MANY_ATTEMPTS') ? DEMASIADOS_INTENTOS : MAL_MAIL_O_CLAVE;
}

/**
 * El auth_time de un token de Firebase (segundos): cuando se entro con mail y
 * contrasena. Renovar el token lo conserva; lo firma Google, asi que la pagina
 * no lo puede cambiar (firestore.rules lo compara con el anotado en
 * sesiones/{uid}). 0 si no se puede leer.
 */
export function authTimeDe(jwt: string): number {
  try {
    const datos = jwt.split('.')[1] ?? '';
    const b64 = datos.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(datos.length / 4) * 4, '=');
    const t = (JSON.parse(atob(b64)) as { auth_time?: unknown }).auth_time;
    return typeof t === 'number' && Number.isInteger(t) && t > 0 ? t : 0;
  } catch {
    return 0;
  }
}

function leerGuardada(): Guardada | null {
  try {
    const raw = localStorage.getItem(GUARDADA);
    const g = raw ? (JSON.parse(raw) as Guardada) : null;
    return g?.email && g.refresh ? g : null;
  } catch {
    return null;
  }
}

function guardar(g: Guardada | null): void {
  guardada = g;
  try {
    if (g) localStorage.setItem(GUARDADA, JSON.stringify(g));
    else localStorage.removeItem(GUARDADA);
  } catch {
    /* sin almacenamiento: la sesion dura lo que la pestana */
  }
}

async function pedir(url: string, cuerpo: Record<string, unknown> | URLSearchParams): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      // La clave de API solo acepta pedidos de la pagina (restringida por sitio en
      // Google Cloud): a Google se le dice de que sitio viene, sin la ruta. Lo demas
      // sigue sin Referer (Referrer-Policy: no-referrer en firebase.json).
      referrerPolicy: 'strict-origin',
      headers: { 'content-type': cuerpo instanceof URLSearchParams ? 'application/x-www-form-urlencoded' : 'application/json' },
      body: cuerpo instanceof URLSearchParams ? cuerpo : JSON.stringify(cuerpo),
    });
  } catch {
    throw new SinConexion(SIN_INTERNET);
  }
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  /*
   * Google caido o saturado (5xx, 429) o una respuesta que no es suya (una red con portal de inicio de sesion
   * devuelve su pagina): es como estar sin conexion, no un problema de la cuenta. Con SinConexion, token()
   * no cierra la sesion ni arranque.ts borra lo bajado (con lo guardado, la pagina sigue sin conexion).
   */
  if (!json || res.status >= 500 || res.status === 429) throw new SinConexion(`Sin conexión con las cuentas de Google (respondió ${res.status}): probá de nuevo en unos minutos.`);
  if (!res.ok) throw new RespuestaDeGoogle(String((json['error'] as { message?: string } | undefined)?.message ?? res.status));
  return json;
}

/** Prepara la sesion con la clave del proyecto. Devuelve el mail de la sesion guardada, si hay (y no vencio). */
export function iniciar(clave: string): string | null {
  apiKey = clave;
  guardada = leerGuardada();
  if (guardada?.usado && Date.now() - guardada.usado > VENCE_SIN_USO) {
    guardar(null);
    vencida = true;
  }
  return guardada?.email ?? null;
}

/** La sesion guardada vencio por no usarla (hay que borrar lo bajado y volver a entrar). */
export const sesionVencida = (): boolean => vencida;

export async function entrar(email: string, contrasena: string): Promise<void> {
  let r: Record<string, unknown>;
  try {
    r = await pedir(`${AUTH}:signInWithPassword?key=${apiKey}`, { email: email.trim(), password: contrasena, returnSecureToken: true });
  } catch (err) {
    if (!(err instanceof RespuestaDeGoogle)) throw err;
    // El codigo queda en la consola del navegador (para el administrador); la pantalla dice lo mismo para todo.
    console.warn('No se pudo entrar:', err.codigo);
    throw new Error(mensajeAlEntrar(err.codigo));
  }
  guardar({ email: String(r['email'] ?? email).toLowerCase(), refresh: String(r['refreshToken']), usado: Date.now(), uid: String(r['localId'] ?? '') });
  vigente = { token: String(r['idToken']), vence: Date.now() + (Number(r['expiresIn']) || 3600) * 1000 };
  entradaNueva = true;
}

/** Si se acaba de entrar con mail y contrasena (una sola vez: despues vuelve false). */
export function tomarEntradaNueva(): boolean {
  const n = entradaNueva;
  entradaNueva = false;
  return n;
}

/** El token para leer Firestore (se renueva solo un minuto antes de vencer). */
export async function token(): Promise<string> {
  if (vigente && Date.now() < vigente.vence - 60_000) return vigente.token;
  renovando ??= renovar().finally(() => {
    renovando = null;
  });
  return renovando;
}

async function renovar(): Promise<string> {
  if (!guardada) throw new SinSesion('Entrá con tu mail y contraseña.');
  try {
    const r = await pedir(`${RENOVAR}?key=${apiKey}`, new URLSearchParams({ grant_type: 'refresh_token', refresh_token: guardada.refresh }));
    // Se conservan el uid y el id de la sesion (las sesiones de antes reciben aca su uid).
    const id = String(r['user_id'] ?? '') || guardada.uid;
    guardar({ ...guardada, refresh: String(r['refresh_token'] ?? guardada.refresh), usado: Date.now(), ...(id ? { uid: id } : {}) });
    vigente = { token: String(r['id_token']), vence: Date.now() + (Number(r['expires_in']) || 3600) * 1000 };
    return vigente.token;
  } catch (err) {
    if (err instanceof SinConexion) throw err;
    // Google no renueva (la cuenta se deshabilito o se le corto la sesion, o el token no sirve): a entrar de nuevo.
    if (err instanceof RespuestaDeGoogle) console.warn('No se pudo renovar la sesión:', err.codigo);
    guardar(null);
    throw new SinSesion(SESION_VENCIDA);
  }
}

export function usuario(): string {
  return guardada?.email ?? '';
}

/** El uid de la cuenta ('' si todavia no se sabe). */
export function uid(): string {
  return guardada?.uid ?? '';
}

/** El auth_time del token de esta sesion (cuando se entro con mail y contrasena; 0 si no se sabe). */
export async function authTime(): Promise<number> {
  return authTimeDe(await token());
}

export function salir(): void {
  guardar(null);
  vigente = null;
  renovando = null;
  entradaNueva = false;
}
