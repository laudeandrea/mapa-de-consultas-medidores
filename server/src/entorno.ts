import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getAsset, isSea } from 'node:sea';

/*
 * Donde corre el servidor: con Node instalado (npm start) o adentro del
 * ejecutable autocontenido (visualizador.exe, Single Executable Application).
 * En el ejecutable la pagina viaja adentro (ver herramientas/exe.ts) y los
 * argumentos llegan distinto.
 */

/** Verdadero adentro del .exe autocontenido. */
export const empaquetado = (): boolean => isSea();

/** Los archivos de la pagina que el .exe lleva adentro van con este prefijo (herramientas/exe.ts). */
export const PREFIJO_PAGINA = 'pagina/';

/** Un archivo de la pagina incrustado en el .exe ("index.html", "assets/index-....js"...), o null si no esta. */
export function archivoIncrustado(ruta: string): Buffer | null {
  if (!empaquetado()) return null;
  try {
    return Buffer.from(getAsset(PREFIJO_PAGINA + ruta));
  } catch {
    return null;
  }
}

/**
 * Argumentos de la linea de comandos. Con `node main.js args` empiezan en la
 * posicion 2; en el ejecutable no hay script intermedio, asi que empiezan
 * antes (y segun la version de Node, argv[1] puede repetir el ejecutable).
 */
export function argumentos(): string[] {
  if (!empaquetado()) return process.argv.slice(2);
  const args = process.argv.slice(1);
  if (args.length > 0 && mismaRuta(args[0]!, process.execPath)) return args.slice(1);
  return args;
}

function mismaRuta(a: string, b: string): boolean {
  try {
    return resolve(a).toLowerCase() === resolve(b).toLowerCase();
  } catch {
    return false;
  }
}

/** Carpeta donde esta el ejecutable (o desde donde se corre, en desarrollo). */
export function carpetaDelPrograma(): string {
  return empaquetado() ? resolve(process.execPath, '..') : process.cwd();
}

const ARCHIVO_DE_DATOS = /\.(csv|tsv|txt|db|sqlite|sqlite3)$/i;

/**
 * Busca un archivo de datos (medidores.db o un CSV) cuando no se indico
 * ninguno: primero junto al ejecutable y despues en la carpeta actual. Asi el
 * .exe funciona tanto arrastrandole un archivo como haciendole doble clic al
 * lado de uno.
 */
export function buscarArchivoDeDatos(): { archivo: string | null; candidatos: string[] } {
  const carpetas = [carpetaDelPrograma(), process.cwd()];
  const vistos = new Set<string>();
  const candidatos: string[] = [];
  for (const carpeta of carpetas) {
    let nombres: string[];
    try {
      nombres = readdirSync(carpeta);
    } catch {
      continue;
    }
    for (const nombre of nombres) {
      if (!ARCHIVO_DE_DATOS.test(nombre)) continue;
      const completo = join(carpeta, nombre);
      const clave = completo.toLowerCase();
      if (vistos.has(clave)) continue;
      try {
        if (!statSync(completo).isFile()) continue;
      } catch {
        continue;
      }
      vistos.add(clave);
      candidatos.push(completo);
    }
  }
  if (candidatos.length === 0) return { archivo: null, candidatos };
  // La base que arma el extractor gana sobre cualquier CSV.
  const preferido = candidatos.find((f) => /medidores\.db$/i.test(f)) ?? candidatos.find((f) => /medidores\.csv$/i.test(f));
  if (preferido) return { archivo: preferido, candidatos };
  if (candidatos.length === 1) return { archivo: candidatos[0]!, candidatos };
  return { archivo: null, candidatos };
}

/**
 * Deja la ventana abierta al terminar con un error. Sin esto, al arrastrar un
 * archivo sobre el ejecutable el mensaje desaparece junto con la consola.
 */
export async function pausaAlSalir(): Promise<void> {
  if (!empaquetado()) return;
  try {
    if (!process.stdin.isTTY) return;
    process.stdout.write('\nPresiona Enter para cerrar...');
    await new Promise<void>((listo) => {
      process.stdin.resume();
      process.stdin.once('data', () => listo());
    });
  } catch {
    /* sin consola interactiva */
  }
}
