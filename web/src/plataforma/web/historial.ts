import { CARGAS_HISTORIAL, filasDeHistorial, juntarCargas, nombreHistorial, tablaHistorial } from '@visualizador/shared/motor/historial';
import { desempaquetar, empaquetar } from '@visualizador/shared/motor/paquete';
import { claveVisita } from '@visualizador/shared/reglas/reporte';
import type { FilaHistorial } from '@visualizador/shared/reglas/reporte';
import { bytesPaquete, hashDe } from './datos';
import { borrar, Conflicto, escribir, reemplazarVariosConHora } from './firestore';
import { cargasAnotadas, INDICE_HISTORIAL, leerIndiceHistorial } from './historial-indice';
import type { CargaHistorial } from './historial-indice';
import type { InfoPaquete, Manifiesto } from './tipos';

/*
 * Sube a Firestore el historial de los reportes cargados desde la pagina
 * (Cargar reportes, solo el admin; firestore.rules solo deja escribir esto a
 * un admin). Por cada paquete de historial que toca (repartidos por placa
 * como las fichas): baja el que hay, le suma las visitas nuevas (una por
 * medidor, dia, hora y tipo de actividad: la nueva reemplaza a la de antes),
 * lo vuelve a armar en sus dos versiones (con y sin ordenativos), sube las
 * partes con una version nueva ("w" y la hora) y, al final, el indice
 * (datos/historial) con las cargas (CARGAS_HISTORIAL, de una vez) y borra
 * las partes viejas. Si se corta en el medio, el
 * indice sigue apuntando a lo de antes: no queda nada a medias a la vista.
 * El indice se reescribe solo si nadie lo cambio desde que se leyo (otra
 * carga en otra pestana, o npm run publicar mientras tanto): si no, la carga
 * que terminaba segunda borraba en silencio lo de la primera. Las partes que
 * quedan sin usar las borra npm run publicar (pasada una hora).
 */

/** Como las partes de npm run publicar: menos de 1 MiB por documento. */
const PARTE = 900_000;

async function gzip(b: Uint8Array): Promise<Uint8Array> {
  const flujo = new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}

export interface ResultadoSubida {
  /** Paquetes de historial que se volvieron a armar (cada uno en sus dos versiones). */
  paquetes: number;
  visitas: number;
}

/**
 * Suma `nuevas` al historial cargado desde la pagina y anota `cargas`.
 * `fragmentos`: en cuantos paquetes se reparten las fichas publicadas.
 * `avance` recibe cuantos paquetes van y cuantos son.
 */
export async function subirHistorial(nuevas: FilaHistorial[], cargas: CargaHistorial[], fragmentos: number, avance: (hechos: number, total: number) => void): Promise<ResultadoSubida> {
  if (!fragmentos) throw new Error('Lo publicado no tiene las fichas de los medidores: publicá desde la PC primero.');
  const leido = await leerIndiceHistorial();
  const idx = leido ?? { fragmentos, paquetes: {}, cargasViejas: [], hora: '' };
  if (Object.keys(idx.paquetes).length && idx.fragmentos !== fragmentos) {
    throw new Error('El historial cargado desde la página está repartido distinto que lo publicado: publicá desde la PC (npm run publicar) y probá de nuevo.');
  }
  const porPaquete = new Map<string, FilaHistorial[]>();
  for (const f of nuevas) {
    const n = nombreHistorial(f.placa, fragmentos, true);
    const lista = porPaquete.get(n);
    if (lista) lista.push(f);
    else porPaquete.set(n, [f]);
  }
  const version = `w${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
  const paquetes: Record<string, InfoPaquete> = { ...idx.paquetes };
  // Para bajar los que ya hay con lo de siempre (y lo guardado en el navegador).
  const deAntes: Manifiesto = { version: '', publicado: '', paquetes: idx.paquetes };
  const reemplazados: { coleccion: string; nombre: string; info: InfoPaquete }[] = [];
  const tareas = [...porPaquete];
  const total = tareas.length;
  let hechos = 0;
  avance(0, total);
  const trabajar = async (): Promise<void> => {
    for (let t = tareas.shift(); t; t = tareas.shift()) {
      const [nombreGestion, filas] = t;
      const antes = idx.paquetes[nombreGestion] ? desempaquetar(await bytesPaquete(deAntes, nombreGestion)).tablas.get('lecturas') : undefined;
      const todas = new Map<string, FilaHistorial>();
      for (const f of antes ? filasDeHistorial(antes) : []) todas.set(claveVisita(f), f);
      for (const f of filas) todas.set(claveVisita(f), f);
      const lista = [...todas.values()];
      const versiones: [string, boolean, string][] = [
        [nombreGestion, true, 'gestion'],
        [nombreGestion.replace(/^gestion-/, ''), false, 'partes'],
      ];
      for (const [nombre, conOrdenativos, coleccion] of versiones) {
        const crudo = empaquetar([{ nombre: 'lecturas', ds: tablaHistorial(lista, conOrdenativos) }]);
        const gz = await gzip(crudo);
        let partes = 0;
        for (let i = 0; i < gz.length; i += PARTE) await escribir(`${coleccion}/${version}-${nombre}-${partes++}`, { datos: gz.subarray(i, i + PARTE) });
        const viejo = paquetes[nombre];
        if (viejo) reemplazados.push({ coleccion, nombre, info: viejo });
        paquetes[nombre] = { partes, bytes: gz.length, crudo: crudo.length, hash: await hashDe(gz), version, ...(coleccion === 'gestion' ? { coleccion } : {}) };
      }
      avance(++hechos, total);
    }
  };
  await Promise.all([trabajar(), trabajar(), trabajar(), trabajar()]);
  // Recien ahora la pagina ve lo nuevo: el indice apunta a las partes nuevas. Las cargas (quien y que archivo) van
  // aparte, en lo que lee solo el admin, con las que hubiera en el indice de antes; las dos cosas juntas o ninguna.
  const anotadas = juntarCargas(cargas, await cargasAnotadas(), idx.cargasViejas);
  // Sin indice: solo si sigue sin haberlo; con indice, solo si es el mismo que se leyo.
  const condicion = !leido ? { siNoCambioDesde: null } : leido.hora ? { siNoCambioDesde: leido.hora } : {};
  try {
    await reemplazarVariosConHora([
      { ruta: INDICE_HISTORIAL, datos: { fragmentos, paquetes }, campoHora: 'actualizado', ...condicion },
      { ruta: CARGAS_HISTORIAL, datos: { cargas: anotadas }, campoHora: 'actualizado' },
    ]);
  } catch (err) {
    if (err instanceof Conflicto) {
      throw new Error('Mientras se cargaba, el historial cambió (otra carga, o se publicó desde la PC): no se guardó nada. Volvé a cargar los mismos archivos.');
    }
    throw err;
  }
  // Las partes de antes ya no las pide nadie (si alguna no se borra, npm run publicar las borra despues).
  const viejas = reemplazados.flatMap((r) => Array.from({ length: r.info.partes }, (_, i) => `${r.coleccion}/${r.info.version}-${r.nombre}-${i}`));
  const limpiar = async (): Promise<void> => {
    for (let ruta = viejas.pop(); ruta; ruta = viejas.pop()) await borrar(ruta).catch(() => {});
  };
  await Promise.all([limpiar(), limpiar(), limpiar(), limpiar()]);
  return { paquetes: total, visitas: nuevas.length };
}
