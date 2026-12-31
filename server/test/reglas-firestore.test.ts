import { beforeAll, describe, expect, test } from 'vitest';

/*
 * Las reglas de Firestore (firestore.rules), la unica frontera real de los
 * datos de la pagina, contra el emulador (el consejo de revision, 2026-11-21:
 * los 22 casos del 2026-11-17 se habian probado a mano). Corre con
 *
 *   npm run reglas
 *
 * que levanta el emulador (Java) con un proyecto "demo-" (sin red ni cuenta) y
 * corre este archivo. En npm test se saltea solo (no hay emulador).
 *
 * Todo por REST, como la pagina: las cuentas son tokens sin firmar (el
 * emulador los acepta) y los datos de partida se cargan con "Bearer owner",
 * que en el emulador pasa por encima de las reglas (como la cuenta de
 * servicio de publicar).
 */

const HOST = process.env['FIRESTORE_EMULATOR_HOST'];
const PROYECTO = process.env['GCLOUD_PROJECT'] || 'demo-visualizador';
const DOCS = `http://${HOST}/v1/projects/${PROYECTO}/databases/(default)/documents`;

/**
 * Una cuenta con la sesion de su token: `authTime` es el auth_time (cuando se entro con mail y contrasena; INICIO si
 * no se dice). Una entrada nueva en otro equipo es la misma cuenta con otro authTime.
 */
type Usuario = { uid: string; email: string; authTime?: number };
type Cuenta = Usuario | null;
type Valor = { stringValue: string } | { integerValue: string } | { doubleValue: number } | { bytesValue: string } | { timestampValue: string } | { booleanValue: boolean } | { nullValue: null } | { mapValue: { fields: Record<string, Valor> } } | { arrayValue: { values?: Valor[] } };

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** El auth_time de las sesiones de las pruebas (segundos, un rato antes de empezar). */
const INICIO = Math.floor(Date.now() / 1000) - 600;

/** Un token de Firebase Authentication sin firmar (solo sirve en el emulador). */
function token(c: Usuario): string {
  const ahora = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    iss: `https://securetoken.google.com/${PROYECTO}`,
    aud: PROYECTO,
    auth_time: c.authTime ?? INICIO,
    iat: ahora,
    exp: ahora + 3600,
    sub: c.uid,
    user_id: c.uid,
    email: c.email,
    email_verified: false,
    firebase: { sign_in_provider: 'password', identities: { email: [c.email] } },
  })}.`;
}

const cabeceras = (c: Cuenta | 'owner'): Record<string, string> => ({
  'Content-Type': 'application/json',
  ...(c === 'owner' ? { Authorization: 'Bearer owner' } : c ? { Authorization: `Bearer ${token(c)}` } : {}),
});

const s = (v: string): Valor => ({ stringValue: v });
const n = (v: number): Valor => ({ integerValue: String(v) });
const ahora = (): Valor => ({ timestampValue: new Date().toISOString() });
const haceDias = (d: number): Valor => ({ timestampValue: new Date(Date.now() - d * 86_400_000).toISOString() });
const bytes = (n: number): Valor => ({ bytesValue: Buffer.alloc(n, 7).toString('base64') });

/** Lee un documento: el status HTTP (200 = permitido, 403 = las reglas no dejan, 404 = no existe pero se pudo leer). */
async function leer(c: Cuenta, ruta: string): Promise<number> {
  return (await fetch(`${DOCS}/${ruta}`, { headers: cabeceras(c) })).status;
}

/**
 * Escribe un documento entero (como la pagina: :commit). `horaServidor` son
 * los campos que pone Firestore (REQUEST_TIME), como crearConHora. Devuelve el
 * status HTTP.
 */
async function escribir(c: Cuenta | 'owner', ruta: string, campos: Record<string, Valor>, horaServidor: string[] = []): Promise<number> {
  const res = await fetch(`${DOCS}:commit`, {
    method: 'POST',
    headers: cabeceras(c),
    body: JSON.stringify({
      writes: [
        {
          update: { name: `projects/${PROYECTO}/databases/(default)/documents/${ruta}`, fields: campos },
          ...(horaServidor.length ? { updateTransforms: horaServidor.map((fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' })) } : {}),
        },
      ],
    }),
  });
  return res.status;
}

/** Los ultimos dias de un legajo, como los pide Mis rutas (firestore.ts, ultimos): el status HTTP y cuantos vinieron. */
async function misRutas(c: Cuenta, legajo: string): Promise<[number, number]> {
  const res = await fetch(`${DOCS}/asignaciones/${legajo}:runQuery`, {
    method: 'POST',
    headers: cabeceras(c),
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'dias' }], orderBy: [{ field: { fieldPath: 'dia' }, direction: 'DESCENDING' }], limit: 7 } }),
  });
  const filas = res.ok ? ((await res.json()) as { document?: unknown }[]) : [];
  return [res.status, filas.filter((f) => f.document).length];
}

async function borrar(c: Cuenta, ruta: string): Promise<number> {
  return (await fetch(`${DOCS}/${ruta}`, { method: 'DELETE', headers: cabeceras(c) })).status;
}

const ADMIN = { uid: 'u-admin', email: 'admin@ejemplo.com' };
const SUPER = { uid: 'u-super', email: 'super@ejemplo.com' };
const LECTOR = { uid: 'u-lector', email: 'lector@ejemplo.com' };
const SIN_ROL = { uid: 'u-sinrol', email: 'sinrol@ejemplo.com' };
const AJENO = { uid: 'u-ajeno', email: 'ajeno@ejemplo.com' };
const LECTOR_MAYUS = { uid: 'u-lector2', email: 'Lector2@Ejemplo.com' };
// Lectores para las pruebas de la sesion (cada una cambia la suya: no tocan la de LECTOR).
const LECTOR_B = { uid: 'u-lectorb', email: 'lectorb@ejemplo.com' };
const LECTOR_C = { uid: 'u-lectorc', email: 'lectorc@ejemplo.com' };
const LECTOR_D = { uid: 'u-lectord', email: 'lectord@ejemplo.com' };

/** La sesion anotada de una cuenta, como la deja la pagina (la fecha, la del servidor). */
const sesionDe = (c: Usuario, cambios: Record<string, Valor> = {}): Record<string, Valor> => ({ authTime: n(c.authTime ?? INICIO), usuario: s(c.email.toLowerCase()), ...cambios });

const VERSION_W = 'w20261121000000';

// Con npm run reglas (npm run reglas -w server, dentro del emulador) el emulador tiene que estar: si no, los tests de
// abajo se saltean y "pasaba" sin haber probado nada (el consejo de revision, 2026-11-21).
test.runIf(process.env['npm_lifecycle_event'] === 'reglas')('npm run reglas: el emulador de Firestore esta', () => {
  expect(HOST, 'Falta FIRESTORE_EMULATOR_HOST: el emulador no arranco (npm run reglas lo arranca con firebase emulators:exec).').toBeTruthy();
});

describe.skipIf(!HOST)('firestore.rules (emulador)', () => {
  beforeAll(async () => {
    await fetch(`http://${HOST}/emulator/v1/projects/${PROYECTO}/databases/(default)/documents`, { method: 'DELETE' });
    const cargar: [string, Record<string, Valor>][] = [
      ['permitidos/admin@ejemplo.com', { rol: s('admin') }],
      ['permitidos/super@ejemplo.com', { rol: s('supervisor'), nombre: s('Ana') }],
      ['permitidos/lector@ejemplo.com', { rol: s('lector'), legajo: s('1234') }],
      ['permitidos/lector2@ejemplo.com', { rol: s('lector') }],
      ['permitidos/sinrol@ejemplo.com', {}],
      ['permitidos/lectorb@ejemplo.com', { rol: s('lector') }],
      ['permitidos/lectorc@ejemplo.com', { rol: s('lector') }],
      ['permitidos/lectord@ejemplo.com', { rol: s('lector'), legajo: s('9999') }],
      // Las sesiones de los lectores, como las deja la pagina al entrar (LECTOR_D no tiene: no entro todavia).
      [`sesiones/${LECTOR.uid}`, { ...sesionDe(LECTOR), fecha: ahora() }],
      [`sesiones/${LECTOR_MAYUS.uid}`, { ...sesionDe(LECTOR_MAYUS), fecha: ahora() }],
      [`sesiones/${SIN_ROL.uid}`, { ...sesionDe(SIN_ROL), fecha: ahora() }],
      [`sesiones/${LECTOR_B.uid}`, { ...sesionDe(LECTOR_B), fecha: ahora() }],
      // Sin usar hace 31 dias.
      [`sesiones/${LECTOR_C.uid}`, { ...sesionDe(LECTOR_C), fecha: haceDias(31) }],
      // Una cuenta sacada de permitidos con su sesion todavia anotada.
      [`sesiones/${AJENO.uid}`, { ...sesionDe(AJENO), fecha: ahora() }],
      ['datos/manifiesto', { version: s('v1') }],
      ['partes/v1-principal-0', { datos: bytes(10) }],
      ['partes/v1-analisis-0', { datos: bytes(10) }],
      ['partes/v1-fotos-23-0', { datos: bytes(10) }],
      ['partes/v1-ficha-007-0', { datos: bytes(10) }],
      ['partes/w20261121000000-historial-001-0', { datos: bytes(10) }],
      ['gestion/v1-gestion-0', { datos: bytes(10) }],
      ['revisiones/r1', { estado: s('Revisado') }],
      ['accesos/a1', { usuario: s('lector@ejemplo.com') }],
      ['fallos/f1', { usuario: s('lector@ejemplo.com') }],
      ['cambios_ruta/1-2', { placa: s('1-2') }],
      ['informes/auditorias/usos/x', { cuando: s('2026-11-21') }],
      ['cargas/historial', { cargas: { arrayValue: {} } }],
    ];
    for (const [ruta, campos] of cargar) expect(await escribir('owner', ruta, campos)).toBe(200);
  });

  describe('quien lee que', () => {
    test('sin cuenta, o con una cuenta que no esta en permitidos, no se lee nada', async () => {
      for (const c of [null, AJENO]) {
        expect(await leer(c, 'datos/manifiesto')).toBe(403);
        expect(await leer(c, 'partes/v1-principal-0')).toBe(403);
        expect(await leer(c, 'gestion/v1-gestion-0')).toBe(403);
      }
    });

    test('un lector lee el Mapa, el catalogo de Ordenativos y sus fotos; ni las fichas, ni el historial, ni lo de gestion (2026-12-28)', async () => {
      expect(await leer(LECTOR, 'datos/manifiesto')).toBe(200);
      for (const id of ['v1-principal-0', 'v1-analisis-0', 'v1-fotos-23-0']) expect(await leer(LECTOR, `partes/${id}`)).toBe(200);
      // Dicen como se cerro cada visita.
      for (const id of ['v1-ficha-007-0', 'w20261121000000-historial-001-0']) {
        expect(await leer(LECTOR, `partes/${id}`)).toBe(403);
        expect(await leer(SUPER, `partes/${id}`)).toBe(200);
      }
      expect(await leer(LECTOR, 'gestion/v1-gestion-0')).toBe(403);
      expect(await leer(LECTOR, 'revisiones/r1')).toBe(403);
    });

    test('el mail del token se compara en minusculas', async () => {
      expect(await leer(LECTOR_MAYUS, 'datos/manifiesto')).toBe(200);
    });

    test('un permitido sin rol no es supervisor', async () => {
      expect(await leer(SIN_ROL, 'partes/v1-analisis-0')).toBe(200);
      expect(await leer(SIN_ROL, 'partes/v1-ficha-007-0')).toBe(403);
      expect(await leer(SIN_ROL, 'gestion/v1-gestion-0')).toBe(403);
    });

    test('supervisor y admin leen gestion; las revisiones de antes ya no las lee nadie (2026-12-21)', async () => {
      for (const c of [SUPER, ADMIN]) {
        expect(await leer(c, 'gestion/v1-gestion-0')).toBe(200);
        expect(await leer(c, 'revisiones/r1')).toBe(403);
      }
    });

    test('cada uno ve solo su propia entrada de permitidos', async () => {
      expect(await leer(LECTOR, 'permitidos/lector@ejemplo.com')).toBe(200);
      expect(await leer(LECTOR, 'permitidos/admin@ejemplo.com')).toBe(403);
    });

    test('nadie lee los registros de accesos y de errores desde la pagina', async () => {
      for (const c of [LECTOR, SUPER, ADMIN]) {
        expect(await leer(c, 'accesos/a1')).toBe(403);
        expect(await leer(c, 'fallos/f1')).toBe(403);
      }
    });

    test('los cambios de ruta y los informes, solo el admin', async () => {
      expect(await leer(ADMIN, 'cambios_ruta/1-2')).toBe(200);
      expect(await leer(SUPER, 'cambios_ruta/1-2')).toBe(403);
      expect(await leer(ADMIN, 'informes/auditorias/usos/x')).toBe(200);
      expect(await leer(SUPER, 'informes/auditorias/usos/x')).toBe(403);
    });

    test('los reportes cargados desde la pagina (quien y que archivo), solo el admin', async () => {
      // El usuario, 2026-12-17: antes iban en datos/historial, que leen tambien los lectores.
      expect(await leer(ADMIN, 'cargas/historial')).toBe(200);
      expect(await leer(SUPER, 'cargas/historial')).toBe(403);
      expect(await leer(LECTOR, 'cargas/historial')).toBe(403);
    });

    test('una coleccion que no esta en las reglas queda cerrada', async () => {
      expect(await leer(ADMIN, 'otra/cosa')).toBe(403);
      expect(await escribir(ADMIN, 'otra/cosa', { a: s('b') })).toBe(403);
    });
  });

  describe('lo publicado solo lo escribe la PC', () => {
    test('nadie cambia el manifiesto, las partes de la PC ni las revisiones desde la pagina', async () => {
      for (const c of [LECTOR, SUPER, ADMIN]) {
        expect(await escribir(c, 'datos/manifiesto', { version: s('v2') })).toBe(403);
        expect(await escribir(c, 'partes/v2-principal-0', { datos: bytes(10) })).toBe(403);
        expect(await escribir(c, 'gestion/v2-gestion-0', { datos: bytes(10) })).toBe(403);
        expect(await escribir(c, 'revisiones/r2', { estado: s('x') })).toBe(403);
        expect(await escribir(c, 'permitidos/ajeno@ejemplo.com', { rol: s('admin') })).toBe(403);
        expect(await borrar(c, 'partes/v1-principal-0')).toBe(403);
      }
    });

    test('el historial de Cargar reportes: solo el admin, solo partes "w...-historial-"', async () => {
      expect(await escribir(ADMIN, `partes/${VERSION_W}-historial-7-0`, { datos: bytes(10) })).toBe(200);
      expect(await escribir(ADMIN, `gestion/${VERSION_W}-gestion-historial-7-0`, { datos: bytes(10) })).toBe(200);
      expect(await escribir(SUPER, `partes/${VERSION_W}-historial-8-0`, { datos: bytes(10) })).toBe(403);
      // Otro nombre, otro campo o mas de 1 MB: no.
      expect(await escribir(ADMIN, `partes/${VERSION_W}-principal-0`, { datos: bytes(10) })).toBe(403);
      expect(await escribir(ADMIN, `partes/${VERSION_W}-historial-9-0`, { datos: bytes(10), otro: s('x') })).toBe(403);
      expect(await escribir(ADMIN, `partes/${VERSION_W}-historial-9-0`, { datos: bytes(1_000_001) })).toBe(403);
      expect(await borrar(ADMIN, `partes/${VERSION_W}-historial-7-0`)).toBe(200);
      expect(await borrar(ADMIN, 'partes/v1-principal-0')).toBe(403);
    });

    test('el indice del historial: solo el admin, con la hora del servidor y sin las cargas', async () => {
      const indice = { fragmentos: { integerValue: '128' }, paquetes: { mapValue: { fields: {} } } };
      expect(await escribir(ADMIN, 'datos/historial', indice, ['actualizado'])).toBe(200);
      expect(await escribir(SUPER, 'datos/historial', indice, ['actualizado'])).toBe(403);
      expect(await escribir(ADMIN, 'datos/historial', { ...indice, actualizado: ahora() })).toBe(403);
      // Las cargas ya no van en el indice (lo leen todos).
      expect(await escribir(ADMIN, 'datos/historial', { ...indice, cargas: { arrayValue: {} } }, ['actualizado'])).toBe(403);
    });

    test('el indice del historial, solo si nadie lo cambio desde que se leyo (la subida de la pagina)', async () => {
      // No son las reglas: es la condicion del :commit (historial.ts) y el estado del error que firestore.ts toma
      // como Conflicto. Se prueba aca porque es el unico lugar con el emulador.
      const indice = { fragmentos: { integerValue: '128' }, paquetes: { mapValue: { fields: {} } } };
      const commit = async (condicion: Record<string, unknown>): Promise<{ status: number; error: string }> => {
        const res = await fetch(`${DOCS}:commit`, {
          method: 'POST',
          headers: cabeceras(ADMIN),
          body: JSON.stringify({
            writes: [
              {
                update: { name: `projects/${PROYECTO}/databases/(default)/documents/datos/historial`, fields: indice },
                updateTransforms: [{ fieldPath: 'actualizado', setToServerValue: 'REQUEST_TIME' }],
                currentDocument: condicion,
              },
            ],
          }),
        });
        return { status: res.status, error: ((await res.json()) as { error?: { status?: string } }).error?.status ?? '' };
      };
      const leido = (await (await fetch(`${DOCS}/datos/historial`, { headers: cabeceras(ADMIN) })).json()) as { updateTime: string };
      expect((await commit({ updateTime: leido.updateTime })).status).toBe(200);
      // Lo leido ya no es lo ultimo (lo escribio otro): no se escribe.
      const tarde = await commit({ updateTime: leido.updateTime });
      expect(tarde.status).not.toBe(200);
      expect(['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'NOT_FOUND']).toContain(tarde.error);
      // "Solo si no existe" con el indice ya escrito, tampoco.
      expect(['FAILED_PRECONDITION', 'ALREADY_EXISTS']).toContain((await commit({ exists: false })).error);
    });

    test('las cargas: solo el admin, hasta 200, con la hora del servidor', async () => {
      const carga = { mapValue: { fields: { archivo: s('r.xlsx'), cuando: s('2026-12-17T10:00:00Z'), usuario: s(ADMIN.email) } } };
      const lista = (n: number) => ({ cargas: { arrayValue: { values: Array.from({ length: n }, () => carga) } } });
      expect(await escribir(ADMIN, 'cargas/historial', lista(2), ['actualizado'])).toBe(200);
      expect(await escribir(SUPER, 'cargas/historial', lista(2), ['actualizado'])).toBe(403);
      expect(await escribir(ADMIN, 'cargas/historial', { ...lista(2), actualizado: ahora() })).toBe(403);
      expect(await escribir(ADMIN, 'cargas/historial', lista(201), ['actualizado'])).toBe(403);
      expect(await escribir(ADMIN, 'cargas/historial', { ...lista(1), otro: s('x') }, ['actualizado'])).toBe(403);
    });
  });

  describe('lo que la pagina anota', () => {
    const acceso = (c: { uid: string; email: string }, cambios: Record<string, Valor> = {}) => ({
      usuario: s(c.email.toLowerCase()),
      uid: s(c.uid),
      dispositivo: s('celular'),
      navegador: s('Chrome'),
      pantalla: s('390x844'),
      idioma: s('es-AR'),
      ...cambios,
    });

    test('el registro de accesos: cada uno el suyo, con la hora del servidor', async () => {
      expect(await escribir(LECTOR, 'accesos/n1', acceso(LECTOR), ['cuando'])).toBe(200);
      expect(await escribir(AJENO, 'accesos/n2', acceso(AJENO), ['cuando'])).toBe(403);
      expect(await escribir(LECTOR, 'accesos/n3', acceso(LECTOR, { usuario: s('admin@ejemplo.com') }), ['cuando'])).toBe(403);
      expect(await escribir(LECTOR, 'accesos/n4', acceso(LECTOR, { uid: s('u-otro') }), ['cuando'])).toBe(403);
      expect(await escribir(LECTOR, 'accesos/n5', { ...acceso(LECTOR), cuando: ahora() })).toBe(403);
      expect(await escribir(LECTOR, 'accesos/n6', acceso(LECTOR, { dispositivo: s('tablet') }), ['cuando'])).toBe(403);
      expect(await escribir(LECTOR, 'accesos/n7', acceso(LECTOR, { extra: s('x') }), ['cuando'])).toBe(403);
      // Lo escrito no se cambia ni se borra.
      expect(await escribir(LECTOR, 'accesos/n1', acceso(LECTOR), ['cuando'])).toBe(403);
      expect(await borrar(LECTOR, 'accesos/n1')).toBe(403);
    });

    test('la sesion abierta: solo la propia cuenta la lee y la escribe, con su auth_time y la hora del servidor', async () => {
      expect(await escribir(LECTOR, `sesiones/${LECTOR.uid}`, sesionDe(LECTOR), ['fecha'])).toBe(200);
      expect(await leer(LECTOR, `sesiones/${LECTOR.uid}`)).toBe(200);
      expect(await leer(ADMIN, `sesiones/${LECTOR.uid}`)).toBe(403);
      expect(await escribir(ADMIN, `sesiones/${LECTOR.uid}`, sesionDe(ADMIN), ['fecha'])).toBe(403);
      // Un auth_time que no es el de su token (inventado, para quedarse con la cuenta): no.
      expect(await escribir(LECTOR, `sesiones/${LECTOR.uid}`, sesionDe(LECTOR, { authTime: n(INICIO + 999) }), ['fecha'])).toBe(403);
      expect(await escribir(LECTOR, `sesiones/${LECTOR.uid}`, sesionDe(LECTOR, { authTime: s(String(INICIO)) }), ['fecha'])).toBe(403);
      // Otro mail, la hora del equipo, otro campo (el id de sesion de antes): no.
      expect(await escribir(LECTOR, `sesiones/${LECTOR.uid}`, sesionDe(LECTOR, { usuario: s(ADMIN.email) }), ['fecha'])).toBe(403);
      expect(await escribir(LECTOR, `sesiones/${LECTOR.uid}`, sesionDe(LECTOR, { fecha: ahora() }))).toBe(403);
      expect(await escribir(LECTOR, `sesiones/${LECTOR.uid}`, sesionDe(LECTOR, { sesionId: s('abc') }), ['fecha'])).toBe(403);
      expect(await escribir(AJENO, `sesiones/${AJENO.uid}`, sesionDe(AJENO), ['fecha'])).toBe(403);
      expect(await borrar(LECTOR, `sesiones/${LECTOR.uid}`)).toBe(403);
    });

    test('los errores de la pagina: con su mail, la hora del servidor y un mensaje corto', async () => {
      const fallo = (cambios: Record<string, Valor> = {}) => ({ usuario: s(LECTOR.email), dispositivo: s('PC'), mensaje: s('algo fallo'), pestana: s('mapa'), ...cambios });
      expect(await escribir(LECTOR, 'fallos/n1', fallo(), ['cuando'])).toBe(200);
      expect(await escribir(LECTOR, 'fallos/n2', fallo({ mensaje: s('x'.repeat(301)) }), ['cuando'])).toBe(403);
      // Con la hora del equipo, no (2026-12-18), aunque sea la de ahora.
      expect(await escribir(LECTOR, 'fallos/n3', fallo({ cuando: ahora() }))).toBe(403);
      expect(await escribir(LECTOR, 'fallos/n4', fallo({ usuario: s(ADMIN.email) }), ['cuando'])).toBe(403);
      expect(await escribir(AJENO, 'fallos/n5', fallo({ usuario: s(AJENO.email) }), ['cuando'])).toBe(403);
    });

    test('los informes generados: solo el admin, con su mail y la hora del servidor', async () => {
      const uso = (cambios: Record<string, Valor> = {}) => ({ cuando: s('2026-11-21T10:00:00Z'), usuario: s(ADMIN.email), datos: s('{}'), ...cambios });
      expect(await escribir(ADMIN, 'informes/bolson/usos/n1', uso(), ['subido'])).toBe(200);
      expect(await escribir(SUPER, 'informes/bolson/usos/n2', uso({ usuario: s(SUPER.email) }), ['subido'])).toBe(403);
      expect(await escribir(ADMIN, 'informes/otro/usos/n3', uso(), ['subido'])).toBe(403);
      expect(await escribir(ADMIN, 'informes/bolson/usos/n4', uso({ usuario: s(SUPER.email) }), ['subido'])).toBe(403);
      // Con la hora del equipo, no (2026-12-17: un reloj corrido hacia rechazar el guardado).
      expect(await escribir(ADMIN, 'informes/bolson/usos/n5', uso({ subido: ahora() }))).toBe(403);
    });

    test('los cambios de ruta: solo el admin, la placa es el id', async () => {
      const cambio = (cambios: Record<string, Valor> = {}) => ({
        placa: s('1000234-340'),
        ruta: s('125623'),
        secuencia: { integerValue: '7800' },
        nota: s(''),
        usuario: s(ADMIN.email),
        cuando: s('2026-11-21T10:00:00Z'),
        rutaAntes: s('131420'),
        secuenciaAntes: { nullValue: null },
        deshecho: { booleanValue: false },
        ...cambios,
      });
      expect(await escribir(ADMIN, 'cambios_ruta/1000234-340', cambio(), ['subido'])).toBe(200);
      expect(await escribir(ADMIN, 'cambios_ruta/1000234-340', cambio({ secuencia: { nullValue: null }, deshecho: { booleanValue: true } }), ['subido'])).toBe(200);
      expect(await escribir(SUPER, 'cambios_ruta/1000234-340', cambio({ usuario: s(SUPER.email) }), ['subido'])).toBe(403);
      expect(await escribir(ADMIN, 'cambios_ruta/9999999-340', cambio(), ['subido'])).toBe(403);
      expect(await escribir(ADMIN, 'cambios_ruta/1000234-340', cambio({ subido: ahora() }))).toBe(403);
      expect(await borrar(ADMIN, 'cambios_ruta/1000234-340')).toBe(403);
    });

    test('los cambios de ruta: lo mismo que controla validarCambioRuta, aunque la pagina no lo controle', async () => {
      const cambio = (cambios: Record<string, Valor> = {}) => ({
        placa: s('1000234-341'),
        ruta: s('125623'),
        secuencia: n(7800),
        nota: s(''),
        usuario: s(ADMIN.email),
        cuando: s('2026-12-20T10:00:00Z'),
        rutaAntes: s('131420'),
        secuenciaAntes: { nullValue: null },
        deshecho: { booleanValue: false },
        ...cambios,
      });
      expect(await escribir(ADMIN, 'cambios_ruta/1000234-341', cambio(), ['subido'])).toBe(200);
      // La ruta: de 4 a 8 cifras, nada mas.
      for (const ruta of ['x'.repeat(13), '123', '123456789', '12ab34', '', ' 125623']) {
        expect(await escribir(ADMIN, 'cambios_ruta/1000234-341', cambio({ ruta: s(ruta) }), ['subido']), `ruta "${ruta}"`).toBe(403);
      }
      // La secuencia: vacia o un entero de 0 a 9.999.999.
      for (const secuencia of [n(-1), n(10_000_000), { doubleValue: 7800.5 }, s('7800')] satisfies Valor[]) {
        expect(await escribir(ADMIN, 'cambios_ruta/1000234-341', cambio({ secuencia }), ['subido']), JSON.stringify(secuencia)).toBe(403);
      }
      expect(await escribir(ADMIN, 'cambios_ruta/1000234-341', cambio({ secuencia: n(9_999_999) }), ['subido'])).toBe(200);
      // La placa, hasta 40 letras (como validarCambioRuta).
      const larga = `${'1'.repeat(37)}-340`;
      expect(await escribir(ADMIN, `cambios_ruta/${larga}`, cambio({ placa: s(larga) }), ['subido'])).toBe(403);
    });
  });

  describe('la planificacion de las rutas (2026-12-24)', () => {
    const DIA = '2026-12-28';
    const vacio: Valor = { mapValue: { fields: {} } };
    const lista: Valor = { arrayValue: {} };
    const plan = (version: string, anterior: string | null, cambios: Record<string, Valor> = {}): Record<string, Valor> => ({
      dia: s(DIA), maximo: vacio, salen: lista, asignadas: vacio, sueltas: lista, confirmadas: vacio,
      version: s(version), anterior: anterior === null ? { nullValue: null } : s(anterior), por: s('Ana'), huella: n(-5), ...cambios,
    });
    const asignacion = (legajo: string, cambios: Record<string, Valor> = {}): Record<string, Valor> => ({
      dia: s(DIA), legajo: s(legajo), sale: { booleanValue: true }, estado: s('probable'), confirmada: { nullValue: null },
      actualizado: s('2026-12-27T21:00:00.000Z'), texto: s(''), rutas: lista, ...cambios,
    });

    test('el plan del dia: solo supervisores y admin, sin pisar lo que otro guardo en el medio', async () => {
      expect(await escribir(LECTOR, `planes/${DIA}`, plan('a', null))).toBe(403);
      expect(await escribir(SUPER, `planes/${DIA}`, plan('a', null))).toBe(200);
      // Cada uno firma con su nombre (el admin no tiene uno cargado: con su mail), no con el de otro.
      expect(await escribir(ADMIN, `planes/${DIA}`, plan('b', 'a'))).toBe(403);
      expect(await escribir(ADMIN, `planes/${DIA}`, plan('b', 'a', { por: s(ADMIN.email) }))).toBe(200);
      // Hecho sobre la version "a", que ya no es la ultima; o con la misma version.
      expect(await escribir(SUPER, `planes/${DIA}`, plan('c', 'a'))).toBe(403);
      expect(await escribir(SUPER, `planes/${DIA}`, plan('b', 'b'))).toBe(403);
      // De otro dia, o con un campo de mas.
      expect(await escribir(SUPER, 'planes/2026-12-29', plan('a', null))).toBe(403);
      expect(await escribir(SUPER, `planes/${DIA}`, plan('c', 'b', { otro: s('x') }))).toBe(403);
      expect(await leer(SUPER, `planes/${DIA}`)).toBe(200);
      expect(await leer(LECTOR, `planes/${DIA}`)).toBe(403);
    });

    test('cada lector lee solo las rutas de su legajo y no escribe nada', async () => {
      const suya = `asignaciones/1234/dias/${DIA}`;
      const ajena = `asignaciones/9999/dias/${DIA}`;
      expect(await escribir(SUPER, suya, asignacion('1234'))).toBe(200);
      expect(await escribir(SUPER, ajena, asignacion('9999'))).toBe(200);
      expect(await misRutas(LECTOR, '1234')).toEqual([200, 1]);
      expect(await leer(LECTOR, suya)).toBe(200);
      expect(await leer(LECTOR, ajena)).toBe(403);
      expect((await misRutas(LECTOR, '9999'))[0]).toBe(403);
      expect(await escribir(LECTOR, suya, asignacion('1234', { estado: s('confirmada') }))).toBe(403);
      // Un lector sin legajo cargado, una cuenta sin rol o sin permiso: nada.
      for (const c of [LECTOR_MAYUS, SIN_ROL, AJENO, null]) expect(await leer(c, suya)).toBe(403);
      // Con la cuenta abierta despues en otro equipo, tampoco.
      expect(await leer({ ...LECTOR, authTime: INICIO - 60 }, suya)).toBe(403);
      expect(await misRutas(SUPER, '9999')).toEqual([200, 1]);
    });

    test('un supervisor no guarda una asignacion de otro legajo ni con otra forma', async () => {
      expect(await escribir(SUPER, `asignaciones/1234/dias/${DIA}`, asignacion('9999'))).toBe(403);
      expect(await escribir(SUPER, `asignaciones/1234/dias/${DIA}`, asignacion('1234', { estado: s('otra') }))).toBe(403);
      expect(await escribir(SUPER, `asignaciones/1234/dias/${DIA}`, asignacion('1234', { cliente: s('x') }))).toBe(403);
    });

    test('una asignacion confirmada dice quien la confirmo, y nadie firma por otro (2026-12-25)', async () => {
      const ruta = 'asignaciones/1234/dias/2026-12-30';
      const sinFirma = asignacion('1234', { dia: s('2026-12-30') });
      const firmada = (por: string, cambios: Record<string, Valor> = {}): Record<string, Valor> => ({
        ...sinFirma, estado: s('confirmada'), confirmada: { mapValue: { fields: { por: s(por), cuando: s('2026-12-29T21:00:00.000Z') } } }, ...cambios,
      });
      // Con el nombre de otro, sin decir quien, o firmada pero "probable": no. Un lector, tampoco.
      expect(await escribir(SUPER, ruta, firmada('Beto'))).toBe(403);
      expect(await escribir(SUPER, ruta, firmada('Ana', { confirmada: { nullValue: null } }))).toBe(403);
      expect(await escribir(SUPER, ruta, firmada('Ana', { estado: s('probable') }))).toBe(403);
      expect(await escribir(LECTOR, ruta, firmada(LECTOR.email))).toBe(403);
      expect(await escribir(SUPER, ruta, firmada('Ana'))).toBe(200);
      // Otro la guarda de nuevo: la firma de Ana queda, no la puede cambiar por la de un tercero; por la suya, si.
      expect(await escribir(ADMIN, ruta, firmada('Ana', { actualizado: s('2026-12-29T22:00:00.000Z') }))).toBe(200);
      expect(await escribir(ADMIN, ruta, firmada('Beto'))).toBe(403);
      expect(await escribir(ADMIN, ruta, firmada(ADMIN.email))).toBe(200);
      // Sacada la confirmacion, no la puede reponer a nombre de Ana.
      expect(await escribir(ADMIN, ruta, sinFirma)).toBe(200);
      expect(await escribir(ADMIN, ruta, firmada('Ana'))).toBe(403);
    });
  });

  describe('la sesion de un lector la controla Firestore, no la pagina', () => {
    test('un lector sin sesion anotada no lee nada publicado; anotada la suya, si', async () => {
      expect(await leer(LECTOR_D, 'datos/manifiesto')).toBe(403);
      expect(await leer(LECTOR_D, 'partes/v1-analisis-0')).toBe(403);
      expect(await leer(LECTOR_D, 'partes/v1-principal-0')).toBe(403);
      expect((await misRutas(LECTOR_D, '9999'))[0]).toBe(403);
      // Su rol y su sesion los puede leer (la pagina los necesita para saber que hacer).
      expect(await leer(LECTOR_D, 'permitidos/lectord@ejemplo.com')).toBe(200);
      expect(await leer(LECTOR_D, `sesiones/${LECTOR_D.uid}`)).toBe(404);
      expect(await escribir(LECTOR_D, `sesiones/${LECTOR_D.uid}`, sesionDe(LECTOR_D), ['fecha'])).toBe(200);
      expect(await leer(LECTOR_D, 'datos/manifiesto')).toBe(200);
      expect(await leer(LECTOR_D, 'partes/v1-analisis-0')).toBe(200);
      expect((await misRutas(LECTOR_D, '9999'))[0]).toBe(200);
    });

    test('la ultima entrada se queda con la cuenta y la de antes ya no lee ni la puede recuperar', async () => {
      const antes = LECTOR_B;
      const otroEquipo = { ...LECTOR_B, authTime: INICIO + 60 };
      expect(await leer(antes, 'partes/v1-analisis-0')).toBe(200);
      // Entra en otro equipo: anota su sesion (mas nueva) y lee.
      expect(await escribir(otroEquipo, `sesiones/${LECTOR_B.uid}`, sesionDe(otroEquipo), ['fecha'])).toBe(200);
      expect(await leer(otroEquipo, 'partes/v1-analisis-0')).toBe(200);
      // La de antes: aunque su pagina no se entere (o la cambien a mano), Firestore no le da nada...
      expect(await leer(antes, 'datos/manifiesto')).toBe(403);
      expect(await leer(antes, 'partes/v1-analisis-0')).toBe(403);
      // ...y no puede volver a anotarse (ni renovar la fecha de la otra).
      expect(await escribir(antes, `sesiones/${LECTOR_B.uid}`, sesionDe(antes), ['fecha'])).toBe(403);
      expect(await escribir(antes, `sesiones/${LECTOR_B.uid}`, sesionDe(otroEquipo), ['fecha'])).toBe(403);
      // La nueva renueva su fecha (el mismo auth_time) sin problema.
      expect(await escribir(otroEquipo, `sesiones/${LECTOR_B.uid}`, sesionDe(otroEquipo), ['fecha'])).toBe(200);
    });

    test('a los 30 dias sin usarla vence: no lee ni se renueva; entrando de nuevo, si', async () => {
      expect(await leer(LECTOR_C, 'datos/manifiesto')).toBe(403);
      expect(await escribir(LECTOR_C, `sesiones/${LECTOR_C.uid}`, sesionDe(LECTOR_C), ['fecha'])).toBe(403);
      const entraDeNuevo = { ...LECTOR_C, authTime: INICIO + 30 };
      expect(await escribir(entraDeNuevo, `sesiones/${LECTOR_C.uid}`, sesionDe(entraDeNuevo), ['fecha'])).toBe(200);
      expect(await leer(entraDeNuevo, 'datos/manifiesto')).toBe(200);
    });

    test('una sesion de antes de este cambio (con sesionId, sin authTime) la reemplaza la pagina al abrir', async () => {
      const viejo = { ...LECTOR_D, uid: 'u-lectord-viejo' };
      expect(await escribir('owner', `sesiones/${viejo.uid}`, { sesionId: s('abc'), usuario: s(viejo.email), fecha: ahora() })).toBe(200);
      expect(await leer(viejo, 'datos/manifiesto')).toBe(403);
      expect(await escribir(viejo, `sesiones/${viejo.uid}`, sesionDe(viejo), ['fecha'])).toBe(200);
      expect(await leer(viejo, 'datos/manifiesto')).toBe(200);
    });

    test('una cuenta sacada de permitidos no lee aunque su sesion siga anotada', async () => {
      expect(await leer(AJENO, 'datos/manifiesto')).toBe(403);
      expect(await leer(AJENO, 'partes/v1-analisis-0')).toBe(403);
    });

    test('el admin y los supervisores leen desde cualquier equipo (no tienen sesion unica)', async () => {
      for (const c of [ADMIN, SUPER, { ...ADMIN, authTime: INICIO - 5000 }, { ...SUPER, authTime: INICIO + 5000 }]) {
        expect(await leer(c, 'datos/manifiesto')).toBe(200);
        expect(await leer(c, 'partes/v1-principal-0')).toBe(200);
      }
    });
  });
});
