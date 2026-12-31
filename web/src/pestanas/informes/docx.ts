import type { JSZip } from './librerias';
import { LOGO_JPEG } from './logo';

/*
 * Lo que comparten los Word de los informes (bolson/docx.ts y
 * auditoria/docx.ts): el .docx se arma a mano, como el .xlsx del
 * visualizador (las partes XML de Word en un zip hecho con JSZip, sin otra
 * libreria). Aca: el escape del texto, los encabezados XML, las partes que
 * son iguales en los dos (las relaciones de la raiz y las del logo del
 * encabezado, las propiedades) y el armado del zip con el logo de la empresa.
 */

export const TIPO_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Texto para el XML: sin los caracteres de control que el XML no admite. */
export function esc(s: string): string {
  return String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Texto para un atributo XML (entre comillas dobles). */
export const escAtributo = (s: string): string => esc(s).replace(/"/g, '&quot;');

export const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** Los espacios de nombres del documento, el encabezado y el pie (texto, relaciones y dibujos). */
export const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

export const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** [Content_Types].xml, con los tipos de imagen que lleva (por extension). */
export function tiposDeContenido(imagenes: [extension: string, tipo: string][]): string {
  const defectos = imagenes.map(([e, t]) => `<Default Extension="${e}" ContentType="${t}"/>`).join('');
  return `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${defectos}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;
}

/** _rels/.rels: el documento y sus propiedades. */
export const RAIZ = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/></Relationships>`;

/** word/_rels/document.xml.rels: estilos, ajustes, encabezado, pie y lo que se agregue (las imagenes del cuerpo). */
export function relacionesDelDocumento(mas = ''): string {
  return `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdEstilos" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rIdAjustes" Type="${REL}/settings" Target="settings.xml"/><Relationship Id="rIdEncabezado" Type="${REL}/header" Target="header1.xml"/><Relationship Id="rIdPie" Type="${REL}/footer" Target="footer1.xml"/>${mas}</Relationships>`;
}

/** word/_rels/header1.xml.rels: el logo del encabezado (rIdLogo). */
export const RELACIONES_ENCABEZADO = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdLogo" Type="${REL}/image" Target="media/logo.jpeg"/></Relationships>`;

/** docProps/core.xml: el titulo y Empresa contratista como autor. */
export const propiedades = (titulo: string): string =>
  `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(titulo)}</dc:title><dc:creator>Empresa contratista</dc:creator></cp:coreProperties>`;

/** docProps/app.xml: que programa lo armo. */
export const aplicacion = (nombre: string): string => `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>${esc(nombre)}</Application></Properties>`;

/** El .docx (Uint8Array): las partes XML, las imagenes del cuerpo (ruta -> bytes) y el logo de la empresa del encabezado. */
export function armarDocx(JSZip: JSZip, partes: Record<string, string>, imagenes: Record<string, Uint8Array> = {}): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const [nombre, xml] of Object.entries(partes)) zip.file(nombre, xml);
  for (const [ruta, bytes] of Object.entries(imagenes)) zip.file(ruta, bytes);
  zip.file('word/media/logo.jpeg', LOGO_JPEG, { base64: true });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: TIPO_DOCX });
}

/** El zip con todos los Word (ya van comprimidos: tal cual). */
export function armarZip(JSZip: JSZip, archivos: { nombre: string; bytes: Uint8Array }[]): Promise<Blob> {
  const zip = new JSZip();
  for (const a of archivos) zip.file(a.nombre, a.bytes);
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}

/** Un archivo de Excel que se puede leer (.xlsx o .xlsm). */
export const esExcel = (nombre: string): boolean => /\.xls[xm]$/i.test(nombre);

/** "8,3 MB", "120 KB". */
export const tamanoLegible = (n: number): string => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
