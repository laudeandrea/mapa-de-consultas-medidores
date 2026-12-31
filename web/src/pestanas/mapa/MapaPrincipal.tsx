import { useEffect, useRef } from 'react';
import Box from '@mui/material/Box';
import { avisar } from '../../estado/avisos';
import { mostrarDetalle } from '../../estado/detalle';
import { conLista, cuentaActivos, estado, hayFiltros, ponerBusqueda, ponerFiltro, quitarFiltros, useEstado } from '../../estado/estado';
import { esMovil } from '../../lib/movil';
import { MapaVivo } from '../../mapa/MapaVivo';
import '../../mapa/mapa.css';
import { consultaDelMapa, gruposDeVista, useConsultaDelMapa, useVistas, vistaActiva } from './vistas';
import { useHoy } from './hoy';

/*
 * El mapa de la pestana Mapa: los medidores con la vista, la busqueda y los
 * filtros de la pantalla, y las zonas de las rutas. Recuerda donde quedo.
 * Tocar un medidor abre su ventanita; una zona, la ficha de la ruta. Unas
 * coordenadas pegadas en el buscador se marcan con su alfiler y su ventanita
 * (en que ruta cae, el medidor mas cercano y "Medidores cerca": onCercanos).
 */

let principal: MapaVivo | null = null;
let focoPendiente: { lat: number; lng: number; rowId?: number; mantenerZoom?: boolean } | null = null;

/** "Ver en el mapa" (desde una ficha): el mapa principal centrado en el medidor, con su ventanita. */
export function verEnMapaPrincipal(lat: number, lng: number, rowId?: number): void {
  useEstado.setState({ tab: 'mapa', modo: 'mapa' });
  if (principal) {
    principal.enfocar(lat, lng, rowId);
    void principal.actualizar();
  } else focoPendiente = { lat, lng, ...(rowId === undefined ? {} : { rowId }) };
}

/**
 * Se entro en una ruta (su ficha): buscandola, el mapa principal ya dibuja sus
 * medidores. Con `paraLaProxima`, para la consulta que viene ("Ver en el
 * mapa" de la ficha, que pone el filtro de la ruta).
 */
export function abrirRutaEnMapa(ruta: string, paraLaProxima = false): void {
  principal?.abrirRuta(ruta, paraLaProxima);
}

/**
 * Un medidor de la lista de la ficha de la ruta (el usuario, 2026-10-10: "el
 * mapa debe mostrar el lugar exacto de ese mismo medidor en la ruta,
 * centrando la pantalla en el"): el mapa principal se centra en el, con el
 * alfiler grande, sin abrir la ventanita y con el zoom que tenia (el usuario,
 * 2026-10-11: "no hace falta que haga zoom"). Solo en la pestana Mapa (si estaba en
 * la Lista, pasa al mapa); devuelve si lo marco.
 */
export function centrarEnMedidor(lat: number, lng: number): boolean {
  const e = estado();
  if (e.tab !== 'mapa') return false;
  if (e.modo !== 'mapa') useEstado.setState({ modo: 'mapa' });
  if (principal) {
    principal.enfocar(lat, lng, undefined, true);
    void principal.actualizar();
  } else focoPendiente = { lat, lng, mantenerZoom: true };
  return true;
}

/** El recorrido de la ruta abierta en su ficha (sus medidores en el orden de lectura), o null para sacarlo. */
export function mostrarRecorridoEnMapa(puntos: Array<{ lat: number; lng: number; orden: string }> | null): void {
  principal?.mostrarRecorrido(puntos);
}

/** Donde esta el celular (para "Cerca mio"): lo marca en el mapa principal. */
export function ubicarmeEnElMapa(): Promise<{ lat: number; lng: number; precision: number }> {
  if (!principal) return Promise.reject(new Error('El mapa todavía no está listo.'));
  return principal.ubicarme();
}

export function MapaPrincipal({ visible, onCercanos }: { visible: boolean; onCercanos?: (lat: number, lng: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const mapa = useRef<MapaVivo | null>(null);
  // El mapa se arma una vez: "Medidores cerca" llama siempre al de ahora.
  const cercanos = useRef(onCercanos);
  cercanos.current = onCercanos;
  const punto = useEstado((e) => e.punto);
  const spec = useConsultaDelMapa({ sinOrden: true });
  // La vista (Todo o no) cambia la forma de la consulta: se vuelve a encuadrar.
  const vista = useEstado((e) => e.vista);
  useHoy((h) => h.info);
  const porCodigo = useVistas((v) => v.porCodigo);
  const activa = vistaActiva();
  const activaAntes = useRef(activa);

  useEffect(() => {
    const e = estado();
    const m = new MapaVivo(host.current!, {
      meta: e.meta,
      consulta: () => ({ ...consultaDelMapa(), sort: [] }),
      conFiltro: () => hayFiltros(estado()) || vistaActiva(),
      consultaDeRuta: () => cuentaActivos(estado().cols['ruta']) > 0 || /(^|\s)ruta\s*:/i.test(estado().search),
      numeroSolo: () => {
        const t = estado().search.trim();
        return /^\d{6,}$/.test(t) ? t : null;
      },
      grupos: gruposDeVista,
      guardarVista: true,
      alAbrirFila: (rowId, values) => mostrarDetalle({ tipo: 'medidor', rowId, values }),
      // "Ver medidores en la lista": todos los de la ruta, en la Lista.
      alVerRutaEnLista: (ruta) => {
        ponerFiltro('ruta', { values: [ruta] });
        useEstado.setState({ vista: 'todo', modo: 'lista', tab: 'mapa' });
      },
      // La ruta en su ficha; en "Sin leer", solo lo que falta leer.
      alTocarZona: (ruta) => mostrarDetalle({ tipo: 'ruta', ruta, soloPendientes: estado().vista === 'sinleer' }),
      // "N sin ubicacion": esos medidores, en la Lista.
      alSinUbicacion: () => {
        ponerFiltro(estado().meta.lat, { empty: 'empty' });
        useEstado.setState({ modo: 'lista', tab: 'mapa' });
      },
      sinLista: () => !conLista(),
      alFiltrarZona: (b) => {
        const { lat, lng } = estado().meta;
        ponerFiltro(lat, { min: b.minLat.toFixed(6), max: b.maxLat.toFixed(6) });
        ponerFiltro(lng, { min: b.minLng.toFixed(6), max: b.maxLng.toFixed(6) });
        avisar('Se muestran solo los medidores de esta zona.');
      },
      avisar,
      esMovil,
      // La leyenda desplegada o no, como la dejo el usuario (se guarda con las demas preferencias).
      leyendaAbierta: () => estado().leyenda,
      alCambiarLeyenda: (abierta) => useEstado.setState({ leyenda: abierta }),
      // Sin ningun resultado: el cartel muestra lo buscado y borra la busqueda (o, sin texto, los filtros).
      textoBuscado: () => estado().search.trim(),
      alQuitarBusqueda: () => (estado().search.trim() ? ponerBusqueda('') : quitarFiltros()),
      alVerCercanos: (lat, lng) => cercanos.current?.(lat, lng),
    });
    mapa.current = m;
    principal = m;
    if (focoPendiente) {
      m.enfocar(focoPendiente.lat, focoPendiente.lng, focoPendiente.rowId, focoPendiente.mantenerZoom);
      focoPendiente = null;
    }
    return () => {
      m.destruir();
      if (principal === m) principal = null;
    };
  }, []);

  // El punto pegado en el buscador, antes que la consulta (que cambia con el: la busqueda se saca): asi el mapa va
  // al punto en lugar de encuadrar todos los medidores.
  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    m.marcarPunto(punto);
    if (punto && visible) void m.actualizar();
    // Solo cuando cambia el punto (al mostrarse el mapa, lo actualiza el efecto de abajo).
  }, [punto]);

  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    if (activa !== activaAntes.current) {
      activaAntes.current = activa;
      m.reencuadrar();
    }
    if (visible) void m.actualizar();
  }, [spec, visible, activa, vista, porCodigo]);

  return <Box ref={host} sx={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex', position: 'relative' }} />;
}
