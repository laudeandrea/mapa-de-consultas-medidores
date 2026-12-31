import { create } from 'zustand';

/*
 * Recorrer la ruta medidor por medidor (el usuario, 2026-10-10): con un
 * medidor de la lista marcado en el mapa, "Anterior" y "Siguiente" pasan al
 * de antes o al de despues en el orden de la lista. La ficha de la ruta lo
 * publica aca; en el celular, con la ficha bajada, lo usa el boton de abajo
 * ("◀ Volver a la ruta · 4 de 84 ▶").
 */

export interface NavRuta {
  ruta: string;
  /** El marcado: su lugar (desde 1) entre los de la lista con ubicacion, y cuantos son. */
  posicion: number;
  total: number;
  /** Secuencia del marcado (para decir cual es). */
  orden: string;
  anterior: (() => void) | null;
  siguiente: (() => void) | null;
}

export const useNavRuta = create<{ nav: NavRuta | null }>()(() => ({ nav: null }));

/**
 * Solo si cambia lo que se ve (la ficha de la ruta esta adentro del panel que
 * lo muestra: guardarlo en cada dibujo volveria a dibujar la ficha, sin fin).
 * Por eso anterior y siguiente tienen que llamar siempre a lo ultimo de la
 * ficha (ver FichaRuta), no a lo del dibujo en que se guardaron.
 */
export function ponerNavRuta(nav: NavRuta | null): void {
  const a = useNavRuta.getState().nav;
  const igual =
    a === nav ||
    (!!a && !!nav && a.ruta === nav.ruta && a.posicion === nav.posicion && a.total === nav.total && a.orden === nav.orden && !a.anterior === !nav.anterior && !a.siguiente === !nav.siguiente);
  if (!igual) useNavRuta.setState({ nav });
}
