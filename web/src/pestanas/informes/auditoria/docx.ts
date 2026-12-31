import { aplicacion, armarDocx, esc, escAtributo, NS, propiedades, RAIZ, REL, relacionesDelDocumento, RELACIONES_ENCABEZADO, tiposDeContenido, XML } from '../docx';
import type { JSZip } from '../librerias';
import { codigosDelCaso, excedido, maximoTexto, medidoresDe, multables, ORDEN_TIPOS, porcentajeTexto, resultadoDe, TIPOS_ERROR } from './datos';
import { enLista } from './fotos';
import type { Auditoria, ErrorUno, TipoError } from './datos';

/*
 * El Word (.docx) de una auditoria interna, como el ejemplo del usuario
 * (2026-10-06, "Perez_Ana_Auditoria_Interna_Ruta_132100_28-09-2026.docx",
 * hecho a mano en Word): A4, margenes de 1,5 cm, Calibri 11, el logo de la empresa
 * arriba a la derecha de cada hoja (el mismo de los informes de bolson, con la
 * posicion y el ajuste "estrecho" del ejemplo) y "Auditoría interna – Página
 * N" abajo, al medio.
 *
 *   Hoja 1: la banda gris "AUDITORIAS INTERNAS PERIODO OCTUBRE", la grilla
 *   amarilla (legajo, apellido y nombres, legajo de la distribuidora, fecha realizada, ruta,
 *   muestra, fecha de auditoria, % y CANT), la tabla de errores (cuantos y
 *   que ordenativo), el texto del resultado, los datos (con el Auditor: el
 *   usuario, 2026-12-10, "ES IMPORTANTE") y "Porcentaje obtenido
 *   - maximo permitido por el cliente - Resultado EXCEDIDO" (en rojo).
 *   Despues, "DETALLE DE ERRORES": un "ERROR N" por cada error (una hoja
 *   cada uno), con la tabla de Nº de secuencia, Nº de cuenta, tipo de error,
 *   ordenativo/s y detalle, el recuadro punteado de la foto y Observaciones.
 *   Con las fotos de la auditoria (./fotos.ts; el usuario, 2026-10-20: "que
 *   no haya nada manual") hay una hoja por medidor con foto, completa, como
 *   las que el usuario hacia a mano: secuencia, cuenta, tipo, ordenativos,
 *   Detalle, las fotos (antes y despues) y Observaciones. Sin fotos, una hoja
 *   por error del Excel con la secuencia, la cuenta y la foto en blanco.
 *
 *   Los errores van agrupados por clase (el usuario, 2026-10-20: "que agrupe
 *   por tipo de error, y que sea distinguible"): omision, mal informado,
 *   y lectura (las tres que hay), cada una con su color (una banda en la tabla de la hoja
 *   1, y en el detalle una banda al empezar la clase y el nombre al lado de
 *   cada "ERROR N"). El resultado: EXCELENTE (0 %), DENTRO DEL LÍMITE
 *   PERMITIDO o EXCEDIDO.
 *
 *   Los NO MULTABLES (columna Multable "No" del Excel nuevo; el usuario, 2026-12-24, con el ejemplo de la ruta
 *   132340): no cuentan para el %, CANT ni el resultado; van despues de los multables, en la tabla con su banda
 *   "· NO MULTABLES", en los datos con su cantidad y su % aparte ("NO SON MULTABLES"), y en el detalle con
 *   "ERROR N   Omisión · 1 de 1 · NO MULTABLE", como el ejemplo.
 *
 *   Los casos dobles (columna Caso: el mismo medidor con dos errores que se multan cada uno, 40-45): en la tabla cada
 *   error en su renglon con "(caso doble 40-45, mismo medidor)", y en el detalle una sola hoja, "ERRORES 3 y 4 ...
 *   · CASO DOBLE 40-45: se multa cada uno".
 *
 * El XML se escribe a mano y se zipea con JSZip (lo comun con los informes de
 * bolson esta en ../docx.ts), con las mismas medidas del ejemplo (en vigesimos
 * de punto).
 */

export interface OpcionesAuditoria {
  /** "OCTUBRE". */
  periodo: string;
  /** "16-09 al 15-10", o vacio. */
  rango: string;
  /** Porcentaje maximo permitido por el cliente (1 es 1 %). */
  maximo: number;
  /** Quien audito la ruta (del Excel o escrito en la pestana); vacio, el renglon "Auditor" no va. */
  auditor?: string;
}

/** Una foto lista para el Word (JPEG): sus bytes y su tamano en pixeles. */
export interface ImagenDelWord {
  bytes: Uint8Array;
  ancho: number;
  alto: number;
}

/**
 * La hoja de un error (un medidor) del detalle. Con las fotos de la auditoria sale completa (./fotos.ts: una por
 * medidor con foto); sin fotos, de las filas del Excel, con la secuencia, la cuenta y la foto en blanco (hojasDelExcel).
 */
export interface HojaDeError {
  tipo: TipoError;
  secuencia: string;
  cuenta: string;
  /** '' si no se sabe (la fila "N° Medidor" va solo si se sabe). */
  medidor: string;
  ordenativos: string;
  detalle: string;
  observaciones: string;
  /** Las fotos por renglon del recuadro (antes arriba, despues abajo); vacio, el recuadro queda para pegarla. */
  renglones: ImagenDelWord[][];
  /** false: va como NO MULTABLE, despues de las multables (en un caso, si ninguno de sus errores es multable). */
  multable: boolean;
  /** Los errores del medidor si es un caso de varias filas del Excel (columna Caso: 40 y 45); vacio, un error. */
  caso: Pick<ErrorUno, 'ordenativos' | 'multable'>[];
}

/** "CASO DOBLE 40-45" (dos codigos), "CASO TRIPLE ..." (tres), "CASO ..." (mas). */
const nombreDelCaso = (codigos: string[]): string => `CASO ${['', '', 'DOBLE ', 'TRIPLE '][codigos.length] ?? ''}${codigos.join('-')}`;

/** Las hojas en el orden del Word: las multables y despues las NO MULTABLES, cada grupo por tipo (como venian, dentro de cada uno). */
const enOrden = (hojas: HojaDeError[]): HojaDeError[] => [true, false].flatMap((m) => ORDEN_TIPOS.flatMap((t) => hojas.filter((h) => h.multable === m && h.tipo === t)));

/** El texto del Excel sin el tipo de error: "No informa 40, se coloca 45" -> "40, se coloca 45". */
const sinElTipo = (texto: string): string => texto.replace(/^((no|mal)\s*inf\p{L}*\.?|error(es)? de lectura)\s*/iu, '');

/** El texto del Excel dice algo mas que el tipo y los ordenativos, que ya tienen su renglon ("Mal informa 24" y "Mal informa 31, va 32", no). */
function agregaAlgo(e: ErrorUno): boolean {
  const pegado = (s: string): string => s.replace(/[\s,()/-]+/g, '');
  return pegado(sinElTipo(e.texto)) !== pegado(e.ordenativos);
}

/** Las hojas sin fotos: una por medidor del Excel (una fila con Errores 2 son dos; las filas del mismo Caso, una). */
export function hojasDelExcel(a: Auditoria): HojaDeError[] {
  return medidoresDe(a).map((m) => {
    const e = m[0]!;
    return {
      tipo: e.tipo,
      secuencia: '',
      cuenta: '',
      medidor: '',
      ordenativos: m.map((x) => x.ordenativos).filter((o) => o !== '-').join('-'),
      // El texto del Excel ("No informa 40, se coloca 45"; un caso, los de sus filas); si repite lo de arriba, vacio para
      // completarlo a mano (el usuario, 2026-12-24).
      detalle: m.filter(agregaAlgo).map((x) => x.texto).join('; '),
      observaciones: '-',
      renglones: [],
      multable: m.some((x) => x.multable),
      caso: m.length > 1 ? m : [],
    };
  });
}

/** Ancho util de la hoja (A4 menos 1,5 cm a cada lado), en twips, como el ejemplo. */
const ANCHO = 10206;
const AMARILLO = 'FFFF00';
const GRIS = 'D9D9D9';
const GRIS_CLARO = 'F2F2F2';
/** La celda del % en el ejemplo (excedido); dentro del maximo, verde claro. */
const NARANJA = 'F8CBAD';
const VERDE_CLARO = 'C6EFCE';
const ROJO = 'C00000';
const VERDE = '00B050';
const AZUL = '1F3864';

/** El color de cada clase de error: el fondo de su banda y el de su nombre. */
const COLORES: Record<TipoError, { fondo: string; texto: string }> = {
  omision: { fondo: 'FFF2CC', texto: '9C6500' },
  mal: { fondo: 'FCE4D6', texto: 'C55A11' },
  lectura: { fondo: 'DDEBF7', texto: '2F5597' },
};

/** Cada clase en los titulos de las bandas. */
const CLASES: Record<TipoError, string> = {
  omision: 'Omisión de ordenativos',
  mal: 'Ordenativos mal informados',
  lectura: 'Errores de lectura',
};

interface Letra {
  negrita?: boolean;
  /** En medios puntos (22 es 11 pt, el de todo el documento). */
  tam?: number;
  color?: string;
  subrayado?: boolean;
}

const rPr = ({ negrita, tam, color, subrayado }: Letra): string => {
  const x = `${negrita ? '<w:b/><w:bCs/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}${tam ? `<w:sz w:val="${tam}"/><w:szCs w:val="${tam}"/>` : ''}${subrayado ? '<w:u w:val="single"/>' : ''}`;
  return x ? `<w:rPr>${x}</w:rPr>` : '';
};

/** Un trozo de texto con su letra. */
const r = (s: string, letra: Letra = {}): string => `<w:r>${rPr(letra)}<w:t xml:space="preserve">${esc(s)}</w:t></w:r>`;

/** Un parrafo: alineacion, espacio antes y despues (en twips), salto de hoja antes, banda (fondo y raya a la izquierda) y la letra de su marca (para el alto de uno vacio). */
function p(contenido: string, o: { centrado?: boolean; antes?: number; despues?: number; nuevaHoja?: boolean; banda?: { fondo: string; raya: string }; letra?: Letra } = {}): string {
  const espacio = o.antes || o.despues ? `<w:spacing${o.antes ? ` w:before="${o.antes}"` : ''}${o.despues ? ` w:after="${o.despues}"` : ''}/>` : '';
  const banda = o.banda ? `<w:pBdr><w:left w:val="single" w:sz="36" w:space="6" w:color="${o.banda.raya}"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="${o.banda.fondo}"/>` : '';
  const pPr = `${o.nuevaHoja ? '<w:pageBreakBefore/>' : ''}${banda}${espacio}${o.centrado ? '<w:jc w:val="center"/>' : ''}${o.letra ? rPr(o.letra) : ''}`;
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${contenido}</w:p>`;
}

const linea = (val: string, sz: number, color: string): string => ['top', 'left', 'bottom', 'right'].map((l) => `<w:${l} w:val="${val}" w:sz="${sz}" w:space="0" w:color="${color}"/>`).join('');

interface Celda {
  xml: string;
  fondo?: string;
  punteada?: boolean;
  /** Cuantas columnas ocupa (una fila de titulo de toda la tabla). */
  columnas?: number;
}

/** Una tabla como las del ejemplo: bordes negros finos, margenes de celda de 3 y 4 pt, el texto centrado en el alto. */
function tabla(anchos: number[], filas: { celdas: Celda[]; alto?: number }[]): string {
  const tblPr = `<w:tblPr><w:tblW w:w="${ANCHO}" w:type="dxa"/><w:tblBorders>${linea('single', 4, 'auto')}<w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="10" w:type="dxa"/><w:right w:w="10" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="0"/></w:tblPr>`;
  const grilla = `<w:tblGrid>${anchos.map((a) => `<w:gridCol w:w="${a}"/>`).join('')}</w:tblGrid>`;
  const xmlFilas = filas.map(({ celdas, alto }) => {
    const tcs = celdas.map((c, i) => {
      const bordes = c.punteada ? linea('dashed', 8, '7F7F7F') : linea('single', 4, '000000');
      const fondo = c.fondo ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fondo}"/>` : '';
      const ancho = c.columnas ? anchos.slice(i, i + c.columnas).reduce((s, x) => s + x, 0) : anchos[i];
      return `<w:tc><w:tcPr><w:tcW w:w="${ancho}" w:type="dxa"/>${c.columnas ? `<w:gridSpan w:val="${c.columnas}"/>` : ''}<w:tcBorders>${bordes}</w:tcBorders>${fondo}<w:tcMar><w:top w:w="60" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tcMar><w:vAlign w:val="center"/></w:tcPr>${c.xml}</w:tc>`;
    });
    return `<w:tr>${alto ? `<w:trPr><w:trHeight w:val="${alto}"/></w:trPr>` : ''}${tcs.join('')}</w:tr>`;
  });
  return `<w:tbl>${tblPr}${grilla}${xmlFilas.join('')}</w:tbl>`;
}

/** El renglon de 3 pt de despues de cada tabla de la hoja 1 (un parrafo vacio con 3 pt despues). */
const separador = (): string => p('', { despues: 60 });

/** Un dato en negrita con su valor: "Ruta: 132100". */
const dato = (etiqueta: string, valor: string): string => p(r(`${etiqueta}: `, { negrita: true }) + r(valor), { despues: 60 });

/** Los errores multables de cada clase, sumados (los de la hoja 1: el ejemplo de la 132340 dice 0 con un 55 no multable). */
function sumaDe(a: Auditoria, tipo: TipoError): number {
  return a.errores.filter((e) => e.tipo === tipo && e.multable).reduce((s, e) => s + e.cantidad, 0);
}

/** Cuanto mide una foto en el recuadro, en twips: el ancho util de la celda y hasta 13 cm de alto (asi la hoja entra en una pagina). */
const FOTO_ANCHO = 9800;
const FOTO_ALTO = 7400;
/** Twips a EMU (las medidas de los dibujos). */
const EMU = 635;

/** Una foto en linea (rId: su relacion en document.xml.rels; id: unico en el documento). */
function foto(rId: string, id: number, ancho: number, alto: number, descripcion: string): string {
  const cx = Math.round(ancho * EMU);
  const cy = Math.round(alto * EMU);
  return `<w:r><w:rPr><w:noProof/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Foto ${id}" descr="${escAtributo(descripcion)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="foto-${id}.jpeg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

/** El nombre de la foto k de la hoja n en el .docx, y el de su relacion. */
const mediaDeFoto = (n: number, k: number): string => `media/foto-${n + 1}-${k + 1}.jpeg`;
const relacionDeFoto = (n: number, k: number): string => `rIdFoto${n + 1}_${k + 1}`;

/**
 * Las fotos de una hoja en el recuadro, como las ponia el usuario: cada renglon (las de antes, las de despues) a lo
 * ancho del recuadro, de a tres como mucho, y los renglones repartidos en el alto.
 */
function fotosDeLaHoja(n: number, renglones: ImagenDelWord[][], descripcion: string): string {
  const filas = renglones.flatMap((r) => Array.from({ length: Math.ceil(r.length / 3) }, (_, i) => r.slice(i * 3, i * 3 + 3)));
  const total = filas.reduce((s, f) => s + f.length, 0);
  const separacion = 60;
  const altoMax = (FOTO_ALTO - separacion * (filas.length - 1)) / filas.length;
  let k = 0;
  return filas
    .map((fila, i) => {
      // La misma altura para las del renglon, la que llena el ancho (sin pasar el alto que le toca).
      const proporcion = fila.reduce((s, im) => s + im.ancho / im.alto, 0);
      const alto = Math.min(altoMax, (FOTO_ANCHO - separacion * (fila.length - 1)) / proporcion);
      const runs = fila.map((im, j) => {
        k += 1;
        const espacio = j ? '<w:r><w:t xml:space="preserve"> </w:t></w:r>' : '';
        return espacio + foto(relacionDeFoto(n, k - 1), 100 + n * 20 + k, (im.ancho / im.alto) * alto, alto, total > 1 ? `${descripcion} (foto ${k} de ${total})` : descripcion);
      });
      return p(runs.join(''), { centrado: true, despues: i < filas.length - 1 ? separacion : 0 });
    })
    .join('');
}

/** La hoja de un error, debajo de su "ERROR N": la tabla, la foto y Observaciones. */
function hojaDelError(n: number, h: HojaDeError): string[] {
  const color = COLORES[h.tipo];
  const etiqueta = (t: string): Celda => ({ fondo: GRIS_CLARO, xml: p(r(t, { negrita: true, tam: 18 })) });
  const valor = (t: string, fondo?: string): Celda => ({ ...(fondo ? { fondo } : {}), xml: p(t ? r(t, { tam: 18 }) : '', { letra: { tam: 18 } }) });
  const filas = [
    { celdas: [etiqueta('Nº Secuencia medidor'), valor(h.secuencia)] },
    { celdas: [etiqueta('N° Cuenta'), valor(h.cuenta)] },
    ...(h.medidor ? [{ celdas: [etiqueta('N° Medidor'), valor(h.medidor)] }] : []),
    { celdas: [etiqueta('Tipo de error'), valor(TIPOS_ERROR[h.tipo], color.fondo)] },
    { celdas: [etiqueta('Ordenativo/s'), valor(h.ordenativos)] },
    { celdas: [etiqueta('Detalle'), valor(h.detalle)] },
  ];
  const descripcion = `Error ${n + 1}: ${TIPOS_ERROR[h.tipo]}${h.secuencia ? `, secuencia ${h.secuencia}` : ''}`;
  return [
    tabla([2200, 8006], filas),
    p(r('Foto:', { negrita: true }), { antes: 160, despues: 80 }),
    // El recuadro punteado: con las fotos, o vacio para pegarla (5600 twips de alto, como el ejemplo; crece con la foto).
    tabla([ANCHO], [{ alto: 5600, celdas: [{ punteada: true, xml: h.renglones.length ? fotosDeLaHoja(n, h.renglones, descripcion) : p('', { centrado: true }) }] }]),
    p(r('Observaciones: ', { negrita: true }) + r(h.observaciones || '-'), { antes: 120, despues: 100 }),
  ];
}

/** El cuerpo del documento. hojas: las del detalle, en orden (ya agrupadas por tipo). */
function cuerpo(a: Auditoria, o: OpcionesAuditoria, hojas: HojaDeError[]): string {
  const x: string[] = [];
  const periodo = o.periodo.trim().toUpperCase();
  const pasa = excedido(a, o.maximo);
  const resultado = resultadoDe(a, o.maximo);

  // La banda del titulo.
  x.push(tabla([ANCHO], [{ celdas: [{ fondo: GRIS, xml: p(r(`AUDITORIAS INTERNAS PERIODO ${periodo}`, { negrita: true, tam: 24 }), { centrado: true }) }] }]), separador());

  // La grilla del lector y la auditoria.
  const anchos = [900, 1900, 1000, 1200, 900, 900, 1300, 1100, 1006];
  const titulos = ['LEGAJO', 'APELLIDO Y NOMBRES', 'DISTRIBUIDORA', 'Fecha realizada', 'Ruta', 'Muestra', 'Fecha Auditoría', '%', 'CANT'];
  const valores: [string, boolean][] = [
    [a.legajoEmpresa, true], [a.nombre, true], [a.legajoDistribuidora, false], [a.fechaLectura, false], [a.ruta, false], [String(a.muestra), false],
    [a.fechaAuditoria, false], [porcentajeTexto(a.porcentaje), true], [String(multables(a)), false],
  ];
  x.push(
    tabla(anchos, [
      { celdas: titulos.map((t) => ({ fondo: AMARILLO, xml: p(r(t, { negrita: true, tam: 16 }), { centrado: true }) })) },
      { celdas: valores.map(([v, negrita], i) => ({ ...(i === 7 ? { fondo: pasa ? NARANJA : VERDE_CLARO } : {}), xml: p(r(v, { negrita, tam: 17 }), { centrado: true }) })) },
    ]),
    separador(),
  );

  // Los errores: cuantos y que.
  // Por clase: una banda de su color con el total y debajo sus renglones, como vienen en el Excel; los multables
  // primero y despues los NO MULTABLES, con su banda aparte.
  const fila = (cantidad: string, texto: string): { celdas: Celda[] } => ({ celdas: [cantidad, texto].map((v) => ({ xml: p(r(v, { tam: 18 }), { centrado: true }) })) });
  const grupo = (multable: boolean): { celdas: Celda[] }[] =>
    ORDEN_TIPOS.flatMap((tipo) => {
      const deLaClase = a.errores.filter((e) => e.tipo === tipo && e.multable === multable);
      if (!deLaClase.length) return [];
      const n = deLaClase.reduce((s, e) => s + e.cantidad, 0);
      const banda: Celda = { columnas: 2, fondo: COLORES[tipo].fondo, xml: p(r(`${CLASES[tipo]}${multable ? '' : ' · NO MULTABLES'}: ${n}${tipo === 'lectura' ? (n === 1 ? ' caso' : ' casos') : ''}`, { negrita: true, tam: 18, color: COLORES[tipo].texto })) };
      // Un error de lectura no tiene ordenativo: solo cuantos casos (el usuario, 2026-12-24); lo que diga el Excel va en el detalle.
      if (tipo === 'lectura') return [{ celdas: [banda] }];
      return [
        { celdas: [banda] },
        ...deLaClase.map((e) => {
          const caso = codigosDelCaso(a, e);
          // Solo el ordenativo ("31"): la banda ya dice el tipo y si no es multable (el usuario, 2026-12-24: "sino es redundante").
          return fila(String(e.cantidad), `${sinElTipo(e.texto)}${caso.length ? ` (${nombreDelCaso(caso).toLowerCase()}, mismo medidor)` : ''}`);
        }),
      ];
    });
  const filasErrores = !a.errores.length
    ? [fila('0', 'Sin errores')]
    : [...(a.errores.some((e) => e.multable) ? grupo(true) : [fila('0', 'Sin errores multables')]), ...grupo(false)];
  x.push(
    tabla([1500, 8706], [
      { celdas: ['Errores', 'Ordenativo'].map((t) => ({ fondo: GRIS, xml: p(r(t, { negrita: true, tam: 18 }), { centrado: true }) })) },
      ...filasErrores,
    ]),
  );

  // El texto y los datos.
  const del = o.rango.trim() ? ` del ${o.rango.trim()}` : '';
  x.push(
    p(`<w:r><w:br/></w:r>${r('Buen día, se informa Resultado de Auditorías ')}${r('INTERNAS', { negrita: true })}${r(' correspondiente a ')}${r(periodo, { negrita: true })}${r(del)}`, { despues: 100 }),
    p(r('Habiendo tomado conocimiento del resultado de la auditoría interna sobre trabajos efectuados por Ud., ponemos a disposición la información:'), { despues: 160 }),
    dato('Fecha de Lectura', a.fechaLectura),
    dato('Fecha Auditoría', a.fechaAuditoria),
    ...(o.auditor?.trim() ? [dato('Auditor', o.auditor.trim())] : []),
    dato('Ruta', a.ruta),
    dato('Cantidad de lecturas de la muestra', String(a.muestra)),
    // Los tres tipos, siempre (el usuario, 2026-12-24: "los tipos de errores son 3").
    dato('Error de omisión de ordenativos', String(sumaDe(a, 'omision'))),
    dato('Error de ordenativo mal informado', String(sumaDe(a, 'mal'))),
    dato('Error de Lectura', String(sumaDe(a, 'lectura'))),
  );
  // Con no multables, las dos cantidades y sus % por separado (el usuario, 2026-12-24).
  if (a.noMultables) {
    x.push(
      dato('Errores multables', `${multables(a)} (${porcentajeTexto(a.porcentaje)})`),
      dato('Errores NO MULTABLES', `${a.noMultables} (${porcentajeTexto(a.noMultables / a.muestra)}): NO SON MULTABLES, no cuentan para el porcentaje ni el resultado`),
    );
  }
  x.push(
    p(
      r('Porcentaje obtenido: ', { negrita: true }) +
        r(`${porcentajeTexto(a.porcentaje)}  -  `) +
        r('Porcentaje máximo permitido por el cliente: ', { negrita: true }) +
        r(`${maximoTexto(o.maximo)}  -  `) +
        r('Resultado ', { negrita: true }) +
        r(resultado, { negrita: true, color: pasa ? ROJO : VERDE, subrayado: true }),
      { antes: 100, despues: 100 },
    ),
  );

  // El detalle: un "ERROR N" por hoja (un medidor), agrupados por tipo: al empezar cada tipo, su banda.
  if (hojas.length) {
    x.push(p(r('DETALLE DE ERRORES', { negrita: true, tam: 30 }), { despues: 60, nuevaHoja: true }));
    // Los errores se numeran de a uno: la hoja de un caso doble lleva dos numeros ("ERRORES 3 y 4").
    const cuantos = (o: HojaDeError): number => Math.max(1, o.caso.length);
    let hechos = 0;
    hojas.forEach((h, n) => {
      const color = COLORES[h.tipo];
      const delTipo = hojas.filter((o) => o.tipo === h.tipo && o.multable === h.multable);
      const j = delTipo.indexOf(h);
      const antes = delTipo.slice(0, j).reduce((s, o) => s + cuantos(o), 0);
      const total = delTipo.reduce((s, o) => s + cuantos(o), 0);
      const numeros = (desde: number): string => enLista(Array.from({ length: cuantos(h) }, (_, k) => String(desde + k)));
      const nueva = n > 0;
      const no = h.multable ? '' : ' · NO MULTABLE';
      const noMultablesDelCaso = h.caso.filter((e) => !e.multable).map((e) => e.ordenativos);
      const multa = !h.multable ? 'mismo medidor' : noMultablesDelCaso.length ? `${noMultablesDelCaso.join('-')} NO MULTABLE` : 'se multa cada uno';
      const caso = h.caso.length ? ` · ${nombreDelCaso(h.caso.map((e) => e.ordenativos))}: ${multa}` : '';
      // Al empezar el tipo (los multables y los no multables, aparte), su banda (en la hoja de su primer error).
      if (j === 0) x.push(p(r(`${CLASES[h.tipo].toUpperCase()}${h.multable ? '' : ' · NO MULTABLES'} (${total})`, { negrita: true, tam: 22, color: color.texto }), { antes: 120, despues: 0, nuevaHoja: nueva, banda: { fondo: color.fondo, raya: color.texto } }));
      x.push(
        p(r(`${cuantos(h) > 1 ? 'ERRORES' : 'ERROR'} ${numeros(hechos + 1)}`, { negrita: true, tam: 28, color: AZUL }) + r(`   ${TIPOS_ERROR[h.tipo]} · ${numeros(antes + 1)} de ${total}${caso}${no}`, { negrita: true, tam: 20, color: color.texto }), {
          antes: 120,
          despues: 120,
          nuevaHoja: nueva && j > 0,
        }),
        ...hojaDelError(n, h),
      );
      hechos += cuantos(h);
    });
  }

  const sectPr = `<w:sectPr><w:headerReference w:type="default" r:id="rIdEncabezado"/><w:footerReference w:type="default" r:id="rIdPie"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="850" w:header="708" w:footer="708" w:gutter="0"/><w:cols w:space="720"/><w:docGrid w:linePitch="360"/></w:sectPr>`;
  return `<w:body>${x.join('')}${sectPr}</w:body>`;
}


/** El encabezado: el logo arriba a la derecha, flotante con ajuste "estrecho", con el tamano y la posicion del ejemplo. */
function encabezado(): string {
  const lado = 1254125;
  const logo = `<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251659264" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>5719776</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>-254524</wp:posOffset></wp:positionV><wp:extent cx="${lado}" cy="${lado}"/><wp:effectExtent l="0" t="0" r="3175" b="3175"/><wp:wrapTight wrapText="bothSides"><wp:wrapPolygon edited="0"><wp:start x="0" y="0"/><wp:lineTo x="0" y="21327"/><wp:lineTo x="21327" y="21327"/><wp:lineTo x="21327" y="0"/><wp:lineTo x="0" y="0"/></wp:wrapPolygon></wp:wrapTight><wp:docPr id="1" name="Logo" descr="Empresa contratista"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="logo.jpeg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${lado}" cy="${lado}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor>`;
  return `${XML}<w:hdr ${NS}><w:p><w:r><w:rPr><w:b/><w:bCs/><w:noProof/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:drawing>${logo}</w:drawing></w:r></w:p></w:hdr>`;
}

/** El pie: "Auditoría interna – Página N", gris y al medio. */
function pie(): string {
  const gris = '<w:rPr><w:color w:val="7F7F7F"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr>';
  const campo = (s: string): string => `<w:r>${gris}${s}</w:r>`;
  const contenido =
    campo('<w:t xml:space="preserve">Auditoría interna – Página </w:t>') +
    campo('<w:fldChar w:fldCharType="begin"/>') +
    campo('<w:instrText xml:space="preserve"> PAGE </w:instrText>') +
    campo('<w:fldChar w:fldCharType="separate"/>') +
    campo('<w:t>1</w:t>') +
    campo('<w:fldChar w:fldCharType="end"/>');
  return `${XML}<w:ftr ${NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${contenido}</w:p></w:ftr>`;
}

const ESTILOS = `${XML}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="es-AR" w:eastAsia="es-AR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="table" w:default="1" w:styleId="TablaNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;

const AJUSTES = `${XML}<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:defaultTabStop w:val="708"/><w:hyphenationZone w:val="425"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

const TIPOS = tiposDeContenido([['jpeg', 'image/jpeg']]);

/**
 * El XML de las partes del documento (sin el logo ni las fotos), por nombre: lo usan crearDocxAuditoria y las pruebas.
 * hojas: las del detalle (con las fotos de la auditoria); sin ellas, las de las filas del Excel, en blanco.
 */
export function partesAuditoria(a: Auditoria, o: OpcionesAuditoria, dadas: HojaDeError[] = hojasDelExcel(a)): Record<string, string> {
  const hojas = enOrden(dadas);
  const relaciones = hojas.flatMap((h, n) => h.renglones.flat().map((_, k) => `<Relationship Id="${relacionDeFoto(n, k)}" Type="${REL}/image" Target="${mediaDeFoto(n, k)}"/>`)).join('');
  return {
    '[Content_Types].xml': TIPOS,
    '_rels/.rels': RAIZ,
    'docProps/core.xml': propiedades(`Auditoría interna - ${a.nombre} - Ruta ${a.ruta} - ${a.fechaAuditoria}`),
    'docProps/app.xml': aplicacion('Informes de auditoría interna'),
    'word/document.xml': `${XML}<w:document ${NS}>${cuerpo(a, o, hojas)}</w:document>`,
    'word/styles.xml': ESTILOS,
    'word/settings.xml': AJUSTES,
    'word/header1.xml': encabezado(),
    'word/footer1.xml': pie(),
    'word/_rels/document.xml.rels': relacionesDelDocumento(relaciones),
    'word/_rels/header1.xml.rels': RELACIONES_ENCABEZADO,
  };
}

/** El .docx de una auditoria (Uint8Array), con las hojas del detalle (y sus fotos); sin ellas, las del Excel en blanco. */
export function crearDocxAuditoria(JSZip: JSZip, a: Auditoria, o: OpcionesAuditoria, dadas: HojaDeError[] = hojasDelExcel(a)): Promise<Uint8Array> {
  // Las fotos van por el lugar de su hoja: en el mismo orden que partesAuditoria.
  const hojas = enOrden(dadas);
  const imagenes = Object.fromEntries(hojas.flatMap((h, n) => h.renglones.flat().map((im, k) => [`word/${mediaDeFoto(n, k)}`, im.bytes])));
  return armarDocx(JSZip, partesAuditoria(a, o, hojas), imagenes);
}
