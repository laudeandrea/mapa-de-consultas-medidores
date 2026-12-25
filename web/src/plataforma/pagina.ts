import { create } from 'zustand';
import type { Rol } from '../estado/estado';

/*
 * Lo de la sesion de la pagina web que se ve en la barra de arriba (en el
 * celular, en el menu): el rol (el mail, solo al pasar el mouse), el modo
 * prueba y como cerrar la sesion. En la PC (npm start) queda vacio: no hay
 * sesion.
 */
export interface SesionPagina {
  /** Hay pagina web (Firebase o la de prueba). */
  web: boolean;
  mail: string;
  /** El rol de la cuenta ('' en la PC). */
  rol: Rol | '';
  /** La pagina de prueba (dist/paquetes, sin Firebase ni login). */
  prueba: boolean;
  salir: (() => void) | null;
}

export const useSesionPagina = create<SesionPagina>()(() => ({ web: false, mail: '', rol: '', prueba: false, salir: null }));

/** Como se llama cada rol en la pantalla. */
export const NOMBRE_ROL: Record<Rol, string> = { admin: 'Administrador', supervisor: 'Supervisor', lector: 'Lector' };

/** "Administrador" o "Modo prueba · Administrador" (vacio en la PC): el rol, no el mail (el usuario, 2026-10-07). */
export function textoSesion(s: SesionPagina): string {
  if (!s.web) return '';
  const rol = s.rol ? NOMBRE_ROL[s.rol] : '';
  return s.prueba ? ['Modo prueba', rol].filter(Boolean).join(' · ') : rol;
}
