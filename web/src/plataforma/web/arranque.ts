import type { QuerySpec } from '@visualizador/shared/contrato';
import { Motor } from '@visualizador/shared/motor/motor';
import { desempaquetar, TODOS_LOS_DE_GESTION } from '@visualizador/shared/motor/paquete';
import { usarMotor } from '../../api/api';
import type { MotorLocal } from '../../api/api';
import { alMostrarError, avisar } from '../../estado/avisos';
import type { Rol } from '../../estado/estado';
import { conMapa, estado, olvidarBusqueda } from '../../estado/estado';
import { marcaExportacion, ponerQuienExporta } from '../../exportar/exportar';
import { esMovil } from '../../lib/movil';
import { borrarRecientes } from '../../lib/recientes';
import { olvidarVista } from '../../mapa/preferencias';
import { useSesionPagina } from '../pagina';
import { mostrarCarga, mostrarError, pedirSesion } from './estadoAcceso';
import { leerConfig } from './config';
import type { ConfigWeb } from './config';
import { borrarCache, bytesGuardados, bytesPaquete, iniciarDatos, leerManifiesto, manifiestoGuardado, mismoManifiesto, olvidarPaquetes, podarCache } from './datos';
import { instalarRegistroDeFallos } from './fallos';
import { crearConHora, iniciarFirestore, leer, SinPermiso } from './firestore';
import { abrirFuenteWeb } from './fuente-web';
import { iniciar, salir, sesionVencida, SinSesion, token, tomarEntradaNueva, uid, usuario } from './sesion';
import { asegurarSesion, detenerVigilancia, vigilarSesion } from './sesionUnica';
import type { Manifiesto } from './tipos';

/*
 * Arranque de la pagina web (Firebase), como src/client/web/arranque.ts: pide
 * mail y contrasena si no hay una sesion guardada, baja lo publicado (o lo
 * toma del navegador) con una barra de avance, arma el motor y se lo pasa a
 * api.ts: desde ahi la pagina funciona igual que en la PC, pero sin servidor.
 *
 * Sin conexion (en la calle, sin senal), arranca con lo guardado en el
 * navegador: la pagina (sw.js) y los datos de la ultima vez, si se entro con
 * conexion en los ultimos SIN_CONEXION_DIAS dias. Pasado ese plazo pide entrar
 * de nuevo con conexion, asi una cuenta dada de baja no sigue viendo datos.
 *
 * Seguridad: la sesion vence a los 30 dias sin usar la pagina (sesion.ts; se
 * borra lo bajado), y cada entrada con conexion queda anotada en Firestore
 * (quien, cuando y desde que equipo: navegador, pantalla e idioma; npm run
 * usuario -- --accesos lo muestra). Un lector tiene una sola sesion abierta
 * y la suya vence a los 30 dias sin usarla, y eso lo controla Firestore
 * (sesionUnica.ts, firestore.rules): aca se anota la sesion antes de pedir
 * los datos y, si la cuenta se abrio en otro equipo o vencio, se cierra la
 * sesion y se dice por que.
 *
 * Roles: con el manifiesto se lee la entrada de la cuenta en `permitidos`. Un
 * supervisor baja ademas lo de gestion (quien hizo cada visita, los
 * ordenativos); un lector no lo pide (y firestore.rules no se lo daria) y se
 * borra lo de gestion que hubiera guardado en el navegador. Desde el
 * 2026-12-24 un lector tampoco baja el Mapa ni las fichas (paraElRol), y se
 * borra lo que tuviera de antes: los paquetes, los mosaicos y lo ultimo
 * consultado.
 *
 * Las tablas las arma y las consulta el motor en segundo plano
 * (motor-worker.ts), asi la pantalla no se traba en un celular lento; si el
 * navegador no puede, corre aca.
 *
 * Para que arranque rapido, todo lo que se puede va en paralelo: el motor
 * arranca apenas se lee el manifiesto y arma cada paquete en cuanto llega; y
 * con lo guardado en el navegador de la vez anterior el motor ya arma las
 * tablas mientras se confirma la sesion y se consulta si hay una publicacion
 * nueva (anticipar: si no cambio nada, esta listo antes; si cambio, se
 * descarta). Nada se muestra antes de confirmar la sesion y el permiso.
 */

/**
 * Una entrada anotada cada media hora como mucho al recargar (no llena el
 * registro); entrar con mail y contrasena se anota siempre (asi queda cada
 * equipo en el que se abre la cuenta).
 */
const ACCESO = 'visualizador.acceso';

function anotarAcceso(nueva: boolean): void {
  try {
    if (!nueva && Date.now() - Number(localStorage.getItem(ACCESO) ?? 0) < 30 * 60_000) return;
    localStorage.setItem(ACCESO, String(Date.now()));
  } catch {
    /* sin almacenamiento: se anota igual */
  }
  // cuando: la hora del servidor (las reglas la exigen); el equipo, con los largos que aceptan las reglas.
  const datos = {
    usuario: usuario(),
    uid: uid(),
    dispositivo: esMovil() ? 'celular' : 'PC',
    navegador: navigator.userAgent.slice(0, 300),
    pantalla: `${screen.width}x${screen.height}`.slice(0, 20),
    idioma: (navigator.language || '').slice(0, 35),
  };
  void crearConHora('accesos', datos, 'cuando').catch((err: unknown) => console.warn('No se pudo anotar el acceso:', (err as Error).message));
}

/** El aviso para la pantalla de entrada despues de cerrar la sesion (sobrevive la recarga, solo en esta pestana). */
const AVISO = 'visualizador.aviso';

function tomarAviso(): string {
  try {
    const aviso = sessionStorage.getItem(AVISO) ?? '';
    sessionStorage.removeItem(AVISO);
    return aviso;
  } catch {
    return '';
  }
}

const ABIERTA_EN_OTRO = 'Tu cuenta se abrió en otro dispositivo y por eso se cerró la sesión acá. Si no fuiste vos, avisale al administrador.';
const VENCIDA_SIN_USO = 'Pasaron más de 30 días sin usar la página: por seguridad, entrá de nuevo.';

/**
 * La sesion de un lector ya no es la de su cuenta (se abrio en otro equipo, o vencio): Firestore ya no le da los
 * datos. Se cierra la sesion aca, como "Cerrar sesion" (borra lo bajado), y se avisa al entrar.
 */
function expulsar(estado: 'otro' | 'vencida'): void {
  try {
    sessionStorage.setItem(AVISO, estado === 'otro' ? ABIERTA_EN_OTRO : VENCIDA_SIN_USO);
  } catch {
    /* sin almacenamiento: se cierra igual, sin el aviso */
  }
  cerrarSesion();
}

/** Al arrancar, la sesion de un lector ya no es la de su cuenta (expulsar). */
class SesionTerminada extends Error {
  readonly estado: 'otro' | 'vencida';
  constructor(estado: 'otro' | 'vencida') {
    super(estado === 'otro' ? ABIERTA_EN_OTRO : VENCIDA_SIN_USO);
    this.estado = estado;
  }
}

/**
 * Los errores de la pagina en el equipo del consultor, anotados en Firestore
 * (fallos.ts; npm run usuario -- --fallos los muestra). Solo con conexion y con la sesion.
 */
function anotarFallos(): void {
  const anotar = instalarRegistroDeFallos(
    (mensaje, pestana) => {
      // cuando: la hora del servidor, como en accesos (con la del equipo, un reloj corrido hacia rechazar el registro).
      void crearConHora('fallos', { usuario: usuario(), dispositivo: esMovil() ? 'celular' : 'PC', mensaje, pestana }, 'cuando').catch(() => {});
    },
    () => estado().tab ?? '',
  );
  alMostrarError(anotar);
}

type TraerBytes = (nombre: string) => Promise<Uint8Array>;

const nombreCsv = (): string => `seleccion-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;

/** Descarga un CSV armado en el navegador. */
function guardarArchivo(nombre: string, partes: Iterable<string>): void {
  const url = URL.createObjectURL(new Blob([...partes], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Un motor en segundo plano nuevo (motor-worker.ts). */
const nuevoMotorWorker = (): Worker => new Worker(new URL('./motor-worker.ts', import.meta.url), { type: 'module' });

/** El motor en segundo plano: le pasa los paquetes que pide y le hace las consultas. */
async function motorEnSegundoPlano(
  man: Manifiesto,
  traerBytes: TraerBytes,
  supervisor: boolean,
  admin: boolean,
  w: Worker = nuevoMotorWorker(),
): Promise<MotorLocal> {
  let siguiente = 0;
  const esperando = new Map<number, { ok: (v: unknown) => void; mal: (e: Error) => void }>();
  const llamar = (tipo: string, datos: Record<string, unknown>): Promise<unknown> =>
    new Promise((ok, mal) => {
      const id = ++siguiente;
      esperando.set(id, { ok, mal });
      w.postMessage({ tipo, id, ...datos });
    });
  w.addEventListener('message', (ev: MessageEvent) => {
    const m = ev.data as { tipo: string; id: number; nombre?: string; ok?: boolean; valor?: unknown; error?: string; status?: number };
    if (m.tipo === 'paquete') {
      traerBytes(m.nombre ?? '').then(
        (bytes) => w.postMessage({ tipo: 'paquete-listo', id: m.id, bytes }, [bytes.buffer]),
        (err: unknown) => w.postMessage({ tipo: 'paquete-listo', id: m.id, error: (err as Error).message }),
      );
      return;
    }
    const e = esperando.get(m.id);
    esperando.delete(m.id);
    if (!e) return;
    if (m.ok) e.ok(m.valor);
    else e.mal(Object.assign(new Error(m.error ?? 'Error del motor'), { status: m.status }));
  });
  w.addEventListener('error', (ev) => {
    for (const e of esperando.values()) e.mal(new Error(ev.message || 'El motor en segundo plano no pudo arrancar.'));
    esperando.clear();
  });
  await llamar('iniciar', { man, supervisor, admin });
  return {
    api: (ruta, cuerpo) => llamar('api', { ruta, cuerpo }),
    descargar: (spec: QuerySpec, cols?: string[]) => {
      void llamar('csv', { spec, cols: cols ?? [], marca: marcaExportacion() }).then(
        (texto) => guardarArchivo(nombreCsv(), [String(texto)]),
        (err: unknown) => avisar(`No se pudo exportar: ${(err as Error).message}`, true),
      );
    },
  };
}

/** Lo guardado de la vez anterior que se empieza a abrir al arrancar: los bytes de cada paquete de entrada, con su hash. */
type Adelantados = Map<string, { hash: string; bytes: Promise<Uint8Array | null> }>;

/**
 * El motor armado con lo guardado de la vez anterior mientras se confirma la
 * sesion y se consulta si hay algo nuevo (en un celular, armar las tablas
 * lleva tanto como esperar a Firebase: asi va a la vez). Solo en memoria, en
 * segundo plano: no se usa hasta confirmar la sesion, el permiso y que lo
 * publicado y el rol siguen iguales (si no, se descarta). Antes de confirmar
 * no baja nada: solo usa lo guardado.
 */
interface Anticipado {
  man: Manifiesto;
  rol: Rol;
  motor: Promise<MotorLocal>;
  /** Confirmado: lo que pida despues (una ficha...) se trae con `traer`. */
  confirmar(traer: TraerBytes): void;
  /** No sirve (cambio lo publicado o el rol, o se vencio la sesion): se termina, sin tocar lo guardado que no uso. */
  descartar(): void;
}

function anticipar(man: Manifiesto, adelantados: Adelantados, rol: Rol): Anticipado | null {
  let w: Worker;
  try {
    w = nuevoMotorWorker();
  } catch {
    return null;
  }
  let descartado = false;
  let darTraer: (t: TraerBytes) => void = () => {};
  const traerConfirmado = new Promise<TraerBytes>((ok) => (darTraer = ok));
  const traer: TraerBytes = async (nombre) => {
    // Lo de entrada, de lo adelantado: lo que se usa aca sale del mapa (el arranque normal ya no lo cuenta y, si
    // hace falta, lo vuelve a leer del navegador: estos bytes pasan al motor y dejan de estar en la pagina).
    const a = descartado ? undefined : adelantados.get(nombre);
    if (a) {
      adelantados.delete(nombre);
      const bytes = await a.bytes;
      if (descartado || !bytes) throw new Error(`${nombre} no estaba guardado.`);
      return bytes;
    }
    if (descartado) throw new Error('Descartado.');
    return (await traerConfirmado)(nombre);
  };
  const motor = motorEnSegundoPlano(man, traer, rol !== 'lector', rol === 'admin', w);
  motor.catch(() => {});
  return {
    man,
    rol,
    motor,
    confirmar: (t) => darTraer(t),
    descartar: () => {
      descartado = true;
      w.terminate();
    },
  };
}

/** El motor aca mismo (si el navegador no puede con el de segundo plano). */
async function motorAca(man: Manifiesto, traerBytes: TraerBytes, supervisor: boolean, admin: boolean): Promise<MotorLocal> {
  const motor = new Motor(await abrirFuenteWeb(man, async (nombre) => desempaquetar(await traerBytes(nombre)), supervisor, admin));
  return {
    api: (ruta, cuerpo) => motor.api(ruta, cuerpo),
    descargar: (spec: QuerySpec, cols?: string[]) => {
      const { filas, columnas } = motor.exportar(spec, cols ?? []);
      guardarArchivo(nombreCsv(), motor.csv(filas, columnas, marcaExportacion()));
    },
  };
}

const SIN_CONEXION_DIAS = 3;

/*
 * Senal colgada ("rayitas" sin datos, comun en la calle): los pedidos no fallan,
 * quedan esperando. Con algo guardado, lo que no contesta en ESPERA_RED_MS
 * cuenta como sin conexion y se abre lo guardado (revision de rendimiento,
 * 2026-11-26: antes la pagina quedaba esperando sin mostrar nada).
 */
const ESPERA_RED_MS = 8000;

function conTope<T>(p: Promise<T>, ms: number): Promise<T> {
  // Lo que contesta tarde no es un error de la pagina (no llega al aviso de errores).
  p.catch(() => {});
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const tope = new Promise<never>((_, no) => {
    reloj = setTimeout(() => no(new Error('Sin conexión: la red no responde.')), ms);
  });
  return Promise.race([p, tope]).finally(() => clearTimeout(reloj));
}

/** Un error de red (Firebase no contesto), no de la cuenta. */
const sinRed = (err: unknown): boolean => !navigator.onLine || /^Sin conexión/.test((err as Error)?.message ?? '');

/** El ultimo rol leido con conexion, para arrancar sin conexion (Cerrar sesion lo borra). */
const ROL = 'visualizador.rol';

/** "admin", "supervisor" o "lector" (lo que no se entiende es lector: lo que menos ve). */
const rolValido = (v: unknown): Rol => (v === 'admin' || v === 'supervisor' ? v : 'lector');

function rolGuardado(): Rol {
  try {
    return rolValido(localStorage.getItem(ROL));
  } catch {
    return 'lector';
  }
}

function olvidarRol(): void {
  try {
    localStorage.removeItem(ROL);
  } catch {
    /* sin almacenamiento: no hay nada guardado */
  }
}

/**
 * El rol de la cuenta: el de su entrada en `permitidos` (una entrada sin rol,
 * de antes de los roles, es lector: firestore.rules tampoco la deja ver lo de
 * gestion). Sin la entrada, la cuenta no tiene permiso. En la pagina de
 * prueba, admin (o supervisor o lector con ?rol=supervisor o ?rol=lector).
 */
async function leerRol(cfg: ConfigWeb): Promise<Rol> {
  if (cfg.prueba) {
    const pedido = new URLSearchParams(location.search).get('rol');
    return pedido === 'lector' || pedido === 'supervisor' ? pedido : 'admin';
  }
  const permiso = await leer(`permitidos/${usuario()}`);
  if (!permiso) throw new SinPermiso('Tu cuenta no tiene permiso para ver estos datos: pedile al administrador que te agregue.');
  const rol = rolValido(permiso['rol']);
  try {
    localStorage.setItem(ROL, rol);
  } catch {
    /* sin almacenamiento: sin conexion arranca como lector */
  }
  return rol;
}

/** El rol que se espera antes de leerlo (para adelantar lo guardado): el de la ultima vez, o en la de prueba el pedido. */
function rolPrevisto(cfg: ConfigWeb): Rol {
  if (!cfg.prueba) return rolGuardado();
  const pedido = new URLSearchParams(location.search).get('rol');
  return pedido === 'lector' || pedido === 'supervisor' ? pedido : 'admin';
}

/** Lo ultimo consultado, que no queda en el equipo: los medidores abiertos, la busqueda con sus filtros y donde estaba el mapa. Las preferencias quedan. */
function olvidarConsultado(): void {
  borrarRecientes();
  olvidarBusqueda();
  olvidarVista();
}

/**
 * Lo publicado que baja cada rol: sin el Mapa (un lector), solo el catalogo de Ordenativos y sus fotos, que es lo que
 * firestore.rules le da (leeLaParte). Lo demas queda afuera del manifiesto, y asi tambien de lo guardado (podarCache).
 */
const paraElRol = (man: Manifiesto, rol: Rol): Manifiesto =>
  conMapa({ rol }) ? man : { ...man, paquetes: Object.fromEntries(Object.entries(man.paquetes).filter(([n]) => /^(analisis$|fotos-)/.test(n))) };

/** Los mosaicos del mapa guardados (sw.js). */
const borrarMosaicos = (): Promise<boolean> => (typeof caches === 'undefined' ? Promise.resolve(false) : caches.delete('visualizador-mosaicos-v1').catch(() => false));

/** Cerrar sesion: se borran la sesion, el rol, lo ultimo consultado, los datos y el mapa guardados, y se vuelve a empezar. */
function cerrarSesion(): void {
  detenerVigilancia();
  salir();
  olvidarRol();
  olvidarConsultado();
  // Y otra vez al irse: lo que se toque mientras se borra lo bajado se vuelve a guardar.
  addEventListener('pagehide', olvidarConsultado);
  // Tambien los mosaicos del mapa: no queda rastro de las zonas vistas.
  void Promise.all([borrarCache(), borrarMosaicos()]).then(() => location.reload());
}

export interface Arrancado {
  rol: Rol;
}

/** Entra, baja lo publicado y deja el motor listo (usarMotor). Mientras, la pantalla de acceso (Acceso.tsx) dice que pasa. */
export async function arrancarWeb(): Promise<Arrancado> {
  // La pagina queda guardada para abrir sin conexion (sw.js); si no se puede, anda igual.
  if ('serviceWorker' in navigator) void navigator.serviceWorker.register('sw.js').catch(() => {});
  const cfg = await leerConfig();
  iniciarDatos(cfg);
  // Cada archivo exportado dice quien lo bajo.
  ponerQuienExporta(() => usuario() || 'la página de prueba');
  if (!cfg.prueba) {
    iniciarFirestore(cfg.proyecto);
    if (!iniciar(cfg.apiKey)) {
      // Vencio por no usarla: se borra lo bajado y lo ultimo consultado antes de volver a entrar.
      const vencio = sesionVencida();
      if (vencio) {
        await borrarCache();
        olvidarConsultado();
      }
      await pedirSesion(vencio ? VENCIDA_SIN_USO : tomarAviso());
    }
  }
  for (;;) {
    let anticipado: Anticipado | null = null;
    try {
      let man: Manifiesto;
      let sinConexion = false;
      // Lo guardado de la vez anterior se empieza a abrir ya, mientras se consulta si hay algo nuevo
      // (solo en memoria: no se muestra nada hasta confirmar la sesion y el permiso).
      const previsto = rolPrevisto(cfg);
      const anterior = await manifiestoGuardado();
      const guardado = anterior && { ...anterior, man: paraElRol(anterior.man, previsto) };
      const adelantados: Adelantados = new Map();
      for (const n of previsto !== 'lector' ? ['principal', 'analisis', 'gestion'] : ['principal', 'analisis']) {
        const info = guardado?.man.paquetes[n];
        if (info && guardado) adelantados.set(n, { hash: info.hash, bytes: bytesGuardados(guardado.man, n) });
      }
      // Y el motor ya empieza a armar las tablas con eso (anticipar): si al confirmar nada cambio, esta listo antes.
      if (guardado && adelantados.has(conMapa({ rol: previsto }) ? 'principal' : 'analisis')) anticipado = anticipar(guardado.man, adelantados, previsto);
      let rol: Rol;
      let nueva = false;
      try {
        const consultar = async (): Promise<[Manifiesto, Rol]> => {
          if (cfg.prueba) return Promise.all([leerManifiesto(), leerRol(cfg)]);
          await token();
          nueva = tomarEntradaNueva();
          // Primero la sesion (recien entrado: se anota; si no, se comprueba y, si hace falta, se anota o se renueva;
          // sesionUnica.ts), a la vez que el rol: Firestore no le da los datos a un lector hasta que su sesion esta
          // anotada. Despues, lo publicado.
          const [estado, r] = await Promise.all([asegurarSesion(nueva), leerRol(cfg)]);
          // Un lector cuya cuenta se abrio despues en otro equipo, o que no la uso en 30 dias: Firestore ya no le
          // da nada (ni sin conexion se sigue con lo guardado). El admin y los supervisores usan varios equipos.
          if (r === 'lector' && (estado === 'otro' || estado === 'vencida')) throw new SesionTerminada(estado);
          return [await leerManifiesto(), r];
        };
        // Sin nada guardado no hay a que volver: se espera a la red.
        [man, rol] = await (guardado ? conTope(consultar(), ESPERA_RED_MS) : consultar());
        man = paraElRol(man, rol);
      } catch (err) {
        // Sin conexion: lo guardado, si se entro con conexion hace poco (con el rol de esa vez).
        if (err instanceof SesionTerminada || !sinRed(err) || !guardado || Date.now() - guardado.visto > SIN_CONEXION_DIAS * 86_400_000) throw err;
        man = guardado.man;
        rol = rolGuardado();
        sinConexion = true;
        document.documentElement.dataset['sinConexion'] = 'si';
      }
      // Lo de gestion lo ven el supervisor y el admin (los informes, solo el admin: app/pestanas.ts).
      const supervisor = rol !== 'lector';
      const admin = rol === 'admin';
      document.documentElement.dataset['rol'] = rol;
      // Un lector no guarda nada de gestion (por ejemplo, de cuando era supervisor).
      if (!supervisor) void olvidarPaquetes(TODOS_LOS_DE_GESTION);
      // Ni del Mapa, si no lo ve (los paquetes los saca podarCache, abajo: no estan en su manifiesto).
      if (!conMapa({ rol })) {
        olvidarConsultado();
        void borrarMosaicos();
      }
      // Con conexion (el manifiesto recien leido), lo guardado de publicaciones anteriores que ya no esta, fuera.
      if (!sinConexion) void podarCache(man);
      // Al entrar: la vista principal (si ve el Mapa), lo de todos y, un supervisor, lo de gestion.
      const deEntrada = ['principal', 'analisis', ...(supervisor ? ['gestion'] : [])].filter((n) => man.paquetes[n]);
      const inicial = deEntrada.reduce((s, n) => s + (man.paquetes[n]?.bytes ?? 0), 0);
      let motor: MotorLocal | null = null;
      if (anticipado && anticipado.rol === rol && mismoManifiesto(anticipado.man, man)) {
        // Nada cambio desde la vez anterior: el motor que se armo con lo guardado es el de ahora.
        const barra = mostrarCarga(inicial);
        barra.avance(inicial);
        barra.texto('Armando las tablas…');
        anticipado.confirmar((nombre) => bytesPaquete(man, nombre));
        motor = await anticipado.motor.catch(() => null);
      }
      if (!motor) {
        // Cambio algo (o no habia nada guardado, o no se pudo): como siempre, con lo de ahora.
        anticipado?.descartar();
        anticipado = null;
        const barra = mostrarCarga(inicial);
        // Los paquetes de entrada se bajan ya (con la barra) o se toman de lo adelantado; los demas, cuando el motor los pide.
        const entrada = (nombre: string): Promise<Uint8Array> => {
          const info = man.paquetes[nombre]!;
          const a = adelantados.get(nombre);
          if (!a || a.hash !== info.hash) return bytesPaquete(man, nombre, barra.avance);
          return a.bytes.then((b) => {
            if (!b) return bytesPaquete(man, nombre, barra.avance);
            barra.avance(info.bytes);
            return b;
          });
        };
        const precargados = new Map<string, Promise<Uint8Array>>(deEntrada.map((n) => [n, entrada(n)]));
        const descargas = [...precargados.values()];
        const traerBytes: TraerBytes = (nombre) => {
          const p = precargados.get(nombre);
          precargados.delete(nombre);
          return p ?? bytesPaquete(man, nombre);
        };
        // El motor arranca ya y arma cada paquete apenas llega (no espera a los demas).
        const motorListo = motorEnSegundoPlano(man, traerBytes, supervisor, admin).catch(() => motorAca(man, traerBytes, supervisor, admin));
        await Promise.all(descargas);
        barra.texto('Armando las tablas…');
        motor = await motorListo;
      }
      // En uso: ya no se descarta (aunque algo de aca abajo fallara).
      anticipado = null;
      usarMotor(motor);
      useSesionPagina.setState({ web: true, mail: usuario(), rol, prueba: !!cfg.prueba, salir: cfg.prueba ? null : cerrarSesion });
      if (!cfg.prueba && !sinConexion) {
        anotarAcceso(nueva);
        anotarFallos();
      }
      // Un lector: mientras usa la pagina, si su cuenta se abre en otro equipo (o vence), se cierra aca.
      if (!cfg.prueba && rol === 'lector') vigilarSesion(expulsar);
      return { rol };
    } catch (err) {
      // Lo armado de antemano no se va a usar (el que ya esta en uso quedo en null: no se toca).
      anticipado?.descartar();
      if (err instanceof SesionTerminada) {
        expulsar(err.estado);
        // La pagina se recarga sola (cerrarSesion).
        return await new Promise<never>(() => {});
      }
      // Sin sesion o sin permiso: se vuelve a pedir el mail y la contrasena.
      // Tambien se borra lo bajado y lo ultimo consultado (2026-11-22): a una
      // cuenta dada de baja (usuario --sacar) no le quedan los datos en el
      // equipo. Sin conexion no llega aca (es otro error): no se borra nada.
      if (err instanceof SinSesion || err instanceof SinPermiso) {
        salir();
        olvidarRol();
        await borrarCache();
        olvidarConsultado();
        await pedirSesion((err as Error).message);
        continue;
      }
      mostrarError((err as Error).message);
      // La pagina no arranca: queda el aviso a la vista.
      await new Promise<never>(() => {});
    }
  }
}
