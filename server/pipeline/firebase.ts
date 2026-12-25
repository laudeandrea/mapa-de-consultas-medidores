// firebase.ts
//
// Acceso a Firebase desde la PC, para npm run publicar y npm run usuario: con
// la clave de una cuenta de servicio del proyecto (un .json que se baja de la
// consola de Firebase, en .gitignore) y las API REST, sin dependencias. La
// cuenta de servicio no pasa por las reglas de firestore.rules: puede escribir
// lo que la pagina solo puede leer (los datos publicados y la lista de
// permitidos) y manejar las cuentas de Authentication.
//
//   const fs = await conectar({ proyecto, clave: 'firebase-clave.json' });
//   await fs.escribir('datos/manifiesto', { version: 'v1' });
//   const doc = await fs.leer('datos/manifiesto');
//   for await (const d of fs.listar('revisiones')) ...
//   const c = await fs.cuentas.buscar('ana@mail.com');

import { createSign } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
/** Firestore y Authentication (Identity Toolkit). */
const ALCANCE = 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit';

const base64url = (buf: string | Buffer) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** La clave de la cuenta de servicio (lo que se usa de ella). */
type CuentaServicio = { client_email: string; private_key: string; project_id?: string };

/** Un token de acceso de la cuenta de servicio (dura una hora). */
async function tokenDe(cuenta: CuentaServicio): Promise<{ token: string; vence: number }> {
  const ahora = Math.floor(Date.now() / 1000);
  const cabeza = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const datos = base64url(JSON.stringify({ iss: cuenta.client_email, scope: ALCANCE, aud: TOKEN_URL, iat: ahora, exp: ahora + 3600 }));
  const firma = base64url(createSign('RSA-SHA256').update(`${cabeza}.${datos}`).sign(cuenta.private_key));
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${cabeza}.${datos}.${firma}` }),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: unknown; error?: string; error_description?: string };
  if (!res.ok || !json.access_token) {
    throw new Error(`Google no acepto la clave de la cuenta de servicio (${json.error_description ?? json.error ?? res.status}).`);
  }
  return { token: json.access_token, vence: Date.now() + (Number(json.expires_in) || 3600) * 1000 };
}

// ---------- valores de Firestore <-> JavaScript ----------

/** Un valor como lo guarda Firestore (API REST). */
export type ValorFirestore = {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  stringValue?: string;
  timestampValue?: string;
  bytesValue?: string;
  arrayValue?: { values?: ValorFirestore[] };
  mapValue?: { fields?: Record<string, ValorFirestore> };
};

/** Un valor de un documento, ya en JavaScript. */
export type Dato = null | string | number | boolean | Buffer | Dato[] | { [campo: string]: Dato };
/** Los campos de un documento, ya en JavaScript. */
export type Documento = { [campo: string]: Dato };

export function aValor(v: unknown): ValorFirestore {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (v instanceof Uint8Array) return { bytesValue: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64') };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(aValor) } };
  return { mapValue: { fields: aCampos(v as Record<string, unknown>) } };
}

export const aCampos = (obj: Record<string, unknown>): Record<string, ValorFirestore> =>
  Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, aValor(v)]));

export function deValor(v: ValorFirestore | undefined): Dato {
  if (!v || 'nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue ?? null;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue ?? null;
  if ('booleanValue' in v) return v.booleanValue ?? null;
  if ('timestampValue' in v) return v.timestampValue ?? null;
  if ('bytesValue' in v) return Buffer.from(v.bytesValue ?? '', 'base64');
  if ('arrayValue' in v) return (v.arrayValue?.values ?? []).map(deValor);
  if ('mapValue' in v) return deCampos(v.mapValue?.fields ?? {});
  return null;
}

export const deCampos = (campos: Record<string, ValorFirestore> | undefined): Documento =>
  Object.fromEntries(Object.entries(campos ?? {}).map(([k, v]) => [k, deValor(v)]));

/** El id de un documento a partir de su nombre completo (".../documents/revisiones/abc" -> "abc"). */
export const idDe = (nombre: string): string => nombre.slice(nombre.lastIndexOf('/') + 1);

/** Cuanto se guardan los registros de la pagina (accesos y errores): 12 meses (el usuario, 2026-09-29). */
export const REGISTROS = { colecciones: ['accesos', 'fallos'], dias: 365 };

/** Borra de los registros lo anotado hace mas de REGISTROS.dias. Devuelve cuantos borro de cada uno. */
export async function borrarRegistrosViejos(fs: Firebase): Promise<Record<string, number>> {
  const limite = Date.now() - REGISTROS.dias * 86_400_000;
  const borrados: Record<string, number> = {};
  for (const c of REGISTROS.colecciones) {
    borrados[c] = 0;
    for await (const d of fs.listar(c)) {
      const t = Date.parse(String(d.datos['cuando'] ?? ''));
      if (!Number.isFinite(t) || t >= limite) continue;
      await fs.borrar(`${c}/${d.id}`);
      borrados[c]++;
    }
  }
  return borrados;
}

/** Una cuenta de Authentication (lo que se usa de ella). */
export type CuentaAuth = { localId: string; email?: string; disabled?: boolean; lastLoginAt?: string };

/** Lo que responde Authentication (cada pedido trae una parte). */
type RespuestaAuth = {
  users?: CuentaAuth[];
  nextPageToken?: string;
  client?: { permissions?: { disabledUserSignup?: boolean } };
  emailPrivacyConfig?: { enableImprovedEmailPrivacy?: boolean };
  error?: { message?: string };
};

/** Lo de la configuracion de Authentication que importa para la seguridad de la pagina (ver revisarAcceso en usuario.ts). */
export type ConfigAuth = {
  /** Cualquiera puede crearse una cuenta con la clave publica de la pagina (y ver si un mail ya esta registrado). */
  registroLibre: boolean;
  /**
   * La proteccion contra la enumeracion de mails (Authentication > Configuracion > Acciones del usuario): con ella,
   * Google contesta lo mismo (INVALID_LOGIN_CREDENTIALS) si el mail no existe o si la contrasena esta mal, y el
   * "olvide mi contrasena" no dice si el mail esta registrado. Sin ella, cualquiera que llame a la API ve la diferencia,
   * diga lo que diga la pantalla de entrada.
   */
  proteccionDeMails: boolean;
};

/** Otro (la pagina) cambio el documento despues de leerlo: no se escribio (escribir con siNoCambioDesde). */
export class Conflicto extends Error {
  constructor(ruta: string) {
    super(`${ruta} cambio mientras se publicaba (alguien lo escribio desde la pagina): no se piso.`);
    this.name = 'Conflicto';
  }
}

/** Un proyecto de Firebase, con la cuenta de servicio (ver conectar). */
export interface Firebase {
  /** El id del proyecto (FIREBASE_PROYECTO o el de la clave). */
  proyecto: string | undefined;
  /** Cuentas de Authentication (mail y contrasena). */
  cuentas: {
    /** La cuenta de un mail, o null si no hay. */
    buscar(mail: string): Promise<CuentaAuth | null>;
    crear(mail: string, contrasena: string): Promise<RespuestaAuth>;
    /** Cambia una cuenta: { disableUser, password, validSince }. */
    cambiar(localId: string, cambios: { disableUser?: boolean; password?: string; validSince?: string }): Promise<RespuestaAuth>;
    /** Si cualquiera puede crearse una cuenta desde la pagina (Authentication > Configuracion > Acciones del usuario). */
    registroLibre(): Promise<boolean>;
    /** El registro libre y la proteccion contra la enumeracion de mails (ConfigAuth). */
    configuracion(): Promise<ConfigAuth>;
    /** Todas las cuentas del proyecto. */
    todas(): Promise<CuentaAuth[]>;
  };
  /** Un documento (null si no esta). `T` es la forma que se espera que tenga. */
  leer<T = Documento>(ruta: string): Promise<T | null>;
  /** Un documento con la hora de su ultimo cambio (para escribirlo despues solo si nadie lo cambio: escribir). */
  leerConHora<T = Documento>(ruta: string): Promise<{ datos: T; hora: string } | null>;
  /**
   * Escribe un documento entero. Con `siNoCambioDesde` (la hora de leerConHora), solo si nadie lo cambio desde
   * entonces; si lo cambiaron, no escribe y lanza `Conflicto`.
   */
  escribir(ruta: string, datos: Record<string, unknown>, opciones?: { siNoCambioDesde?: string }): Promise<void>;
  borrar(ruta: string): Promise<void>;
  /** Todos los documentos de una coleccion. Con `sinCampos`, solo sus ids (no baja los datos). */
  listar<T = Documento>(coleccion: string, opciones?: { sinCampos?: boolean }): AsyncGenerator<{ id: string; datos: T }>;
}

/**
 * Se conecta al proyecto con la clave de la cuenta de servicio. Devuelve
 * leer, escribir, borrar y listar documentos (rutas como "datos/manifiesto").
 */
export async function conectar({ proyecto, clave }: { proyecto: string; clave: string }): Promise<Firebase> {
  if (!existsSync(clave)) {
    throw new Error(
      `No esta la clave de la cuenta de servicio (${clave}). Bajala de la consola de Firebase: ` +
        'Configuracion del proyecto > Cuentas de servicio > Generar nueva clave privada; guardala fuera de OneDrive y poné su ruta en .env ' +
        '(FIREBASE_CLAVE=C:/Users/<usuario>/Claves/mapa-de-consultas/firebase-clave.json), o con ese nombre en la raiz del proyecto.',
    );
  }
  const cuenta = JSON.parse(readFileSync(clave, 'utf8')) as CuentaServicio;
  const id = proyecto || cuenta.project_id;
  if (cuenta.project_id && proyecto && cuenta.project_id !== proyecto) {
    throw new Error(`La clave es del proyecto ${cuenta.project_id}, no de ${proyecto} (FIREBASE_PROYECTO en .env).`);
  }
  let sesion = await tokenDe(cuenta);
  const docs = `https://firestore.googleapis.com/v1/projects/${id}/databases/(default)/documents`;

  async function pedir(metodo: string, ruta: string, cuerpo?: unknown, intentos = 4): Promise<unknown> {
    if (Date.now() > sesion.vence - 60_000) sesion = await tokenDe(cuenta);
    // ":commit" va pegado a .../documents; lo demas es la ruta de un documento o coleccion.
    let res: Response;
    try {
      res = await fetch(ruta.startsWith(':') ? `${docs}${ruta}` : `${docs}/${ruta}`, {
        method: metodo,
        headers: { authorization: `Bearer ${sesion.token}`, ...(cuerpo ? { 'content-type': 'application/json' } : {}) },
        ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
      });
    } catch (err) {
      // Un corte de la red (la conexion se cayo a mitad de una publicacion de cientos de partes): se reintenta lo que
      // da lo mismo repetir (leer, escribir un documento entero, borrar). Un POST no: crear o un :commit con
      // condicion pudo haber llegado, y repetirlo daria un error falso.
      if (metodo !== 'POST' && intentos > 1) {
        await new Promise((r) => setTimeout(r, (5 - intentos) * 2000));
        return pedir(metodo, ruta, cuerpo, intentos - 1);
      }
      throw new Error(`Sin conexion con Firestore (${(err as Error).message}): revisa internet y volve a correrlo.`);
    }
    if (res.ok) return res.status === 204 ? null : res.json();
    const texto = await res.text();
    // Un documento que no existe no es un error; que no exista la base, si.
    if (res.status === 404 && metodo === 'GET' && !/database .*does not exist/i.test(texto)) return null;
    // Limites momentaneos de Google: se reintenta con espera.
    if ((res.status === 429 || res.status >= 500) && intentos > 1) {
      await new Promise((r) => setTimeout(r, (5 - intentos) * 2000));
      return pedir(metodo, ruta, cuerpo, intentos - 1);
    }
    let mensaje = texto;
    try {
      mensaje = JSON.parse(texto).error?.message ?? texto;
    } catch {}
    if (res.status === 404) throw new Error(`Firestore no encontro la base del proyecto ${id}: creala en la consola (Firestore Database > Crear base de datos). ${mensaje}`);
    if (res.status === 403) throw new Error(`Sin permiso en Firestore (${mensaje}). Revisa que la clave sea de este proyecto y que la API de Firestore este habilitada.`);
    throw new Error(`Firestore respondio ${res.status}: ${mensaje}`);
  }

  /** Un pedido a Authentication (Identity Toolkit), como administrador del proyecto. */
  async function auth(ruta: string, cuerpo: unknown, metodo = 'POST', version = 'v1'): Promise<RespuestaAuth> {
    if (Date.now() > sesion.vence - 60_000) sesion = await tokenDe(cuenta);
    const base = version === 'v1' ? 'https://identitytoolkit.googleapis.com/v1' : 'https://identitytoolkit.googleapis.com/admin/v2';
    const res = await fetch(`${base}/projects/${id}/${ruta}`, {
      method: metodo,
      headers: { authorization: `Bearer ${sesion.token}`, ...(cuerpo ? { 'content-type': 'application/json' } : {}) },
      ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
    });
    const json = (await res.json().catch(() => ({}))) as RespuestaAuth;
    if (res.ok) return json;
    const mensaje = json.error?.message ?? String(res.status);
    if (mensaje.startsWith('CONFIGURATION_NOT_FOUND')) {
      throw new Error('Authentication no esta activado: en la consola, Authentication > Comenzar > Correo electronico/contrasena.');
    }
    if (mensaje.startsWith('EMAIL_EXISTS')) throw new Error('Ya hay una cuenta con ese mail.');
    if (mensaje.startsWith('WEAK_PASSWORD')) throw new Error('La contrasena es muy corta: tiene que tener al menos 6 letras.');
    if (mensaje.startsWith('INVALID_EMAIL')) throw new Error('Ese mail no es valido.');
    if (res.status === 403) throw new Error(`La cuenta de servicio no puede manejar usuarios (${mensaje}).`);
    throw new Error(`Authentication respondio ${res.status}: ${mensaje}`);
  }

  async function configuracionAuth(): Promise<ConfigAuth> {
    const r = await auth('config', null, 'GET', 'admin/v2');
    return { registroLibre: !r.client?.permissions?.disabledUserSignup, proteccionDeMails: r.emailPrivacyConfig?.enableImprovedEmailPrivacy === true };
  }

  /** Un documento como lo devuelve Firestore. */
  type DocumentoRest = { name: string; fields?: Record<string, ValorFirestore> };

  return {
    proyecto: id,
    cuentas: {
      async buscar(mail) {
        const r = await auth('accounts:lookup', { email: [mail] });
        return r.users?.[0] ?? null;
      },
      async crear(mail, contrasena) {
        return auth('accounts', { email: mail, password: contrasena, disabled: false });
      },
      async cambiar(localId, cambios) {
        return auth('accounts:update', { localId, ...cambios });
      },
      async registroLibre() {
        return (await configuracionAuth()).registroLibre;
      },
      configuracion: configuracionAuth,
      async todas() {
        const out: CuentaAuth[] = [];
        let pagina = '';
        do {
          const q = new URLSearchParams({ maxResults: '1000' });
          if (pagina) q.set('nextPageToken', pagina);
          const r = await auth(`accounts:batchGet?${q}`, null, 'GET');
          out.push(...(r.users ?? []));
          pagina = r.nextPageToken ?? '';
        } while (pagina);
        return out;
      },
    },
    async leer<T = Documento>(ruta: string) {
      const doc = (await pedir('GET', ruta)) as DocumentoRest | null;
      return doc ? (deCampos(doc.fields) as T) : null;
    },
    async leerConHora<T = Documento>(ruta: string) {
      const doc = (await pedir('GET', ruta)) as (DocumentoRest & { updateTime?: string }) | null;
      return doc ? { datos: deCampos(doc.fields) as T, hora: doc.updateTime ?? '' } : null;
    },
    async escribir(ruta, datos, { siNoCambioDesde } = {}) {
      if (!siNoCambioDesde) {
        await pedir('PATCH', ruta, { fields: aCampos(datos) });
        return;
      }
      // Con :commit y la precondicion en el cuerpo (el parametro de la URL del PATCH no la respeta en el emulador).
      const nombre = `projects/${id}/databases/(default)/documents/${ruta}`;
      try {
        await pedir('POST', ':commit', { writes: [{ update: { name: nombre, fields: aCampos(datos) }, currentDocument: { updateTime: siNoCambioDesde } }] }, 1);
      } catch (err) {
        // Firestore: 400 FAILED_PRECONDITION, "the stored version ... does not match the required base version".
        if (/FAILED_PRECONDITION|does not match the required|no entity to update/i.test((err as Error).message)) throw new Conflicto(ruta);
        throw err;
      }
    },
    async borrar(ruta) {
      await pedir('DELETE', ruta);
    },
    async *listar<T = Documento>(coleccion: string, { sinCampos = false } = {}) {
      let pagina = '';
      do {
        const q = new URLSearchParams({ pageSize: '300' });
        if (pagina) q.set('pageToken', pagina);
        // Pide un campo que no existe: vuelven solo los nombres de los documentos.
        if (sinCampos) q.set('mask.fieldPaths', 'sin_campos');
        const res = (await pedir('GET', `${coleccion}?${q}`)) as { documents?: DocumentoRest[]; nextPageToken?: string } | null;
        for (const d of res?.documents ?? []) yield { id: idDe(d.name), datos: deCampos(d.fields) as T };
        pagina = res?.nextPageToken ?? '';
      } while (pagina);
    },
  };
}
