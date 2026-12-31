// manual.ts
//
// Lee el manual de procedimiento de lectura (el .docx "Manual de procedimiento
// de lectura v1.2"; el usuario, 2026-11-28: "actualiza la pagina en
// base al manual de procedimiento de la distribuidora v1.2"). De ahi salen, para la
// pestana Ordenativos:
//
//   - el texto de cada codigo (seccion 5): cada uno es una tabla con su titulo
//     ("ORDENATIVO 31 <tab> Visor sin números", con el marcador ord_31)
//     y una fila por parte (Contexto, Ejemplo, Validacion, Procedimiento, Multa,
//     Criterio adicional...), y despues parrafos sueltos ("Descripcion: ...",
//     "QUE NO SE DEBE HACER"...). Las tablas de fotos (Ejemplos, Auditoria
//     interna...) no van: son las fotos que la pagina ya tiene, con sus
//     epigrafes. Tampoco la fila "USO FRECUENTE" (sale de la pagina misma);
//   - los dibujos explicativos: las imagenes despues de un parrafo "Dibujo
//     explicativo", del codigo que se esta leyendo;
//   - el glosario: la tabla Termino / Definicion.
//
// El v1.3 llego solo en PDF (el usuario, 2026-12-08: "actualiza los ordenativos
// de la pagina en base a ese manual"): pasado a .docx por Word queda distinto
// (sin los marcadores, las fotos como parrafos sueltos con sus epigrafes en
// letra chica, las oraciones cortadas en cada renglon...) y tambien se lee asi;
// ver leerManual. Con el v1.2, su PDF pasado por Word da el mismo texto que su
// .docx.
//
// Lo usa importar-codigos.ts (npm run codigos -- --manual "<manual .docx>").

import { abrirZip, decodificar } from './xlsx.ts';

/**
 * Un parrafo: su texto (las tabulaciones como "\t"), si es un item de lista, sus
 * imagenes (rId) y su texto sin lo que esta en letra chica: en el manual pasado
 * de PDF a Word, los epigrafes y los titulos de las fotos (las tablas de fotos
 * quedan como parrafos sueltos) y el encabezado de pagina tienen la letra mas
 * chica que el texto, y a veces quedan en el mismo parrafo que el texto.
 */
export type ParrafoManual = { texto: string; lista: boolean; imagenes: string[]; sinChico?: string };

/** La letra (en medios puntos) de los epigrafes en el manual pasado de PDF a Word: 8,5 y 9 (el texto es de 10 o mas). */
const LETRA_CHICA = 18;

/** Lo de primer nivel del cuerpo: un parrafo, o una tabla (filas de celdas de parrafos) con sus marcadores. */
export type BloqueManual = { tipo: 'p'; p: ParrafoManual } | { tipo: 'tabla'; filas: ParrafoManual[][][]; marcas: string[] };

/**
 * Parte el cuerpo del documento en parrafos y tablas de primer nivel. Las tablas
 * dentro de una celda se aplanan en esa celda; lo de mc:Fallback (la copia de
 * los cuadros de texto para Word viejo) se saltea. Los items de una lista
 * numerada (las de `numeradas`, de numeracionesDe) llevan su numero adelante
 * y no son items.
 */
export function bloquesDelCuerpo(xml: string, numeradas: Map<string, Numeracion> = new Map()): BloqueManual[] {
  const out: BloqueManual[] = [];
  const pila: ParrafoManual[] = [];
  // De cada parrafo de la pila, la lista numerada en la que esta (numId).
  const numeros: Array<string | undefined> = [];
  const contadores = new Map<string, number>();
  let tabla: { filas: ParrafoManual[][][]; marcas: string[] } | null = null;
  let profundidad = 0;
  let enTexto = false;
  let saltear = 0;
  let desde = 0;
  // La corrida (w:r) que se esta leyendo es de letra chica.
  let chico = false;
  const re = /<(\/?)([A-Za-z0-9]+:[A-Za-z0-9]+)([^>]*?)(\/?)>/g;
  for (let m; (m = re.exec(xml)); ) {
    const [, cierre = '', tag = '', attrs = '', sola = ''] = m;
    if (enTexto && !saltear && pila.length) {
      const p = pila[pila.length - 1]!;
      const t = decodificar(xml.slice(desde, m.index));
      p.texto += t;
      if (!chico) p.sinChico = (p.sinChico ?? '') + t;
    }
    desde = re.lastIndex;
    if (tag === 'mc:Fallback') {
      if (!sola) saltear += cierre ? -1 : 1;
      continue;
    }
    if (saltear) continue;
    if (tag === 'w:r' && !cierre) chico = false;
    else if (tag === 'w:sz') chico = Number(/w:val="(\d+)"/.exec(attrs)?.[1] ?? 99) <= LETRA_CHICA;
    if (tag === 'w:tbl' && !sola) {
      if (!cierre) {
        if (profundidad++ === 0) tabla = { filas: [], marcas: [] };
      } else if (--profundidad === 0 && tabla) {
        out.push({ tipo: 'tabla', ...tabla });
        tabla = null;
      }
      continue;
    }
    if (tabla && profundidad === 1 && !sola) {
      if (tag === 'w:tr' && !cierre) tabla.filas.push([]);
      else if (tag === 'w:tc' && !cierre) tabla.filas[tabla.filas.length - 1]?.push([]);
    }
    if (tag === 'w:bookmarkStart' && tabla) {
      const n = /w:name="([^"]+)"/.exec(attrs)?.[1];
      if (n) tabla.marcas.push(n);
      continue;
    }
    const p = pila[pila.length - 1];
    if (tag === 'w:p') {
      if (sola) continue;
      if (!cierre) {
        pila.push({ texto: '', lista: false, imagenes: [] });
        numeros.push(undefined);
      } else if (p) {
        pila.pop();
        const lista = numeros.pop();
        const numerada = lista ? numeradas.get(lista) : undefined;
        if (lista && numerada) {
          const n = contadores.get(lista) ?? numerada.inicio;
          contadores.set(lista, n + 1);
          const numero = `${numerada.texto.replace('%1', String(n))} `;
          p.texto = numero + p.texto;
          if (p.sinChico !== undefined) p.sinChico = numero + p.sinChico;
          p.lista = false;
        }
        if (tabla) {
          const fila = tabla.filas[tabla.filas.length - 1];
          const celda = fila?.[fila.length - 1];
          if (celda) celda.push(p);
        } else out.push({ tipo: 'p', p });
      }
    } else if (tag === 'w:t') {
      enTexto = !cierre && !sola;
    } else if (!p || cierre) {
      continue;
    } else if (tag === 'w:tab') {
      p.texto += '\t';
      if (!chico) p.sinChico = (p.sinChico ?? '') + '\t';
    } else if (tag === 'w:br' || tag === 'w:cr') {
      p.texto += '\n';
      if (!chico) p.sinChico = (p.sinChico ?? '') + '\n';
    } else if (tag === 'w:numPr') {
      p.lista = true;
    } else if (tag === 'w:numId') {
      numeros[numeros.length - 1] = /w:val="(\d+)"/.exec(attrs)?.[1];
    } else if (tag === 'a:blip') {
      const id = /r:embed="([^"]+)"/.exec(attrs)?.[1];
      if (id) p.imagenes.push(id);
    }
  }
  return out;
}

/** Una lista numerada: el primer numero y como se escribe ("%1."). */
export type Numeracion = { inicio: number; texto: string };

/**
 * Las listas numeradas (no las de vinetas) de word/numbering.xml, por numId,
 * con el primer nivel. En el manual pasado de PDF a Word, "45 – Etiqueta de aviso",
 * "46 – ..." quedan como una lista que empieza en 45: sin esto se pierde el codigo.
 */
export function numeracionesDe(xml: string): Map<string, Numeracion> {
  const abstractas = new Map<string, Numeracion>();
  for (const m of xml.matchAll(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[^>]*>(.*?)<\/w:abstractNum>/gs)) {
    const nivel = /<w:lvl w:ilvl="0"[^>]*>(.*?)<\/w:lvl>/s.exec(m[2]!)?.[1] ?? '';
    if (/<w:numFmt w:val="decimal"/.test(nivel)) {
      abstractas.set(m[1]!, {
        inicio: Number(/<w:start w:val="(\d+)"/.exec(nivel)?.[1] ?? 1),
        texto: /<w:lvlText w:val="([^"]*)"/.exec(nivel)?.[1] ?? '%1.',
      });
    }
  }
  const out = new Map<string, Numeracion>();
  for (const m of xml.matchAll(/<w:num w:numId="(\d+)"[^>]*>.*?<w:abstractNumId w:val="(\d+)"\/>/gs)) {
    const n = abstractas.get(m[2]!);
    if (n) out.set(m[1]!, n);
  }
  return out;
}

/** Un codigo del manual: su titulo, su texto (como el de la minuta: un parrafo por linea, "• " los items) y sus dibujos (rutas en el .docx). */
export type CodigoManual = { titulo: string; lineas: string[]; dibujos: string[] };

export type Manual = {
  /** La version ("1.2"), de la portada (o del nombre del archivo). */
  version: string;
  /** Cuando se guardo por ultima vez (AAAA-MM-DD, de las propiedades del documento; '' si no lo dice). */
  fecha: string;
  codigos: Map<string, CodigoManual>;
  glosario: Array<{ termino: string; definicion: string }>;
};

const limpio = (t: string): string => t.replace(/[ \t  ]+/g, ' ').trim();
const textoDe = (ps: ParrafoManual[]): string => limpio(ps.map((p) => p.texto).join(' '));
const lineasDe = (ps: ParrafoManual[]): string[] =>
  ps
    .flatMap((p) => renglones(p.texto).map((t) => ({ t: limpio(t), lista: p.lista })))
    .filter((x) => x.t)
    .map((x) => (x.lista ? `• ${x.t}` : x.t))
    .reduce<string[]>((out, l) => {
      const previa = out[out.length - 1];
      if (previa !== undefined && sigueEn(previa, l)) out[out.length - 1] = `${previa} ${l}`;
      else out.push(l);
      return out;
    }, []);

/**
 * Los renglones de un parrafo (partido por los saltos de linea). Un renglon que
 * no termina en punto, dos puntos, etc. sigue en el proximo: en el manual pasado
 * de PDF a Word las oraciones quedan cortadas donde terminaba el renglon del PDF.
 */
function renglones(texto: string): string[] {
  const out: string[] = [];
  for (const r of texto.split('\n')) {
    const previo = out.length ? limpio(out[out.length - 1]!) : '';
    if (previo && limpio(r) && !/[.:;!?»)]$/.test(previo)) out[out.length - 1] += ` ${r}`;
    else out.push(r);
  }
  return out;
}

/** Un titulo de seccion del manual ("SECCIÓN 5.2...", "6. CRITERIOS GENERALES..."): termina el codigo que se estaba leyendo. */
const TITULO_SECCION = /^(SECCI[OÓ]N \d|\d+\.\s+\p{Lu})/u;

/**
 * La fila que empieza un codigo: "ORDENATIVO 31 <tab> Visor sin números"
 * en una celda, o el titulo en la celda de al lado. En el manual pasado de PDF
 * a Word un titulo largo puede quedar partido ("ORDENATIVO 39 distribuidora)" y, al
 * lado, "Alimentacion ... (cliente o"): va la celda de al lado y despues el resto.
 */
function cabezaDeCodigo(fila: ParrafoManual[][]): { codigo: string; titulo: string } | null {
  const celdas = fila.map((c) => c.map((p) => p.texto).join(' '));
  const m = /^\s*ORDENATIVO\s+(\d+)\b(.*)$/s.exec(celdas[0] ?? '');
  if (!m) return null;
  const titulo = limpio([...celdas.slice(1), m[2]!].map(limpio).filter(Boolean).join(' '));
  return { codigo: m[1]!.padStart(2, '0'), titulo };
}

/**
 * El parrafo sin lo que no es texto del codigo en el manual pasado de PDF a Word:
 * lo de letra chica (ver ParrafoManual), el encabezado de pagina con la seccion
 * ("5.7 · Observaciones generales del lector") y los titulos de las columnas de
 * fotos (empiezan con tabulaciones y tienen una columna por foto:
 * "<tab><tab>Ejemplos<tab>Auditoría interna").
 */
function sinEpigrafes(p: ParrafoManual): ParrafoManual {
  const texto = p.sinChico ?? '';
  const fuera = /^\d+\.\d+ · /.test(limpio(texto)) || tituloDeColumnas(p);
  return { ...p, texto: fuera ? '' : texto };
}

/**
 * Los titulos de las columnas de fotos en el manual pasado de PDF a Word:
 * "<tab><tab>Ejemplos<tab>Auditoría interna", en el parrafo de las fotos mismas,
 * o tres o mas columnas.
 */
function tituloDeColumnas(p: ParrafoManual): boolean {
  const columnas = p.texto.split('\t').filter((c) => limpio(c)).length;
  return columnas >= 3 || (columnas >= 2 && (/^\t/.test(p.texto) || p.imagenes.length > 0));
}

/** Lo que esta antes del bloque i (sin contar parrafos vacios) es una foto suelta. */
function trasFotos(bloques: BloqueManual[], i: number): boolean {
  for (let k = i - 1; k >= 0; k--) {
    const b = bloques[k]!;
    if (b.tipo === 'tabla') return false;
    if (b.p.imagenes.length) return true;
    if (limpio(b.p.texto)) return false;
  }
  return false;
}

/** Lo que esta antes del bloque i (sin contar parrafos vacios) son titulos de columnas de fotos: el bloque i son esas fotos. */
function trasTituloDeFotos(bloques: BloqueManual[], i: number): boolean {
  for (let k = i - 1; k >= 0; k--) {
    const b = bloques[k]!;
    if (b.tipo === 'tabla') return false;
    if (limpio(b.p.texto) || b.p.imagenes.length) return tituloDeColumnas(b.p);
  }
  return false;
}

/**
 * Un renglon que sigue en el parrafo siguiente (en el manual pasado de PDF a
 * Word las oraciones quedan cortadas donde terminaba el renglon del PDF): no
 * termina en punto, dos puntos, etc., y lo que sigue empieza en minuscula, o
 * tiene una comilla sin cerrar, o es largo y termina en minuscula o coma.
 */
function sigueEn(previo: string, siguiente: string): boolean {
  if (/[.:;!?»)]$/.test(previo) || siguiente.startsWith('• ')) return false;
  const abiertas = (previo.match(/«/g) ?? []).length > (previo.match(/»/g) ?? []).length;
  return /^\p{Ll}/u.test(siguiente) || abiertas || (previo.length > 80 && /[\p{Ll},]$/u.test(previo));
}

/** Lo que sigue al bloque i (sin contar parrafos vacios ni epigrafes) es una tabla con fotos, o una foto suelta. */
function antesDeFotos(bloques: BloqueManual[], i: number): boolean {
  for (let k = i + 1; k < bloques.length; k++) {
    const b = bloques[k]!;
    if (b.tipo === 'p') {
      const t = limpio(sinEpigrafes(b.p).texto);
      if (b.p.imagenes.length && !t) return true;
      if (t) return false;
      continue;
    }
    return b.filas.some((f) => f.some((c) => c.some((p) => p.imagenes.length)));
  }
  return false;
}

/** Los rotulos de las filas de la tabla de un codigo. */
const ROTULO = /^(Contexto|Procedimiento|Multa|Validación|Ejemplo|Criterio adicional|Información adicional|Submotivos|Puede informarse con|Se informa (siempre )?con)$/;

/** Lo que sigue al bloque i (sin contar parrafos vacios: un epigrafe si cuenta) es otro codigo o un titulo de seccion. */
function cierraElCodigo(bloques: BloqueManual[], i: number): boolean {
  for (let k = i + 1; k < bloques.length; k++) {
    const b = bloques[k]!;
    if (b.tipo === 'tabla') return !!b.filas[0] && !!cabezaDeCodigo(b.filas[0]);
    const t = limpio(b.p.texto);
    if (t) return TITULO_SECCION.test(t);
    if (b.p.imagenes.length) return false;
  }
  return true;
}

/** Un retoque del texto de un codigo ("manual" en correcciones-codigos.json): `de`, tal cual en el manual, pasa a `a` (vacio: no va). */
export type Retoque = { codigo: string; de: string; a: string };

/**
 * Pone los retoques en el texto de cada codigo: lo que el manual dice para el
 * auditor, de facturacion o de los tramites de la distribuidora no es para los lectores
 * (el usuario, 2026-12-25). Un renglon que queda vacio sale. Devuelve los que
 * no encontro (el manual cambio): esos no se pueden sacar solos.
 */
export function retocar(codigos: Map<string, CodigoManual>, retoques: Retoque[]): Retoque[] {
  return retoques.filter(({ codigo, de, a }) => {
    const c = codigos.get(codigo);
    const texto = c?.lineas.join('\n') ?? '';
    if (!c || !texto.includes(de)) return true;
    c.lineas = texto.replace(de, () => a).split('\n').map((l) => l.trim()).filter(Boolean);
    return false;
  });
}

/** Lee el manual: el texto y los dibujos de cada codigo, y el glosario. */
export function leerManual(path: string): Manual & { zip: ReturnType<typeof abrirZip> } {
  const zip = abrirZip(path);
  const xml = zip.texto('word/document.xml');
  if (!xml) throw new Error('El manual no parece un documento de Word (.docx).');
  const destinos = new Map<string, string>();
  for (const m of (zip.texto('word/_rels/document.xml.rels') ?? '').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1];
    const destino = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
    if (id && destino && !/TargetMode="External"/.test(m[0])) destinos.set(id, `word/${destino.replace(/^\/?word\//, '')}`);
  }
  const bloques = bloquesDelCuerpo(xml, numeracionesDe(zip.texto('word/numbering.xml') ?? ''));
  const codigos = new Map<string, CodigoManual>();
  const glosario: Manual['glosario'] = [];
  let version = '';
  let actual: CodigoManual | null = null;
  let enDibujo = false;
  const agregarDibujos = (ids: string[]): void => {
    for (const id of ids) {
      const d = destinos.get(id);
      if (actual && d && !actual.dibujos.includes(d)) actual.dibujos.push(d);
    }
  };
  // La ultima linea del codigo es de un parrafo (sin tablas ni fotos despues): puede seguir en el proximo.
  let trasParrafo = false;
  for (let i = 0; i < bloques.length; i++) {
    const b = bloques[i]!;
    if (b.tipo === 'tabla' || b.p.imagenes.length) trasParrafo = false;
    if (b.tipo === 'tabla') {
      const conFotos = b.filas.some((f) => f.some((c) => c.some((p) => p.imagenes.length)));
      const primera = b.filas[0];
      // En el manual pasado de PDF a Word, la tabla del codigo partida por el salto
      // de pagina sigue en otra tabla, que empieza sin rotulo o con uno de los rotulos.
      const sigueLaTabla = !!actual && !conFotos && !!primera && primera.length >= 2 && (!textoDe(primera[0]!) || ROTULO.test(textoDe(primera[0]!)));
      if ((primera && cabezaDeCodigo(primera)) || sigueLaTabla) {
        // Cada fila "ORDENATIVO 31 <tab> Visor sin números" empieza un
        // codigo (en el manual pasado de PDF a Word puede haber varios en una tabla).
        for (const fila of b.filas) {
          const cabeza = cabezaDeCodigo(fila);
          if (cabeza) {
            actual = { titulo: cabeza.titulo, lineas: [], dibujos: [] };
            codigos.set(cabeza.codigo, actual);
            enDibujo = false;
            continue;
          }
          if (!actual) continue;
          if (fila.length === 1) {
            const t = textoDe(fila[0]!);
            // Lo que sale de la pagina (cuantas veces se carga) no va.
            if (t && !t.startsWith('★')) actual.lineas.push(t);
            continue;
          }
          const rotulo = textoDe(fila[0]!).replace(/[\s:]+$/, '');
          const lineas = fila.slice(1).flatMap((c) => lineasDe(c));
          if (!rotulo) {
            // Una fila sin rotulo sigue la de arriba (en el manual pasado de PDF a
            // Word, la fila partida por el salto de pagina): puede seguir su oracion.
            const previa = actual.lineas[actual.lineas.length - 1];
            if (previa !== undefined && lineas[0] && sigueEn(previa, lineas[0])) actual.lineas[actual.lineas.length - 1] = `${previa} ${lineas.shift()}`;
            actual.lineas.push(...lineas);
          }
          // Una sola linea sin items va junto al rotulo ("Multa: ..."), como en la minuta.
          else if (lineas.length === 1 && !lineas[0]!.startsWith('• ')) actual.lineas.push(`${rotulo}: ${lineas[0]}`);
          else actual.lineas.push(`${rotulo}:`, ...lineas);
        }
        continue;
      }
      // El glosario: Termino / Definicion.
      const encabezado = (b.filas[0] ?? []).map((c) => textoDe(c));
      if (encabezado[0] === 'Término' && encabezado[1] === 'Definición') {
        for (const fila of b.filas.slice(1)) {
          const [termino = '', definicion = ''] = fila.map((c) => textoDe(c));
          if (termino && definicion) glosario.push({ termino, definicion });
        }
        actual = null;
        continue;
      }
      // Las tablas de fotos (Ejemplos, Auditoria interna...) no van: la pagina ya tiene esas fotos.
      if (actual && conFotos) continue;
      // En el manual pasado de PDF a Word, los epigrafes de unas fotos sueltas a veces quedan en una tabla aparte, justo abajo.
      if (actual && trasFotos(bloques, i)) continue;
      if (actual) for (const fila of b.filas) actual.lineas.push(...fila.flatMap((c) => lineasDe(c)));
      continue;
    }
    const t = limpio(b.p.texto);
    if (!version) {
      const v = /^(\d+\.\d+)$/.exec(t);
      if (v && /^Versi[oó]n$/i.test(limpio((bloques[i - 1] as { p?: ParrafoManual } | undefined)?.p?.texto ?? ''))) version = v[1]!;
    }
    if (!actual) continue;
    if (TITULO_SECCION.test(t) && !t.startsWith('Descripción')) {
      actual = null;
      continue;
    }
    if (t === 'Dibujo explicativo') {
      enDibujo = true;
      agregarDibujos(b.p.imagenes);
      continue;
    }
    const p = sinEpigrafes(b.p);
    const tp = limpio(p.texto);
    // El titulo de un grupo de fotos ("Signos de desprogramación o de falla", justo
    // antes de su tabla de fotos, o en el parrafo de las fotos mismas) no va.
    const titulo = tp.split(' ').length <= 10 && !/[.:]$/.test(tp);
    if (b.p.imagenes.length && (!tp || titulo)) {
      // En el manual pasado de PDF a Word a veces se pierde el titulo "Dibujo
      // explicativo": el dibujo es la imagen que cierra el codigo (las fotos
      // tienen su epigrafe abajo).
      if (enDibujo || (!tp && cierraElCodigo(bloques, i) && !trasTituloDeFotos(bloques, i))) agregarDibujos(b.p.imagenes);
      continue;
    }
    if (!tp) continue;
    enDibujo = false;
    if (antesDeFotos(bloques, i) && titulo) continue;
    const lineas = lineasDe([p]);
    const previa = actual.lineas[actual.lineas.length - 1];
    if (trasParrafo && previa !== undefined && lineas[0] && sigueEn(previa, lineas[0])) {
      actual.lineas[actual.lineas.length - 1] = `${previa} ${lineas.shift()}`;
    }
    actual.lineas.push(...lineas);
    trasParrafo = true;
  }
  if (!version) version = /\bv(\d+(?:\.\d+)+)/i.exec(path)?.[1] ?? '';
  const fecha = /<dcterms:modified[^>]*>(\d{4}-\d{2}-\d{2})/.exec(zip.texto('docProps/core.xml') ?? '')?.[1] ?? '';
  return { version, fecha, codigos, glosario, zip };
}
