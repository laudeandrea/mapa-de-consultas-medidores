import { create } from 'zustand';
import { abrirCapa, cerrarCapa } from '../lib/capas';
import { estado, useEstado } from './estado';
import type { TabName } from './estado';

/*
 * El panel de detalle (la ficha de un medidor o de una ruta). Es de la pestana donde se abrio: al pasar a otra se oculta, sin perder
 * lo que muestra, y al volver aparece como estaba; si se cerro, no. En el
 * celular ocupa la pantalla y el boton "atras" lo cierra.
 */

/** Una fila de una tabla de analisis (columna -> valor). */
export type Fila = Record<string, string>;

export type ContenidoDetalle =
  | {
      tipo: 'medidor';
      rowId: number;
      values: string[];
      /** Volver a lo que estaba abierto antes (la ruta, Cerca mio). */
      volver?: () => void;
      volverEtiqueta?: string;
    }
  | { tipo: 'ruta'; ruta: string; soloPendientes: boolean };

interface EstadoDetalle {
  contenido: ContenidoDetalle | null;
  /** La pestana donde se abrio. */
  tab: TabName | null;
  /** Oculto al pasar a otra pestana (vuelve al volver a la suya). */
  guardado: boolean;
  /** Cambia cada vez que se abre algo (para volver arriba de todo). */
  n: number;
  /**
   * En el celular, bajada para ver el mapa (el usuario, 2026-10-10: tocar un
   * medidor de la ruta lo marca en el mapa): sigue armada, sin perder la lista
   * ni donde estaba, y un boton la vuelve a subir.
   */
  minimizado: boolean;
}

export const useDetalle = create<EstadoDetalle>()(() => ({ contenido: null, tab: null, guardado: false, n: 0, minimizado: false }));

/** Se ve ahora (abierto, de la pestana de ahora y sin bajar). */
export const detalleVisible = (d: EstadoDetalle): boolean => d.contenido !== null && !d.guardado && !d.minimizado;

/** Abierta en la pestana de ahora, aunque este bajada (en el celular, para ver el mapa). */
export const detalleAbierto = (d: EstadoDetalle): boolean => d.contenido !== null && !d.guardado;

/** Cerrado desde "atras": solo se oculta (el historial ya se movio) y no vuelve al cambiar de pestana. */
function ocultarDetalle(): void {
  useDetalle.setState({ contenido: null, tab: null, guardado: false, minimizado: false });
}

/** Abre algo en el panel (reemplaza lo que hubiera). */
export function mostrarDetalle(contenido: ContenidoDetalle): void {
  const d = useDetalle.getState();
  // Bajada en el celular, la ficha sigue abierta (con su paso del historial): no se agrega otro.
  const yaAbierta = detalleAbierto(d);
  useDetalle.setState({ contenido, tab: estado().tab, guardado: false, n: d.n + 1, minimizado: false });
  if (!yaAbierta) abrirCapa(ocultarDetalle);
}

/**
 * En el celular: baja la ficha para ver el mapa, sin cerrarla (su paso del
 * historial queda: "atras" la cierra del todo). restaurarDetalle la sube como
 * estaba.
 */
export function minimizarDetalle(): void {
  if (detalleVisible(useDetalle.getState())) useDetalle.setState({ minimizado: true });
}

export function restaurarDetalle(): void {
  useDetalle.setState({ minimizado: false });
}

/** Cierra el panel desde la pantalla (la cruz, Escape, un boton). */
export function cerrarDetalle(): void {
  if (!detalleAbierto(useDetalle.getState())) return;
  ocultarDetalle();
  cerrarCapa(ocultarDetalle);
}

/** Al cambiar de pestana: se oculta si es de otra; vuelve si es de esta y estaba guardado. */
function detalleDeLaPestana(tab: TabName): void {
  const d = useDetalle.getState();
  if (!d.tab || !d.contenido) return;
  if (d.tab !== tab && !d.guardado) {
    useDetalle.setState({ guardado: true });
    cerrarCapa(ocultarDetalle);
  } else if (d.tab === tab && d.guardado) {
    useDetalle.setState({ guardado: false });
    abrirCapa(ocultarDetalle);
  }
}

let escuchando = false;
/** Engancha el panel a los cambios de pestana (una vez, al arrancar). */
export function iniciarDetalle(): void {
  if (escuchando) return;
  escuchando = true;
  let anterior = estado().tab;
  let busqueda = estado().search;
  let punto = estado().punto;
  useEstado.subscribe((e) => {
    // Una busqueda nueva saca de la derecha lo que se estaba viendo (la ruta o el medidor de antes; el usuario,
    // 2026-11-11). Si la busqueda abre un medidor (una sugerencia en el celular), su ficha se abre despues.
    if (e.search !== busqueda) {
      busqueda = e.search;
      if (e.search.trim()) cerrarDetalle();
    }
    // Unas coordenadas pegadas tambien: en el celular la ficha tapa el mapa, donde se marca el punto.
    if (e.punto !== punto) {
      punto = e.punto;
      if (e.punto) cerrarDetalle();
    }
    if (e.tab === anterior) return;
    anterior = e.tab;
    detalleDeLaPestana(e.tab);
  });
}
