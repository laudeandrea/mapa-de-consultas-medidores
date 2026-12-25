import { fechaVisible } from '@visualizador/shared/reglas/fechas';

/*
 * Planilla de Excel (.xlsx) armada a mano, sin dependencias (como el PDF en
 * pdf.ts): un .xlsx es un zip con unos XML adentro. Una sola hoja con:
 *
 *   fila 1   quien la bajo y cuando (como la primera linea del CSV)
 *   fila 2   los titulos de las columnas, en negrita, con los filtros de Excel
 *            y fija al desplazarse
 *   fila 3.. los datos: las fechas como fechas de Excel (se pueden filtrar y
 *            ordenar como fechas), los numeros de las columnas numericas como
 *            numeros y todo lo demas como texto (la placa, los codigos "06" y
 *            los numeros de medidor largos no se deforman).
 *
 * El zip se comprime con CompressionStream (deflate), que tienen los
 * navegadores de hoy; si no esta, se guarda sin comprimir (pesa mas, pero abre
 * igual). Todo se arma en el navegador: nada sale de la maquina.
 */

export interface ColumnaXlsx {
  titulo: string;
  /** Ancho en pantalla (px), para el de la columna en Excel. */
  ancho?: number;
  /** Columna de numeros: los valores que son numeros van como numeros. */
  num?: boolean;
}

export interface PlanillaXlsx {
  hoja: string;
  marca: string;
  columnas: ColumnaXlsx[];
  filas: string[][];
}

const enc = new TextEncoder();

// ---------------------------------------------------------------- celdas

const xml = (s: string): string =>
  s
    // Excel no acepta caracteres de control en el XML.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** A, B, ..., Z, AA, AB... */
function letra(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Dia (y hora) como numero de serie de Excel: dias desde el 30/12/1899. */
function serie(y: number, m: number, d: number, h = 0, mi = 0): number {
  return Date.UTC(y, m - 1, d, h, mi) / 86_400_000 + 25_569;
}

/** "22/09/2026 13:55", "22/09/2026" o un ISO -> numero de serie y si tiene hora; null si no es una fecha. */
function fecha(v: string): { n: number; hora: boolean } | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(v) && !/^\d{2}\/\d{2}\/\d{4}/.test(v)) return null;
  // Un ISO se pasa a la hora argentina, como se ve en pantalla.
  const t = /^\d{4}-/.test(v) ? fechaVisible(v) : v;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2}))?$/.exec(t.trim());
  if (!m) return null;
  const [, d, mes, y, h, mi] = m;
  if (Number(mes) < 1 || Number(mes) > 12 || Number(d) < 1 || Number(d) > 31) return null;
  return { n: serie(Number(y), Number(mes), Number(d), Number(h ?? 0), Number(mi ?? 0)), hora: h !== undefined };
}

/**
 * El valor como numero si es un numero "de verdad" ("-34.657", "12,5", "-3"); si no, null. El punto es siempre el
 * decimal: los valores llegan crudos, sin puntos de miles (una coordenada con 3 decimales salia multiplicada por mil).
 */
function numero(v: string): number | null {
  const t = v.trim();
  if (t.length > 15) return null;
  let s: string;
  if (/^-?\d+(,\d+)?$/.test(t)) s = t.replace(',', '.');
  else if (/^-?\d+\.\d+$/.test(t)) s = t;
  else return null;
  // Un cero adelante es un codigo ("06"), no un numero.
  if (/^-?0\d/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// Estilos (styles.xml): 0 normal, 1 titulo, 2 fecha y hora, 3 la marca, 4 fecha.
const S_TITULO = 1;
const S_FECHA_HORA = 2;
const S_MARCA = 3;
const S_FECHA = 4;

function celda(ref: string, v: string, num: boolean): string {
  if (v === '') return '';
  const f = fecha(v);
  if (f) return `<c r="${ref}" s="${f.hora ? S_FECHA_HORA : S_FECHA}"><v>${f.n}</v></c>`;
  if (num) {
    const n = numero(v);
    if (n !== null) return `<c r="${ref}"><v>${n}</v></c>`;
  }
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
}

const texto = (ref: string, v: string, s: number): string => `<c r="${ref}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;

/** La hoja, en pedazos (una planilla de 200 mil filas no entra comoda en un solo texto). */
function* hoja(p: PlanillaXlsx): Generator<Uint8Array> {
  const cols = p.columnas;
  yield enc.encode(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/>' +
      `<cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(8, Math.min(60, Math.round((c.ancho ?? 120) / 7)))}" customWidth="1"/>`).join('')}</cols>` +
      '<sheetData>' +
      `<row r="1">${texto('A1', p.marca, S_MARCA)}</row>` +
      `<row r="2">${cols.map((c, i) => texto(`${letra(i)}2`, c.titulo, S_TITULO)).join('')}</row>`,
  );
  const letras = cols.map((_, i) => letra(i));
  let buf = '';
  for (let k = 0; k < p.filas.length; k++) {
    const f = p.filas[k]!;
    const r = k + 3;
    buf += `<row r="${r}">${letras.map((l, i) => celda(`${l}${r}`, f[i] ?? '', !!cols[i]!.num)).join('')}</row>`;
    if (buf.length > 1_000_000) {
      yield enc.encode(buf);
      buf = '';
    }
  }
  if (buf) yield enc.encode(buf);
  yield enc.encode(`</sheetData><autoFilter ref="${rangoFiltro(p)}"/></worksheet>`);
}

/** La fila de titulos y los datos, donde van los filtros de Excel. */
const rangoFiltro = (p: PlanillaXlsx): string => `A2:${letra(Math.max(0, p.columnas.length - 1))}${p.filas.length + 2}`;

const ESTILOS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy hh:mm"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts>' +
  '<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><i/><sz val="10"/><color rgb="FF666666"/><name val="Calibri"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF7"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF9AA5B1"/></bottom><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="5">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>';

function archivosFijos(nombreHoja: string, p: PlanillaXlsx): Array<[string, string]> {
  return [
    [
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '</Types>',
    ],
    [
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>',
    ],
    [
      'xl/workbook.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets><sheet name="${xml(nombreHoja)}" sheetId="1" r:id="rId1"/></sheets>` +
        // El filtro de la fila de titulos (Excel lo pide tambien como nombre definido).
        '<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">' +
        `'${xml(nombreHoja).replace(/'/g, "''")}'!${rangoFiltro(p).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}` +
        '</definedName></definedNames>' +
        '</workbook>',
    ],
    [
      'xl/_rels/workbook.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>',
    ],
    ['xl/styles.xml', ESTILOS],
  ];
}

// ---------------------------------------------------------------- zip

const TABLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(crc: number, b: Uint8Array): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < b.length; i++) c = TABLA_CRC[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

interface Comprimido {
  datos: Uint8Array;
  crc: number;
  tam: number;
  metodo: 0 | 8;
}

const juntar = (partes: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(partes.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of partes) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

/** Comprime los pedazos de un archivo (deflate) calculando su CRC; sin CompressionStream, sin comprimir. */
async function comprimir(pedazos: Iterable<Uint8Array>): Promise<Comprimido> {
  let crc = 0;
  let tam = 0;
  if (typeof CompressionStream === 'undefined') {
    const todos: Uint8Array[] = [];
    for (const p of pedazos) {
      crc = crc32(crc, p);
      tam += p.length;
      todos.push(p);
    }
    return { datos: juntar(todos), crc, tam, metodo: 0 };
  }
  const cs = new CompressionStream('deflate-raw');
  const escritor = cs.writable.getWriter();
  const salida: Uint8Array[] = [];
  const leer = (async () => {
    const lector = cs.readable.getReader();
    for (;;) {
      const { value, done } = await lector.read();
      if (done) break;
      salida.push(value);
    }
  })();
  for (const p of pedazos) {
    crc = crc32(crc, p);
    tam += p.length;
    await escritor.write(p as Uint8Array<ArrayBuffer>);
  }
  await escritor.close();
  await leer;
  return { datos: juntar(salida), crc, tam, metodo: 8 };
}

/** Un zip con esos archivos (nombres ASCII). */
function zip(archivos: Array<{ nombre: string; c: Comprimido }>): Uint8Array {
  const partes: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  // Fecha y hora de DOS fijas (1/1/2026): el contenido no depende de cuando se armo.
  const hora = 0;
  const dia = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const { nombre, c } of archivos) {
    const n = enc.encode(nombre);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // nombres en UTF-8
    local.setUint16(8, c.metodo, true);
    local.setUint16(10, hora, true);
    local.setUint16(12, dia, true);
    local.setUint32(14, c.crc, true);
    local.setUint32(18, c.datos.length, true);
    local.setUint32(22, c.tam, true);
    local.setUint16(26, n.length, true);
    local.setUint16(28, 0, true);
    partes.push(new Uint8Array(local.buffer), n, c.datos);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, c.metodo, true);
    cen.setUint16(12, hora, true);
    cen.setUint16(14, dia, true);
    cen.setUint32(16, c.crc, true);
    cen.setUint32(20, c.datos.length, true);
    cen.setUint32(24, c.tam, true);
    cen.setUint16(28, n.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), n);
    offset += 30 + n.length + c.datos.length;
  }
  const tamCentral = central.reduce((s, p) => s + p.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true);
  fin.setUint16(8, archivos.length, true);
  fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, tamCentral, true);
  fin.setUint32(16, offset, true);
  return juntar([...partes, ...central, new Uint8Array(fin.buffer)]);
}

/** El .xlsx listo para descargar. */
export async function armarXlsx(p: PlanillaXlsx): Promise<Uint8Array> {
  // Excel no acepta en el nombre de la hoja : \ / ? * [ ] y lo corta en 31 letras.
  const nombreHoja = p.hoja.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31) || 'Hoja1';
  const archivos: Array<{ nombre: string; c: Comprimido }> = [];
  for (const [nombre, contenido] of archivosFijos(nombreHoja, p)) archivos.push({ nombre, c: await comprimir([enc.encode(contenido)]) });
  archivos.push({ nombre: 'xl/worksheets/sheet1.xml', c: await comprimir(hoja(p)) });
  return zip(archivos);
}
