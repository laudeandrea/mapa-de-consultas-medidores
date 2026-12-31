import { lazy, useState } from 'react';
import type { ComponentType } from 'react';
import Box from '@mui/material/Box';
import { Boton } from '../componentes/controles';

/*
 * Lo que se baja aparte (el usuario, 2026-10-06: achicar lo que se baja y lo
 * que el celular procesa al arrancar): las pestanas de los supervisores, la
 * Lista y Ordenativos. `perezosa` las baja la primera vez que se abren;
 * `precargada`, ademas, las prepara en un rato libre despues de arrancar
 * (2026-11-05): asi el arranque no las procesa y, al tocarlas, se muestran
 * enseguida. Sin eso, React deja el "Cargando…" por lo menos 300 ms aunque el
 * archivo llegue en 9 (lo guarda el service worker): Ordenativos tardaba en
 * abrirse 350 ms en lugar de 55.
 */

/** Si no se pudo bajar (se desplego una version nueva con la pagina abierta, o sin conexion): recargar. */
function NoSeCargo() {
  return (
    <Box role="alert" sx={{ m: '20px', p: '12px 14px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', border: '1px solid var(--run)', background: 'var(--runbg)', borderRadius: '3px', font: '13px/1.4 var(--sans)' }}>
      No se pudo cargar esta pestaña: puede haber una versión nueva de la página, o no hay conexión.
      <Boton primario icono="recargar" onClick={() => location.reload()}>
        Recargar la página
      </Boton>
    </Box>
  );
}

/** Algo que se baja la primera vez que se muestra (si falla, NoSeCargo). Va adentro de un Suspense. */
export function perezosa<P extends object>(cargar: () => Promise<ComponentType<P>>): ComponentType<P> {
  return lazy(async (): Promise<{ default: ComponentType<P> }> => {
    try {
      return { default: await cargar() };
    } catch {
      return { default: NoSeCargo as ComponentType<P> };
    }
  });
}

/** Cuanto despues de arrancar se preparan (el arranque, en un celular lento, tarda unos 2 s). */
const DESPUES_DE_ARRANCAR = 4000;

/** Corre fn en un rato libre, despues de arrancar (sin requestIdleCallback, como en Safari, igual). */
export function enUnRatoLibre(fn: () => void, despues = DESPUES_DE_ARRANCAR): void {
  setTimeout(() => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(fn, { timeout: 5000 });
    else fn();
  }, despues);
}

/**
 * Como perezosa, pero preparada en un rato libre despues de arrancar (si
 * `cuando()`: por ejemplo, la Lista solo para quien la tiene). Ya preparada,
 * se muestra directo, sin pasar por el Suspense; lo elegido al montarse queda
 * (cambiar de una a la otra la armaria de nuevo y perderia lo escrito).
 */
export function precargada<P extends object>(cargar: () => Promise<ComponentType<P>>, cuando: () => boolean = () => true): ComponentType<P> {
  let lista: ComponentType<P> | null = null;
  const traer = (): Promise<ComponentType<P>> =>
    cargar().then((c) => {
      lista = c;
      return c;
    });
  const Perezosa = perezosa(traer);
  enUnRatoLibre(() => {
    if (cuando()) traer().catch(() => {});
  });
  return function Precargada(props: P) {
    const [C] = useState<ComponentType<P>>(() => lista ?? Perezosa);
    return <C {...props} />;
  };
}
