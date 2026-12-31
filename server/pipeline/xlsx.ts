// xlsx.ts
//
// Lectura de archivos de Office sin dependencias: un .xlsx o un .docx es un
// zip con XML adentro. Lo usan importar-reporte.ts (el reporte mensual),
// importar-codigos.ts (la planilla y la minuta de ordenativos) y
// preparar-reporte.ts, que ademas escribe un .xlsx con escribirZip.

import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { crc32, createInflateRaw, deflateRawSync, inflateRawSync } from 'node:zlib';

// ---------- zip ----------

/** Un zip abierto (un .xlsx o un .docx): lo que tiene adentro, entero o en trozos. */
export interface Zip {
  nombres(): string[];
  /** Un archivo de adentro, descomprimido (null si no esta). */
  datos(nombre: string): Buffer | null;
  texto(nombre: string): string | null;
  /** Un archivo de adentro como texto, de a trozos (para hojas grandes). */
  trozos(nombre: string): AsyncGenerator<string>;
}

/** Lee el indice del zip (de un archivo o de un Buffer) y da cada archivo de adentro entero o en trozos. */
export function abrirZip(path: string | Buffer): Zip {
  const buf = Buffer.isBuffer(path) ? path : readFileSync(path);
  let fin = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      fin = i;
      break;
    }
  }
  if (fin < 0) throw new Error('No parece un .xlsx (no se encontro el indice del zip).');
  const total = buf.readUInt16LE(fin + 10);
  let p = buf.readUInt32LE(fin + 16);
  const entradas = new Map<string, { metodo: number; comprimido: number; local: number }>();
  for (let k = 0; k < total; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Indice del zip danado.');
    const largoNombre = buf.readUInt16LE(p + 28);
    entradas.set(buf.toString('utf8', p + 46, p + 46 + largoNombre), {
      metodo: buf.readUInt16LE(p + 10),
      comprimido: buf.readUInt32LE(p + 20),
      local: buf.readUInt32LE(p + 42),
    });
    p += 46 + largoNombre + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  const bytes = (nombre: string) => {
    const e = entradas.get(nombre);
    if (!e) return null;
    const inicio = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
    return { metodo: e.metodo, datos: buf.subarray(inicio, inicio + e.comprimido) };
  };
  const datos = (nombre: string) => {
    const b = bytes(nombre);
    if (!b) return null;
    return b.metodo === 8 ? inflateRawSync(b.datos) : b.datos;
  };
  return {
    nombres: () => [...entradas.keys()],
    datos,
    texto: (nombre) => datos(nombre)?.toString('utf8') ?? null,
    async *trozos(nombre) {
      const b = bytes(nombre);
      if (!b) throw new Error(`Falta ${nombre} dentro del .xlsx.`);
      if (b.metodo !== 8) {
        yield b.datos.toString('utf8');
        return;
      }
      const inflar = createInflateRaw();
      const dec = new StringDecoder('utf8');
      inflar.end(b.datos);
      for await (const trozo of inflar) yield dec.write(trozo as Buffer);
      const resto = dec.end();
      if (resto) yield resto;
    },
  };
}

/**
 * Escribe un zip con los archivos dados ([nombre, texto o Buffer], en ese
 * orden), comprimidos. Primero en un .tmp y despues lo renombra: si algo falla
 * a mitad de camino, no queda un archivo cortado con el nombre final.
 */
export function escribirZip(path: string, archivos: [nombre: string, contenido: string | Buffer][]): void {
  const ahora = new Date();
  const hora = (ahora.getHours() << 11) | (ahora.getMinutes() << 5) | (ahora.getSeconds() >> 1);
  const dia = ((ahora.getFullYear() - 1980) << 9) | ((ahora.getMonth() + 1) << 5) | ahora.getDate();
  const partes: Buffer[] = [];
  const indice: Buffer[] = [];
  let offset = 0;
  for (const [nombre, contenido] of archivos) {
    const datos = Buffer.isBuffer(contenido) ? contenido : Buffer.from(contenido, 'utf8');
    const comprimido = deflateRawSync(datos);
    const n = Buffer.from(nombre, 'utf8');
    const crc = crc32(datos);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version necesaria
    local.writeUInt16LE(0x0800, 6); // nombres en UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(hora, 10);
    local.writeUInt16LE(dia, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comprimido.length, 18);
    local.writeUInt32LE(datos.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(hora, 12);
    central.writeUInt16LE(dia, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comprimido.length, 20);
    central.writeUInt32LE(datos.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    partes.push(local, n, comprimido);
    indice.push(central, n);
    offset += local.length + n.length + comprimido.length;
  }
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(archivos.length, 8);
  fin.writeUInt16LE(archivos.length, 10);
  fin.writeUInt32LE(indice.reduce((t, b) => t + b.length, 0), 12);
  fin.writeUInt32LE(offset, 16);
  writeFileSync(`${path}.tmp`, Buffer.concat([...partes, ...indice, fin]));
  try {
    renameSync(`${path}.tmp`, path);
  } catch (err) {
    // Por ejemplo, si el archivo esta abierto en Excel.
    rmSync(`${path}.tmp`, { force: true });
    throw err;
  }
}

// ---------- xlsx ----------

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Texto de XML a texto comun (entidades y los _x000D_ de Excel). */
export function decodificar(s: string): string {
  if (s.includes('&')) {
    s = s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e: string) =>
      e[0] !== '#' ? (ENTIDADES[e] ?? m) : String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)),
    );
  }
  if (s.includes('_x')) s = s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  return s;
}

/** Concatena los <t> de un fragmento (sin la guia fonetica <rPh>). */
function textos(xml: string): string {
  let out = '';
  for (const m of xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)) out += m[1] ?? '';
  return decodificar(out);
}

export function textosCompartidos(zip: Zip): string[] {
  const xml = zip.texto('xl/sharedStrings.xml');
  if (!xml) return [];
  return [...xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textos(m[1] ?? ''));
}

/** Nombre de hoja -> archivo dentro del zip. */
export function hojasDelLibro(zip: Zip): Map<string, string> {
  const libro = zip.texto('xl/workbook.xml') ?? '';
  const rels = zip.texto('xl/_rels/workbook.xml.rels') ?? '';
  const destino = new Map(
    [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [
      /\bId="([^"]+)"/.exec(m[0])?.[1],
      /\bTarget="([^"]+)"/.exec(m[0])?.[1],
    ]),
  );
  const hojas = new Map<string, string>();
  for (const m of libro.matchAll(/<sheet\b[^>]*>/g)) {
    const nombre = decodificar(/\bname="([^"]*)"/.exec(m[0])?.[1] ?? '');
    const id = /\br:id="([^"]+)"/.exec(m[0])?.[1];
    const t = destino.get(id);
    if (t) hojas.set(nombre, t.startsWith('/') ? t.slice(1) : `xl/${t}`);
  }
  return hojas;
}

/** "AB" -> 27 (base 0). */
function columna(letras: string): number {
  let n = 0;
  for (const ch of letras) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

/** 27 (base 0) -> "AB". */
export function letras(col: number): string {
  let s = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Una celda con su tipo (filasConTipos): el texto, si Excel la guarda como numero y el indice de su estilo. */
export interface Celda {
  valor: string;
  numero: boolean;
  estilo: number;
}

/** Recorre las filas de una hoja (arreglo de textos por columna; las celdas vacias, sin valor), leyendo en trozos. */
export async function* filas(zip: Zip, parte: string, compartidos: string[]): AsyncGenerator<(string | undefined)[]> {
  for await (const xml of filasXml(zip, parte)) yield celdas(xml, compartidos, false);
}

/**
 * Como filas(), pero cada celda es { valor, numero, estilo }: el texto, si
 * Excel la guarda como numero y el indice de su estilo (formato).
 */
export async function* filasConTipos(zip: Zip, parte: string, compartidos: string[]): AsyncGenerator<(Celda | undefined)[]> {
  for await (const xml of filasXml(zip, parte)) yield celdas(xml, compartidos, true);
}

async function* filasXml(zip: Zip, parte: string): AsyncGenerator<string> {
  let buf = '';
  for await (const trozo of zip.trozos(parte)) {
    buf += trozo;
    let desde = 0;
    let fin;
    while ((fin = buf.indexOf('</row>', desde)) >= 0) {
      yield buf.slice(buf.lastIndexOf('<row', fin), fin);
      desde = fin + 6;
    }
    buf = buf.slice(desde);
  }
}

function celdas(xml: string, compartidos: string[], conTipos: true): (Celda | undefined)[];
function celdas(xml: string, compartidos: string[], conTipos: false): (string | undefined)[];
function celdas(xml: string, compartidos: string[], conTipos: boolean): (string | Celda | undefined)[] {
  const fila: (string | Celda | undefined)[] = [];
  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const atributos = m[1] ?? '';
    const ref = /\br="([A-Z]+)/.exec(atributos);
    if (!ref || m[2] == null) continue;
    const tipo = /\bt="([^"]+)"/.exec(atributos)?.[1];
    let valor;
    if (tipo === 'inlineStr') valor = textos(m[2]);
    else {
      const v = /<v>([\s\S]*?)<\/v>/.exec(m[2]);
      if (!v) continue;
      valor = tipo === 's' ? (compartidos[Number(v[1])] ?? '') : decodificar(v[1] ?? '');
    }
    fila[columna(ref[1] ?? '')] = conTipos
      ? { valor, numero: tipo == null || tipo === 'n', estilo: Number(/\bs="(\d+)"/.exec(atributos)?.[1] ?? 0) }
      : valor;
  }
  return fila;
}

/** "Nº Legajo" -> "n_legajo", "Pto. Servicio" -> "pto_servicio". */
export function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}
