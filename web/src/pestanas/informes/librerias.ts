import urlJszip from '../../../vendor/jszip-3.10.2.min.js?url';
import urlXlsx from '../../../vendor/xlsx-0.20.3.full.min.js?url';

/*
 * SheetJS (lee el Excel) y JSZip (arma cada .docx y el .zip) para los
 * informes (las pestanas Errores de bolson y Auditorias internas, solo el
 * admin). Son los archivos de web/vendor/ tal cual (sin CDN:
 * vendor/LEEME.txt); Vite los
 * copia a assets/ con su version en el nombre y se cargan recien al usarse
 * (no van en lo que el celular guarda para abrir sin senal: vite.config.ts).
 * Aca, solo lo que se usa de cada una, con sus tipos.
 */

/** Un libro de Excel, como lo da SheetJS. */
export interface Libro {
  SheetNames: string[];
  Sheets: Record<string, unknown>;
  Workbook?: { WBProps?: { date1904?: boolean } };
}

export interface SheetJS {
  read(datos: Uint8Array | ArrayBuffer, opciones: Record<string, unknown>): Libro;
  utils: {
    sheet_to_json(hoja: unknown, opciones: Record<string, unknown>): unknown[][];
    decode_range(ref: string): { s: { r: number; c: number }; e: { r: number; c: number } };
  };
}

/** Un zip de JSZip. */
export interface Zip {
  file(nombre: string, datos: string | Uint8Array, opciones?: { base64?: boolean }): Zip;
  generateAsync(opciones: { type: 'uint8array'; compression: 'DEFLATE' | 'STORE'; mimeType?: string }): Promise<Uint8Array>;
  generateAsync(opciones: { type: 'blob'; compression: 'DEFLATE' | 'STORE'; mimeType?: string }): Promise<Blob>;
}

/** Un archivo de un zip leido. */
export interface EntradaZip {
  name: string;
  dir: boolean;
  async(tipo: 'blob'): Promise<Blob>;
  async(tipo: 'string'): Promise<string>;
  async(tipo: 'uint8array'): Promise<Uint8Array>;
}

/** Un zip leido (el de las fotos de las auditorias, y los .docx en las pruebas): sus archivos por camino. */
export interface ZipLeido {
  files: Record<string, EntradaZip>;
  file(nombre: string): EntradaZip | null;
}

export type JSZip = (new () => Zip) & { loadAsync(datos: Blob | Uint8Array | ArrayBuffer): Promise<ZipLeido> };

export interface Librerias {
  XLSX: SheetJS;
  JSZip: JSZip;
}

let cargando: Promise<Librerias> | null = null;

function script(src: string): Promise<void> {
  return new Promise((listo, falla) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => listo();
    s.onerror = () => falla(new Error('no se pudieron cargar las librerías (¿sin conexión?)'));
    document.head.append(s);
  });
}

/** SheetJS y JSZip, una vez: dejan window.XLSX y window.JSZip. */
export function librerias(): Promise<Librerias> {
  cargando ??= Promise.all([script(urlXlsx), script(urlJszip)]).then(() => {
    const w = window as unknown as { XLSX?: SheetJS; JSZip?: JSZip };
    if (!w.XLSX || !w.JSZip) throw new Error('no se pudieron cargar las librerías');
    return { XLSX: w.XLSX, JSZip: w.JSZip };
  });
  // Si fallo (sin conexion), que se pueda probar de nuevo.
  cargando.catch(() => {
    cargando = null;
  });
  return cargando;
}

/** Deja que se pinte el avance antes de seguir con algo pesado (en una pestana de fondo, igual sigue). */
export function pintar(): Promise<void> {
  return new Promise((listo) => {
    let hecho = false;
    const fin = (): void => {
      if (!hecho) {
        hecho = true;
        listo();
      }
    };
    requestAnimationFrame(() => setTimeout(fin, 0));
    setTimeout(fin, 60);
  });
}

/** Baja un archivo armado en el navegador (un blob: local; nada sale de la pagina). */
export function bajar(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
