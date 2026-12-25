import type { JSZip } from '../librerias';
import { ES_FOTO } from './fotos';
import type { ImagenDelWord } from './docx';

/*
 * Las fotos de las auditorias, del lado del navegador (lo que no es DOM esta
 * en ./fotos.ts): la carpeta elegida (con sus subcarpetas) o el .zip que baja
 * OneDrive, y cada foto achicada a JPEG para el Word. Las fotos no salen del
 * navegador, como el Excel.
 */

/** Las fotos elegidas: su nombre, lo que se muestra y como abrir cada una por su camino. */
export interface FuenteDeFotos {
  nombre: string;
  caminos: string[];
  abrir: (camino: string) => Promise<Blob>;
}

/** Las fotos de una carpeta elegida con su input (webkitdirectory: cada archivo trae su camino desde la carpeta). */
export function fotosDeCarpeta(archivos: File[]): FuenteDeFotos {
  const porCamino = new Map<string, File>();
  for (const f of archivos) {
    const camino = f.webkitRelativePath || f.name;
    if (ES_FOTO.test(camino)) porCamino.set(camino, f);
  }
  const primero = archivos[0]?.webkitRelativePath.split('/')[0] ?? '';
  return {
    nombre: primero || 'la carpeta',
    caminos: [...porCamino.keys()],
    abrir: async (camino) => {
      const f = porCamino.get(camino);
      if (!f) throw new Error(`no está la foto "${camino}"`);
      return f;
    },
  };
}

/** Las fotos de un .zip (el de OneDrive: las subcarpetas quedan en el camino). */
export async function fotosDeZip(JSZip: JSZip, archivo: File): Promise<FuenteDeFotos> {
  const zip = await JSZip.loadAsync(archivo);
  const entradas = Object.values(zip.files).filter((e) => !e.dir && ES_FOTO.test(e.name) && !e.name.startsWith('__MACOSX/'));
  const porCamino = new Map(entradas.map((e) => [e.name, e]));
  return {
    nombre: archivo.name,
    caminos: [...porCamino.keys()],
    abrir: async (camino) => {
      const e = porCamino.get(camino);
      if (!e) throw new Error(`no está la foto "${camino}"`);
      return e.async('blob');
    },
  };
}

/** El lado mas largo de una foto en el Word: se ve nitida en la hoja y el Word no pesa de mas (unos 200 KB cada una). */
const LADO = 1400;

/** Una foto lista para el Word: JPEG de hasta LADO px, con su tamano. */
export async function prepararFoto(blob: Blob): Promise<ImagenDelWord> {
  // Un .jfif del zip viene sin tipo: es JPEG.
  const imagen = await createImageBitmap(blob.type ? blob : new Blob([blob], { type: 'image/jpeg' }));
  try {
    const escala = Math.min(1, LADO / Math.max(imagen.width, imagen.height));
    const ancho = Math.max(1, Math.round(imagen.width * escala));
    const alto = Math.max(1, Math.round(imagen.height * escala));
    const lienzo = document.createElement('canvas');
    lienzo.width = ancho;
    lienzo.height = alto;
    const ctx = lienzo.getContext('2d');
    if (!ctx) throw new Error('el navegador no puede dibujar la foto');
    // Fondo blanco: una foto PNG con transparencia no queda negra en JPEG.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, ancho, alto);
    ctx.drawImage(imagen, 0, 0, ancho, alto);
    const jpeg = await new Promise<Blob>((listo, falla) => lienzo.toBlob((b) => (b ? listo(b) : falla(new Error('no se pudo convertir la foto'))), 'image/jpeg', 0.85));
    return { bytes: new Uint8Array(await jpeg.arrayBuffer()), ancho, alto };
  } finally {
    imagen.close();
  }
}
