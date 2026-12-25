import type { CodigoOrdenativo, CodigosResponse, CriterioAgregado } from '../contrato/tipos.js';

/*
 * Catalogo de codigos de ordenativos (tabla `codigos_ordenativos` de
 * medidores.db, que arma server/pipeline/importar-codigos.ts con la planilla y la
 * minuta): descripcion, titulo y texto de cada codigo, los criterios agregados
 * a mano, los criterios generales de la minuta, cuantas veces aparece cada
 * codigo en el reporte importado y cuantas fotos de ejemplo tiene en la minuta
 * (las fotos van aparte: tabla `fotos_codigos`, ruta fotos-codigo). Es chico: el servidor lo lee entero al abrir
 * la base (server/src/datos/fuente-sqlite.ts) y la pagina web lo trae publicado.
 */

/** Una fila de `codigos_ordenativos`, tal cual (una base de antes no tiene `agregado`). */
export interface FilaCodigo {
  codigo: string | null;
  descripcion: string | null;
  titulo: string | null;
  texto: string | null;
  fuente: string | null;
  agregado: string | null;
  /** Por que ya no se usa (una base de antes no tiene la columna). */
  no_vigente?: string | null;
  /** Su texto en el manual de procedimiento (tabla manual_codigos; npm run codigos -- --manual), si lo tiene. */
  manual?: string | null;
}

/** Lo del manual de procedimiento para el catalogo: de que manual sale y su glosario (meta manual_nombre, manual_glosario). */
export interface DelManual {
  nombre: string;
  glosarioJson: string;
  /** Cuando se guardo el manual (AAAA-MM-DD; meta manual_fecha): los agregados de hasta ese dia ya estan en el. */
  fecha?: string;
}

/** Para ver si un texto esta dentro de otro: sin mayusculas, tildes, signos ni vinetas. */
const comparable = (t: string): string =>
  t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** El dia de un agregado ("Agregado por Admin el 05/11/2026 (...)" -> "2026-11-05"), o ''. */
const diaDe = (fuente: string): string => {
  const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(fuente);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};

/**
 * Un criterio agregado que el manual ya tiene: lo dice tal cual, o es de antes del manual (el manual de procedimiento
 * los incorporo, a veces con otras palabras, y saco los repetidos). No se muestra aparte.
 */
const enElManual = (a: CriterioAgregado, manual: string, fecha: string): boolean => {
  const t = comparable(a.texto);
  if (t && manual.includes(t)) return true;
  const dia = diaDe(a.fuente);
  return !!fecha && !!dia && dia <= fecha;
};

/**
/**
 * El catalogo para una cuenta de lector: que es cada codigo, sin cuantas veces
 * se cargo (ni los codigos que estan solo porque aparecen en el reporte): los
 * lectores no ven los ordenativos cargados (el usuario, 2026-10-06).
 */
export function soloCatalogo(c: CodigosResponse): CodigosResponse {
  return { ...c, codigos: c.codigos.filter((x) => x.descripcion || x.titulo || x.texto || x.agregados.length).map((x) => ({ ...x, veces: 0 })) };
}

/** El grupo de las fotos que son dibujos explicativos del manual de procedimiento (importar-codigos.ts los guarda asi). */
export const DIBUJO_EXPLICATIVO = 'Dibujo explicativo';

/**
 * Arma el catalogo: las filas de la tabla, cuantas veces aparece cada codigo en
 * el reporte, los criterios generales (texto de la minuta y los agregados a
 * mano, guardados en `meta`), cuantas fotos tiene cada codigo y cuantas de
 * ellas son dibujos explicativos del manual.
 */
export function armarCodigos(
  filas: FilaCodigo[],
  veces: Map<string, number>,
  criterios: string,
  generalesJson: string,
  fotos: Map<string, number> = new Map(),
  manual: DelManual | null = null,
  dibujos: Map<string, number> = new Map(),
): CodigosResponse {
  const codigos: CodigoOrdenativo[] = filas.map((r) => {
    // Con el manual de procedimiento, su texto en lugar del de la minuta (el usuario, 2026-11-28: "actualiza la
    // pagina en base al manual de procedimiento de la distribuidora v1.2"), y los agregados que ya dice, una sola vez.
    const deManual = !!(manual && r.manual);
    const plano = deManual ? comparable(r.manual!) : '';
    const agregados = agregadosDe(r.agregado);
    return {
      codigo: r.codigo ?? '',
      descripcion: r.descripcion ?? '',
      titulo: r.titulo ?? '',
      texto: (deManual ? r.manual : r.texto) ?? '',
      fuente: r.fuente ?? '',
      agregados: deManual ? agregados.filter((a) => !enElManual(a, plano, manual?.fecha ?? '')) : agregados,
      veces: veces.get(r.codigo ?? '') ?? 0,
      fotos: fotos.get(r.codigo ?? '') ?? 0,
      ...(dibujos.get(r.codigo ?? '') ? { dibujos: dibujos.get(r.codigo ?? '')! } : {}),
      ...(r.no_vigente ? { noVigente: r.no_vigente } : {}),
      ...(deManual ? { deManual: true } : {}),
    };
  });
  // Los que aparecen en el reporte y no estan en el catalogo tambien se listan.
  const conocidos = new Set(codigos.map((c) => c.codigo));
  for (const [codigo, n] of veces) {
    if (!conocidos.has(codigo) && codigo !== '00') {
      codigos.push({ codigo, descripcion: '', titulo: '', texto: '', fuente: '', agregados: [], veces: n, fotos: 0 });
    }
  }
  codigos.sort((a, b) => Number(a.codigo) - Number(b.codigo));
  const glosario = manual ? glosarioDe(manual.glosarioJson) : [];
  return { codigos, criterios, generales: agregadosDe(generalesJson), ...(manual ? { manual: manual.nombre } : {}), ...(glosario.length ? { glosario } : {}) };
}

/** El glosario del manual guardado como JSON; si no se puede leer, vacio. */
function glosarioDe(json: string): NonNullable<CodigosResponse['glosario']> {
  try {
    const lista = JSON.parse(json) as unknown;
    if (!Array.isArray(lista)) return [];
    return lista
      .map((x: Record<string, unknown>) => ({ termino: String(x['termino'] ?? ''), definicion: soloElSignificado(String(x['definicion'] ?? '')) }))
      .filter((x) => x.termino && x.definicion);
  } catch {
    return [];
  }
}

/**
 * La definicion sin lo que dice que ordenativo poner (el usuario, 2026-12-24: el glosario explica
 * que significa cada palabra, no si corresponde un ordenativo): saca "(ordenativo 40)", el
 * "del ordenativo 58" al final de una oracion y las oraciones que nombran un ordenativo con numero
 * ("Se indica con el ordenativo 99."). "Ordenativo" sin numero (el termino mismo) queda.
 */
export function soloElSignificado(definicion: string): string {
  const limpia = definicion
    .replace(/\s*\([^()]*\bordenativos?\b[^()]*\)/gi, '')
    .replace(/\s+del ordenativo \d+(?=\.)/gi, '')
    .split(/(?<=\.)\s+/)
    .filter((o) => !/\bordenativos?\s+\d/i.test(o))
    .join(' ')
    .trim();
  return limpia || definicion;
}

/** Criterios agregados guardados como JSON (la columna `agregado` o los generales de meta); si no se puede leer, vacio. */
function agregadosDe(json: string | null | undefined): CriterioAgregado[] {
  if (!json) return [];
  try {
    const lista = JSON.parse(json) as unknown;
    if (!Array.isArray(lista)) return [];
    return lista.map((a: Record<string, unknown>) => ({
      titulo: String(a['titulo'] ?? ''),
      texto: String(a['texto'] ?? ''),
      fuente: String(a['fuente'] ?? ''),
      relacionados: Array.isArray(a['relacionados']) ? a['relacionados'].map(String) : [],
    }));
  } catch {
    return [];
  }
}
