#!/usr/bin/env node
// usuario.ts
//
// Quien puede entrar a la pagina web. Para entrar hacen falta dos cosas: una
// cuenta de Authentication (mail y contrasena) y el mail en la coleccion
// `permitidos` de Firestore (firestore.rules solo deja leer los datos a esos
// mails). Este comando maneja las dos a la vez, con la cuenta de servicio
// (firebase-clave.json), y no hace falta publicar nada.
//
// Cada permitido tiene un rol (el usuario, 2026-09-29 y 2026-10-07): "admin"
// ve todo, tambien los informes de bolson y de auditoria interna;
// "supervisor" ve todo menos esos informes;
// "lector" solo consulta sus rutas asignadas y el catalogo de Ordenativos (el
// Mapa, por ahora no: el usuario, 2026-12-24), sin nada de gestion, sin los ordenativos cargados y sin descargar nada (el
// usuario, 2026-10-06). Una cuenta nueva entra como lector (lo mas seguro); las que ya
// tenian acceso antes de los roles quedan como supervisores. firestore.rules
// solo deja leer lo de gestion a los supervisores.
//
// Despues de cada cambio anota en .env (FIREBASE_USUARIOS) quien tiene acceso
// y con que rol, como registro: no se usa para dar acceso (eso esta en
// Firebase) y no hace falta editarlo a mano.
//
// Uso (desde la raiz del proyecto):
//
//   npm run usuario -- ana@mail.com                 crea la cuenta con una contrasena
//                                                   inicial (se muestra una vez) y le
//                                                   da permiso como lector; si ya tenia
//                                                   cuenta, solo le da permiso (y la
//                                                   habilita), con el rol que tenia
//   npm run usuario -- ana@mail.com --admin         lo mismo, como admin (o le cambia
//                                                   el rol, si ya tenia permiso)
//   npm run usuario -- ana@mail.com --supervisor    lo mismo, como supervisor (o le
//                                                   cambia el rol, si ya tenia permiso)
//   npm run usuario -- ana@mail.com --lector        lo mismo, como lector
//   npm run usuario -- ana@mail.com --legajo 1234   el legajo de un lector: sin eso
//                                                   no ve sus rutas (Mis rutas)
//   npm run usuario -- ana@mail.com --nombre "Ana"  como lo ven los lectores cuando
//                                                   confirma una ruta (supervisores)
//   npm run usuario -- ana@mail.com --clave X       con esa contrasena
//   npm run usuario -- ana@mail.com --nueva-clave   le pone una contrasena nueva
//   npm run usuario -- --sacar ana@mail.com         le saca el permiso, deshabilita
//                                                   la cuenta (no la borra) y le
//                                                   corta la sesion
//   npm run usuario -- --sincronizar                las cuentas creadas en la consola
//                                                   de Firebase (Authentication >
//                                                   Usuarios): da permiso a las
//                                                   activas (las nuevas, como
//                                                   lectores) y se lo saca a las
//                                                   deshabilitadas o borradas
//   npm run usuario -- --lista                      cuentas, permisos y roles
//   npm run usuario -- --accesos [dias]             quien entro a la pagina en los
//                                                   ultimos dias (30 si no se dice):
//                                                   cuantas veces, la ultima y desde
//                                                   que equipos (registro de accesos;
//                                                   marca a los lectores que entraron
//                                                   desde mas de uno)
//   npm run usuario -- --accesos [dias] --todas     lo mismo, con todas las entradas
//                                                   del periodo (sin --todas, las
//                                                   ultimas 20)
//   npm run usuario -- --fallos [dias]              los errores de la pagina en los
//                                                   equipos de los consultores (30 dias
//                                                   si no se dice), agrupados por mensaje
//
// Las contrasenas las da y las cambia solo el administrador (--nueva-clave o
// --clave): la pantalla de entrada no tiene "Olvide mi contrasena" (el usuario,
// 2026-10-20).

import { randomInt } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { equipoDe, conDetalle } from './equipos.ts';
import { conectar } from './firebase.ts';
import { opcionesOSalir } from './opciones.ts';
import type { Dato } from './firebase.ts';

const ENV = '.env';
// Una opcion mal escrita o sin el -- del medio corta aca (opciones.ts): si se
// ignorara, un --sacar mal escrito le daria permiso a la cuenta en vez de sacarselo.
const { valores: op, posicionales } = opcionesOSalir('usuario', {
  sacar: { type: 'boolean' },
  lista: { type: 'boolean' },
  accesos: { type: 'boolean' },
  todas: { type: 'boolean' },
  fallos: { type: 'boolean' },
  sincronizar: { type: 'boolean' },
  'nueva-clave': { type: 'boolean' },
  clave: { type: 'string' },
  admin: { type: 'boolean' },
  supervisor: { type: 'boolean' },
  lector: { type: 'boolean' },
  legajo: { type: 'string' },
  nombre: { type: 'string' },
});
const sacar = !!op.sacar;
const lista = !!op.lista;
const accesos = !!op.accesos;
const fallos = !!op.fallos;
/** Con --accesos: todas las entradas del periodo, no solo las ultimas 20. */
const todas = !!op.todas;
const sincronizar = !!op.sincronizar;
const nuevaClave = !!op['nueva-clave'];
const claveElegida = op.clave ?? null;
/** Con --accesos o --fallos, los dias (un numero suelto); 30 si no se dice. */
const diasPedidos = (accesos || fallos) && /^\d+$/.test(posicionales[0] ?? '') ? Number(posicionales.shift()) : 0;
if (posicionales.length > 1) {
  console.error(`Un mail por vez (llegaron ${posicionales.join(', ')}). No se hizo nada.`);
  process.exit(1);
}
const mail = (posicionales[0] ?? '').trim().toLowerCase();
/** Los roles: admin ve todo; supervisor, todo menos los informes; lector solo consulta (firestore.rules, web/src/app/pestanas.ts). */
const ROLES = ['admin', 'supervisor', 'lector'] as const;
/** El rol pedido (--admin, --supervisor o --lector); null: el que tenia (lector si es nueva). */
const pedidos = ROLES.filter((r) => op[r]);
const rolPedido = pedidos[0] ?? null;
/** Una cuenta nueva entra como lector: lo mas seguro (el usuario, 2026-09-29). */
const ROL_NUEVO = 'lector';

const AYUDA = `Uso:
  npm run usuario -- ana@mail.com                 crea la cuenta y le da permiso (como lector)
  npm run usuario -- ana@mail.com --admin         lo mismo como admin (ve todo), o le cambia el rol
  npm run usuario -- ana@mail.com --supervisor    lo mismo como supervisor, o le cambia el rol
  npm run usuario -- ana@mail.com --lector        lo mismo como lector, o le cambia el rol
  npm run usuario -- ana@mail.com --legajo 1234   el legajo de un lector, para que vea sus rutas
  npm run usuario -- ana@mail.com --nombre "Ana"  como lo ven los lectores cuando confirma una ruta
  npm run usuario -- ana@mail.com --clave X       con esa contrasena
  npm run usuario -- ana@mail.com --nueva-clave   le pone una contrasena nueva
  npm run usuario -- --sacar ana@mail.com         le saca el permiso y deshabilita la cuenta
  npm run usuario -- --sincronizar                da permiso a las cuentas creadas en la consola
  npm run usuario -- --lista                      cuentas, permisos y roles
  npm run usuario -- --accesos [dias]             quien entro a la pagina (30 dias si no se dice)
  npm run usuario -- --accesos [dias] --todas     lo mismo, con todas las entradas (sin --todas, las ultimas 20)
  npm run usuario -- --fallos [dias]              los errores de la pagina en los equipos (30 dias)`;

if (!lista && !sincronizar && !accesos && !fallos && !mail) {
  console.log(AYUDA);
  process.exit(1);
}
if (mail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) {
  console.error(`"${mail}" no parece un mail.`);
  process.exit(1);
}
if (todas && !accesos) {
  console.error('--todas va con --accesos (npm run usuario -- --accesos 30 --todas).');
  process.exit(1);
}
if (pedidos.length > 1) {
  console.error('Elegi un rol: --admin, --supervisor o --lector.');
  process.exit(1);
}
// Un legajo o un nombre sin mail, o un legajo mal escrito, no hace nada a medias.
if ((op.legajo !== undefined || op.nombre !== undefined) && (!mail || sacar)) {
  console.error('--legajo y --nombre van con un mail (npm run usuario -- ana@mail.com --legajo 1234).');
  process.exit(1);
}
if (op.legajo !== undefined && !/^\d{1,8}$/.test(op.legajo)) {
  console.error(`"${op.legajo}" no parece un legajo (solo numeros).`);
  process.exit(1);
}
/** Lo minimo para una contrasena elegida a mano (2026-11-22: antes 6; las generadas tienen 12). */
const CLAVE_MINIMA = 12;
if (claveElegida !== null && claveElegida.length < CLAVE_MINIMA) {
  console.error(`La contrasena tiene que tener al menos ${CLAVE_MINIMA} caracteres.`);
  process.exit(1);
}

/** Una contrasena facil de dictar: sin letras que se confunden (l, 1, O, 0). */
function contrasena() {
  const letras = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 12; i++) out += letras[randomInt(letras.length)];
  return out;
}

const fs = await conectar({ proyecto: process.env['FIREBASE_PROYECTO'] ?? '', clave: process.env['FIREBASE_CLAVE'] || 'firebase-clave.json' });
const ahora = new Date().toISOString();

/**
 * Lo que protege la entrada lo decide Google, no la pagina (el usuario, 2026-12-20: "que no de info sobre si ese
 * mail esta registrado... quiero evitar ataques de fuerza bruta"): la pantalla de entrada dice siempre lo mismo,
 * pero quien llama a la API directo ve lo que Google contesta. Cada vez que se corre este comando se revisa que
 * Authentication tenga la proteccion contra la enumeracion de mails (mail inexistente y contrasena mal dan la
 * misma respuesta) y el registro libre apagado (si no, crear una cuenta dice si el mail ya existe). Solo avisa:
 * se cambia en la consola de Firebase.
 */
async function revisarAcceso(): Promise<void> {
  let c;
  try {
    c = await fs.cuentas.configuracion();
  } catch (err) {
    console.warn(`No se pudo revisar la configuracion de Authentication (${(err as Error).message}).`);
    return;
  }
  if (!c.proteccionDeMails) {
    console.warn(
      'ATENCION: la proteccion contra la enumeracion de mails esta apagada: cualquiera puede averiguar que mails tienen cuenta.\n' +
        '  Activala en la consola de Firebase: Authentication > Configuracion > Acciones del usuario > Proteccion contra la enumeracion de correos electronicos.\n',
    );
  }
  if (c.registroLibre && !sincronizar) {
    console.warn(
      'ATENCION: el registro libre esta activado: cualquiera puede crearse una cuenta y ver si un mail ya esta registrado.\n' +
        '  Desactivalo en la consola de Firebase: Authentication > Configuracion > Acciones del usuario (la creacion de cuentas).\n',
    );
  }
}
await revisarAcceso();

/** Una entrada de `permitidos` (el id es el mail). */
type Permiso = { rol?: Dato; por?: Dato; agregado?: Dato; rol_desde?: Dato; legajo?: Dato; nombre?: Dato };

/** Los permitidos con su rol ("" si su entrada es de antes de los roles), ordenados por mail. */
async function conRol(): Promise<{ mail: string; rol: string; datos: Permiso }[]> {
  const out: { mail: string; rol: string; datos: Permiso }[] = [];
  for await (const d of fs.listar<Permiso>('permitidos')) out.push({ mail: d.id, rol: ROLES.find((r) => r === d.datos.rol) ?? '', datos: d.datos });
  return out.sort((a, b) => (a.mail < b.mail ? -1 : 1));
}

/** Da permiso con un rol (la entrada entera: Firestore la reemplaza; de la de antes quedan cuando se agrego, el legajo y el nombre). */
async function permitir(mail: string, rol: string, por: string, antes: Permiso | null = null): Promise<void> {
  const legajo = op.legajo ?? antes?.legajo;
  const nombre = op.nombre ?? antes?.nombre;
  await fs.escribir(`permitidos/${mail}`, { agregado: antes?.agregado ? String(antes.agregado) : ahora, por, rol, rol_desde: ahora, ...(legajo ? { legajo } : {}), ...(nombre ? { nombre } : {}) });
}

/**
 * Anota en .env quien tiene acceso y con que rol (FIREBASE_USUARIOS, como
 * "ana@mail.com:lector"), como registro. Solo cambia esa linea (o la agrega
 * al final); el resto de .env queda igual.
 */
async function anotarEnEnv(): Promise<void> {
  if (!existsSync(ENV)) return;
  const todos = await conRol();
  const texto = readFileSync(ENV, 'utf8');
  const fin = texto.includes('\r\n') ? '\r\n' : '\n';
  const linea = `FIREBASE_USUARIOS=${todos.map((p) => (p.rol ? `${p.mail}:${p.rol}` : p.mail)).join(',')}`;
  const lineas = texto.split(/\r?\n/);
  const i = lineas.findIndex((l) => /^\s*FIREBASE_USUARIOS\s*=/.test(l));
  let nuevo;
  if (i >= 0) {
    if (lineas[i] === linea) return;
    lineas[i] = linea;
    nuevo = lineas.join(fin);
  } else {
    const aviso = '# Quien tiene acceso a la pagina web y con que rol: lo anota npm run usuario (el acceso se da en Firebase, no aca)';
    nuevo = `${texto}${texto === '' || texto.endsWith('\n') ? '' : fin}${aviso}${fin}${linea}${fin}`;
  }
  writeFileSync(ENV, nuevo);
  console.log(`Anotado en .env: ${linea}`);
}

// ---------------------------------------------------------------- lista

if (lista) {
  const cuentas = await fs.cuentas.todas();
  const permisos = await conRol();
  const rolDe = new Map(permisos.map((p) => [p.mail, p.rol]));
  const legajoDe = new Map(permisos.map((p) => [p.mail, p.datos.legajo]));
  const todos = [...new Set([...cuentas.map((c) => (c.email ?? '').toLowerCase()).filter(Boolean), ...rolDe.keys()])].sort();
  if (!todos.length) console.log('Todavia no hay ninguna cuenta ni ningun permiso.');
  for (const m of todos) {
    const c = cuentas.find((x) => (x.email ?? '').toLowerCase() === m);
    const estado = !c ? 'SIN CUENTA (no puede entrar)' : c.disabled ? 'cuenta deshabilitada' : 'cuenta activa';
    const ultimo = c?.lastLoginAt ? `, entro por ultima vez el ${new Date(Number(c.lastLoginAt)).toLocaleString('es-AR')}` : c ? ', nunca entro' : '';
    const permiso = !rolDe.has(m) ? 'SIN PERMISO' : rolDe.get(m) || 'SIN ROL';
    const legajo = legajoDe.get(m) ? `, legajo ${String(legajoDe.get(m))}` : permiso === 'lector' ? ', SIN LEGAJO (no ve sus rutas)' : '';
    console.log(`  ${permiso.padEnd(11)}  ${m}  (${estado}${ultimo}${legajo})`);
  }
  if ([...rolDe.values()].some((r) => !r)) {
    console.log('\nSIN ROL: permiso de antes de los roles, no ve lo de gestion. npm run usuario -- --sincronizar lo deja como supervisor.');
  }
  process.exit(0);
}

// ---------------------------------------------------------------- accesos

if (accesos) {
  const dias = diasPedidos || 30;
  const desde = Date.now() - dias * 86_400_000;
  type Acceso = { usuario?: Dato; cuando?: Dato; dispositivo?: Dato; navegador?: Dato; pantalla?: Dato; idioma?: Dato };
  const entradas: { usuario: string; cuando: number; equipo: string; detalle: boolean }[] = [];
  for await (const d of fs.listar<Acceso>('accesos')) {
    const t = Date.parse(String(d.datos.cuando ?? ''));
    if (t >= desde) entradas.push({ usuario: String(d.datos.usuario ?? ''), cuando: t, equipo: equipoDe(d.datos), detalle: conDetalle(d.datos) });
  }
  entradas.sort((a, b) => b.cuando - a.cuando);
  const fecha = (t: number) => new Date(t).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (!entradas.length) {
    console.log(`Nadie entro a la pagina en los ultimos ${dias} dias (o todavia no se desplego el registro de accesos).`);
    process.exit(0);
  }
  // Los equipos de cada cuenta: cuantas veces y la ultima. Las entradas de antes (sin detalle) no cuentan como
  // equipos, pero se muestran aparte para que las veces de cada equipo sumen el total de la cuenta.
  type Veces = { veces: number; ultima: number };
  const porUsuario = new Map<string, { veces: number; ultima: number; equipos: Map<string, Veces>; viejos: Map<string, Veces> }>();
  for (const e of entradas) {
    const u = porUsuario.get(e.usuario) ?? { veces: 0, ultima: e.cuando, equipos: new Map(), viejos: new Map() };
    u.veces++;
    const donde = e.detalle ? u.equipos : u.viejos;
    const q = donde.get(e.equipo) ?? { veces: 0, ultima: e.cuando };
    q.veces++;
    donde.set(e.equipo, q);
    porUsuario.set(e.usuario, u);
  }
  const rolDe = new Map((await conRol()).map((p) => [p.mail, p.rol]));
  console.log(`Entradas a la pagina en los ultimos ${dias} dias: ${entradas.length}, de ${porUsuario.size} ${porUsuario.size === 1 ? 'cuenta' : 'cuentas'}.\n`);
  let varios = 0;
  for (const [u, x] of porUsuario) {
    const rol = rolDe.get(u) || 'sin permiso';
    const n = x.equipos.size;
    const equipos = n ? `${n} ${n === 1 ? 'equipo' : 'equipos'}` : [...x.viejos.keys()].join(', ');
    const marca = n > 1 && rol === 'lector' ? '   <-- lector desde mas de un equipo' : '';
    if (marca) varios++;
    console.log(`  ${u.padEnd(34)} ${rol.padEnd(11)} ${String(x.veces).padStart(4)} ${x.veces === 1 ? 'vez ' : 'veces'}  ultima: ${fecha(x.ultima)}  ${equipos}${marca}`);
    if (n > 1 || (n && x.viejos.size)) for (const [eq, q] of [...x.equipos, ...x.viejos]) console.log(`      ${String(q.veces).padStart(4)} ${q.veces === 1 ? 'vez ' : 'veces'}  ultima: ${fecha(q.ultima)}  ${eq}`);
  }
  if (varios) {
    console.log(`\n${varios} ${varios === 1 ? 'lector entro' : 'lectores entraron'} desde mas de un equipo. Puede ser normal (cambio de celular, otro navegador),`);
    console.log('pero si se alternan seguido, la cuenta probablemente se comparte (cada vez que entra uno, se le cierra al otro).');
  }
  const mostradas = todas ? entradas : entradas.slice(0, 20);
  console.log(todas ? `\nTodas las entradas (${entradas.length}):` : '\nLas ultimas:');
  for (const e of mostradas) console.log(`  ${fecha(e.cuando)}  ${e.usuario}  ${e.equipo}`);
  if (mostradas.length < entradas.length) console.log(`  ... y ${entradas.length - mostradas.length} mas (todas: npm run usuario -- --accesos ${dias} --todas)`);
  process.exit(0);
}

// ---------------------------------------------------------------- errores de la pagina

if (fallos) {
  const dias = diasPedidos || 30;
  const desde = Date.now() - dias * 86_400_000;
  type Fallo = { usuario?: Dato; mensaje?: Dato; dispositivo?: Dato; pestana?: Dato };
  const anotados: (Fallo & { cuando: number })[] = [];
  for await (const d of fs.listar<Fallo & { cuando?: Dato }>('fallos')) {
    const t = Date.parse(String(d.datos.cuando ?? ''));
    if (t >= desde) anotados.push({ ...d.datos, cuando: t });
  }
  if (!anotados.length) {
    console.log(`La pagina no anoto ningun error en los ultimos ${dias} dias.`);
    process.exit(0);
  }
  const fecha = (t: number) => new Date(t).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const porMensaje = new Map<Dato | undefined, { veces: number; ultima: number; cuentas: Set<Dato | undefined>; equipos: Set<Dato | undefined>; pestanas: Set<Dato> }>();
  for (const e of anotados) {
    const m = porMensaje.get(e.mensaje) ?? { veces: 0, ultima: 0, cuentas: new Set(), equipos: new Set(), pestanas: new Set() };
    m.veces++;
    m.ultima = Math.max(m.ultima, e.cuando);
    m.cuentas.add(e.usuario);
    m.equipos.add(e.dispositivo);
    if (e.pestana) m.pestanas.add(e.pestana);
    porMensaje.set(e.mensaje, m);
  }
  console.log(`Errores de la pagina en los ultimos ${dias} dias: ${anotados.length}, ${porMensaje.size} distintos.\n`);
  for (const [mensaje, m] of [...porMensaje].sort((a, b) => b[1].veces - a[1].veces)) {
    console.log(`  ${String(m.veces).padStart(4)} ${m.veces === 1 ? 'vez ' : 'veces'}  ${mensaje}`);
    console.log(`        ultima: ${fecha(m.ultima)} · ${[...m.cuentas].join(', ')} · ${[...m.equipos].join(', ')}${m.pestanas.size ? ` · pestana: ${[...m.pestanas].join(', ')}` : ''}`);
  }
  process.exit(0);
}

// ---------------------------------------------------------------- sincronizar

if (sincronizar) {
  // Con el registro libre, cualquiera podria crearse una cuenta y quedar con permiso.
  if (await fs.cuentas.registroLibre()) {
    console.error(
      'El registro libre esta activado: cualquiera con la direccion podria crearse una cuenta y quedar con permiso.\n' +
        'Desactivalo en la consola (Authentication > Configuracion > Acciones del usuario: la creacion de cuentas) y volve a correr esto.\n' +
        'Mientras tanto, da acceso de a uno con  npm run usuario -- <mail>',
    );
    process.exit(1);
  }
  const activas = new Set(
    (await fs.cuentas.todas())
      .filter((c) => !c.disabled && c.email)
      .map((c) => c.email!.toLowerCase()),
  );
  const antes = await conRol();
  const nuevos = [...activas].filter((m) => !antes.some((p) => p.mail === m)).sort();
  const fuera = antes.filter((p) => !activas.has(p.mail)).map((p) => p.mail);
  // Los que tenian acceso antes de los roles veian todo: quedan como supervisores.
  const sinRol = antes.filter((p) => activas.has(p.mail) && !p.rol);
  for (const m of nuevos) await permitir(m, ROL_NUEVO, 'npm run usuario -- --sincronizar');
  for (const p of sinRol) await permitir(p.mail, 'supervisor', String(p.datos.por ?? 'npm run usuario'), p.datos);
  for (const m of fuera) await fs.borrar(`permitidos/${m}`);
  if (nuevos.length) console.log(`Con permiso ahora, como ${ROL_NUEVO}: ${nuevos.join(', ')} (para supervisor: npm run usuario -- <mail> --supervisor)`);
  if (sinRol.length) console.log(`Tenian acceso desde antes de los roles, ahora como supervisor: ${sinRol.map((p) => p.mail).join(', ')}`);
  if (fuera.length) console.log(`Sin permiso (cuenta deshabilitada o borrada): ${fuera.join(', ')}`);
  if (!nuevos.length && !fuera.length && !sinRol.length) console.log('No habia nada que cambiar.');
  const ahoraPermitidos = await conRol();
  console.log(`Tienen acceso (${ahoraPermitidos.length}): ${ahoraPermitidos.map((p) => `${p.mail} (${p.rol || 'sin rol'})`).join(', ') || 'nadie'}`);
  await anotarEnEnv();
  process.exit(0);
}

// ---------------------------------------------------------------- de a uno

const cuenta = await fs.cuentas.buscar(mail);

if (sacar) {
  await fs.borrar(`permitidos/${mail}`);
  if (cuenta) {
    // Deshabilitada y con la sesion cortada: el token para renovarla deja de servir.
    await fs.cuentas.cambiar(cuenta.localId, { disableUser: true, validSince: String(Math.floor(Date.now() / 1000)) });
  }
  console.log(`${mail}: sin permiso${cuenta ? ' y con la cuenta deshabilitada' : ''}. Ya no puede ver los datos.`);
  console.log('Lo que ya habia bajado queda en su navegador hasta que cierre la sesion. Para volver a darle acceso: npm run usuario -- ' + mail);
  await anotarEnEnv();
  process.exit(0);
}

let clave = null;
if (!cuenta) {
  clave = claveElegida ?? contrasena();
  await fs.cuentas.crear(mail, clave);
} else {
  const cambios: { disableUser?: boolean; password?: string } = {};
  if (cuenta.disabled) cambios.disableUser = false;
  if (nuevaClave || claveElegida !== null) {
    clave = claveElegida ?? contrasena();
    cambios.password = clave;
  }
  if (Object.keys(cambios).length) await fs.cuentas.cambiar(cuenta.localId, cambios);
}
// El rol: el pedido; si no, el que tenia (una entrada de antes de los roles veia todo) o lector si es nueva.
const antes = await fs.leer<Permiso>(`permitidos/${mail}`);
const rolAntes = antes ? (ROLES.find((r) => r === antes.rol) ?? 'supervisor') : null;
const rol = rolPedido ?? rolAntes ?? ROL_NUEVO;
await permitir(mail, rol, 'npm run usuario', antes);
if (rol === 'lector' && !op.legajo && !antes?.legajo) console.log(`Falta su legajo: hasta cargarlo no ve sus rutas (npm run usuario -- ${mail} --legajo <numero>).`);
// Un cambio de rol le corta la sesion: al volver a entrar, la pagina lee el rol nuevo (y un lector borra lo de gestion guardado).
const cambioDeRol = !!cuenta && !!rolAntes && rolAntes !== rol;
if (cambioDeRol) await fs.cuentas.cambiar(cuenta.localId, { validSince: String(Math.floor(Date.now() / 1000)) });

const direccion = `https://${fs.proyecto}.web.app`;
const queVe =
  rol === 'admin'
    ? 've todo, tambien los informes de errores de bolson y de auditorias internas'
    : rol === 'supervisor'
      ? 've todo menos los informes de errores de bolson y de auditorias internas'
      : 'solo consulta sus rutas y los Ordenativos, sin el Mapa y sin descargar nada';
if (!cuenta) console.log(`${mail}: cuenta creada y con permiso, como ${rol} (${queVe}).`);
else {
  console.log(
    `${mail}: con permiso como ${rol} (${queVe})${cambioDeRol ? `; antes era ${rolAntes}: se le corto la sesion para que entre con el rol nuevo` : ''}` +
      `${cuenta.disabled ? ' (la cuenta estaba deshabilitada: se habilito)' : ''}${clave ? ', con contrasena nueva' : ''}.`,
  );
}
if (clave) {
  console.log(`\n  Direccion:   ${direccion}\n  Mail:        ${mail}\n  Contrasena:  ${clave}\n`);
  console.log('Pasasela por un medio privado. Solo la cambia el administrador: npm run usuario -- ' + mail + ' --nueva-clave (o --clave <la nueva>).');
} else {
  console.log(`Entra en ${direccion} con su contrasena de siempre.`);
}
await anotarEnEnv();
