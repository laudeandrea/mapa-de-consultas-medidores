import { existsSync } from 'node:fs';
import { basename, isAbsolute, resolve } from 'node:path';
import { buscarArchivoDeDatos, carpetaDelPrograma, empaquetado } from './entorno.js';

/*
 * Las opciones del servidor: el archivo a abrir (medidores.db o un CSV), la
 * tabla o vista de la base, el puerto y la interfaz. Por defecto escucha solo
 * en 127.0.0.1: los datos son personales y no quedan a la vista de la red.
 */

export interface Opciones {
  /** Archivo CSV o base SQLite; vacio: se busca solo (ver buscarArchivoDeDatos). */
  archivo: string;
  /** Tabla o vista, si el archivo es una base (por defecto vista_consulta, o vista_medidores en una base de antes). */
  tabla: string;
  puerto: number;
  host: string;
  /** Abrir el navegador al terminar de cargar. */
  abrir: boolean;
  /** El puerto se eligio a mano: si esta ocupado no se prueba otro. */
  puertoElegido: boolean;
  /** Carpeta con la pagina a servir; vacio: la de siempre (dist/public, o la del .exe). */
  pagina: string;
}

const COMANDO = (): string => (empaquetado() ? 'visualizador.exe' : 'npm run serve --');

const AYUDA = (): string =>
  [
    'Visualizador de medidores',
    '',
    `Uso: ${COMANDO()} [archivo.csv|archivo.db] [opciones]`,
    '',
    '  -f, --file <ruta>   Archivo CSV o base SQLite (.db) a cargar',
    '      --tabla <nom>   Tabla o vista de la base (por defecto vista_consulta: todos los medidores)',
    '  -p, --port <n>      Puerto (por defecto 8080)',
    '      --host <ip>     Interfaz de escucha (por defecto 127.0.0.1)',
    '      --open          Abrir el navegador al terminar de cargar',
    '      --no-open       No abrir el navegador',
    '      --pagina <dir>  Servir la pagina de otra carpeta (por defecto dist/public, la que arma npm run build)',
    '',
    'Si no se indica archivo, busca medidores.db o un .csv junto al programa.',
  ].join('\n');

/** Lee los argumentos (y PORT, HOST y CSV_FILE del entorno). Con --help muestra la ayuda y termina. */
export function leerOpciones(argv: string[], entorno: NodeJS.ProcessEnv = process.env): Opciones {
  const opciones: Opciones = {
    archivo: entorno['CSV_FILE'] ?? '',
    tabla: '',
    puerto: Number(entorno['PORT'] ?? 8080),
    host: entorno['HOST'] ?? '127.0.0.1',
    // Al abrir el ejecutable lo natural es que aparezca el navegador solo.
    abrir: empaquetado(),
    puertoElegido: false,
    pagina: '',
  };
  const sueltos: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--port' || a === '-p') {
      opciones.puerto = Number(argv[++i]);
      opciones.puertoElegido = true;
    } else if (a === '--host') opciones.host = argv[++i] ?? opciones.host;
    else if (a === '--file' || a === '-f') opciones.archivo = argv[++i] ?? '';
    else if (a === '--tabla' || a === '--table') opciones.tabla = argv[++i] ?? '';
    else if (a === '--open') opciones.abrir = true;
    else if (a === '--no-open') opciones.abrir = false;
    else if (a === '--pagina') opciones.pagina = argv[++i] ?? '';
    else if (a === '--help' || a === '-h') {
      console.log(AYUDA());
      process.exit(0);
    } else if (!a.startsWith('-')) sueltos.push(a);
  }
  if (sueltos.length > 0) opciones.archivo = sueltos[0]!;
  if (!Number.isFinite(opciones.puerto) || opciones.puerto <= 0) opciones.puerto = 8080;
  return opciones;
}

/** La carpeta de la pagina elegida con --pagina (con su index.html), o null para la de siempre. */
export function carpetaDePagina(opciones: Opciones): string | null {
  if (opciones.pagina === '') return null;
  const carpeta = isAbsolute(opciones.pagina) ? opciones.pagina : resolve(process.cwd(), opciones.pagina);
  if (!existsSync(resolve(carpeta, 'index.html'))) throw new Error(`No hay una pagina en ${carpeta} (falta index.html).`);
  return carpeta;
}

/** El archivo a abrir: el indicado o, si no hay, el que se encuentre solo. Si no se puede, un error que explica que hacer. */
export function archivoAAbrir(opciones: Opciones): string {
  if (opciones.archivo !== '') {
    const archivo = isAbsolute(opciones.archivo) ? opciones.archivo : resolve(process.cwd(), opciones.archivo);
    if (!existsSync(archivo)) {
      const ayuda = empaquetado()
        ? 'Arrastra un archivo .csv sobre el programa, o dejalo en la misma carpeta.'
        : `Indicalo con:  ${COMANDO()} --file ruta/al/archivo.csv`;
      throw new Error(`No se encontro el archivo: ${archivo}\n${ayuda}`);
    }
    return archivo;
  }
  const { archivo, candidatos } = buscarArchivoDeDatos();
  if (archivo) return archivo;
  if (candidatos.length > 1) {
    const lista = candidatos.map((c) => `  - ${basename(c)}`).join('\n');
    throw new Error(`Hay varios archivos posibles en ${carpetaDelPrograma()}:\n${lista}\n\nArrastra sobre el programa el que quieras abrir.`);
  }
  throw new Error(
    empaquetado()
      ? `No hay ningún archivo .csv en ${carpetaDelPrograma()}.\n\nArrastra un archivo .csv sobre el programa para abrirlo.`
      : `Indica el archivo:  ${COMANDO()} archivo.csv`,
  );
}
