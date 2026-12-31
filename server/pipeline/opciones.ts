// opciones.ts
//
// Lee las opciones de un comando del pipeline y frena ante cualquier duda.
// Antes cada comando buscaba sus opciones con `process.argv.includes`, asi que
// una opcion mal escrita se ignoraba sin avisar: `npm run extraer -- --vista`
// (sin la s) o `npm run extraer --vistas` (sin el `--` del medio: npm se queda
// con la opcion y el script no la recibe) recorrian el portal de la distribuidora con el
// token del usuario, y un `--sacar` mal escrito en `usuario` rehabilitaba la
// cuenta en vez de sacarle el permiso.
//
// Ahora:
//   - una opcion que el comando no conoce corta con un error (y sugiere la
//     parecida);
//   - una opcion de texto sin su valor, o una de si/no con valor, tambien;
//   - si npm se quedo con alguna opcion del comando (deja npm_config_<nombre>
//     en el entorno), corta y muestra como escribirlo con el `--`.
//
// Usa parseArgs de Node, sin dependencias.

import { parseArgs } from 'node:util';

/** Las opciones de un comando: nombre sin guiones -> si lleva un valor (`string`) o no (`boolean`). */
export type Definicion = Record<string, { type: 'boolean' | 'string' }>;

type Valores<D extends Definicion> = { [K in keyof D]?: D[K]['type'] extends 'string' ? string : boolean };

export class ErrorDeOpciones extends Error {}

/** Distancia de edicion (Levenshtein), para sugerir la opcion parecida. */
function distancia(a: string, b: string): number {
  let previa = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    for (let j = 1; j <= b.length; j++) {
      fila[j] = Math.min(previa[j]! + 1, fila[j - 1]! + 1, previa[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previa = fila;
  }
  return previa[b.length]!;
}

function parecida(nombre: string, definicion: Definicion): string | null {
  let mejor: string | null = null;
  let menor = Infinity;
  for (const n of Object.keys(definicion)) {
    const d = distancia(nombre, n);
    if (d < menor || (d === menor && mejor !== null && n.startsWith(nombre))) {
      mejor = n;
      menor = d;
    }
  }
  return mejor !== null && menor <= Math.max(2, Math.floor(nombre.length / 3)) ? mejor : null;
}

/**
 * Las opciones y los argumentos sueltos (`posicionales`) de `argv`.
 * Tira `ErrorDeOpciones` (en castellano, para mostrar tal cual) si algo no cierra.
 */
export function leerOpciones<D extends Definicion>(
  comando: string,
  definicion: D,
  argv: string[] = process.argv.slice(2),
  entorno: NodeJS.ProcessEnv = process.env,
): { valores: Valores<D>; posicionales: string[] } {
  const validas = Object.keys(definicion)
    .map((n) => `--${n}`)
    .join(', ');
  const tragadas = Object.keys(definicion).filter((n) => entorno[`npm_config_${n.replaceAll('-', '_')}`] !== undefined);
  if (tragadas.length) {
    const ejemplo = tragadas.map((n) => `--${n}${definicion[n]!.type === 'string' ? ' <valor>' : ''}`).join(' ');
    throw new ErrorDeOpciones(
      `npm se quedo con ${tragadas.map((n) => `--${n}`).join(', ')} y el comando no la recibio: falta el -- del medio. ` +
        `Escribilo asi: npm run ${comando} -- ${ejemplo}`,
    );
  }
  try {
    const r = parseArgs({ args: argv, options: definicion, allowPositionals: true, strict: true });
    return { valores: r.values as Valores<D>, posicionales: r.positionals };
  } catch (e) {
    const codigo = (e as { code?: string }).code;
    const mensaje = e instanceof Error ? e.message : String(e);
    const opcion = /'(-[^'\s]*)/.exec(mensaje)?.[1] ?? '';
    if (codigo === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') {
      const quizas = parecida(opcion.replace(/^-+/, ''), definicion);
      throw new ErrorDeOpciones(
        `${comando}: no conozco la opcion ${opcion}${quizas ? ` (quisiste decir --${quizas}?)` : ''}. No se hizo nada. Opciones: ${validas}`,
      );
    }
    if (codigo === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') {
      const nombre = opcion.replace(/^-+/, '').split('=')[0] ?? '';
      const lleva = definicion[nombre]?.type === 'string';
      throw new ErrorDeOpciones(`${comando}: ${opcion.split('=')[0]} ${lleva ? 'necesita un valor' : 'no lleva valor'}. No se hizo nada.`);
    }
    throw new ErrorDeOpciones(`${comando}: ${mensaje}. No se hizo nada.`);
  }
}

/**
 * Las opciones de un comando que no lleva argumentos sueltos: con alguno
 * (`publicar probar`, sin los guiones) tambien termina, en lugar de ignorarlo.
 */
export function soloOpciones<D extends Definicion>(comando: string, definicion: D): Valores<D> {
  const { valores, posicionales } = opcionesOSalir(comando, definicion);
  if (posicionales.length) {
    console.error(`${comando} no lleva argumentos sueltos (${posicionales.join(' ')}). No se hizo nada. Opciones: ${Object.keys(definicion).map((n) => `--${n}`).join(', ')}`);
    process.exit(1);
  }
  return valores;
}

/** Como `leerOpciones`, pero si algo no cierra lo muestra y termina el proceso (para los comandos). */
export function opcionesOSalir<D extends Definicion>(comando: string, definicion: D): { valores: Valores<D>; posicionales: string[] } {
  try {
    return leerOpciones(comando, definicion);
  } catch (e) {
    if (!(e instanceof ErrorDeOpciones)) throw e;
    console.error(e.message);
    process.exit(1);
  }
}
