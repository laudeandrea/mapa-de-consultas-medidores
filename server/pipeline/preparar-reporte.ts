// preparar-reporte.ts
//
// Deja el reporte de lecturas que baja el portal ("Reporte de lecturas por
// Zona-Contratista_<fecha>.xlsx") como los que se arman a mano, en las dos
// hojas (Lecturas y Ordenativos):
//
//   - la fecha y la hora, que el portal pone juntas y como texto en "Fecha
//     Lectura" ("23-09-2026 10:21:34"), pasan a dos columnas: "Fecha Lectura"
//     (fecha de Excel, dd/mm/aaaa) y al lado "Horario Lectura" (hora de Excel);
//   - las filas quedan ordenadas por fecha y hora;
//   - el encabezado queda fijo, con filtro, y cada columna con el ancho de lo
//     que tiene.
//
// Lo demas queda como viene: los mismos textos, numeros, estilos y columnas.
// Los codigos de ordenativo que el portal guarda como "06" quedan como el
// numero 6 con formato 00 (se siguen viendo 06), igual que al guardar el
// archivo desde Excel.
//
// Lo usa bajar-reporte.ts. Para preparar un reporte bajado a mano:
//
//   npm run reporte -- --preparar "<reporte crudo .xlsx>" ["<destino .xlsx>"]

import { abrirZip, escribirZip, filasConTipos, hojasDelLibro, letras, slug, textosCompartidos } from './xlsx.ts';
import type { Celda } from './xlsx.ts';

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const NS_R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const DIA_CERO = Date.UTC(1899, 11, 30); // el dia 0 de las fechas de Excel

/** Una fila de una hoja (ver filasConTipos en xlsx.ts). */
type Fila = (Celda | undefined)[];
/** Los estilos de fecha y hora agregados al libro (agregarEstilos). */
type Estilos = { fecha: number; hora: number; xml: string };

// ---------- fechas ----------

/** "23-09-2026 10:21:34", "23/09/2026", "2026-09-23 10:21" o un numero de Excel -> { dia, hora } de Excel. */
function partirFecha(c: Celda | undefined): { dia: number; hora: number | null } | null {
  if (!c || c.valor === '') return null;
  if (c.numero) {
    const n = Number(c.valor);
    return Number.isFinite(n) ? { dia: Math.floor(n), hora: n % 1 || null } : null;
  }
  const v = c.valor.trim();
  let m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[ T]+(.+))?$/.exec(v);
  let d = m && { a: m[3]!, m: m[2]!, d: m[1]!, h: m[4] };
  if (!d) {
    m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T]+(.+))?$/.exec(v);
    d = m && { a: m[1]!, m: m[2]!, d: m[3]!, h: m[4] };
  }
  if (!d) return null;
  return { dia: (Date.UTC(+d.a, +d.m - 1, +d.d) - DIA_CERO) / 86400000, hora: d.h ? partirHora(d.h) : null };
}

/** "10:21:34" o "10:21" -> fraccion del dia; null si no es una hora. */
function partirHora(v: string): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(v.trim());
  return m ? (+m[1]! * 3600 + +m[2]! * 60 + +(m[3] ?? 0)) / 86400 : null;
}

// ---------- estilos ----------

/**
 * Agrega a los estilos del libro los formatos de fecha (dd/mm/aaaa) y hora
 * (h:mm:ss) al final de la lista, asi los estilos que ya usan las celdas no
 * cambian de numero.
 */
function agregarEstilos(xml: string | null): Estilos {
  const nuevos =
    '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="21" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>';
  const m = xml && /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
  if (!m) {
    // Sin estilos: un libro minimo con el normal, la fecha y la hora.
    return {
      fecha: 1,
      hora: 2,
      xml:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet ${NS}>` +
        '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        `<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${nuevos}</cellXfs>` +
        '</styleSheet>',
    };
  }
  const hay = (m[1]!.match(/<xf\b/g) ?? []).length;
  const cellXfs = `<cellXfs count="${hay + 2}">${m[1]}${nuevos}</cellXfs>`;
  return { fecha: hay, hora: hay + 1, xml: xml!.slice(0, m.index) + cellXfs + xml!.slice(m.index + m[0].length) };
}

// ---------- hojas ----------

/** Texto para XML (lo inverso de decodificar en xlsx.ts). */
function escapar(s: string): string {
  return s
    .replace(/_(x[0-9A-Fa-f]{4}_)/g, '_x005F_$1')
    .replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch as '&' | '<' | '>' | '"'])
    .replace(/[\x00-\x08\x0B-\x1F]/g, (ch) => `_x${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`);
}

/**
 * Parte la fecha y la hora y ordena por las dos. Devuelve las filas listas
 * (encabezado primero) o las mismas si la hoja no tiene "Fecha Lectura".
 */
function ordenarHoja(filas: Fila[], estilos: Estilos): Fila[] {
  const [encabezado = [], ...datos] = filas;
  const titulos = encabezado.map((c) => slug(c?.valor ?? ''));
  const iFecha = titulos.findIndex((t) => t === 'fecha_lectura' || t === 'fecha_de_lectura');
  if (iFecha < 0) return filas;
  let iHora = titulos.findIndex((t) => t === 'horario_lectura' || t === 'horario_de_lectura');
  const agregarHora = iHora < 0;
  if (agregarHora) {
    iHora = iFecha + 1;
    encabezado.splice(iHora, 0, { valor: 'Horario Lectura', numero: false, estilo: encabezado[iFecha]?.estilo ?? 0 });
  }

  const conClave: { fila: Fila; clave: number }[] = [];
  for (const fila of datos) {
    if (!fila.some((c) => c && c.valor !== '')) continue;
    if (agregarHora) {
      // Corre las columnas de la derecha para hacerle lugar a la hora.
      fila.splice(iHora, 0, undefined);
    }
    const fh = partirFecha(fila[iFecha]);
    let hora = fh?.hora ?? null;
    const celdaHora = fila[iHora];
    if (celdaHora && celdaHora.valor !== '') {
      hora = celdaHora.numero ? Number(celdaHora.valor) % 1 : (partirHora(celdaHora.valor) ?? hora);
    }
    if (fh) fila[iFecha] = { valor: String(fh.dia), numero: true, estilo: estilos.fecha };
    if (hora != null) fila[iHora] = { valor: String(hora), numero: true, estilo: estilos.hora };
    conClave.push({ fila, clave: fh ? fh.dia + (hora ?? 0) : Infinity });
  }
  // sort es estable: lo que tiene la misma fecha y hora queda en el orden del portal.
  conClave.sort((a, b) => a.clave - b.clave);
  return [encabezado, ...conClave.map((x) => x.fila)];
}

/** XML de una hoja: encabezado fijo con filtro y el ancho de cada columna segun lo que tiene. */
function hojaXml(filas: Fila[], textos: Map<string, number>, estilos: Estilos, primera: boolean): { ref: string; xml: string } {
  const ancho: number[] = [];
  const medir = (i: number, largo: number) => {
    ancho[i] = Math.max(ancho[i] ?? 0, largo);
  };
  let ultimaCol = 0;
  const filasXml: string[] = [];
  filas.forEach((fila, f) => {
    const r = f + 1;
    const celdas = [];
    for (let i = 0; i < fila.length; i++) {
      const c = fila[i];
      if (!c || c.valor === '') continue;
      ultimaCol = Math.max(ultimaCol, i);
      const ref = `${letras(i)}${r}`;
      const s = c.estilo ? ` s="${c.estilo}"` : '';
      const n = Number(c.valor);
      if (c.numero && Number.isFinite(n)) {
        celdas.push(`<c r="${ref}"${s}><v>${n}</v></c>`);
        // Las fechas se ven dd/mm/aaaa y las horas hh:mm:ss.
        medir(i, c.estilo === estilos.fecha ? 10 : c.estilo === estilos.hora ? 8 : String(n).length);
      } else {
        let k = textos.get(c.valor);
        if (k === undefined) textos.set(c.valor, (k = textos.size));
        celdas.push(`<c r="${ref}"${s} t="s"><v>${k}</v></c>`);
        // El encabezado lleva ademas el boton del filtro.
        medir(i, c.valor.length + (f === 0 ? 3 : 0));
      }
    }
    filasXml.push(`<row r="${r}">${celdas.join('')}</row>`);
  });
  const hasta = `${letras(ultimaCol)}${Math.max(filas.length, 1)}`;
  const cols = ancho
    .map((a, i) => (a == null ? '' : `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(5, a + 1.5))}" customWidth="1"/>`))
    .join('');
  return {
    ref: `$A$1:$${letras(ultimaCol)}$${Math.max(filas.length, 1)}`,
    xml:
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet ${NS} ${NS_R}>` +
      `<dimension ref="A1:${hasta}"/>` +
      `<sheetViews><sheetView${primera ? ' tabSelected="1"' : ''} workbookViewId="0">` +
      '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
      '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/>' +
      (cols ? `<cols>${cols}</cols>` : '') +
      `<sheetData>${filasXml.join('')}</sheetData>` +
      `<autoFilter ref="A1:${hasta}"/>` +
      '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>' +
      '</worksheet>',
  };
}

function textosXml(textos: Map<string, number>): string {
  const si = [...textos.keys()].map((t) => `<si><t${/^\s|\s$/.test(t) ? ' xml:space="preserve"' : ''}>${escapar(t)}</t></si>`);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst ${NS} count="${si.length}" uniqueCount="${si.length}">${si.join('')}</sst>`;
}

// ---------- libro ----------

/**
 * Prepara el reporte `origen` (ruta o Buffer del .xlsx del portal) y lo guarda
 * en `destino`. Devuelve cuantas filas quedaron en cada hoja y de que fechas.
 */
export async function prepararReporte(origen: string | Buffer, destino: string): Promise<{ hoja: string; filas: number }[]> {
  const zip = abrirZip(origen);
  const hojas = hojasDelLibro(zip);
  if (!hojas.size) throw new Error('El archivo no tiene hojas: no parece el reporte del portal.');
  const compartidos = textosCompartidos(zip);
  const estilos = agregarEstilos(zip.texto('xl/styles.xml'));
  const textos = new Map<string, number>();
  const nuevas = new Map<string, string | Buffer>([['xl/styles.xml', estilos.xml]]);
  const filtros: string[] = [];
  const resumen: { hoja: string; filas: number }[] = [];
  let orden = 0;
  for (const [nombre, parte] of hojas) {
    const filas: Fila[] = [];
    for await (const f of filasConTipos(zip, parte, compartidos)) filas.push(f);
    const listas = ordenarHoja(filas, estilos);
    const hoja = hojaXml(listas, textos, estilos, orden === 0);
    nuevas.set(parte, hoja.xml);
    filtros.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${orden}" hidden="1">'${nombre.replace(/'/g, "''")}'!${hoja.ref}</definedName>`);
    resumen.push({ hoja: nombre, filas: Math.max(0, listas.length - 1) });
    orden++;
  }
  nuevas.set('xl/sharedStrings.xml', textosXml(textos));

  // El filtro de cada hoja se anota tambien en el libro, como lo guarda Excel.
  let libro = zip.texto('xl/workbook.xml') ?? '';
  libro = libro.replace(/<definedNames>[\s\S]*?<\/definedNames>|<definedNames\/>/, '');
  nuevas.set('xl/workbook.xml', libro.replace('</sheets>', `</sheets><definedNames>${filtros.join('')}</definedNames>`));

  // Si el portal no mandara textos compartidos, hay que anunciarlos.
  let tipos = zip.texto('[Content_Types].xml') ?? '';
  if (!tipos.includes('/xl/sharedStrings.xml')) {
    tipos = tipos.replace(
      '</Types>',
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
    );
  }
  nuevas.set('[Content_Types].xml', tipos);
  let rels = zip.texto('xl/_rels/workbook.xml.rels') ?? '';
  if (!rels.includes('sharedStrings')) {
    rels = rels.replace(
      '</Relationships>',
      '<Relationship Id="rIdTextos" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
    );
  }
  nuevas.set('xl/_rels/workbook.xml.rels', rels);

  // Lo que no cambia se copia tal cual, en el orden del original.
  const archivos: [string, string | Buffer][] = [['[Content_Types].xml', tipos]];
  for (const nombre of zip.nombres()) {
    if (nombre === '[Content_Types].xml' || nombre.endsWith('/')) continue;
    archivos.push([nombre, nuevas.get(nombre) ?? zip.datos(nombre)!]);
    nuevas.delete(nombre);
  }
  nuevas.delete('[Content_Types].xml');
  for (const [nombre, contenido] of nuevas) archivos.push([nombre, contenido]);
  escribirZip(destino, archivos);
  return resumen;
}
