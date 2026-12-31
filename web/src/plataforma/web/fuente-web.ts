import type { CodigosResponse, ConteoOrdenativosResponse, FotoCodigo, LecturaMedidor } from '@visualizador/shared/contrato';
import { soloCatalogo } from '@visualizador/shared/motor/codigos';
import { Dataset } from '@visualizador/shared/motor/dataset';
import { nombreHistorial } from '@visualizador/shared/motor/historial';
import type { Fuente } from '@visualizador/shared/motor/motor';
import { fragmentosDe, paqueteFicha, paqueteFichaGestion, reincidentesAl, TABLA_REINCIDENTES, TABLAS_PARA_TODOS, tablaConFilas, tablaConValores } from '@visualizador/shared/motor/paquete';
import { HttpError } from '@visualizador/shared/motor/query';
import { hoyAR } from '@visualizador/shared/reglas/fechas';
import type { Manifiesto, Paquete } from './tipos';

/*
 * La Fuente del motor en la pagina web (como src/client/web/fuente-web.ts):
 * las tablas salen de lo publicado.
 *
 * No lee nada por su cuenta: los paquetes los pide con `traer` (quien la arma
 * los baja o los toma del navegador). Asi puede correr en el motor en segundo
 * plano (motor-worker.ts).
 */

/** Cuantos paquetes de fichas (ficha-NN) quedan armados en memoria a la vez. */
const FICHAS_EN_MEMORIA = 3;

/** Los ordenativos enteros se sueltan despues de este rato sin usarlos (ms). */
const SOLTAR_TRAS = 2 * 60_000;

/** Lo mas que espera el admin al arrancar el historial cargado desde la pagina (ms); despues sigue con lo publicado. */
const ESPERA_HISTORIAL_MS = 20_000;

/** Lo que da `p`, o [] si falla o tarda mas de `ms`. */
const conEspera = <T,>(p: Promise<T[]>, ms: number): Promise<T[]> =>
  Promise.race([p.catch(() => [] as T[]), new Promise<T[]>((ok) => setTimeout(() => ok([]), ms))]);

export async function abrirFuenteWeb(
  man: Manifiesto,
  traer: (nombre: string) => Promise<Paquete>,
  /** Es supervisor: abre tambien lo de gestion (quien hizo cada visita, los ordenativos). */
  supervisor = true,
  /** Es el admin: suma lo cargado desde la pagina que la PC todavia no publico (Cargar reportes es suyo). */
  admin = false,
): Promise<Fuente & { publicado: string }> {
  admin &&= supervisor;
  const conGestion = supervisor && !!man.paquetes['gestion'];
  /*
   * Todo lo cargado desde la pagina, solo para el admin (el usuario, 2026-11-27: "es solo una funcionalidad de
   * administrador"; los reportes cargados se veian en el historial de la ficha pero no en Ordenativos ni en el mapa):
   * la fecha de lectura del padron (el mapa, la Lista, "leidos en los ultimos 7 dias"), la cuenta de cada codigo, la
   * lista de medidores con un codigo, "Ver en el mapa" y los ordenativos de la ficha. Para eso se bajan todos los
   * gestion-historial-NNN (unos 3 MB por semana de reportes, hasta que la PC los publica) al arrancar, y quedan en el
   * navegador como los demas paquetes.
   */
  let historialEntero: Promise<Dataset[]> | null = null;
  const todoElHistorial = (): Promise<Dataset[]> => {
    const nombres = admin ? Object.keys(man.paquetes).filter((n) => /^gestion-historial-\d+$/.test(n)) : [];
    if (!nombres.length) return Promise.resolve([]);
    if (!historialEntero) {
      historialEntero = (async () => {
        const out: Dataset[] = [];
        // De a 8 paquetes a la vez (son mas de cien chicos).
        let i = 0;
        const trabajar = async (): Promise<void> => {
          for (let k = i++; k < nombres.length; k = i++) {
            const ds = (await traer(nombres[k]!)).tablas.get('lecturas');
            if (ds) out.push(ds);
          }
        };
        await Promise.all(Array.from({ length: 8 }, trabajar));
        return out;
      })();
      historialEntero.catch(() => {
        historialEntero = null;
      });
    }
    return historialEntero;
  };

  // El admin lo baja ya, a la vez que lo de entrada (la fecha de lectura del padron lo usa); si no llega a tiempo o
  // falla, arranca con lo publicado.
  const cargadoAlArrancar = admin ? conEspera(todoElHistorial(), ESPERA_HISTORIAL_MS) : Promise.resolve([]);
  const [principal, analisis, gestion] = await Promise.all([
    // Sin el Mapa (un lector: arranque.ts, paraElRol), el padron vacio.
    supervisor || man.paquetes['principal']
      ? traer('principal')
      : Promise.resolve<Paquete>({ tablas: new Map([['principal', new Dataset('', ';', [], 0, 0, 0, new Date(), [])]]), extra: null }),
    man.paquetes['analisis'] ? traer('analisis') : Promise.resolve(null),
    conGestion ? traer('gestion') : Promise.resolve(null),
  ]);
  type Extra = {
    codigos?: CodigosResponse | null;
    tablas?: string[];
    /** Veces de cada codigo por dia (AAAA-MM-DD) y lecturas por dia: la cuenta de Ordenativos sin bajar todos. */
    conteoOrdenativos?: { veces: Record<string, Record<string, number>>; lecturas: Record<string, number> };
  };
  const extraAnalisis = (analisis?.extra ?? {}) as Extra;
  const extraGestion = (gestion?.extra ?? {}) as Extra;
  // El catalogo de codigos viene con analisis: lo ven todos (la pestana Ordenativos). La cuenta de ordenativos
  // por dia, con gestion (lo publicado antes del 2026-10-06, con analisis): un lector no ve los ordenativos
  // cargados (el usuario, 2026-10-06), tampoco los de algo publicado antes.
  const catalogo = extraAnalisis.codigos ?? extraGestion.codigos;
  const ords: Extra = supervisor ? { ...extraAnalisis, ...extraGestion } : { codigos: catalogo ? soloCatalogo(catalogo) : null };
  const publicadas = new Map<string, Dataset>([...(analisis?.tablas ?? []), ...(gestion?.tablas ?? [])]);
  // Un lector solo ve las tablas de todos (lo publicado antes de los roles traia todo en `analisis`).
  if (!supervisor) for (const t of [...publicadas.keys()]) if (!TABLAS_PARA_TODOS.includes(t)) publicadas.delete(t);
  // Contados desde hoy, aunque se haya publicado hace unos dias.
  const reincidentes = publicadas.get(TABLA_REINCIDENTES);
  if (reincidentes) publicadas.set(TABLA_REINCIDENTES, reincidentesAl(reincidentes, hoyAR()));
  const nombresTablas = [...(extraAnalisis.tablas ?? []), ...(extraGestion.tablas ?? [])].filter((t) => publicadas.has(t));

  // La ficha de un medidor (sus ordenativos y lecturas), en paquetes chicos por placa si se publicaron asi.
  // Un supervisor baja la de gestion (con los ordenativos); a un lector no le llega ninguna (arranque.ts, paraElRol).
  // En cuantos paquetes vienen repartidas (32 lo publicado hasta el 2026-10-30, 128 desde ahi): lo dice lo publicado.
  const fragmentos = fragmentosDe(Object.keys(man.paquetes));
  const conFichas = fragmentos > 0;
  const fichasDeGestion = supervisor && Object.keys(man.paquetes).some((n) => n.startsWith('gestion-ficha-'));
  // Armadas quedan solo las ultimas FICHAS_EN_MEMORIA (cada una son de 3 a 7 MB armada, y son 32: abriendo medidores
  // en un rato se juntaban cientos de MB); una que se vuelve a abrir sale de lo guardado en el navegador, sin bajarla.
  const fichas = new Map<string, Promise<Paquete>>();
  const ficha = (placa: string): Promise<Paquete> => {
    const nombre = fichasDeGestion ? paqueteFichaGestion(placa, fragmentos) : paqueteFicha(placa, fragmentos);
    let p = fichas.get(nombre);
    if (p) fichas.delete(nombre);
    else {
      p = traer(nombre);
      p.catch(() => fichas.delete(nombre));
    }
    // La ultima usada, al final; la mas vieja se suelta.
    fichas.set(nombre, p);
    if (fichas.size > FICHAS_EN_MEMORIA) fichas.delete(fichas.keys().next().value!);
    return p;
  };

  // El historial cargado desde la pagina (Cargar reportes; historial-NNN, repartido por placa como las fichas): las
  // visitas de los reportes que todavia no pasaron por la PC. Un supervisor, el de gestion (con los ordenativos).
  const fragmentosHistorial = man.historial ?? 0;
  const historiales = new Map<string, Promise<Paquete>>();
  /** La tabla de visitas del paquete del historial cargado desde la pagina donde va esa placa (null: no hay). */
  const historialPaquete = async (placa: string): Promise<Dataset | null> => {
    if (!fragmentosHistorial) return null;
    const nombre = nombreHistorial(placa, fragmentosHistorial, fichasDeGestion);
    if (!man.paquetes[nombre]) return null;
    let p = historiales.get(nombre);
    if (!p) {
      p = traer(nombre);
      p.catch(() => historiales.delete(nombre));
      historiales.set(nombre, p);
      if (historiales.size > FICHAS_EN_MEMORIA) historiales.delete(historiales.keys().next().value!);
    }
    return (await p).tablas.get('lecturas') ?? null;
  };
  const historialDe = async (placa: string): Promise<LecturaMedidor[]> => {
    const ds = await historialPaquete(placa);
    return ds ? visitasDe(ds, placa) : [];
  };

  /**
   * El padron con la fecha de lectura de las visitas cargadas desde la pagina, si es mas nueva que la publicada (como
   * la PC: la ultima visita, con lectura o sin ella; padron.ts, ultima_lectura).
   */
  function conFechasCargadas(pr: Dataset, visitas: Dataset[]): Dataset {
    if (!visitas.length || !pr.byName.has('fecha_lectura')) return pr;
    const ultima = new Map<string, string>();
    for (const ds of visitas) {
      if (!ds.byName.has('placa') || !ds.byName.has('dia')) continue;
      const placa = ds.column('placa');
      const dia = ds.column('dia');
      for (let r = 0; r < ds.rowCount; r++) {
        const p = placa.value(r);
        const d = dia.value(r);
        if (p && d > (ultima.get(p) ?? '')) ultima.set(p, d);
      }
    }
    const placa = pr.column('placa');
    const fecha = pr.column('fecha_lectura');
    const cambios = new Map<number, string>();
    for (let r = 0; r < pr.rowCount; r++) {
      const d = ultima.get(placa.value(r));
      if (d && d > fecha.value(r).slice(0, 10)) cambios.set(r, d);
    }
    return tablaConValores(pr, 'fecha_lectura', cambios);
  }

  /** Los datos del padron de cada placa (ruta, secuencia, direccion...), para las filas de ordenativos cargadas. */
  function padronDe(placas: Set<string>): Map<string, number> {
    const pr = principal.tablas.get('principal')!;
    const col = pr.column('placa');
    const filas = new Map<string, number>();
    for (let r = 0; r < pr.rowCount && filas.size < placas.size; r++) {
      const p = col.value(r);
      if (placas.has(p) && !filas.has(p)) filas.set(p, r);
    }
    return filas;
  }

  /**
   * Las filas de la tabla de ordenativos (una por codigo de cada visita, en el orden de sus columnas) de las visitas
   * cargadas desde la pagina, salvo las que esa tabla ya tiene (la misma placa, dia y hora: la PC ya las publico).
   */
  function filasDeOrdenativos(base: Dataset, visitas: Dataset[], soloPlaca = ''): string[][] {
    const deBase = (c: string): ((r: number) => string) => (base.byName.has(c) ? (r) => base.column(c).value(r) : () => '');
    const bPlaca = deBase('placa');
    const bFecha = deBase('fecha_lectura');
    const bHora = deBase('hora_lectura');
    // Las visitas con codigos, y sus dias (para buscar repetidas solo en esos dias).
    type Visita = { placa: string; dia: string; hora: string; lector: string; actividad: string; codigos: string[] };
    const lista: Visita[] = [];
    for (const ds of visitas) {
      const v = (c: string, r: number): string => (ds.byName.has(c) ? ds.column(c).value(r) : '');
      for (let r = 0; r < ds.rowCount; r++) {
        const cods = v('ordenativos', r);
        if (!cods) continue;
        const placa = v('placa', r);
        if (soloPlaca && placa !== soloPlaca) continue;
        lista.push({ placa, dia: v('dia', r), hora: v('hora', r), lector: v('lector', r), actividad: v('actividad', r), codigos: cods.split(' · ').filter(Boolean) });
      }
    }
    if (!lista.length) return [];
    const dias = new Set(lista.map((x) => x.dia));
    const yaEstan = new Set<string>();
    const nombres = new Map<string, string>();
    const bCodigo = deBase('ordenativo');
    const bDescripcion = deBase('descripcion');
    for (let r = 0; r < base.rowCount; r++) {
      const c = bCodigo(r);
      if (c && !nombres.has(c)) nombres.set(c, bDescripcion(r));
      const dia = bFecha(r).slice(0, 10);
      if (dias.has(dia)) yaEstan.add(`${bPlaca(r)}|${dia}|${bHora(r)}`);
    }
    for (const c of ords.codigos?.codigos ?? []) if (!nombres.get(c.codigo)) nombres.set(c.codigo, c.descripcion);
    const nuevas = lista.filter((x) => !yaEstan.has(`${x.placa}|${x.dia}|${x.hora}`));
    const pr = principal.tablas.get('principal')!;
    const enPadron = padronDe(new Set(nuevas.map((x) => x.placa)));
    const delPadron = (c: string, placa: string): string => {
      const r = enPadron.get(placa);
      return r === undefined || !pr.byName.has(c) ? '' : pr.column(c).value(r);
    };
    const filas: string[][] = [];
    for (const x of nuevas) {
      for (const codigo of x.codigos) {
        const valor: Record<string, string> = {
          medidor: x.placa.split('-')[0] ?? '',
          placa: x.placa,
          fecha_lectura: x.dia,
          hora_lectura: x.hora,
          ordenativo: codigo,
          descripcion: nombres.get(codigo) ?? '',
          detalle: '',
          lector: x.lector,
          tipo_actividad: x.actividad,
          ruta: delPadron('ruta', x.placa),
          secuencia: delPadron('orden', x.placa),
          ciclo: delPadron('ciclo', x.placa),
          zona: delPadron('zona', x.placa),
          direccion: delPadron('direccion', x.placa),
          partido: delPadron('partido', x.placa),
        };
        filas.push(base.columns.map((c) => valor[c.name] ?? ''));
      }
    }
    return filas;
  }

  /** Veces de cada codigo y lecturas (filas) por dia de lo cargado desde la pagina, como la cuenta de publicar. */
  let conteoCargado: Promise<Map<string, { veces: Record<string, number>; lecturas: number }>> | null = null;
  const contarCargado = (): Promise<Map<string, { veces: Record<string, number>; lecturas: number }>> =>
    (conteoCargado ??= todoElHistorial().then((visitas) => {
      const porDia = new Map<string, { veces: Record<string, number>; lecturas: number }>();
      // Lo que la PC ya publico no se cuenta dos veces: publicar lo saca del historial cargado, y hasta entonces (un
      // reporte cargado de un dia que la PC ya tenia) los dias que ya estan en su cuenta (los reportes son por dia).
      const publicados = ords.conteoOrdenativos?.lecturas ?? {};
      for (const ds of visitas) {
        if (!ds.byName.has('ordenativos')) continue;
        const dia = ds.column('dia');
        const col = ds.column('ordenativos');
        for (let r = 0; r < ds.rowCount; r++) {
          const ordsVisita = col.value(r);
          if (!ordsVisita || dia.value(r) in publicados) continue;
          const d = porDia.get(dia.value(r)) ?? { veces: {}, lecturas: 0 };
          for (const c of ordsVisita.split(' · ')) {
            if (!c) continue;
            d.veces[c] = (d.veces[c] ?? 0) + 1;
            d.lecturas++;
          }
          porDia.set(dia.value(r), d);
        }
      }
      return porDia;
    })).catch((err: unknown) => {
      conteoCargado = null;
      throw err;
    });

  /** Las visitas de un medidor en una tabla de lecturas (la de su ficha o la del historial cargado desde la pagina). */
  function visitasDe(ds: Dataset, placa: string): LecturaMedidor[] {
    const col = ds.column('placa');
    // Una columna que no viene, vacia: las de todos no traen quien leyo (desde el 2026-11-21) ni los ordenativos.
    const v = (c: string, r: number): string => (ds.byName.has(c) ? ds.column(c).value(r) : '');
    // Lo publicado antes de que las lecturas trajeran el modo no lo tiene; las de todos no traen los ordenativos.
    const modo = (r: number): string => (ds.byName.has('modo') ? v('modo', r) : '');
    const ordsDe = (r: number): string => (supervisor && ds.byName.has('ordenativos') ? v('ordenativos', r) : '');
    const out: LecturaMedidor[] = [];
    for (let r = 0; r < ds.rowCount; r++) {
      if (col.value(r) !== placa) continue;
      out.push({ dia: v('dia', r), hora: v('hora', r), lector: v('lector', r), conValor: v('con_valor', r) === '1', actividad: v('actividad', r), ordenativos: ordsDe(r), modo: modo(r) });
    }
    return out;
  }

  // Las visitas de cada medidor: las de su ficha y las del historial cargado desde la pagina.
  async function lecturas(placa: string): Promise<LecturaMedidor[]> {
    if (!conFichas) return [];
    const [ds, web] = await Promise.all([ficha(placa).then((f) => f.tablas.get('lecturas')), historialDe(placa)]);
    const out = ds ? visitasDe(ds, placa) : [];
    // Lo cargado desde la pagina, salvo lo que la PC ya publico (la misma visita: dia, hora y tipo de actividad).
    const publicadas = new Set(out.map((l) => `${l.dia}|${l.hora}|${l.actividad}`));
    for (const l of web) if (!publicadas.has(`${l.dia}|${l.hora}|${l.actividad}`)) out.push(l);
    return out.sort((a, b) => (a.dia + a.hora < b.dia + b.hora ? 1 : -1)).slice(0, 100);
  }

  return {
    publicado: man.publicado,
    lecturas,
    // Para "Ultima lectura" de la ficha: solo baja el historial cargado desde la pagina (chico), no la ficha entera.
    ultimaLecturaWeb: async (placa: string) => {
      const web = await historialDe(placa);
      let max: LecturaMedidor | null = null;
      for (const l of web) if (!max || l.dia + l.hora > max.dia + max.hora) max = l;
      return max ? { dia: max.dia, hora: max.hora } : null;
    },
    principal: conFechasCargadas(principal.tablas.get('principal')!, await cargadoAlArrancar),
    tablas: nombresTablas.length ? nombresTablas : [...publicadas.keys()],
    hayOrdenativos: supervisor && !!man.paquetes['ordenativos'],
    soltarOrdenativosTras: SOLTAR_TRAS,
    codigos: ords.codigos ?? null,
    extraMeta: () => ({ publicado: man.publicado }),

    async leerAnalisis(tabla: string): Promise<Dataset> {
      const ds = publicadas.get(tabla);
      if (!ds) throw new HttpError(404, `No hay una tabla de análisis llamada ${tabla}.`);
      return ds;
    },

    async leerOrdenativos(): Promise<Dataset> {
      if (!supervisor) throw new HttpError(403, 'Los ordenativos los ven solo los supervisores.');
      const [{ tablas }, cargadas] = await Promise.all([traer('ordenativos'), todoElHistorial()]);
      const ds = tablas.get('ordenativos')!;
      // Con los ordenativos de los reportes cargados desde la pagina que la PC todavia no publico.
      return cargadas.length ? tablaConFilas(ds, filasDeOrdenativos(ds, cargadas)) : ds;
    },

    async ordenativosDe(placa: string): Promise<Dataset | null> {
      if (!conFichas || !supervisor) return null;
      const [f, web] = await Promise.all([ficha(placa), historialPaquete(placa)]);
      const ds = f.tablas.get('ordenativos') ?? null;
      // Los de su historial cargado desde la pagina (el paquete chico de esa placa), como en su historial de visitas.
      return ds && web && admin ? tablaConFilas(ds, filasDeOrdenativos(ds, [web], placa)) : ds;
    },

    // Las fotos de ejemplo de la minuta: un paquete por codigo (fotos-NN), que se baja al abrirlo.
    async fotosDe(codigo: string): Promise<FotoCodigo[]> {
      const nombre = `fotos-${codigo}`;
      if (!man.paquetes[nombre]) return [];
      return ((await traer(nombre)).extra as { fotos?: FotoCodigo[] } | null)?.fotos ?? [];
    },

    async conteoOrdenativos(desde: string, hasta: string): Promise<ConteoOrdenativosResponse | null> {
      const c = ords.conteoOrdenativos;
      if (!c || (!desde && !hasta)) return null;
      const veces: Record<string, number> = {};
      let lecturas = 0;
      const sumar = (dia: string, n: number, deDia: Record<string, number>): void => {
        if ((desde && dia < desde) || (hasta && dia > hasta)) return;
        lecturas += n;
        for (const [codigo, k] of Object.entries(deDia)) veces[codigo] = (veces[codigo] ?? 0) + k;
      };
      for (const [dia, n] of Object.entries(c.lecturas)) sumar(dia, n, c.veces[dia] ?? {});
      // Y lo cargado desde la pagina (Cargar reportes) que la PC todavia no publico.
      for (const [dia, d] of await contarCargado()) sumar(dia, d.lecturas, d.veces);
      return { veces, lecturas };
    },

    // Las veces de cada codigo del catalogo, con las de lo cargado desde la pagina (solo el admin las ve).
    async codigosAlDia(): Promise<CodigosResponse | null> {
      const cat = ords.codigos ?? null;
      if (!cat || !supervisor) return cat;
      const porDia = await contarCargado();
      if (!porDia.size) return cat;
      const mas: Record<string, number> = {};
      for (const d of porDia.values()) for (const [codigo, k] of Object.entries(d.veces)) mas[codigo] = (mas[codigo] ?? 0) + k;
      return { ...cat, codigos: cat.codigos.map((c) => (mas[c.codigo] ? { ...c, veces: c.veces + mas[c.codigo]! } : c)) };
    },
  };
}
