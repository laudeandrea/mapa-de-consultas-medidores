import { useSyncExternalStore } from 'react';

/*
 * El celular: pantallas de hasta 760 px (el mismo corte de siempre). Ahi la
 * pagina cambia de forma: barra de abajo, tarjetas en lugar de tablas, hojas
 * que suben desde abajo y la ficha a pantalla completa.
 */
const CONSULTA = '(max-width: 760px)';
const medio = window.matchMedia(CONSULTA);

export const esMovil = (): boolean => medio.matches;

const suscribir = (aviso: () => void): (() => void) => {
  medio.addEventListener('change', aviso);
  return () => medio.removeEventListener('change', aviso);
};

/** Si la pantalla es de celular; se vuelve a dibujar al girar o cambiar el tamano. */
export function useMovil(): boolean {
  return useSyncExternalStore(suscribir, esMovil);
}

/*
 * Pantalla baja: el celular acostado o la PC con zoom alto (360 a 480 px de
 * alto). Las barras fijas del celular (cabecera, Datos al, la franja del
 * Mapa, la barra de abajo) ocupaban unos 290 de 360 px y en la Lista no
 * entraba ni una tarjeta (revision de pantallas, 2026-11-26): ahi se achican.
 * Para el `sx` de MUI; de pie no cambia nada.
 */
export const PANTALLA_BAJA = '@media (max-height: 480px)';

/*
 * Si el clic vino de un dedo (o un lapiz), para sumar fichas sin Ctrl. En el
 * celular ya suma cada toque, pero una tablet o un celular acostado de mas de
 * 760 px tienen el armado de PC y tampoco tienen Ctrl (revision de pantallas,
 * 2026-11-26). Chrome, Firefox y Safari nuevos dicen con que se hizo el clic
 * (pointerType; vacio con el teclado); si el navegador no lo dice, vale si la
 * pantalla tactil es la principal.
 */
const tactil = window.matchMedia('(pointer: coarse)');

export function conElDedo(ev: { nativeEvent: Event }): boolean {
  const tipo = (ev.nativeEvent as { pointerType?: string }).pointerType;
  return tipo === undefined ? tactil.matches : tipo === 'touch' || tipo === 'pen';
}

/**
 * Una pantalla de PC ancha (1600 px o mas): ahi el riel arranca con los
 * nombres de las pestanas (el usuario, 2026-10-07), sin achicar las tablas,
 * que estan medidas para 1440 px con el riel plegado.
 */
const ancha = window.matchMedia('(min-width: 1600px)');

export const esPantallaAncha = (): boolean => ancha.matches;

const suscribirAncha = (aviso: () => void): (() => void) => {
  ancha.addEventListener('change', aviso);
  return () => ancha.removeEventListener('change', aviso);
};

export function usePantallaAncha(): boolean {
  return useSyncExternalStore(suscribirAncha, esPantallaAncha);
}
