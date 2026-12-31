import { cuandoAR, diaAR, diasEntre, hoyAR } from '@visualizador/shared/reglas/fechas';
import type { Meta } from '@visualizador/shared/contrato';

/*
 * Hasta cuando llegan los datos (la lectura mas nueva o la ultima vez que se
 * trajeron del portal), para la franja de abajo de la barra (DatosAl.tsx):
 * ambar si son de hace mas de DIAS_VIEJOS dias, o sin conexion (pagina web).
 * Antes, desde los dos dias; como se actualizan a pedido, casi siempre quedaba
 * en ambar y parecia un error (el usuario, 2026-10-07).
 */

/** Desde cuantos dias atras los datos se marcan como viejos (en ambar). */
export const DIAS_VIEJOS = 7;
export interface DatosAl {
  /** "Datos al martes 29/09, 15:52 (hoy)", entero. */
  texto: string;
  /** "martes 29/09, 15:52" (vacio si no se sabe). */
  cuando: string;
  /** Lo que va antes y despues de la fecha: "Datos al " y " (hoy)". */
  antes: string;
  despues: string;
  viejo: boolean;
  ayuda: string;
}

export const sinConexion = (): boolean => document.documentElement.dataset['sinConexion'] === 'si';

const AYUDA = 'La lectura más nueva o la última vez que se trajeron los datos del portal. Se actualizan a pedido.';

export function datosAl(meta: Meta): DatosAl | null {
  const offline = sinConexion();
  if (!meta.datosAl) {
    if (!offline) return null;
    const texto = 'Sin conexión: se ven los datos guardados en este celular.';
    return { texto, cuando: '', antes: texto, despues: '', viejo: true, ayuda: texto };
  }
  const atras = diasEntre(diaAR(meta.datosAl), hoyAR());
  const hace = atras <= 0 ? ' (hoy)' : atras === 1 ? ' (ayer)' : ` (hace ${atras} días)`;
  const cuando = cuandoAR(meta.datosAl);
  const texto = `Datos al ${cuando}${hace}`;
  return {
    texto: offline ? `Sin conexión · ${texto}, guardados en este celular` : texto,
    cuando,
    antes: offline ? 'Sin conexión · Datos al ' : 'Datos al ',
    despues: offline ? `${hace}, guardados en este celular` : hace,
    viejo: atras > DIAS_VIEJOS || offline,
    ayuda: `${texto}. ${AYUDA}`,
  };
}
