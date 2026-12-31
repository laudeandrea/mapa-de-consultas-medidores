// privacidad.ts
//
// El ultimo control antes de publicar (2026-11-21). Dos reglas, para cada tabla
// de cada paquete:
//
//   1. Lista de lo permitido (PUBLICABLES; el consejo de revision): solo se
//      publican las tablas y columnas declaradas aca. Lo que se publica sale de
//      listas de lo que se saca (PRIVADAS y NO_PUBLICAR en publicar.ts), asi que
//      una tabla o columna nueva se publicaba sola; ahora publicar se corta
//      antes de subir nada y dice cual es. Para publicarla, revisar que no tenga
//      datos personales de clientes y sumarla aca (con el mismo cambio).
//   2. Nombres prohibidos (PROHIBIDAS): una columna con nombre de dato
//      personal del cliente (nombre, cuenta, DNI, telefono, mail) nunca se
//      publica, aunque alguien la sume a la lista.
//
// No reemplaza PRIVADAS ni sinContactos (que tapa mails y telefonos dentro de
// los textos). No revisa el `extra` de los paquetes (el catalogo de codigos,
// las zonas): son estructuras fijas, sin datos de clientes.
//
// Los nombres de los lectores (lector, nombre) si se publican, pero solo en
// los paquetes de gestion (supervisores y admin): el usuario lo autorizo; su
// DNI no. En los paquetes que lee todo el que entra (los lectores) no va
// ningun dato de quien leyo (DE_LECTORES; el usuario, 2026-11-21). Desde el
// 2026-12-28 un lector tampoco ve como se cerro cada visita: de los paquetes sin
// gestion lee solo principal, analisis y las fotos (firestore.rules, leeLaParte).

/** Nombres de columna que nunca se publican (en minusculas, sin acentos). */
const PROHIBIDAS = /^(cliente|nombre_cliente|titular|nro_cliente|numero_cliente|cuenta|nro_cuenta|numero_cuenta|dni|nro_dni|documento|nro_documento|cuit|cuil|tel|telefono\w*|celular\w*|whatsapp|mail|e_?mail\w*|correo\w*)$/;

/** Columnas con quien leyo: nunca en un paquete que leen todos (solo en los de gestion). */
const DE_LECTORES = /^(lector|ultimo_lector|lectores|asignada_a|nombre|legajo\w*)$/;

/**
 * Las tablas que se publican y sus columnas: exactamente lo que publicaba
 * `npm run publicar` el 2026-11-21, medido sobre la base real y la de prueba
 * (las dos dan lo mismo). Una tabla puede ir en varios paquetes (`lecturas` en
 * cada ficha); la lista es por tabla.
 */
export const PUBLICABLES: Readonly<Record<string, readonly string[]>> = {
  // Paquete principal: el padron de vista_consulta (sin cliente ni nro_cliente).
  principal: ['ciclo', 'direccion', 'entre_calles', 'fecha_lectura', 'latitud', 'localidad', 'longitud', 'medidor', 'orden', 'partido', 'placa', 'ruta', 'tipo_medidor', 'zona'],
  // analisis (para todos): los reincidentes de los lectores, solo las fechas (sin el motivo ni los ordenativos).
  reincidentes: ['fechas', 'placa', 'veces'],
  // gestion (solo supervisores).
  medidores_problema: ['ciclo', 'direccion', 'fechas', 'medidor', 'motivo', 'ordenativos', 'partido', 'placa', 'ruta', 'sugerencia', 'ultima_visita', 'veces'],
  // ficha-NNN (sin lector ni ordenativos) y gestion-ficha-NNN: el historial de cada medidor.
  lecturas: ['actividad', 'con_valor', 'dia', 'hora', 'lector', 'modo', 'ordenativos', 'placa'],
  dia_rutas: ['asignada_a', 'avance', 'ciclo', 'dia', 'estado_portal', 'horas', 'lectores', 'lecturas', 'leidos_portal', 'medidores', 'partido', 'primera', 'ruta', 'sin_lectura', 'total_ruta', 'ultima', 'zona'],
  // ordenativos y gestion-ficha-NNN (solo supervisores).
  ordenativos: ['ciclo', 'descripcion', 'detalle', 'direccion', 'fecha_lectura', 'hora_lectura', 'lector', 'medidor', 'ordenativo', 'partido', 'placa', 'ruta', 'secuencia', 'tipo_actividad', 'zona'],
};

const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

/** Las columnas de una tabla que no se pueden publicar por su nombre. */
export function columnasProhibidas(columnas: string[]): string[] {
  return columnas.filter((c) => PROHIBIDAS.test(normal(c)));
}

/** Lo que una tabla trae y no esta en PUBLICABLES: la tabla entera (null si esta declarada) o sus columnas nuevas. */
export function noDeclaradas(tabla: string, columnas: string[], publicables: Readonly<Record<string, readonly string[]>> = PUBLICABLES): string[] | null {
  const lista = publicables[tabla];
  if (!lista) return columnas;
  return columnas.filter((c) => !lista.includes(c));
}

/**
 * Corta si alguna tabla del paquete no esta en la lista de lo permitido, trae
 * una columna que no esta, o trae una columna con nombre prohibido. El error
 * dice el paquete, la tabla y la columna, y que hacer.
 */
export function revisarPaquete(
  paquete: string,
  tablas: { nombre: string; columnas: string[] }[],
  { publicables = PUBLICABLES, paraTodos = false }: { publicables?: Readonly<Record<string, readonly string[]>>; paraTodos?: boolean } = {},
): void {
  const malas = tablas.flatMap((t) => columnasProhibidas(t.columnas).map((c) => `${t.nombre}.${c}`));
  if (malas.length) {
    throw new Error(
      `No se publica nada: el paquete ${paquete} trae datos personales (${malas.join(', ')}). ` +
        'Saca esas columnas con PRIVADAS en server/pipeline/publicar.ts (o no publiques la tabla: NO_PUBLICAR).',
    );
  }
  if (paraTodos) {
    const deLectores = tablas.flatMap((t) => t.columnas.filter((c) => DE_LECTORES.test(normal(c))).map((c) => `${t.nombre}.${c}`));
    if (deLectores.length) {
      throw new Error(
        `No se publica nada: el paquete ${paquete} lo leen todos (tambien los lectores) y trae quien leyo (${deLectores.join(', ')}). ` +
          'Eso va solo en los paquetes de gestion: sacalo de este con PRIVADAS o sinColumnas (publicar.ts).',
      );
    }
  }
  const nuevas: string[] = [];
  for (const t of tablas) {
    if (!publicables[t.nombre]) nuevas.push(`la tabla ${t.nombre} (entera)`);
    else nuevas.push(...(noDeclaradas(t.nombre, t.columnas, publicables) ?? []).map((c) => `${t.nombre}.${c}`));
  }
  if (nuevas.length) {
    throw new Error(
      `No se publica nada: el paquete ${paquete} trae algo que no esta en la lista de lo que se publica: ${nuevas.join(', ')}. ` +
        'Si no tiene datos personales de clientes, sumalo a PUBLICABLES en server/pipeline/privacidad.ts; si los tiene, sacalo con PRIVADAS o NO_PUBLICAR (publicar.ts).',
    );
  }
}
