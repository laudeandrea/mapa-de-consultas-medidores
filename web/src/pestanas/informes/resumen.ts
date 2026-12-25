import { apellidoYNombre, maximoTexto, ORDEN_TIPOS, porcentajeTexto, TIPOS_ERROR } from './auditoria/datos';
import { Lienzo } from './imagen';
import { LOGO_JPEG } from './logo';
import { A4, medir, Pdf, partir, recortar } from './pdf';
import type { Color, Superficie } from './pdf';
import { contarValores, cuandoTexto } from './registro';
import type { FilaAuditoria, FilaBolson, Uso } from './registro';

/*
 * El resumen de lo generado en PDF, aparte de los Word (el usuario,
 * 2026-11-10: "necesito un archivo aparte con el resumen de todo lo procesado
 * en cada caso ... quiza convenga que sea PDF, ya que necesito pasarlo por el
 * grupo correspondiente a la calidad del servicio"): uno de auditorias
 * internas y uno de errores de bolson, con el mismo diseno. Se arma con lo
 * anotado en el historial (registro.ts), asi sale igual recien generado o de
 * un uso de antes; no lleva datos de clientes (ni cuentas, ni medidores, ni
 * direcciones), solo lectores, legajos, rutas, fechas y cuentas.
 *
 *   - Auditorias internas: el periodo, la solapa y el maximo permitido; las
 *     cifras (auditorias, lectores, lecturas auditadas, errores, % de error y
 *     excedidas); el resultado de las auditorias y los errores por tipo; el
 *     detalle de cada auditoria (lector, legajo, ruta, fechas, auditor,
 *     muestra, errores, % y resultado), cuantas rutas audito cada auditor (solo
 *     eso: a ellos no se los evalua, el usuario, 2026-12-24) y, si un lector tiene mas
 *     de una, por lector. Los errores y el % son los multables; los NO MULTABLES (el Excel nuevo, 2026-12-24) van
 *     en su cifra y en su tabla aparte, si hay. El auditor de cada ruta (el usuario, 2026-12-10:
 *     "ES IMPORTANTE") tambien va arriba, en los datos; lo anotado antes no lo
 *     tiene y sale sin el.
 *   - Errores de bolson: las penalizaciones, la solapa y quien lo elaboro; las
 *     cifras (lectores, casos, promedio, tipos, acumulado del anio); los casos
 *     por tipo de multa y por motivo, y por lector (con sus tipos y el
 *     acumulado), el de mas casos primero.
 *
 * En auditorias internas, los lectores y los auditores van con el apellido y el primer nombre; en bolson, el nombre
 * como esta en el Excel (el usuario, 2026-12-24).
 *
 * Sin DOM: devuelve los bytes (web/test/resumen.test.ts); la pestana los baja.
 * El mismo dibujo sale en imagen (el usuario, 2026-11-20): se dibuja en una
 * Superficie (pdf.ts), el PDF o el Lienzo de imagen.ts.
 */

const NAVY = '1F3A5F';
const MID = '3B5B85';
const GRIS = 'F2F4F7';
const LINEA = 'C9CED6';
const CELESTE = 'DDEBF7';
const TEXTO = '1A1F26';
const GRIS_TEXTO = '5B6573';
const ROJO = 'C00000';
const VERDE = '1E7B34';
const BLANCO = 'FFFFFF';

/** Margen a los costados y donde empieza el pie. */
const M = 40;
const ANCHO = A4.ancho - 2 * M;
const PIE = A4.alto - 34;

let logo: Uint8Array | null = null;
const bytesLogo = (): Uint8Array => (logo ??= Uint8Array.from(atob(LOGO_JPEG), (c) => c.charCodeAt(0)));

/** "1.234" (con punto de miles, como en el resto de la pagina). */
const miles = (v: number): string => Math.round(v).toLocaleString('es-AR');
const suma = <T>(lista: T[], de: (t: T) => number): number => lista.reduce((s, t) => s + de(t), 0);
const plural = (v: number, uno: string, varios: string): string => `${miles(v)} ${v === 1 ? uno : varios}`;
/** Una parte del total: "12,5 %" (sin total, "-"). */
const parte = (v: number, total: number): string => (total ? `${(Math.round((v / total) * 1000) / 10).toLocaleString('es-AR')} %` : '-');

/** Una columna de una tabla del PDF. ancho: en partes (se reparte el ancho de la hoja). */
interface Col<F> {
  titulo: string;
  ancho: number;
  alinear?: 'izquierda' | 'centro' | 'derecha';
  celda: (f: F) => string;
  negrita?: (f: F) => boolean;
  color?: (f: F) => Color | undefined;
  /** Una barra en vez de texto: la parte (de 0 a 1). */
  barra?: (f: F) => number;
}

/**
 * Una hoja A4 que se va llenando de arriba a abajo; si algo no entra, sigue en
 * otra con el encabezado corto. Se dibuja en una Superficie: el PDF o la
 * imagen (imagen.ts), con el mismo diseno.
 */
class Hoja {
  y = 0;

  constructor(
    private readonly pdf: Superficie,
    private readonly titulo: string,
    private readonly datos: [string, string][],
    private readonly pie: string,
    /** Si los datos no entran arriba, se corta solo el mas largo (los auditores, que igual estan en las tablas); si no, todos por igual. */
    private readonly cortarElMayor = false,
  ) {
    this.nueva(true);
  }

  /** Una hoja nueva: la primera con el logo, el titulo y los datos; las demas, con el titulo chico. */
  nueva(primera = false): void {
    const p = this.pdf;
    p.pagina();
    if (primera) {
      p.jpeg(bytesLogo(), M, 30, 44, 44);
      p.texto(M + 56, 50, this.titulo, { tam: 17, negrita: true, color: NAVY });
      p.texto(M + 56, 66, 'Empresa contratista · Unidad de negocio Lecturas', { tam: 9, color: GRIS_TEXTO });
      p.linea(M, 84, M + ANCHO, 84, NAVY, 1.2);
      // Cada dato con el ancho que necesita (el periodo largo entero); lo que sobra, repartido; si no entra, cortado.
      const natural = this.datos.map(([etiqueta, valor]) => Math.max(medir(valor || '-', 10, true), medir(etiqueta.toUpperCase(), 7, true)) + (this.cortarElMayor ? 12 : 16));
      const total = suma(natural, (w) => w);
      const mayor = natural.indexOf(Math.max(...natural));
      const anchos = natural.map((w, i) => {
        if (total <= ANCHO) return w + (ANCHO - total) / natural.length;
        if (this.cortarElMayor) return i === mayor ? w - (total - ANCHO) : w;
        return (w / total) * ANCHO;
      });
      let x = M;
      this.datos.forEach(([etiqueta, valor], i) => {
        p.texto(x, 100, etiqueta.toUpperCase(), { tam: 7, negrita: true, color: GRIS_TEXTO });
        p.texto(x, 114, recortar(valor || '-', anchos[i]! - 10, 10, true), { tam: 10, negrita: true, color: TEXTO });
        x += anchos[i]!;
      });
      this.y = 134;
    } else {
      p.texto(M, 40, this.titulo, { tam: 10, negrita: true, color: NAVY });
      p.texto(M + ANCHO, 40, recortar(this.pie, ANCHO / 2, 8.5), { tam: 8.5, color: GRIS_TEXTO, alinear: 'derecha' });
      p.linea(M, 48, M + ANCHO, 48, NAVY, 0.8);
      this.y = 64;
    }
  }

  /** Si no entra algo de ese alto, sigue en otra hoja. */
  lugar(alto: number): void {
    if (this.y + alto > PIE - 10) this.nueva();
  }

  /** Las cifras principales: un recuadro por cada una, con el numero grande. */
  cifras(lista: { valor: string; etiqueta: string; color?: Color }[]): void {
    const gap = 8;
    const w = (ANCHO - gap * (lista.length - 1)) / lista.length;
    const h = 48;
    this.lugar(h + 16);
    lista.forEach((c, i) => {
      const x = M + i * (w + gap);
      this.pdf.rect(x, this.y, w, h, { relleno: GRIS, borde: LINEA });
      this.pdf.texto(x + w / 2, this.y + 24, recortar(c.valor, w - 8, 15, true), { tam: 15, negrita: true, color: c.color ?? NAVY, alinear: 'centro' });
      partir(c.etiqueta, w - 8, 7.5).slice(0, 2).forEach((r, j) => this.pdf.texto(x + w / 2, this.y + 36 + j * 8.5, r, { tam: 7.5, color: GRIS_TEXTO, alinear: 'centro' }));
    });
    this.y += h + 18;
  }

  /** El titulo de una parte (con una nota a la derecha); no queda solo al final de una hoja. */
  seccion(titulo: string, nota = ''): void {
    this.lugar(70);
    this.pdf.texto(M, this.y + 10, titulo, { tam: 11, negrita: true, color: NAVY });
    if (nota) this.pdf.texto(M + ANCHO, this.y + 10, recortar(nota, ANCHO / 2, 8), { tam: 8, color: GRIS_TEXTO, alinear: 'derecha' });
    this.y += 18;
  }

  /** Un texto chico, partido en renglones. */
  nota(texto: string): void {
    for (const r of partir(texto, ANCHO, 8)) {
      this.lugar(11);
      this.pdf.texto(M, this.y + 8, r, { tam: 8, color: GRIS_TEXTO });
      this.y += 11;
    }
    this.y += 6;
  }

  /** Una tabla: el encabezado azul (se repite si sigue en otra hoja), las filas rayadas y, si hay, la de los totales. */
  tabla<F>(cols: Col<F>[], filas: F[], total?: string[]): void {
    const partes = suma(cols, (c) => c.ancho);
    const anchos = cols.map((c) => (c.ancho / partes) * ANCHO);
    const xs = anchos.map((_, i) => M + suma(anchos.slice(0, i), (a) => a));
    const titulos = cols.map((c, i) => partir(c.titulo, anchos[i]! - 8, 7.5, true).slice(0, 2));
    const altoTitulo = 8 + 9 * Math.max(...titulos.map((t) => t.length));
    const ALTO = 15;
    const lugarDe = (c: Col<F>, i: number): { x: number; alinear: 'izquierda' | 'centro' | 'derecha' } => {
      const alinear = c.alinear ?? 'izquierda';
      return { alinear, x: alinear === 'centro' ? xs[i]! + anchos[i]! / 2 : alinear === 'derecha' ? xs[i]! + anchos[i]! - 4 : xs[i]! + 4 };
    };
    const encabezado = (): void => {
      this.pdf.rect(M, this.y, ANCHO, altoTitulo, { relleno: NAVY });
      cols.forEach((c, i) => {
        const { x, alinear } = lugarDe(c, i);
        const t = titulos[i]!;
        const arriba = this.y + (altoTitulo - 9 * t.length) / 2 + 7;
        t.forEach((r, j) => this.pdf.texto(x, arriba + j * 9, r, { tam: 7.5, negrita: true, color: BLANCO, alinear }));
      });
      this.y += altoTitulo;
    };
    this.lugar(altoTitulo + ALTO * Math.min(3, filas.length + (total ? 1 : 0)));
    encabezado();
    filas.forEach((f, n) => {
      if (this.y + ALTO > PIE - 10) {
        this.nueva();
        encabezado();
      }
      if (n % 2) this.pdf.rect(M, this.y, ANCHO, ALTO, { relleno: GRIS });
      cols.forEach((c, i) => {
        const w = anchos[i]! - 8;
        if (c.barra) {
          const v = Math.max(0, Math.min(1, c.barra(f)));
          if (v > 0) this.pdf.rect(xs[i]! + 4, this.y + 4.5, Math.max(1.5, w * v), 6, { relleno: c.color?.(f) ?? MID });
          return;
        }
        const negrita = c.negrita?.(f) ?? false;
        const { x, alinear } = lugarDe(c, i);
        this.pdf.texto(x, this.y + 10.5, recortar(c.celda(f), w, 8, negrita), { tam: 8, negrita, color: c.color?.(f) ?? TEXTO, alinear });
      });
      this.pdf.linea(M, this.y + ALTO, M + ANCHO, this.y + ALTO, LINEA, 0.4);
      this.y += ALTO;
    });
    if (total) {
      if (this.y + ALTO > PIE - 10) {
        this.nueva();
        encabezado();
      }
      this.pdf.rect(M, this.y, ANCHO, ALTO + 1, { relleno: CELESTE });
      cols.forEach((c, i) => {
        const { x, alinear } = lugarDe(c, i);
        this.pdf.texto(x, this.y + 11, recortar(total[i] ?? '', anchos[i]! - 8, 8, true), { tam: 8, negrita: true, color: NAVY, alinear });
      });
      this.y += ALTO + 1;
    }
    this.y += 18;
  }

  /** El pie de cada hoja: lo que es y "Página 1 de 2". */
  terminar(): void {
    const total = this.pdf.paginas;
    for (let i = 0; i < total; i++) {
      this.pdf.irA(i);
      this.pdf.linea(M, PIE, M + ANCHO, PIE, LINEA, 0.5);
      this.pdf.texto(M, PIE + 12, recortar(`Empresa contratista · ${this.titulo} · ${this.pie} · Sin datos de clientes`, ANCHO - 80, 7.5), { tam: 7.5, color: GRIS_TEXTO });
      this.pdf.texto(M + ANCHO, PIE + 12, `Página ${i + 1} de ${total}`, { tam: 7.5, color: GRIS_TEXTO, alinear: 'derecha' });
    }
  }
}

/** Arma donde se dibuja un resumen: el PDF (con su titulo y su fecha) o el lienzo de la imagen. */
type Crear<S extends Superficie> = (titulo: string, cuando: Date) => S;

/** El PDF de un resumen. */
const crearPdf: Crear<Pdf> = (titulo, cuando) => new Pdf({ titulo, cuando });
/** Las hojas de un resumen para pintarlas en imagenes (imagen.ts). */
const crearLienzo: Crear<Lienzo> = () => new Lienzo();

/** Una cuenta por grupo ("Error de lectura" -> 3) para las tablas con barra. */
interface Cuenta {
  nombre: string;
  n: number;
}

/** La tabla de una cuenta (tipo, motivo, resultado): el nombre, cuantos, la parte del total y la barra. */
function tablaDeCuentas(h: Hoja, titulo: string, que: string, lista: Cuenta[], total: number, color?: (c: Cuenta) => Color | undefined): void {
  const mayor = Math.max(1, ...lista.map((c) => c.n));
  h.tabla<Cuenta>(
    [
      { titulo, ancho: 210, celda: (c) => c.nombre },
      { titulo: que, ancho: 60, alinear: 'centro', celda: (c) => miles(c.n), negrita: () => true },
      { titulo: '% del total', ancho: 60, alinear: 'centro', celda: (c) => parte(c.n, total) },
      { titulo: '', ancho: 185, celda: () => '', barra: (c) => c.n / mayor, ...(color ? { color } : {}) },
    ],
    lista,
    ['Total', miles(total), total ? '100 %' : '-', ''],
  );
}

/** Para el nombre del archivo: sin lo que Windows no admite. */
const enArchivo = (s: string): string => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();

// ---------- auditorias internas ----------

/** Los nombres de los tipos en lo anotado antes del 2026-12-24 (tambien habia "Otro error", que no se sabe cual de los tres es: queda asi). */
const DE_ANTES: Record<string, string> = { 'Omisión de ordenativo': TIPOS_ERROR.omision, 'Ordenativo mal informado': TIPOS_ERROR.mal };

/** Lo que dice una auditoria sin auditor (lo anotado antes del 2026-12-10). */
const SIN_AUDITOR = 'Sin auditor';

/** Las auditorias de un lector. */
interface PorLector {
  nombre: string;
  legajo: string;
  auditorias: number;
  muestra: number;
  errores: number;
  excedidas: number;
}

type Resultado = 'Excelente' | 'Dentro del límite' | 'Excedido';
const resultado = (f: FilaAuditoria): Resultado => (f.excedido ? 'Excedido' : f.errores === 0 ? 'Excelente' : 'Dentro del límite');
const colorResultado = (r: Resultado): Color => (r === 'Excedido' ? ROJO : r === 'Excelente' ? VERDE : TEXTO);

/**
 * "Resumen_Auditorias_Internas_.pdf", sin el periodo: la fecha la escribe el usuario al final (el usuario,
 * 2026-12-01: "que salga solo con esto ... asi puedo colocarle al final la fecha que yo desee manualmente").
 */
export const pdfDeAuditorias = (_u: Uso<FilaAuditoria>): string => 'Resumen_Auditorias_Internas_.pdf';

/** El resumen de auditorias internas de un uso, en PDF. */
export const resumenAuditorias = (u: Uso<FilaAuditoria>): Uint8Array => dibujarAuditorias(u, crearPdf).bytes();

/** El mismo resumen, en hojas para pasarlas a imagenes (imagen.ts). */
export const lienzoAuditorias = (u: Uso<FilaAuditoria>): Lienzo => dibujarAuditorias(u, crearLienzo);

function dibujarAuditorias<S extends Superficie>(u: Uso<FilaAuditoria>, crear: Crear<S>): S {
  const filas = u.filas;
  const maximo = u.maximo === undefined ? '-' : maximoTexto(u.maximo);
  const titulo = 'Resumen de auditorías internas';
  const pie = u.periodo || u.solapa;
  const s = crear(`${titulo} · ${pie}`, new Date(u.cuando));
  // Los auditores, en el orden en que aparecen; arriba, en los datos.
  const auditorDe = (f: FilaAuditoria): string => apellidoYNombre(f.auditor?.trim() ?? '');
  const auditores = [...new Set(filas.map(auditorDe).filter(Boolean))];
  const conAuditor = auditores.length > 0;
  const datosAuditor: [string, string][] = conAuditor ? [[auditores.length === 1 ? 'Auditor' : 'Auditores', auditores.join(', ')]] : [];
  const h = new Hoja(s, titulo, [['Período', u.periodo], ['Solapa', u.solapa], ...datosAuditor, ['Máximo permitido', maximo], ['Generado el', cuandoTexto(u.cuando)]], pie, true);
  const errores = suma(filas, (f) => f.errores);
  const noMultables = suma(filas, (f) => f.noMultables ?? 0);
  const conMuestra = filas.every((f) => f.muestra !== undefined);
  const muestra = suma(filas, (f) => f.muestra ?? 0);
  const excedidas = filas.filter((f) => f.excedido).length;
  const lectores = new Set(filas.map((f) => `${f.legajo}|${f.nombre}`)).size;
  h.cifras([
    { valor: miles(filas.length), etiqueta: 'Auditorías' },
    { valor: miles(lectores), etiqueta: 'Lectores' },
    { valor: conMuestra ? miles(muestra) : '-', etiqueta: 'Lecturas auditadas' },
    { valor: miles(errores), etiqueta: noMultables ? 'Errores multables' : 'Errores' },
    ...(noMultables ? [{ valor: miles(noMultables), etiqueta: 'No multables (no cuentan)' }] : []),
    { valor: conMuestra && muestra ? porcentajeTexto(errores / muestra) : '-', etiqueta: 'Error del total auditado' },
    { valor: miles(excedidas), etiqueta: `Excedidas (máximo ${maximo})`, color: excedidas ? ROJO : VERDE },
  ]);

  const resultados = (['Excelente', 'Dentro del límite', 'Excedido'] as Resultado[]).map((nombre) => ({ nombre, n: filas.filter((f) => resultado(f) === nombre).length }));
  h.seccion('Resultado de las auditorías', 'Excelente: sin errores · Excedido: pasa el máximo permitido');
  tablaDeCuentas(h, 'Resultado', 'Auditorías', resultados, filas.length, (c) => (c.nombre === 'Excedido' ? ROJO : c.nombre === 'Excelente' ? VERDE : MID));

  if (errores && filas.some((f) => f.tipos)) {
    // Los tres tipos, siempre, aunque de alguno no haya.
    const porTipo = new Map<string, number>(ORDEN_TIPOS.map((t) => [TIPOS_ERROR[t], 0]));
    for (const f of filas) for (const [t, n] of f.tipos ?? []) porTipo.set(DE_ANTES[t] ?? t, (porTipo.get(DE_ANTES[t] ?? t) ?? 0) + n);
    h.seccion('Errores por tipo');
    tablaDeCuentas(h, 'Tipo de error', 'Errores', [...porTipo].map(([nombre, n]) => ({ nombre, n })), suma([...porTipo.values()], (v) => v));
  }

  h.seccion('Detalle por auditoría', noMultables ? 'Solo los errores multables, por fecha de auditoría' : 'Por fecha de auditoría, como en el Excel');
  // Con el auditor, cada columna con lo justo para que no se corten las fechas ni el resultado (en puntos: suman el ancho de la hoja).
  const w = conAuditor
    ? { lector: 98, legajo: 33, ruta: 35, fecha: 49, auditor: 81, muestra: 37, errores: 35, pct: 31, resultado: 67 }
    : { lector: 128, legajo: 40, ruta: 44, fecha: 48, auditor: 0, muestra: 38, errores: 36, pct: 44, resultado: 70 };
  h.tabla<FilaAuditoria>(
    [
      { titulo: 'Lector', ancho: w.lector, celda: (f) => apellidoYNombre(f.nombre), negrita: () => true },
      { titulo: 'Legajo', ancho: w.legajo, alinear: 'centro', celda: (f) => f.legajo },
      { titulo: 'Ruta', ancho: w.ruta, alinear: 'centro', celda: (f) => f.ruta },
      { titulo: 'Leída', ancho: w.fecha, alinear: 'centro', celda: (f) => f.lectura ?? '-' },
      { titulo: 'Auditada', ancho: w.fecha, alinear: 'centro', celda: (f) => f.fecha },
      ...(conAuditor ? [{ titulo: 'Auditor', ancho: w.auditor, celda: (f: FilaAuditoria) => auditorDe(f) || '-' }] : []),
      { titulo: 'Muestra', ancho: w.muestra, alinear: 'centro', celda: (f) => (f.muestra === undefined ? '-' : miles(f.muestra)) },
      { titulo: 'Errores', ancho: w.errores, alinear: 'centro', celda: (f) => miles(f.errores) },
      { titulo: '% de error', ancho: w.pct, alinear: 'centro', celda: (f) => porcentajeTexto(f.porcentaje), negrita: () => true, color: (f) => (f.excedido ? ROJO : VERDE) },
      { titulo: 'Resultado', ancho: w.resultado, celda: resultado, negrita: (f) => f.excedido, color: (f) => colorResultado(resultado(f)) },
    ],
    filas,
    ['Total', '', '', '', '', ...(conAuditor ? [''] : []), conMuestra ? miles(muestra) : '-', miles(errores), conMuestra && muestra ? porcentajeTexto(errores / muestra) : '-', plural(excedidas, 'excedida', 'excedidas')],
  );

  // Los no multables, aparte: solo las auditorias que tienen.
  const conNoMultables = filas.filter((f) => f.noMultables);
  if (conNoMultables.length) {
    h.seccion('Errores no multables', 'No cuentan para el % ni el resultado');
    h.tabla<FilaAuditoria>(
      [
        { titulo: 'Lector', ancho: 160, celda: (f) => apellidoYNombre(f.nombre), negrita: () => true },
        { titulo: 'Legajo', ancho: 50, alinear: 'centro', celda: (f) => f.legajo },
        { titulo: 'Ruta', ancho: 50, alinear: 'centro', celda: (f) => f.ruta },
        { titulo: 'Auditada', ancho: 56, alinear: 'centro', celda: (f) => f.fecha },
        { titulo: 'No multables', ancho: 60, alinear: 'centro', celda: (f) => miles(f.noMultables ?? 0) },
        { titulo: '% no multable', ancho: 60, alinear: 'centro', celda: (f) => (f.muestra ? porcentajeTexto((f.noMultables ?? 0) / f.muestra) : '-') },
      ],
      conNoMultables,
      ['Total', '', '', '', miles(noMultables), conMuestra && muestra ? porcentajeTexto(noMultables / muestra) : '-'],
    );
  }

  if (conAuditor) {
    h.seccion('Rutas por auditor', 'Cuántas rutas auditó cada uno');
    tablaDeCuentas(h, 'Auditor', 'Rutas', contarValores(filas.map((f) => auditorDe(f) || SIN_AUDITOR)).map(([nombre, n]) => ({ nombre, n })), filas.length);
  }

  // Por lector, si alguno tiene mas de una auditoria: el de mas % primero.
  const porLector = new Map<string, PorLector>();
  for (const f of filas) {
    const clave = `${f.legajo}|${f.nombre}`;
    const l = porLector.get(clave) ?? { nombre: f.nombre, legajo: f.legajo, auditorias: 0, muestra: 0, errores: 0, excedidas: 0 };
    l.auditorias++;
    l.muestra += f.muestra ?? 0;
    l.errores += f.errores;
    if (f.excedido) l.excedidas++;
    porLector.set(clave, l);
  }
  if (conMuestra && [...porLector.values()].some((l) => l.auditorias > 1)) {
    const pct = (l: PorLector): number => (l.muestra ? l.errores / l.muestra : 0);
    h.seccion('Por lector', 'El de más % de error primero');
    h.tabla<PorLector>(
      [
        { titulo: 'Lector', ancho: 160, celda: (l) => apellidoYNombre(l.nombre), negrita: () => true },
        { titulo: 'Legajo', ancho: 50, alinear: 'centro', celda: (l) => l.legajo },
        { titulo: 'Auditorías', ancho: 56, alinear: 'centro', celda: (l) => miles(l.auditorias) },
        { titulo: 'Muestra', ancho: 56, alinear: 'centro', celda: (l) => miles(l.muestra) },
        { titulo: 'Errores', ancho: 50, alinear: 'centro', celda: (l) => miles(l.errores) },
        { titulo: '% de error', ancho: 60, alinear: 'centro', celda: (l) => porcentajeTexto(pct(l)), negrita: () => true, color: (l) => (l.excedidas ? ROJO : VERDE) },
        { titulo: 'Excedidas', ancho: 60, alinear: 'centro', celda: (l) => miles(l.excedidas), color: (l) => (l.excedidas ? ROJO : undefined) },
      ],
      [...porLector.values()].sort((a, b) => pct(b) - pct(a) || a.nombre.localeCompare(b.nombre, 'es')),
    );
  }
  h.nota(`El % de error es la cantidad de errores sobre la muestra (las lecturas auditadas) de cada auditoría. Hecho con el Excel «${u.archivo}», solapa «${u.solapa}».`);
  h.terminar();
  return s;
}

// ---------- errores de bolson ----------

/** "Resumen_Errores_Bolson_05-10 al 15-10.pdf". */
export const pdfDeBolson = (u: Uso<FilaBolson>): string => `Resumen_Errores_Bolson_${enArchivo(u.periodo || u.solapa) || 'informes'}.pdf`;

/** Cuantos tipos de multa van como columnas en la tabla por lector (con mas, una sola columna con todos). */
const TIPOS_EN_COLUMNAS = 4;

/** El resumen de errores de bolson de un uso, en PDF. */
export const resumenBolson = (u: Uso<FilaBolson>): Uint8Array => dibujarBolson(u, crearPdf).bytes();

/** El mismo resumen, en hojas para pasarlas a imagenes (imagen.ts). */
export const lienzoBolson = (u: Uso<FilaBolson>): Lienzo => dibujarBolson(u, crearLienzo);

function dibujarBolson<S extends Superficie>(u: Uso<FilaBolson>, crear: Crear<S>): S {
  const filas = u.filas;
  const datos: [string, string][] = [['Penalizaciones', u.penalizaciones || u.periodo], ['Solapa', u.solapa], ...(u.elaborado ? [['Elaborado por', u.elaborado] as [string, string]] : []), ['Generado el', cuandoTexto(u.cuando)]];
  const titulo = 'Resumen de errores de bolsón';
  const pie = u.periodo || u.penalizaciones || u.solapa;
  const s = crear(`${titulo} · ${pie}`, new Date(u.cuando));
  const h = new Hoja(s, titulo, datos, pie);
  const casos = suma(filas, (f) => f.casos);
  const sinNombre = (t: string): string => (t === '-' ? 'Sin tipo' : t);
  const porTipo = new Map<string, number>();
  for (const f of filas) for (const [t, n] of f.tipos) porTipo.set(sinNombre(t), (porTipo.get(sinNombre(t)) ?? 0) + n);
  const tipos = [...porTipo].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'));
  // Lo anotado antes del acumulado no lo tiene (sin esa columna); un lector sin legajo tampoco (con un guion).
  const conAcumulado = filas.some((f) => f.acumulado !== undefined);
  const acumulado = suma(filas, (f) => f.acumulado ?? 0);
  const anio = u.anio ? String(u.anio) : 'del año';
  h.cifras([
    { valor: miles(filas.length), etiqueta: 'Lectores' },
    { valor: miles(casos), etiqueta: 'Casos' },
    { valor: filas.length ? (Math.round((casos / filas.length) * 10) / 10).toLocaleString('es-AR') : '-', etiqueta: 'Casos por lector (promedio)' },
    { valor: miles(tipos.length), etiqueta: 'Tipos de multa' },
    ...(conAcumulado ? [{ valor: miles(acumulado), etiqueta: `Acumulado ${anio} de estos lectores` }] : []),
  ]);

  h.seccion('Casos por tipo de multa');
  tablaDeCuentas(h, 'Tipo de multa', 'Casos', tipos.map(([nombre, n]) => ({ nombre, n })), casos);

  if (filas.some((f) => f.detalles?.length)) {
    const porDetalle = new Map<string, number>();
    for (const f of filas) for (const [d, n] of f.detalles ?? []) porDetalle.set(d === '-' ? 'Sin detalle' : d, (porDetalle.get(d === '-' ? 'Sin detalle' : d) ?? 0) + n);
    const lista = [...porDetalle].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es')).map(([nombre, n]) => ({ nombre, n }));
    // Los 15 de mas casos; el resto, juntos.
    const MAS = 15;
    const vistos = lista.length > MAS + 1 ? [...lista.slice(0, MAS), { nombre: `Otros ${lista.length - MAS} motivos`, n: suma(lista.slice(MAS), (c) => c.n) }] : lista;
    h.seccion('Casos por motivo', 'El detalle de la multa');
    tablaDeCuentas(h, 'Motivo', 'Casos', vistos, casos);
  }

  // Por lector: el de mas casos primero; con pocos tipos, uno por columna.
  const enColumnas = tipos.length <= TIPOS_EN_COLUMNAS;
  const deTipo = (f: FilaBolson, t: string): number => suma(f.tipos.filter(([x]) => sinNombre(x) === t), ([, n]) => n);
  const columnasTipos: Col<FilaBolson>[] = enColumnas
    ? tipos.map(([t]) => ({ titulo: t, ancho: 62, alinear: 'centro' as const, celda: (f: FilaBolson) => (deTipo(f, t) ? miles(deTipo(f, t)) : '-') }))
    : [{ titulo: 'Tipos de multa', ancho: 200, celda: (f: FilaBolson) => f.tipos.map(([t, n]) => `${n} ${sinNombre(t)}`).join(' · ') || '-' }];
  h.seccion('Casos por lector', 'El de más casos primero');
  h.tabla<FilaBolson>(
    [
      { titulo: 'Lector', ancho: 170, celda: (f) => f.nombre, negrita: () => true },
      { titulo: 'Legajo', ancho: 50, alinear: 'centro', celda: (f) => f.legajo },
      ...columnasTipos,
      { titulo: 'Casos', ancho: 48, alinear: 'centro', celda: (f) => miles(f.casos), negrita: () => true },
      ...(conAcumulado ? [{ titulo: `Acumulado ${anio}`, ancho: 62, alinear: 'centro' as const, celda: (f: FilaBolson) => (f.acumulado === undefined ? '-' : miles(f.acumulado)) }] : []),
    ],
    [...filas].sort((a, b) => b.casos - a.casos || a.nombre.localeCompare(b.nombre, 'es')),
    ['Total', '', ...(enColumnas ? tipos.map(([, n]) => miles(n)) : [plural(tipos.length, 'tipo', 'tipos')]), miles(casos), ...(conAcumulado ? [miles(acumulado)] : [])],
  );
  h.nota(`Los casos son las penalizaciones de la solapa «${u.solapa}»${conAcumulado ? `; el acumulado, los errores del lector en ${anio} (la solapa anual${filas.some((f) => f.acumulado === undefined) ? '; con «-», los lectores sin legajo' : ''})` : ''}. Hecho con el Excel «${u.archivo}».`);
  h.terminar();
  return s;
}
