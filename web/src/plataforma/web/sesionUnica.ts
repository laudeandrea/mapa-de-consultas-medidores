import { leer, reemplazarConHora, SIN_PERMISO, SinPermiso } from './firestore';
import { authTime, uid, usuario } from './sesion';

/*
 * Una sola sesion abierta por cuenta de lector (el usuario, 2026-11-17: que
 * no compartan la contrasena), que ademas vence a los 30 dias sin usarla. Lo
 * decide Firestore (firestore.rules), no la pagina (el usuario, 2026-12-20:
 * "no puede viajar una solicitud en estado pendiente... cualquier persona que
 * intercepte la senal puede modificarla"): antes la pagina comparaba un id
 * que armaba ella misma y, si no lo podia anotar, lo dejaba "pendiente" en el
 * navegador; alguien que supiera programar podia saltearlo.
 *
 * `sesiones/{uid}` tiene:
 *   authTime  el auth_time del token de Firebase: cuando se entro con mail y
 *             contrasena. Renovar el token lo conserva y lo firma Google: la
 *             pagina no lo puede inventar ni cambiar.
 *   fecha     la hora del servidor de la ultima vez que se uso con conexion.
 *   usuario   el mail.
 *
 * firestore.rules deja leer los datos a un lector solo si el auth_time de su
 * token es el anotado y la fecha no tiene mas de 30 dias; y deja anotar solo
 * el auth_time del propio token, si es mas nuevo que el anotado (entrar en
 * otro equipo se queda con la cuenta; la sesion vieja no puede volver a
 * quedarsela) o el mismo y no vencido (renovar la fecha).
 *
 * La pagina lee el documento solo para saber que pasa y decirlo (la cuenta se
 * abrio en otro equipo, la sesion vencio) y para anotar: si se equivoca o la
 * cambian, Firestore igual no le da los datos. Se consulta (sin el SDK no hay
 * onSnapshot) al abrir la pagina, antes de pedir los datos; y, con un lector,
 * al volver a ella o cuando Firestore niega algo (como mucho una vez cada
 * MINIMO_ENTRE), al volver la conexion y cada CADA mientras esta a la vista.
 */

/** Mientras la pagina esta a la vista, una consulta cada 10 minutos. */
const CADA = 10 * 60_000;
/** Al volver a la pagina, no mas de una consulta cada 30 segundos (cambiar de app muchas veces seguidas). */
const MINIMO_ENTRE = 30_000;
/**
 * La fecha de la sesion se renueva si tiene mas de 12 horas (como mucho dos
 * escrituras por dia y cuenta). Con el reloj del equipo: solo decide cuando
 * pedirlo; si vencio, lo dice Firestore.
 */
export const RENOVAR_CADA = 12 * 3_600_000;

/**
 * ok          esta es la sesion de la cuenta (Firestore da los datos)
 * otro        la cuenta se abrio despues en otro equipo
 * vencida     paso mas de 30 dias sin usarla: hay que entrar de nuevo
 * desconocido no se pudo saber (sin conexion): decide Firestore al pedir los datos
 */
export type EstadoSesion = 'ok' | 'otro' | 'vencida' | 'desconocido';

/** Que hacer con lo anotado en sesiones/{uid}: nada (ok), anotar esta sesion, renovar su fecha, o es de otro equipo. */
export type PasoSesion = 'ok' | 'anotar' | 'renovar' | 'otro' | 'desconocido';

/** Compara lo anotado con el auth_time propio (segundos) y la hora del equipo (ms). */
export function compararSesion(anotado: Record<string, unknown> | null, propio: number, ahora: number): PasoSesion {
  if (!propio) return 'desconocido';
  const suyo = anotado?.['authTime'];
  // Sin documento, de antes de este cambio (sin authTime) o de una entrada anterior: esta sesion es la mas nueva.
  if (typeof suyo !== 'number' || suyo < propio) return 'anotar';
  if (suyo > propio) return 'otro';
  const fecha = Date.parse(String(anotado?.['fecha'] ?? ''));
  return Number.isFinite(fecha) && ahora - fecha < RENOVAR_CADA ? 'ok' : 'renovar';
}

/** Anota esta sesion (con su auth_time y la hora del servidor). Las reglas deciden si se puede. */
async function anotar(id: string, propio: number): Promise<void> {
  await reemplazarConHora(`sesiones/${id}`, { authTime: propio, usuario: usuario() }, 'fecha');
}

/**
 * Deja anotada esta sesion como la de la cuenta (o renovada) y dice como
 * esta. `nueva`: se acaba de entrar con mail y contrasena (se anota sin leer
 * antes). Va antes de pedir los datos: si hay que anotar, Firestore no da los
 * datos de un lector hasta que este anotada.
 */
export async function asegurarSesion(nueva = false): Promise<EstadoSesion> {
  const id = uid();
  let propio: number;
  try {
    propio = await authTime();
  } catch {
    return 'desconocido';
  }
  if (!id || !propio) return 'desconocido';
  let paso: PasoSesion = 'anotar';
  if (!nueva) {
    try {
      paso = compararSesion(await leer(`sesiones/${id}`), propio, Date.now());
    } catch (err) {
      console.warn('No se pudo comprobar la sesión:', (err as Error).message);
      return 'desconocido';
    }
  }
  if (paso === 'ok' || paso === 'otro' || paso === 'desconocido') return paso;
  try {
    await anotar(id, propio);
    return 'ok';
  } catch (err) {
    console.warn('No se pudo anotar la sesión:', (err as Error).message);
    if (!(err instanceof SinPermiso)) return 'desconocido';
    // Firestore no lo dejo: otra entrada mas nueva se quedo con la cuenta (justo ahora), o al renovar pasaron mas de
    // 30 dias. Se dice solo si se ve anotado; si no (por ejemplo, con las reglas de antes de este cambio), decide
    // Firestore al pedir los datos.
    const ahora = compararSesion(await leer(`sesiones/${id}`).catch(() => null), propio, Date.now());
    if (ahora === 'otro') return 'otro';
    return paso === 'renovar' && ahora === 'renovar' ? 'vencida' : 'desconocido';
  }
}

let parar: (() => void) | null = null;

/**
 * Empieza a vigilar la sesion de un lector: si se abrio en otro equipo o
 * vencio, llama a `alTerminar` (una vez) y deja de vigilar. Firestore ya no
 * le da los datos; esto es para cerrar la sesion aca y decir por que.
 */
export function vigilarSesion(alTerminar: (estado: 'otro' | 'vencida') => void): void {
  detenerVigilancia();
  let consultando = false;
  let ultima = Date.now();
  const revisar = async (forzar: boolean): Promise<void> => {
    if (consultando || document.visibilityState !== 'visible' || !navigator.onLine) return;
    if (!forzar && Date.now() - ultima < MINIMO_ENTRE) return;
    consultando = true;
    ultima = Date.now();
    try {
      const estado = await asegurarSesion();
      if ((estado === 'otro' || estado === 'vencida') && parar) {
        detenerVigilancia();
        alTerminar(estado);
      }
    } finally {
      consultando = false;
    }
  };
  const alVolver = (): void => {
    if (document.visibilityState === 'visible') void revisar(false);
  };
  const alConectarse = (): void => void revisar(true);
  // Firestore no dio algo (una ficha, por ejemplo): puede ser que la sesion ya no sea la de la cuenta.
  const alNegarse = (): void => void revisar(false);
  const reloj = setInterval(() => void revisar(true), CADA);
  document.addEventListener('visibilitychange', alVolver);
  window.addEventListener('online', alConectarse);
  window.addEventListener(SIN_PERMISO, alNegarse);
  parar = () => {
    clearInterval(reloj);
    document.removeEventListener('visibilitychange', alVolver);
    window.removeEventListener('online', alConectarse);
    window.removeEventListener(SIN_PERMISO, alNegarse);
  };
}

/** Deja de vigilar (al cerrar la sesion): no quedan relojes ni escuchas. */
export function detenerVigilancia(): void {
  parar?.();
  parar = null;
}
