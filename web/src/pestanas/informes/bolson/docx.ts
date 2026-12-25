/*
 * El Word (.docx) de un lector, con el diseno de generar_informe_semanal.py
 * (A4 apaisado, margenes de 14 mm a los costados, 12 arriba y 15 abajo) y lo
 * que el usuario le cambio a mano en su informe de ejemplo (2026-10-06, el
 * Word de un lector retocado en Word): el logo de la empresa arriba a la derecha de cada
 * hoja, la banda del titulo, la grilla de datos del lector (con Elaborado por
 * y Fecha de emision), 1. el acumulado del anio (tabla y grafico de barras),
 * 2. los errores de la semana (titulo, banda y tabla juntos, con el
 * encabezado repetido en cada hoja) y la nota de los tipos de multa, y en
 * hojas aparte 3. Detalle y 4. Observaciones: un "Caso N" por caso con las
 * tablas del Excel del caso (las lecturas y los ordenativos, como las
 * capturas que pegaba el usuario: historial.ts) o, sin su Excel, un renglon
 * vacio para pegarlas (y, en Observaciones, el "* " de su comentario). Sin
 * importes: llegan un mes despues.
 *
 * El .docx se arma a mano (el XML de Word, en un zip hecho con JSZip; lo
 * comun con los de auditoria interna esta en ../docx.ts). Las medidas son las
 * del script (en puntos; Word las lleva en vigesimos de punto). La letra es
 * Arial, la Helvetica de Windows. El grafico llega como PNG (grafico.ts lo
 * dibuja en la pagina): Word no tiene un grafico de barras que se pueda
 * escribir asi de simple.
 *
 * Recibe JSZip (en la pagina, window.JSZip; en las pruebas, el de vendor/)
 * y lo que arma datos.ts; devuelve los bytes del .docx.
 */

import { aplicacion, armarDocx, esc, escAtributo, NS, propiedades, RAIZ, REL, relacionesDelDocumento, RELACIONES_ENCABEZADO, tiposDeContenido, XML } from '../docx';
import type { JSZip } from '../librerias';
import { MESES_CORTOS } from './datos';
import type { Datos, Informe } from './datos';
import { ALTO_GRAFICO_PT } from './grafico';
import type { TablaHistorial, TablasDeCaso } from './historial';

/** Puntos a vigesimos de punto (twips), la medida de Word. */
const tw = (pt: number): number => Math.round(pt * 20);
/** A4 apaisado, en twips, y los margenes del script (14 mm a los costados, 12 arriba y 15 abajo). */
const HOJA = { ancho: 16838, alto: 11906 };
const MARGEN = { izq: 794, der: 794, arriba: 680, abajo: 850 };
/** W del script: el ancho util (269 mm = 762,5 pt). */
const W = HOJA.ancho - MARGEN.izq - MARGEN.der;

const NAVY = '1F3A5F';
const MID = '3B5B85';
const GRAY = 'F2F4F7';
const LINE = 'C9CED6';
const CELESTE = 'DDEBF7';
const GRIS_TEXTO = '5B6573';
const BLANCO = 'FFFFFF';

/** Un estilo de letra del script: tamano, interlineado (leading), negrita y color. */
interface Estilo {
  tam: number;
  linea: number;
  negrita?: boolean;
  color?: string;
}

/** Los estilos de letra del script. */
const E: Record<'titulo' | 'sub' | 'seccion' | 'etiqueta' | 'valor' | 'celda' | 'celdaNegrita' | 'encabezado' | 'banda' | 'nota' | 'caso' | 'pie', Estilo> = {
  titulo: { tam: 18, linea: 22, negrita: true, color: BLANCO },
  sub: { tam: 9.5, linea: 12, color: 'DCE4F0' },
  seccion: { tam: 12, linea: 15, negrita: true, color: NAVY },
  etiqueta: { tam: 7.5, linea: 9, negrita: true, color: GRIS_TEXTO },
  valor: { tam: 9, linea: 11 },
  celda: { tam: 7, linea: 8.5 },
  celdaNegrita: { tam: 7.5, linea: 9, negrita: true },
  encabezado: { tam: 7, linea: 8.5, negrita: true, color: BLANCO },
  banda: { tam: 9.5, linea: 12, negrita: true, color: BLANCO },
  nota: { tam: 6.5, linea: 8, color: GRIS_TEXTO },
  caso: { tam: 10, linea: 12, negrita: true, color: NAVY },
  pie: { tam: 7.5, linea: 9, color: GRIS_TEXTO },
};

/** La tabla de la semana: titulo y ancho relativo (del ancho util, como en el script: suman 0,935 y va centrada). */
const COLUMNAS: [string, number][] = [
  ['Fecha penal', 0.058], ['Fecha error', 0.055], ['Cuenta', 0.062], ['Ruta', 0.043], ['Ciclo', 0.033],
  ['Tipo de multa / Detalle', 0.115], ['Est. inform.', 0.048], ['Ord.', 0.028], ['Fecha post', 0.055],
  ['Est. post', 0.048], ['Medidor', 0.085], ['Observación', 0.12], ['Dirección', 0.11], ['Placa', 0.075],
];

/** Un trozo de texto con su letra; cada \n es un salto de renglon (el <br/> del script) y cada \t, una tabulacion. */
function texto(s: string, estilo: Estilo, negrita = estilo.negrita): string {
  const rpr = `${negrita ? '<w:b/><w:bCs/>' : ''}${estilo.color ? `<w:color w:val="${estilo.color}"/>` : ''}<w:sz w:val="${estilo.tam * 2}"/><w:szCs w:val="${estilo.tam * 2}"/>`;
  const renglon = (l: string): string => l.split('\t').map((t, i) => `${i ? '<w:tab/>' : ''}${t ? `<w:t xml:space="preserve">${esc(t)}</w:t>` : ''}`).join('');
  const partes = String(s).split('\n').map((l, i) => `${i ? '<w:br/>' : ''}${renglon(l)}`);
  return `<w:r><w:rPr>${rpr}</w:rPr>${partes.join('')}</w:r>`;
}

/** Un parrafo: interlineado exacto (el leading del script), espacio antes y despues, y "conservar con el siguiente". */
function parrafo(contenido: string, { linea = 0, antes = 0, despues = 0, siguiente = false, extra = '', sangria = 0 }: { linea?: number; antes?: number; despues?: number; siguiente?: boolean; extra?: string; sangria?: number } = {}): string {
  const espacio = linea ? `w:line="${tw(linea)}" w:lineRule="exact"` : 'w:line="240" w:lineRule="auto"';
  const ind = sangria ? `<w:ind w:left="${tw(sangria)}" w:right="${tw(sangria)}"/>` : '';
  return `<w:p><w:pPr>${siguiente ? '<w:keepNext/>' : ''}${extra}<w:spacing w:before="${tw(antes)}" w:after="${tw(despues)}" ${espacio}/>${ind}<w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>${contenido}</w:p>`;
}

/** Un renglon vacio de letra normal (9 pt, interlineado sencillo): donde el usuario pega una captura. */
const lugar = (): string => '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:p>';

/** Un Spacer del script: un renglon vacio de ese alto. */
const espacio = (pt: number, siguiente = false): string => parrafo('', { linea: pt, siguiente });

/** El texto de una celda con el estilo del script. */
const enCelda = (s: string, estilo: Estilo, siguiente = false): string => parrafo(texto(s, estilo), { linea: estilo.linea, siguiente });

const borde = (lado: string, pt: number, color: string): string => (pt ? `<w:${lado} w:val="single" w:sz="${Math.max(2, Math.round(pt * 8))}" w:space="0" w:color="${color}"/>` : `<w:${lado} w:val="nil"/>`);
const bordes = (pt: number, color: string): string => ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((l) => borde(l, pt, color)).join('');
/** Margenes de celda (el padding del script), en puntos. */
interface Margen {
  arriba: number;
  izq: number;
  abajo: number;
  der: number;
}
const margenes = (etiqueta: string, { arriba, izq, abajo, der }: Margen): string =>
  `<w:${etiqueta}><w:top w:w="${tw(arriba)}" w:type="dxa"/><w:left w:w="${tw(izq)}" w:type="dxa"/><w:bottom w:w="${tw(abajo)}" w:type="dxa"/><w:right w:w="${tw(der)}" w:type="dxa"/></w:${etiqueta}>`;

/** Los margenes de celda con los de reportlab por defecto (3 arriba y abajo, 6 a los costados). */
const conDefecto = (m: Partial<Margen>): Margen => ({ arriba: 3, izq: 6, abajo: 3, der: 6, ...m });

/**
 * Una tabla de ancho fijo. filas: { celdas: [{ xml, fondo?, margen?, arriba? }],
 * encabezado? (se repite en cada hoja), alto? (exacto, en puntos) }.
 *
 * Word suma el grosor de cada borde horizontal al alto de las filas (reportlab
 * no): se descuenta del margen de abajo de cada fila y del de arriba de la
 * primera (y de la celda con su propia linea arriba, las firmas), asi la tabla
 * mide lo mismo que en el script.
 */
interface Celda {
  xml: string;
  fondo?: string | undefined;
  margen?: Partial<Margen>;
  /** Una linea propia arriba (pt y color). */
  arriba?: { pt: number; color: string };
}

interface Fila {
  celdas: Celda[];
  /** Se repite arriba en cada hoja. */
  encabezado?: boolean;
  /** Alto exacto, en puntos. */
  alto?: number;
}

function tabla({ anchos, filas, linea = 0, color = LINE, margen = {}, centrada = false }: { anchos: number[]; filas: Fila[]; linea?: number; color?: string; margen?: Partial<Margen>; centrada?: boolean }): string {
  const total = anchos.reduce((a, b) => a + b, 0);
  const base = conDefecto(margen);
  const tblPr = `<w:tblPr><w:tblW w:w="${total}" w:type="dxa"/>${centrada ? '<w:jc w:val="center"/>' : ''}<w:tblBorders>${bordes(linea, color)}</w:tblBorders><w:tblLayout w:type="fixed"/>${margenes('tblCellMar', { ...base, abajo: Math.max(0, base.abajo - linea) })}</w:tblPr>`;
  const grilla = `<w:tblGrid>${anchos.map((a) => `<w:gridCol w:w="${a}"/>`).join('')}</w:tblGrid>`;
  const xmlFilas = filas.map((f, nFila) => {
    const trPr = `<w:trPr><w:cantSplit/>${f.alto ? `<w:trHeight w:val="${tw(f.alto)}" w:hRule="exact"/>` : ''}${f.encabezado ? '<w:tblHeader/>' : ''}</w:trPr>`;
    const celdas = f.celdas.map((c, i) => {
      const tcBorders = c.arriba ? `<w:tcBorders>${borde('top', c.arriba.pt, c.arriba.color)}</w:tcBorders>` : '';
      const shd = c.fondo ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fondo}"/>` : '';
      const m = conDefecto({ ...margen, ...c.margen });
      const restar = (nFila === 0 ? linea : 0) + (c.arriba ? c.arriba.pt : 0);
      const tcMar = c.margen || restar ? margenes('tcMar', { ...m, arriba: Math.max(0, m.arriba - restar), abajo: Math.max(0, m.abajo - linea) }) : '';
      return `<w:tc><w:tcPr><w:tcW w:w="${anchos[i] ?? 0}" w:type="dxa"/>${tcBorders}${shd}${tcMar}</w:tcPr>${c.xml}</w:tc>`;
    });
    return `<w:tr>${trPr}${celdas.join('')}</w:tr>`;
  });
  return `<w:tbl>${tblPr}${grilla}${xmlFilas.join('')}</w:tbl>`;
}

/** Reparte un ancho en partes (fracciones) que suman exacto. */
function repartir(total: number, fracciones: number[]): number[] {
  const suma = fracciones.reduce((a, b) => a + b, 0);
  let acumulado = 0;
  let previo = 0;
  return fracciones.map((f) => {
    acumulado += f;
    const hasta = Math.round((acumulado / suma) * total);
    const ancho = hasta - previo;
    previo = hasta;
    return ancho;
  });
}

/** El grafico, como imagen en su renglon (alto del Drawing del script: 82 pt). */
function imagen(idRelacion: string, descripcion: string): string {
  const cx = W * 635;
  const cy = Math.round(ALTO_GRAFICO_PT * 12700);
  return parrafo(
    `<w:r><w:rPr><w:noProof/><w:sz w:val="2"/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Grafico" descr="${escAtributo(descripcion)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="grafico.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${idRelacion}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`,
  );
}

/** La letra de las tablas del Excel de cada caso: chica, para que las ~18 columnas de las lecturas entren a lo ancho. */
const TAM_DETALLE = 6.5;
const TAM_OBSERVACIONES = 7;
/** Como en sus capturas de Excel: titulos en gris, negrita y cursiva; la lectura del error en amarillo; el consumo en rojo. */
const GRIS_EXCEL = '8C8C8C';
const AMARILLO = 'FFFF00';
const ROJO = 'FF0000';
const LINEA_EXCEL = '7F7F7F';

/** El texto de una celda de esas tablas (alineado; Word pide jc despues de spacing). */
function celdaExcel(s: string, tam: number, { negrita = false, cursiva = false, color = '', alinear = 'left' }: { negrita?: boolean; cursiva?: boolean; color?: string; alinear?: 'left' | 'center' | 'right' }, siguiente: boolean): string {
  const rpr = `${negrita ? '<w:b/><w:bCs/>' : ''}${cursiva ? '<w:i/><w:iCs/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}<w:sz w:val="${tam * 2}"/><w:szCs w:val="${tam * 2}"/>`;
  const run = s ? `<w:r><w:rPr>${rpr}</w:rPr><w:t xml:space="preserve">${esc(s)}</w:t></w:r>` : '';
  return `<w:p><w:pPr>${siguiente ? '<w:keepNext/>' : ''}<w:spacing w:before="0" w:after="0" w:line="${tw(tam + 1.6)}" w:lineRule="exact"/><w:jc w:val="${alinear}"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>${run}</w:p>`;
}

/** El ancho de cada letra de Arial (milesimos del tamano de la letra), para que las columnas midan lo que su texto. */
const ARIAL: Record<string, number> = {
  ...Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c, i) => [c, [667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611][i] ?? 667])),
  ...Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz'].map((c, i) => [c, [556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500][i] ?? 556])),
  ' ': 278, '.': 278, ',': 278, ':': 278, ';': 278, '/': 278, '-': 333, '(': 333, ')': 333, '°': 400, '*': 389, "'": 191, '"': 355,
};
/** El ancho de un texto en puntos (la negrita, un 8 % mas ancha). */
function anchoTexto(s: string, tam: number, negrita: boolean): number {
  let milesimos = 0;
  for (const c of s.normalize('NFD').replace(/[̀-ͯ]/g, '')) milesimos += ARIAL[c] ?? 556;
  return (milesimos / 1000) * tam * (negrita ? 1.08 : 1);
}
/** Lo que no se corta de un texto: entero si no tiene letras o es corto (numeros, fechas, codigos); si no, su palabra mas larga. */
const sinCortar = (s: string): string => (!/[a-zñ]/i.test(s) || s.length <= 10 ? s : s.split(/\s+/).reduce((a, p) => (p.length > a.length ? p : a), ''));

/**
 * Los anchos de una tabla del Excel de un caso (en twips): cada columna, por
 * lo menos lo que no se corta (numeros, fechas, palabras: asi nada se parte
 * al medio, como "Cicl-o"); lo que sobra, a las columnas de textos largos
 * (Lector, Cliente...), hasta su texto entero. llenar: a todo el ancho (las
 * lecturas, como sus capturas); si no, de su ancho.
 */
export function anchosDelExcel(t: TablaHistorial, tam: number, llenar: boolean, total = W): number[] {
  // Con 4 pt de margenes, el borde y un poco de aire (Word corta antes de llegar justo al borde).
  const pt = (s: string, negrita: boolean): number => anchoTexto(s, tam, negrita) + 6;
  // Los titulos se cortan entre palabras ("Consulta / Lect. Ant."): para el ancho entero, hasta su palabra mas larga o 12 letras.
  const titulo = (s: string): string => (s.length > 12 ? sinCortar(s).padEnd(12, 'n') : s);
  const minimo = t.titulos.map((c, i) => Math.max(pt(sinCortar(c.texto), true), ...t.filas.map((f) => pt(sinCortar(f[i]?.texto ?? ''), Boolean(f[i]?.negrita)))));
  const entero = t.titulos.map((c, i) => Math.max(minimo[i] ?? 0, pt(titulo(c.texto), true), ...t.filas.map((f) => pt(f[i]?.texto ?? '', Boolean(f[i]?.negrita)))));
  const disponible = total / 20;
  const sumaMin = minimo.reduce((a, b) => a + b, 0);
  const sumaEntero = entero.reduce((a, b) => a + b, 0);
  let anchos: number[];
  if (sumaEntero <= disponible) anchos = llenar ? entero.map((e) => (e * disponible) / sumaEntero) : entero;
  else if (sumaMin >= disponible) anchos = minimo.map((m) => (m * disponible) / sumaMin);
  else {
    const falta = entero.map((e, i) => e - (minimo[i] ?? 0));
    const sumaFalta = falta.reduce((a, b) => a + b, 0);
    anchos = minimo.map((m, i) => m + ((falta[i] ?? 0) * (disponible - sumaMin)) / sumaFalta);
  }
  const enTwips = anchos.map((a) => tw(a));
  const suma = enTwips.reduce((a, b) => a + b, 0);
  return suma > total || llenar ? repartir(total, enTwips) : enTwips;
}

/** Una tabla del Excel de un caso (historial.ts), con los anchos de anchosDelExcel. */
function tablaDelExcel(t: TablaHistorial, tam: number, llenar: boolean): string {
  const anchos = anchosDelExcel(t, tam, llenar);
  const n = t.filas.length;
  return tabla({
    anchos,
    linea: 0.5,
    color: LINEA_EXCEL,
    margen: { arriba: 1, abajo: 1, izq: 2, der: 2 },
    filas: [
      { encabezado: true, celdas: t.titulos.map((c) => ({ fondo: GRIS_EXCEL, xml: celdaExcel(c.texto, tam, { negrita: true, cursiva: true, color: c.rojo ? ROJO : '', alinear: 'center' }, true) })) },
      ...t.filas.map((f, r) => ({
        celdas: f.map((c) => ({
          fondo: c.amarillo ? AMARILLO : undefined,
          xml: celdaExcel(c.texto, tam, { negrita: Boolean(c.negrita), color: c.rojo ? ROJO : '', alinear: c.derecha ? 'right' : 'left' }, r < n - 1),
        })),
      })),
    ],
  });
}

/** El cuerpo del documento (word/document.xml, sin el encabezado XML). */
function cuerpo(datos: Datos, informe: Informe, opciones: OpcionesBolson = {}): string {
  const elaboradoPor = opciones.elaboradoPor ?? '';
  const { solapa, meses } = datos;
  const p: string[] = [];

  // La banda del titulo: una sola celda (el script usa dos filas: 12 arriba, el titulo, 3 entre los dos, el subtitulo y 12 abajo).
  p.push(
    tabla({
      anchos: [W],
      margen: { izq: 12, arriba: 12, abajo: 12 },
      filas: [
        {
          celdas: [
            {
              fondo: NAVY,
              xml:
                enCelda('Informe de errores de bolsón', E.titulo) +
                parrafo(texto('Empresa contratista · Unidad de negocio Lecturas', E.sub), { linea: E.sub.linea, antes: 3 }),
            },
          ],
        },
      ],
    }),
    espacio(8),
  );

  // Los datos del lector: 4 columnas, etiqueta arriba y valor abajo.
  const campos: [string, string][] = [
    ['Lector', informe.nombre], ['Legajo distribuidora', informe.legajo], ['Convenio', informe.convenio], ['Periodo', solapa],
    ['Penalizaciones del', informe.penalizaciones], ['Total de errores', String(informe.casos.length)], ['Elaborado por', elaboradoPor.trim()],
    ['Fecha de emisión', datos.emision],
  ];
  const cuarto = repartir(W, [1, 1, 1, 1]);
  const celdaCampo = (c: [string, string]): Celda => ({ xml: enCelda(c[0].toUpperCase(), E.etiqueta) + enCelda(c[1], E.valor) });
  p.push(
    tabla({
      anchos: cuarto,
      linea: 0.5,
      margen: { izq: 5, arriba: 3, abajo: 4 },
      filas: [{ celdas: campos.slice(0, 4).map(celdaCampo) }, { celdas: campos.slice(4).map(celdaCampo) }],
    }),
  );

  // 1. El acumulado del anio: la tabla y el grafico; de un lector sin legajo no se sabe: guiones y sin grafico.
  const { acumulado, total } = informe;
  p.push(parrafo(texto(`1. Acumulado de errores de bolsón ${informe.anio}`, E.seccion), { linea: E.seccion.linea, antes: 10, despues: 4, siguiente: true }));
  const anchosAnual = repartir(W, [0.1, ...meses.map(() => 0.8 / meses.length), 0.1]);
  p.push(
    tabla({
      anchos: anchosAnual,
      linea: 0.5,
      filas: [
        { celdas: ['Período', ...meses.map((_, i) => MESES_CORTOS[i] ?? ''), 'Total'].map((t) => ({ fondo: NAVY, xml: enCelda(t, E.encabezado, true) })) },
        {
          celdas: [
            { xml: enCelda('Errores', E.celdaNegrita) },
            ...meses.map((_, i) => ({ xml: enCelda(String(acumulado?.[i] ?? '-'), E.celda) })),
            { fondo: CELESTE, xml: parrafo(texto(String(total ?? '-'), E.celda, true), { linea: E.celda.linea }) },
          ],
        },
      ],
    }),
    espacio(4),
    acumulado ? imagen('rIdGrafico', `Errores por mes: ${meses.map((m, i) => `${m} ${acumulado[i] ?? 0}`).join(', ')}.`) : '',
  );

  // 2. Los errores de la semana: titulo, banda y tabla juntos (el KeepTogether del script).
  const n = informe.casos.length;
  p.push(
    parrafo(texto('2. Errores de la semana', E.seccion), { linea: E.seccion.linea, antes: 10, despues: 4, siguiente: true }),
    tabla({
      anchos: [W],
      margen: { izq: 8, arriba: 4, abajo: 5 },
      filas: [{ celdas: [{ fondo: NAVY, xml: enCelda(`${informe.nombre} · legajo ${informe.legajo} · ${n} caso(s)`, E.banda, true) }] }],
    }),
    espacio(2, true),
  );
  const anchosCasos = COLUMNAS.map((c) => Math.round(W * c[1]));
  const filaCaso = (c: Informe['casos'][number], i: number): Fila => {
    const ultima = i === n - 1;
    const celda = (s: string): string => enCelda(s, E.celda, !ultima);
    return {
      celdas: [
        celda(c.fechaPenal), celda(c.fechaError), celda(c.cuenta), celda(c.ruta), celda(c.ciclo),
        parrafo(texto(c.tipoMulta, E.celda, true) + texto(`\n${c.detalleMulta}`, E.celda), { linea: E.celda.linea, siguiente: !ultima }),
        celda(c.estadoErr), celda(c.ordenatErr), celda(c.fechaPost), celda(c.estadoPost), celda(c.medidor), celda(c.observacion),
        celda(`${c.direccion}\n${c.partido}`), celda(c.placa),
      ].map((xml) => ({ xml, fondo: i % 2 ? GRAY : undefined })),
    };
  };
  p.push(
    tabla({
      anchos: anchosCasos,
      linea: 0.4,
      centrada: true,
      margen: { arriba: 2.5, abajo: 2.5, izq: 3, der: 3 },
      filas: [{ encabezado: true, celdas: COLUMNAS.map(([t]) => ({ fondo: MID, xml: enCelda(t, E.encabezado, true) })) }, ...informe.casos.map(filaCaso)],
    }),
    espacio(8),
  );

  // La nota de los tipos de multa del lector, debajo de la tabla (en el ejemplo, "Tipos de multa: Observacion mal informada · Error de lectura").
  if (informe.tipos.length) p.push(parrafo(texto(`Tipos de multa: ${informe.tipos.join(' · ')}`, E.nota), { linea: E.nota.linea }));

  // 3. Detalle y 4. Observaciones, cada una en su hoja: las tablas del Excel de cada caso (historial.ts) o, sin su
  // Excel, un renglon vacio donde el usuario pega la captura. Debajo de cada Observacion, el "* " de su comentario.
  const tituloHoja = (t: string): string => parrafo(texto(t, E.seccion), { linea: E.seccion.linea, despues: 4, siguiente: true, extra: '<w:pageBreakBefore/>' });
  const tituloCaso = (i: number): string => parrafo(texto(`Caso ${i + 1}`, E.caso), { linea: E.caso.linea, antes: i ? 12 : 6, despues: 3, siguiente: true });
  const tablas = opciones.casos ?? [];
  p.push(tituloHoja('3. Detalle'));
  informe.casos.forEach((_, i) => {
    const t = tablas[i];
    p.push(tituloCaso(i), t ? tablaDelExcel(t.detalle, TAM_DETALLE, true) : lugar());
  });
  p.push(tituloHoja('4. Observaciones'));
  informe.casos.forEach((_, i) => {
    const t = tablas[i];
    const obs = t?.observaciones;
    p.push(tituloCaso(i), obs ? tablaDelExcel(obs, TAM_OBSERVACIONES, false) : t ? parrafo(texto('El Excel del caso no tiene ordenativos.', E.nota), { linea: E.nota.linea }) : lugar());
    p.push(parrafo(texto('* ', E.valor), { linea: E.valor.linea, antes: 4 }));
  });

  const sectPr = `<w:sectPr><w:headerReference w:type="default" r:id="rIdEncabezado"/><w:footerReference w:type="default" r:id="rIdPie"/><w:pgSz w:w="${HOJA.ancho}" w:h="${HOJA.alto}" w:orient="landscape"/><w:pgMar w:top="${MARGEN.arriba}" w:right="${MARGEN.der}" w:bottom="${MARGEN.abajo}" w:left="${MARGEN.izq}" w:header="340" w:footer="446" w:gutter="0"/></w:sectPr>`;
  return `<w:body>${p.join('')}${sectPr}</w:body>`;
}


/**
 * El encabezado de cada hoja: el logo de la empresa arriba a la derecha, flotante y
 * con el ajuste "estrecho", con el tamano y la posicion que le dio el usuario
 * en su ejemplo. Por el ajuste, lo que ocupa todo el ancho (la banda del
 * titulo, una tabla que sigue en otra hoja) baja hasta debajo del logo y un
 * titulo corto queda a su izquierda, como en el ejemplo.
 */
function encabezado(): string {
  const ancho = 1113790;
  const alto = 942975;
  const logo = `<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251659264" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>8914485</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>-193675</wp:posOffset></wp:positionV><wp:extent cx="${ancho}" cy="${alto}"/><wp:effectExtent l="0" t="0" r="0" b="9525"/><wp:wrapTight wrapText="bothSides"><wp:wrapPolygon edited="0"><wp:start x="0" y="0"/><wp:lineTo x="0" y="21382"/><wp:lineTo x="21058" y="21382"/><wp:lineTo x="21058" y="0"/><wp:lineTo x="0" y="0"/></wp:wrapPolygon></wp:wrapTight><wp:docPr id="2" name="Logo" descr="Empresa contratista"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="2" name="logo.jpeg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${ancho}" cy="${alto}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor>`;
  return `${XML}<w:hdr ${NS}>${parrafo(`<w:r><w:rPr><w:noProof/><w:sz w:val="2"/></w:rPr><w:drawing>${logo}</w:drawing></w:r>`)}</w:hdr>`;
}

/** El pie de cada hoja: el texto del script a la izquierda y "Pagina N" a la derecha. */
function pie(solapa: string): string {
  const campo = (s: string): string => `<w:r><w:rPr><w:color w:val="${E.pie.color}"/><w:sz w:val="15"/><w:szCs w:val="15"/></w:rPr>${s}</w:r>`;
  const contenido =
    texto(`Empresa contratista - Lecturas | Informe de errores de bolsón | ${solapa}`, E.pie) +
    campo('<w:tab/>') +
    texto('Página ', E.pie) +
    campo('<w:fldChar w:fldCharType="begin"/>') +
    campo('<w:instrText xml:space="preserve"> PAGE </w:instrText>') +
    campo('<w:fldChar w:fldCharType="separate"/>') +
    campo('<w:t>1</w:t>') +
    campo('<w:fldChar w:fldCharType="end"/>');
  return `${XML}<w:ftr ${NS}>${parrafo(contenido, { linea: E.pie.linea, extra: `<w:tabs><w:tab w:val="right" w:pos="${W}"/></w:tabs>` })}</w:ftr>`;
}

const ESTILOS = `${XML}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:lang w:val="es-AR" w:eastAsia="es-AR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="table" w:default="1" w:styleId="TablaNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;

const AJUSTES = `${XML}<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:defaultTabStop w:val="708"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

const TIPOS = tiposDeContenido([
  ['png', 'image/png'],
  ['jpeg', 'image/jpeg'],
]);
const RELACIONES = relacionesDelDocumento(`<Relationship Id="rIdGrafico" Type="${REL}/image" Target="media/grafico.png"/>`);

/** Lo que se escribe en la pantalla: quien lo elabora (vacio, la celda queda en blanco), y las tablas del Excel de cada caso. */
export interface OpcionesBolson {
  elaboradoPor?: string;
  /** Por caso (en el orden de informe.casos): sus tablas, o null si no esta su Excel (queda el renglon para pegar). */
  casos?: (TablasDeCaso | null)[];
}

/**
 * El XML de las partes del documento (sin las imagenes), por nombre: lo usan
 * crearDocx y las pruebas. opciones: { elaboradoPor } (lo que se escribio en la
 * pantalla; vacio, la celda queda en blanco).
 */
export function partesDelDocx(datos: Datos, informe: Informe, opciones: OpcionesBolson = {}): Record<string, string> {
  return {
    '[Content_Types].xml': TIPOS,
    '_rels/.rels': RAIZ,
    'docProps/core.xml': propiedades(`Informe de errores de bolsón - ${informe.nombre} - ${datos.solapa}`),
    'docProps/app.xml': aplicacion('Informes de errores de bolsón'),
    'word/document.xml': `${XML}<w:document ${NS}>${cuerpo(datos, informe, opciones)}</w:document>`,
    'word/styles.xml': ESTILOS,
    'word/settings.xml': AJUSTES,
    'word/header1.xml': encabezado(),
    'word/footer1.xml': pie(datos.solapa),
    'word/_rels/document.xml.rels': RELACIONES,
    'word/_rels/header1.xml.rels': RELACIONES_ENCABEZADO,
  };
}

/** El .docx de un lector (Uint8Array). grafico: el PNG de sus errores por mes (grafico.ts); opciones: las de partesDelDocx. */
export function crearDocx(JSZip: JSZip, datos: Datos, informe: Informe, grafico: Uint8Array, opciones: OpcionesBolson = {}): Promise<Uint8Array> {
  return armarDocx(JSZip, partesDelDocx(datos, informe, opciones), { 'word/media/grafico.png': grafico });
}
