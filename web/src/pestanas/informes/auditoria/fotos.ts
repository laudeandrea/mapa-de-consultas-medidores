import { normalizar } from '../bolson/datos';
import { medidoresDe, ORDEN_TIPOS, tipoDeError } from './datos';
import type { Auditoria, ErrorUno, FilaError, TipoError } from './datos';

/*
 * Las fotos de las auditorias en los Word (el usuario, 2026-10-20: "que el
 * automatizador me deje todo listo, y que no haya nada manual"; "SIEMPRE voy
 * a tener foto sobre las auditorias, con los mismos atributos en c/u"). Las
 * fotos estan en la carpeta de las auditorias (una subcarpeta por ruta, o el
 * .zip que baja OneDrive), con el caso en el nombre:
 *
 *   "Ruta 132915 sec 750 cuenta 999900007 no inf 24 kiosco de la esquina.jpg"
 *   "Ruta 132915 sec 2150 cuenta 9999000001 mal inf 38 va 55 hojas en el gabinete.jpg"
 *   "Ruta 132915 sec 5150 cuenta 9999000002 531 mal inf-A.jpg"
 *   "Ruta 132460 sec 960 cuenta 9999000003 no inf 28 puerta floja, informar 45-Antes-A.jpg"
 *
 * (ruta, secuencia, cuenta, el error como en el Excel, con los codigos antes
 * o despues de "no inf"/"mal inf", lo que correspondia ("va 55", "informar
 * 45") y un detalle breve; "-A"/"-B" varias del mismo medidor, "-Antes"/
 * "-Despues" antes y despues de la correccion). Cada medidor (las fotos de la
 * misma ruta, secuencia y cuenta) es una hoja de error del Word, con lo que
 * escribia el usuario a mano en los suyos (los cuatro de la ruta 132915,
 * 132825, 132455 y 132460, del 14 y 15/10): el tipo, los ordenativos, el
 * Detalle (que paso) y Observaciones (que muestran las fotos). Aca, sin DOM;
 * abrir y achicar las fotos es de ./imagenes.ts.
 */

/** Las imagenes que se leen (las de WhatsApp son .jfif, que es JPEG). */
export const ES_FOTO = /\.(jfif|jpe?g|png|webp)$/i;

/** Cuando se saco la foto: antes de la correccion, despues, o sin decir. */
export type Momento = 'antes' | 'despues' | '';

/** Lo que dice el nombre de una foto. */
export interface NombreDeFoto {
  /** Donde esta, en la carpeta o en el .zip: asi se la abre despues. */
  camino: string;
  /** '' si ni el nombre ni las carpetas la dicen. */
  ruta: string;
  /** '' si el nombre no la dice. */
  secuencia: string;
  cuenta: string;
  medidor: string;
  /** null si el nombre no lo dice (no es "no inf", "mal inf" ni de lectura). */
  tipo: TipoError | null;
  /** Los codigos del error: los no informados o los mal informados ("24", "47-99"). */
  codigos: string[];
  /** Lo que correspondia: "va 55", "informar 45", "se coloca 45". */
  correccion: string[];
  /** El detalle breve, tal cual ("kiosco de la esquina"); '' si no tiene. */
  descripcion: string;
  momento: Momento;
  /** La letra de las varias del mismo medidor ("a", "b"); '' si no tiene. */
  letra: string;
}

/** Un medidor con error: sus fotos (en orden) y lo que dicen. */
export interface CasoConFoto {
  ruta: string;
  secuencia: string;
  cuenta: string;
  medidor: string;
  tipo: TipoError;
  codigos: string[];
  correccion: string[];
  descripcion: string;
  /** Las fotos por renglon del recuadro: las de antes arriba y las de despues abajo; si no, todas juntas. */
  renglones: string[][];
  /** Cuantas fotos hay de antes y de despues de la correccion (para Observaciones). */
  antes: number;
  despues: number;
  /** El de la fila del Excel con su codigo (fotosDeAuditorias); false, NO MULTABLE. */
  multable: boolean;
  /** Si es un caso de varias filas del Excel (columna Caso, el 40-45), sus errores (fotosDeAuditorias); vacio, uno. */
  caso: Pick<ErrorUno, 'ordenativos' | 'multable'>[];
}

/** Un numero despues de su palabra: "sec 4200", "Cta: 123", "medidor Nº 55". */
const despuesDe = (palabras: string): RegExp => new RegExp(`\\b(?:${palabras})\\b\\.?\\s*(?:n[°ºo]\\.?|nro\\.?|#|:)?\\s*(\\d+)`, 'i');
const RUTA = despuesDe('ruta');
const SECUENCIA = despuesDe('secuencia|sec');
const CUENTA = despuesDe('cuenta|cta');
const MEDIDOR = despuesDe('medidor|med');
/** "no inf", "No informa", "mal inf.", "mal informado". */
const MARCA = /\b(no|mal)\s*inf(?:orm[aoó]?(?:do)?)?\b\.?/i;
/** Codigos seguidos: "24", "47-99", "40 - 47", "30/47". */
const CODIGOS = /^\s*(\d+(?:\s*[-/]\s*\d+)*)/;
/** Lo que correspondia: "va 55", "informar 45", "se coloca 45", "corresponde 32". */
const CORRECCION = /(?:^|[\s,;-])(va|informar|se coloca|corresponde|debe ser)\s+(\d+(?:\s*[-/]\s*\d+)*)/i;

const codigosDe = (s: string): string[] => (s.match(/\d+/g) ?? []).map((c) => String(Number(c)).padStart(2, '0'));

/** El numero de una ruta en el nombre de una carpeta ("132915", "Ruta 132915", "132915 Perez 14-10"): uno de 5 a 7 cifras. */
function rutaDeCarpeta(carpeta: string): string {
  return RUTA.exec(carpeta)?.[1] ?? /(?:^|[^\d-])(\d{5,7})(?:$|[^\d-])/.exec(carpeta)?.[1] ?? '';
}

/** Saca de s lo que encuentra re y devuelve su numero ('' si no esta). */
function sacar(t: { s: string }, re: RegExp): string {
  const m = re.exec(t.s);
  if (!m) return '';
  t.s = `${t.s.slice(0, m.index)} ${t.s.slice(m.index + m[0].length)}`;
  return m[1]!;
}

/** Lo que dice el nombre de una foto (camino: con sus carpetas, separadas por "/"). */
export function leerNombreDeFoto(camino: string): NombreDeFoto {
  const partes = camino.split(/[\\/]/);
  const t = {
    s: (partes.pop() ?? '')
      .replace(/\.[^.]+$/, '')
      .replace(/\s*\(\d+\)$/, '')
      .replace(/_/g, ' ')
      .trim(),
  };
  // Al final, "-A", "-Antes", "-Antes-A", "- Después" (en cualquier orden).
  let momento: Momento = '';
  let letra = '';
  for (;;) {
    const m = /\s*[-–]\s*(antes|despu[eé]s|[a-z])$/i.exec(t.s) ?? /\s+(antes|despu[eé]s)$/i.exec(t.s);
    if (!m) break;
    const p = normalizar(m[1]);
    if (p === 'antes' || p === 'despues') momento = p;
    else letra ||= p;
    t.s = t.s.slice(0, m.index);
  }
  let ruta = sacar(t, RUTA);
  const secuencia = sacar(t, SECUENCIA);
  const cuenta = sacar(t, CUENTA);
  const medidor = sacar(t, MEDIDOR);
  // Sin "Ruta" en el nombre, la de la carpeta mas cercana que tenga una.
  for (let i = partes.length - 1; !ruta && i >= 0; i--) ruta = rutaDeCarpeta(partes[i]!);
  const texto = t.s.replace(/\s+/g, ' ').trim();

  let tipo: TipoError | null;
  let codigos: string[] = [];
  let resto: string;
  const marca = MARCA.exec(texto);
  if (marca) {
    tipo = normalizar(marca[1]) === 'no' ? 'omision' : 'mal';
    // Los codigos van antes ("531 mal inf") o despues ("mal inf 531") de la marca.
    const antes = texto.slice(0, marca.index);
    let despues = texto.slice(marca.index + marca[0].length);
    if (/^\s*\d+(?:\s*[-/]\s*\d+)*\s*$/.test(antes)) codigos = codigosDe(antes);
    else {
      const c = CODIGOS.exec(despues);
      if (c) {
        codigos = codigosDe(c[1]!);
        despues = despues.slice(c[0].length);
      }
    }
    resto = `${/^\s*\d/.test(antes) ? '' : antes} ${despues}`;
  } else {
    tipo = tipoDeError(texto);
    resto = texto;
  }
  // Lo que correspondia, en cualquier parte del detalle ("va 55 hojas en el gabinete", "puerta floja, informar 45").
  const correccion: string[] = [];
  for (let c = CORRECCION.exec(resto); c; c = CORRECCION.exec(resto)) {
    correccion.push(...codigosDe(c[2]!));
    resto = `${resto.slice(0, c.index)} ${resto.slice(c.index + c[0].length)}`;
  }
  return {
    camino,
    ruta: ruta ? String(Number(ruta)) : '',
    secuencia,
    cuenta,
    medidor,
    tipo,
    codigos,
    correccion,
    descripcion: limpiarDescripcion(resto),
    momento,
    letra,
  };
}

/** " , cable sale del gabinete ," -> "cable sale del gabinete" (sin los separadores de las puntas ni espacios de mas). */
function limpiarDescripcion(s: string): string {
  return s
    .replace(/\s+([,;.])/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:.-]+|[\s,;:-]+$/g, '')
    .trim();
}

/** Las fotos de una carpeta o un .zip, por medidor (la misma ruta, secuencia y cuenta), y las que no se pueden ubicar (sin la secuencia, la ruta o el tipo de error). */
export function casosDeFotos(caminos: string[]): { casos: CasoConFoto[]; sinDatos: string[] } {
  const sinDatos: string[] = [];
  const porCaso = new Map<string, NombreDeFoto[]>();
  for (const camino of caminos) {
    if (!ES_FOTO.test(camino)) continue;
    const f = leerNombreDeFoto(camino);
    if (!f.ruta || !f.secuencia) {
      sinDatos.push(camino);
      continue;
    }
    const clave = [f.ruta, Number(f.secuencia), f.cuenta].join('|');
    porCaso.set(clave, [...(porCaso.get(clave) ?? []), f]);
  }
  const momento = { antes: 0, '': 1, despues: 2 } as const;
  const casos = [...porCaso.values()].flatMap((fotos): CasoConFoto[] => {
    fotos.sort((x, y) => momento[x.momento] - momento[y.momento] || x.letra.localeCompare(y.letra) || x.camino.localeCompare(y.camino));
    // Lo que dice el caso: el de la foto que mas dice (la de antes suele tener el detalle; la de despues, a veces, menos).
    // Solo entre las que dicen el tipo de error; si no lo dice ninguna, el medidor no se puede poner en el Word.
    const [principal] = fotos.filter((f) => f.tipo).sort((x, y) => y.descripcion.length + y.codigos.length - (x.descripcion.length + x.codigos.length));
    if (!principal?.tipo) {
      sinDatos.push(...fotos.map((f) => f.camino));
      return [];
    }
    // Hasta tres, en un renglon (la de antes a la izquierda); mas, las de antes arriba y las de despues abajo (como las
    // ponia el usuario: el 960 de la 132460, tres de antes y una de despues).
    const separar = fotos.length > 3 && fotos.some((f) => f.momento === 'despues');
    const renglones = separar ? [fotos.filter((f) => f.momento !== 'despues'), fotos.filter((f) => f.momento === 'despues')] : [fotos];
    return [{
      ruta: principal.ruta,
      secuencia: principal.secuencia,
      cuenta: fotos.find((f) => f.cuenta)?.cuenta ?? '',
      medidor: fotos.find((f) => f.medidor)?.medidor ?? '',
      tipo: principal.tipo,
      codigos: principal.codigos,
      correccion: [...new Set(fotos.flatMap((f) => f.correccion))],
      descripcion: principal.descripcion,
      renglones: renglones.map((r) => r.map((f) => f.camino)),
      antes: fotos.filter((f) => f.momento === 'antes').length,
      despues: fotos.filter((f) => f.momento === 'despues').length,
      multable: true,
      caso: [],
    }];
  });
  casos.sort((x, y) => x.ruta.localeCompare(y.ruta) || Number(x.secuencia) - Number(y.secuencia));
  return { casos, sinDatos };
}

/** "Puerta del gabinete floja s/ etiqueta de aviso (Prev" -> "puerta del gabinete floja": el nombre del catalogo, corto y en minuscula. */
function nombreCorto(nombre: string): string {
  const s = nombre
    .split(/\s+[sS]\/|\s*\(|\.\s+Actividad/)[0]!
    .replace(/[\s.]+$/, '')
    .trim();
  // En minuscula, salvo las siglas ("ICM ausencia de precinto").
  return /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

/** "40" -> "40 (gabinete con bisagra rota)"; sin nombre en el catalogo, "40". */
function conNombre(codigo: string, nombre: (codigo: string) => string): string {
  const n = nombreCorto(nombre(codigo));
  return n ? `${codigo} (${n})` : codigo;
}

/** "a, b y c". */
export const enLista = (xs: string[]): string => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}` : (xs[0] ?? ''));
const conPunto = (s: string): string => (s && !/[.!?]$/.test(s) ? `${s}.` : s);
const mayuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * El Detalle de la hoja del error: que paso, como lo escribia el usuario a mano. Con el detalle de la foto, ese
 * ("No informa 24: local de ropa.", "Mal informa 38, corresponde 55: hojas en el gabinete."); sin detalle, que es cada
 * codigo, del catalogo ("No informa 39 (cable suelto junto al gabinete)."). La etiqueta que se coloco
 * ("informar 45") se dice aparte: "Se colocó etiqueta de aviso (45)." nombre: el del catalogo de un codigo ('' si no esta).
 */
export function detalleDe(c: CasoConFoto, nombre: (codigo: string) => string = () => ''): string {
  const desc = c.descripcion;
  const nombrar = (xs: string[]): string => enLista(desc ? xs : xs.map((x) => conNombre(x, nombre)));
  const conDesc = (s: string): string => conPunto(desc ? (s ? `${s}: ${desc}` : mayuscula(desc)) : s);
  if (c.tipo === 'omision') {
    const faja = c.correccion.includes('45');
    const otros = c.correccion.filter((x) => x !== '45');
    return [
      conDesc(c.codigos.length ? `No informa ${nombrar(c.codigos)}` : 'No informa'),
      otros.length ? `Correspondía informar ${enLista(otros.map((x) => conNombre(x, nombre)))}.` : '',
      faja ? 'Se colocó etiqueta de aviso (45).' : '',
    ]
      .filter(Boolean)
      .join(' ');
  }
  if (c.tipo === 'mal') {
    const va = c.correccion.length ? `, corresponde ${nombrar(c.correccion)}` : '';
    return conDesc(c.codigos.length ? `Mal informa ${nombrar(c.codigos)}${va}` : `Mal informado${va}`);
  }
  return conPunto(mayuscula(desc));
}

/** Observaciones: que muestran las fotos, como las escribia el usuario ("Fotos del antes y después de la corrección."); "-" si no son de antes y despues. */
export function observacionesDe({ antes, despues, renglones }: CasoConFoto): string {
  if (!antes || !despues) return '-';
  if (antes === 1 && despues === 1) return 'Fotos del antes y después de la corrección.';
  const fotos = (n: number): string => (n === 1 ? 'la foto' : `las ${n} fotos`);
  const [uno, otro] = renglones.length > 1 ? ['Arriba', 'abajo'] : ['A la izquierda', 'a la derecha'];
  return `${uno}, ${fotos(antes)} del estado antes de la auditoría; ${otro}, ${fotos(despues)} del estado final, una vez realizada la corrección.`;
}

/** Los codigos de "Ordenativo/s": los del error y, en una omision, lo que correspondia ("40-45", "28-45"); en uno mal informado, los mal informados (lo que va, en el Detalle). */
export const ordenativosDeCaso = (c: CasoConFoto): string => (c.tipo === 'omision' ? [...new Set([...c.codigos, ...c.correccion])] : c.codigos).join('-') || '-';

/** Los codigos de "40 - se coloca 45" o "32 (va 531)". */
const codigosDeTexto = (s: string): Set<string> => new Set(codigosDe(s));

export interface FotosDeAuditorias {
  /** Por auditoria (su lugar en la lista), sus medidores con foto, en el orden del Word: por tipo y, en cada uno, como en el Excel. */
  porAuditoria: Map<number, CasoConFoto[]>;
  /**
   * Lo que no cierra, para avisar: rutas que no estan en la solapa y auditorias sin fotos. La cantidad de fotos no se compara
   * con la de errores: un medidor puede tener mas de un error, y el Excel cuenta los multables (el usuario, 2026-12-24).
   */
  avisos: string[];
}

/**
 * Los medidores con foto de cada auditoria (los de su ruta), en el orden del Word: por tipo (omision, mal informado,
 * lectura) y en cada tipo como las filas del Excel (la primera fila con alguno de sus codigos; el usuario los
 * ponia asi a mano), y la secuencia. Si dos auditorias tienen la misma ruta, las fotos van con la primera (y se avisa).
 */
export function fotosDeAuditorias(auditorias: Auditoria[], casos: CasoConFoto[]): FotosDeAuditorias {
  const porAuditoria = new Map<number, CasoConFoto[]>();
  const avisos: string[] = [];
  const porRuta = new Map<string, CasoConFoto[]>();
  for (const c of casos) porRuta.set(c.ruta, [...(porRuta.get(c.ruta) ?? []), c]);
  const usadas = new Set<string>();
  /** Las auditorias con errores y sin ninguna foto: van juntas, al final (las de otro mes que no se eligieron pueden ser muchas). */
  const sinFotos: string[] = [];
  auditorias.forEach((a, i) => {
    const ruta = String(Number(a.ruta));
    const deLaRuta = porRuta.get(ruta) ?? [];
    if (usadas.has(ruta)) {
      if (deLaRuta.length) avisos.push(`Ruta ${ruta}: hay dos auditorías de la misma ruta; las fotos van en la de ${auditorias.find((x) => String(Number(x.ruta)) === ruta)?.nombre ?? 'la primera'}.`);
      return;
    }
    usadas.add(ruta);
    if (!deLaRuta.length) {
      if (a.total > 0) sinFotos.push(`${ruta} (${a.nombre})`);
      return;
    }
    const filas = a.errores.map((e) => codigosDeTexto(e.ordenativos));
    const fila = (c: CasoConFoto): number => {
      const i = filas.findIndex((f) => c.codigos.some((x) => f.has(x)));
      return i < 0 ? filas.length : i;
    };
    // Multable o no, el de la fila del Excel con alguno de sus codigos (del mismo tipo, si hay); sin ninguna, multable.
    const multable = (c: CasoConFoto): boolean => {
      const conCodigo: FilaError[] = a.errores.filter((_, k) => c.codigos.some((x) => filas[k]!.has(x)));
      return (conCodigo.find((e) => e.tipo === c.tipo) ?? conCodigo[0])?.multable ?? true;
    };
    // Un caso de varias filas (columna Caso): el de la foto con alguno de sus codigos y que nombra a todos los del caso
    // ("no inf 40 informar 45" es el caso 40-45); el medidor es multable si alguno de sus errores lo es.
    const deVarias = medidoresDe(a).filter((m) => m.length > 1);
    const casoDe = (c: CasoConFoto): ErrorUno[] => {
      const nombrados = new Set([...c.codigos, ...c.correccion]);
      const tiene = (e: ErrorUno, x: string): boolean => codigosDeTexto(e.ordenativos).has(x);
      return deVarias.find((m) => m.some((e) => c.codigos.some((x) => tiene(e, x))) && m.every((e) => [...nombrados].some((x) => tiene(e, x)))) ?? [];
    };
    const ordenados = deLaRuta.map((c) => {
      const caso = casoDe(c);
      return { ...c, caso, multable: caso.length ? caso.some((e) => e.multable) : multable(c) };
    }).sort((x, y) => ORDEN_TIPOS.indexOf(x.tipo) - ORDEN_TIPOS.indexOf(y.tipo) || fila(x) - fila(y) || Number(x.secuencia) - Number(y.secuencia));
    porAuditoria.set(i, ordenados);
  });
  for (const [ruta, deLaRuta] of porRuta) {
    if (!usadas.has(ruta)) avisos.push(`Ruta ${ruta}: hay fotos de ${deLaRuta.length} ${deLaRuta.length === 1 ? 'medidor' : 'medidores'} pero la ruta no está en la solapa.`);
  }
  if (sinFotos.length) avisos.push(`Sin fotos (sus hojas de errores quedan para completar a mano): ${sinFotos.length === 1 ? 'la ruta' : 'las rutas'} ${enLista(sinFotos)}.`);
  return { porAuditoria, avisos };
}
