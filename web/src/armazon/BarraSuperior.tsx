import { useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Tooltip from '@mui/material/Tooltip';
import { alternarRiel, conMapa, useEstado, useRielAbierto } from '../estado/estado';
import { Buscador } from '../buscador/Buscador';
import { Boton, BotonIcono } from '../componentes/controles';
import { textoSesion, useSesionPagina } from '../plataforma/pagina';
import { Icono } from '../tema/Icono';
import { useAcciones } from './acciones';
import type { Accion } from './acciones';
import { Marca } from './Marca';

/*
 * PC: la barra de arriba (48 px). El menu que despliega el riel, la marca (el
 * logo de la empresa y el titulo), el buscador y las acciones: Recargar (solo en la
 * PC: en la pagina web los datos se traen solos al entrar), el parte del dia,
 * Compartir vista, Descargar (Excel, PDF o CSV, en un menu), Privacidad y el
 * tema; a la derecha de todo, el rol de la cuenta y Cerrar sesion (pagina
 * web; el usuario, 2026-10-07). Los filtros se quitan en su franja ("Quitar
 * todos", FichasFiltros.tsx) y hasta cuando llegan los datos va en la franja
 * de abajo de la barra (DatosAl.tsx).
 */

/** Descargar: un boton con los formatos en un menu (el usuario, 2026-10-07: uno solo en vez de CSV, Excel y PDF sueltos). */
function MenuDescargar({ acciones, compacto }: { acciones: Accion[]; compacto: boolean }) {
  const [ancla, setAncla] = useState<HTMLElement | null>(null);
  const abrir = (ev: MouseEvent<HTMLButtonElement>): void => setAncla(ev.currentTarget);
  const titulo = 'Descargar lo que muestra esta pestaña, con sus filtros';
  return (
    <>
      {compacto ? (
        <BotonIcono id="btn-descargar" icono="bajar" nombre="Descargar" titulo={titulo} onClick={abrir} />
      ) : (
        <Boton id="btn-descargar" icono="bajar" titulo={titulo} onClick={abrir} aria-haspopup="menu" aria-expanded={!!ancla}>
          Descargar
          <Icono nombre="abajo" t={12} style={{ marginLeft: 2, opacity: 0.8 }} />
        </Boton>
      )}
      <Menu
        anchorEl={ancla}
        open={!!ancla}
        onClose={() => setAncla(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { mt: '4px', minWidth: 190, border: '1px solid var(--bd2)', background: 'var(--s2)', boxShadow: 'var(--som)' } }, list: { dense: true, sx: { py: '4px' } } }}
      >
        {acciones.map((a) => (
          <MenuItem
            key={a.id}
            id={`btn-${a.id}`}
            title={a.titulo}
            onClick={() => {
              setAncla(null);
              a.onClick();
            }}
            sx={{ gap: 1.25, minHeight: 32, font: '13px var(--sans)', color: 'var(--tx)', '&:hover': { background: 'var(--hov)' } }}
          >
            <Icono nombre={a.icono} t={15} style={{ color: 'var(--ap)' }} />
            {a.texto}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}

/** Un boton de la barra: con su texto o, con `compacto`, solo el icono (el nombre al pasar el mouse). */
function BotonAccion({ a, compacto }: { a: Accion; compacto: boolean }) {
  if (a.texto && !compacto)
    return (
      <Boton id={`btn-${a.id}`} icono={a.icono} titulo={a.titulo} onClick={a.onClick} disabled={a.disabled ?? false}>
        {a.texto}
      </Boton>
    );
  return <BotonIcono id={`btn-${a.id}`} icono={a.icono} nombre={a.texto || a.titulo} titulo={a.texto ? `${a.texto}: ${a.titulo}` : a.titulo} onClick={a.onClick} disabled={a.disabled ?? false} />;
}

/**
 * Pagina web: el rol de la cuenta ("Administrador"), o "Modo prueba · Administrador".
 * Al pasar el mouse, solo el mail de la cuenta (el usuario, 2026-10-07: lo que
 * ve cada rol era redundante).
 */
function SesionPc({ oculto }: { oculto: boolean }) {
  const sesion = useSesionPagina();
  const texto = textoSesion(sesion);
  if (!texto) return null;
  // Sin lugar (una tablet parada): queda para los lectores de pantalla, sin ocupar la barra.
  if (oculto)
    return (
      <Box component="span" className="sesion-rol" sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>
        {texto}
      </Box>
    );
  return (
    <Tooltip title={sesion.prueba ? `${texto}. Datos de dist/paquetes, sin Firebase.` : sesion.mail}>
      <Box component="span" className="sesion-rol" sx={{ font: '500 12.5px var(--sans)', color: 'var(--tx2)', whiteSpace: 'nowrap', flexShrink: 0 }}>
        {texto}
      </Box>
    </Tooltip>
  );
}

/**
 * Las acciones y, a la derecha de todo, el rol y Cerrar sesion. Con
 * `compacto` (no entran con su texto, por ejemplo en la pagina web, que suma
 * Compartir vista, Privacidad y la sesion), los botones quedan con su icono y
 * el nombre al pasar el mouse.
 */
function Acciones({ acciones, compacto, sinRol }: { acciones: Accion[]; compacto: boolean; sinRol: boolean }) {
  const descargas = acciones.filter((a) => a.exportar);
  const salir = acciones.find((a) => a.id === 'salir');
  const sesion = textoSesion(useSesionPagina());
  const piezas: ReactNode[] = [];
  let descargarPuesto = false;
  for (const a of acciones) {
    if (a === salir) continue;
    if (a.exportar) {
      if (!descargarPuesto) piezas.push(<MenuDescargar key="descargar" acciones={descargas} compacto={compacto} />);
      descargarPuesto = true;
    } else piezas.push(<BotonAccion key={a.id} a={a} compacto={compacto} />);
  }
  return (
    <Box className="acciones" sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 1.5, flexShrink: 0 }}>
      {piezas}
      {sesion || salir ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, ml: 0.5, pl: 1.5, borderLeft: '1px solid var(--bd)' }}>
          <SesionPc oculto={sinRol} />
          {salir ? <BotonAccion a={salir} compacto={compacto} /> : null}
        </Box>
      ) : null}
    </Box>
  );
}

/** Lo que ocupa un elemento de la barra, con sus margenes. */
function ancho(el: Element): number {
  const cs = getComputedStyle(el);
  return el.getBoundingClientRect().width + Number.parseFloat(cs.marginLeft) + Number.parseFloat(cs.marginRight);
}

/** El buscador puede achicarse hasta este ancho (Buscador.tsx). */
const BUSCADOR_MINIMO = 280;

export function BarraSuperior() {
  const riel = useRielAbierto();
  // El buscador es de medidores: sin el Mapa (un lector), no va.
  const buscador = useEstado(conMapa);
  // Lo que es solo del menu del celular (Recargar, en la pagina web) no va en la barra.
  const acciones = useAcciones().filter((a) => a.visible && !a.soloMenu);
  const sesion = textoSesion(useSesionPagina());
  const barra = useRef<HTMLElement>(null);
  /**
   * Cuanto se achica la barra para entrar: 0, los botones con su texto; 1,
   * solo con su icono (compacto); 2, ademas sin el titulo y sin el rol (una
   * tablet parada, 768 px: con los iconos todavia no entraba y quedaban
   * afuera el rol y Cerrar sesion; 2026-11-20).
   */
  const [nivel, setNivel] = useState(0);
  /** El ancho que necesita la barra en el nivel 0 y en el 1 (se mide en cada uno). */
  const necesita = useRef<[number, number]>([0, 0]);
  // Otros botones (u otro rol): se vuelve a medir con el texto.
  const clave = `${acciones.map((a) => a.id).join(',')}|${sesion}`;
  useLayoutEffect(() => {
    necesita.current = [0, 0];
    setNivel(0);
  }, [clave]);
  useLayoutEffect(() => {
    const h = barra.current;
    if (!h) return undefined;
    const medir = (): void => {
      if (nivel < 2) {
        let total = 0;
        for (const c of h.children) {
          const papel = (c as HTMLElement).dataset['barra'];
          if (papel === 'espacio') continue;
          total += papel === 'buscador' ? BUSCADOR_MINIMO : ancho(c);
        }
        necesita.current[nivel as 0 | 1] = total;
        if (h.clientWidth < total) {
          setNivel(nivel + 1);
          return;
        }
      }
      // Hay mas lugar: el nivel anterior, si ahora entra.
      const anterior = nivel - 1;
      if (anterior >= 0 && necesita.current[anterior as 0 | 1] && h.clientWidth >= necesita.current[anterior as 0 | 1]) setNivel(anterior);
    };
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(h);
    return () => obs.disconnect();
  }, [nivel, clave]);
  return (
    <Box ref={barra} component="header" sx={{ display: 'flex', alignItems: 'center', height: 48, flexShrink: 0, background: 'var(--barra)', borderBottom: '1px solid var(--barrabd)' }}>
      <Box sx={{ width: 56, height: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <Tooltip title={riel ? 'Ocultar los nombres de las pestañas' : 'Mostrar los nombres de las pestañas'}>
          <IconButton id="btn-riel" onClick={alternarRiel} aria-label="Mostrar u ocultar los nombres de las pestañas" aria-expanded={riel} sx={{ width: 36, height: 36, color: 'var(--tx)' }}>
            <Icono nombre="menu" t={20} />
          </IconButton>
        </Tooltip>
      </Box>
      <Marca soloLogo={nivel >= 2} />
      {buscador ? (
        <Box data-barra="buscador" sx={{ display: 'contents' }}>
          <Buscador />
        </Box>
      ) : null}
      <Box data-barra="espacio" sx={{ flex: '1 1 0' }} />
      <Acciones acciones={acciones} compacto={nivel >= 1} sinRol={nivel >= 2} />
    </Box>
  );
}
