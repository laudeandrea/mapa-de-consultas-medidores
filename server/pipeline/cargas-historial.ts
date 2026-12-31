import { CARGAS_HISTORIAL, cargasDe, juntarCargas } from '@visualizador/shared/motor/historial';
import type { Dato, Firebase } from './firebase.ts';
import { Conflicto } from './firebase.ts';

/*
 * Los reportes cargados desde la pagina (Cargar reportes: que archivo y quien,
 * con su mail) estaban en datos/historial, el indice del historial, que leen
 * todos los permitidos, tambien los lectores. Desde el 2026-12-17 van en
 * CARGAS_HISTORIAL, que lee solo el admin (firestore.rules). npm run publicar
 * pasa ahi los que todavia esten en el indice y los saca de el; la pagina hace
 * lo mismo la proxima vez que se carga un reporte (historial.ts).
 */

/** Lo que usa de la conexion a Firebase (en las pruebas, uno de mentira). */
export type FirebaseCargas = Pick<Firebase, 'leer' | 'leerConHora' | 'escribir'>;

const INDICE = 'datos/historial';

/**
 * Pasa las cargas que queden en datos/historial a CARGAS_HISTORIAL (juntas con
 * las que ya haya alla) y las saca del indice, solo si la pagina no lo cambio
 * mientras tanto (si lo cambio, ya no las tiene o se sacan en la proxima).
 * Devuelve cuantas encontro.
 */
export async function moverCargas(fs: FirebaseCargas): Promise<number> {
  const leido = await fs.leerConHora<Record<string, Dato>>(INDICE);
  if (!leido || !('cargas' in leido.datos)) return 0;
  const { cargas: viejas, ...resto } = leido.datos;
  const lista = cargasDe(viejas);
  if (lista.length) {
    const ya = await fs.leer<{ cargas?: Dato }>(CARGAS_HISTORIAL);
    await fs.escribir(CARGAS_HISTORIAL, { cargas: juntarCargas(lista, cargasDe(ya?.cargas)), actualizado: new Date() });
  }
  try {
    await fs.escribir(INDICE, { ...resto, actualizado: new Date() }, { siNoCambioDesde: leido.hora });
  } catch (err) {
    if (!(err instanceof Conflicto)) throw err;
    console.log('Reportes cargados desde la pagina: el indice cambio mientras se pasaban; se terminan de sacar en la proxima publicacion.');
    return lista.length;
  }
  console.log(`Reportes cargados desde la pagina: ${lista.length} pasados a ${CARGAS_HISTORIAL} (solo los ve el admin).`);
  return lista.length;
}
