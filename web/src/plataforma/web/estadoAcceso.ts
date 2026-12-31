import { create } from 'zustand';

/*
 * Lo que muestra la pantalla de acceso de la pagina web (Acceso.tsx) mientras
 * arranca: pedir la sesion, la barra de carga de los datos o un error. La
 * maneja arranque.ts.
 */
export type PasoAcceso =
  | { tipo: 'nada' }
  | { tipo: 'sesion'; aviso: string; listo: () => void }
  | { tipo: 'carga'; texto: string; bajado: number; total: number }
  | { tipo: 'error'; mensaje: string };

export const useAcceso = create<{ paso: PasoAcceso }>()(() => ({ paso: { tipo: 'nada' } }));

/** El formulario de mail y contrasena; vuelve cuando entro. */
export function pedirSesion(aviso = ''): Promise<void> {
  return new Promise((listo) => useAcceso.setState({ paso: { tipo: 'sesion', aviso, listo } }));
}

/** La barra de carga de los datos: `avance` suma bytes bajados, `texto` cambia lo que dice. */
export function mostrarCarga(total: number): { avance: (bytes: number) => void; texto: (t: string) => void } {
  useAcceso.setState({ paso: { tipo: 'carga', texto: '', bajado: 0, total } });
  const actual = (): Extract<PasoAcceso, { tipo: 'carga' }> | null => {
    const p = useAcceso.getState().paso;
    return p.tipo === 'carga' ? p : null;
  };
  return {
    avance: (bytes) => {
      const p = actual();
      if (p) useAcceso.setState({ paso: { ...p, bajado: p.bajado + bytes } });
    },
    texto: (t) => {
      const p = actual();
      if (p) useAcceso.setState({ paso: { ...p, texto: t } });
    },
  };
}

export const mostrarError = (mensaje: string): void => useAcceso.setState({ paso: { tipo: 'error', mensaje } });
