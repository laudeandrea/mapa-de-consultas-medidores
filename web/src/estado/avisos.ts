import { create } from 'zustand';

/*
 * Los avisos cortos de abajo ("Filtros quitados.", "Listo: 1.679 filas en
 * Excel."): uno a la vez, 2,6 s los comunes y 6 s los de error. Los errores
 * se avisan tambien a quien los anota (en la pagina web, el registro de
 * errores: plataforma/web/fallos).
 */
interface Aviso {
  texto: string;
  error: boolean;
  /** Cambia con cada aviso, para volver a mostrar uno igual al anterior. */
  n: number;
}

export const useAviso = create<{ aviso: Aviso | null }>()(() => ({ aviso: null }));

let timer: ReturnType<typeof setTimeout> | undefined;
let alAvisarError: ((mensaje: string) => void) | null = null;

export function alMostrarError(fn: (mensaje: string) => void): void {
  alAvisarError = fn;
}

export function avisar(texto: string, error = false): void {
  if (error) alAvisarError?.(texto);
  useAviso.setState((s) => ({ aviso: { texto, error, n: (s.aviso?.n ?? 0) + 1 } }));
  if (timer !== undefined) clearTimeout(timer);
  timer = setTimeout(() => useAviso.setState({ aviso: null }), error ? 6000 : 2600);
}
