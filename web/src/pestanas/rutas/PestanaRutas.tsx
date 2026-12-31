import { useRef, useState } from 'react';
import Box from '@mui/material/Box';
import { useQuery } from '@tanstack/react-query';
import { cuandoAR, hoyAR } from '@visualizador/shared/reglas/fechas';
import { BotonIcono, Etiqueta, Luz, Mono } from '../../componentes/controles';
import { diaSemana, nombrePropio } from '../../lib/formato';
import { diasALaVista, guardarRutas, rutasGuardadas } from '../../lib/misRutas';
import type { Asignacion, MisRutas } from '../../lib/misRutas';
import { useMovil } from '../../lib/movil';
import { useSesionPagina } from '../../plataforma/pagina';
import { leer, ultimos } from '../../plataforma/web/firestore';
import { Icono } from '../../tema/Icono';
import { claveDe, ComoLlegar, cuantos, MapaRutas, Marca, medidoresDe, tipoDe } from './MapaRutas';

/*
 * Mis rutas (el usuario, 2026-12-24): lo que tiene asignado un lector cada
 * dia, "Probable" hasta que un supervisor la confirma. La planificacion se
 * hace en la pagina de gestion (otro proyecto), que
 * escribe asignaciones/{legajo}/dias/{dia} en este Firebase; aca solo se lee, y
 * firestore.rules da nada mas que las del propio legajo. Con un mapa de esas
 * rutas y ninguna otra (2026-12-25): MapaRutas.tsx.
 */

/** Los ultimos dias que se traen; se ven hasta 5 (diasALaVista), y sobran 2 por si hay mas planificados para adelante (cada uno es una lectura de las 50.000 por dia del plan gratis). */
const DIAS = 7;
/** Con la pestana a la vista se vuelve a leer cada 5 minutos, y al volver a la pagina si paso mas de uno. */
const CADA = 5 * 60_000;

async function leerMisRutas(mail: string, prueba: boolean): Promise<MisRutas> {
  if (prueba) {
    // La pagina de prueba no tiene Firebase: un archivo, si esta (probar-pagina.ts pone uno).
    const res = await fetch('paquetes/mis-rutas.json');
    return res.headers.get('content-type')?.includes('json') ? ((await res.json()) as MisRutas) : { mail, legajo: '', dias: [] };
  }
  const legajo = String((await leer(`permitidos/${mail}`))?.['legajo'] ?? '');
  const docs = legajo ? await ultimos(`asignaciones/${legajo}`, 'dias', 'dia', DIAS) : [];
  const r = { mail, legajo, dias: docs.map((d) => d.datos as unknown as Asignacion).reverse() };
  guardarRutas(r);
  return r;
}

const mayuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const tarjeta = { border: '1px solid var(--bd)', borderRadius: '3px', background: 'var(--s1)', p: '14px 16px' };

function Aviso({ children }: { children: string }) {
  return (
    <Box component="p" sx={{ ...tarjeta, m: 0, lineHeight: 1.5 }}>
      {children}
    </Box>
  );
}

/** Una lista de rutas: tocar una la muestra en el mapa. */
function Grupo({ titulo, ayuda, rutas, alElegir }: { titulo: string; ayuda: string; rutas: Asignacion['rutas']; alElegir: (clave: string) => void }) {
  if (!rutas.length) return null;
  return (
    <Box component="section" sx={{ ...tarjeta, p: 0 }}>
      <Box sx={{ p: '12px 16px' }}>
        <Box component="h2" sx={{ m: 0, font: '600 16px var(--sans)' }}>
          {titulo}
        </Box>
        <Box sx={{ color: 'var(--tx2)', fontSize: 13.5 }}>{ayuda}</Box>
      </Box>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {rutas.map((r) => (
          <Box component="li" key={claveDe(r)} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: '10px 16px', borderTop: '1px solid var(--bd)' }}>
            <Box component="button" type="button" title="Ver en el mapa" onClick={() => alElegir(claveDe(r))} sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px', p: 0, border: 0, background: 'none', color: 'var(--tx2)', font: '13.5px/1.4 var(--sans)', textAlign: 'left', cursor: 'pointer' }}>
              <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--tx)' }}>
                <Mono peso={600} fs="17px">
                  {r.ruta}
                </Mono>
                <Icono nombre="mapa" t={16} style={{ color: 'var(--ac)' }} />
              </Box>
              {r.desde ? <span>{tipoDe(r)}</span> : null}
              <span>{[nombrePropio(r.zona), `Ciclo ${r.ciclo}`].join(' · ')}</span>
              <span>{medidoresDe(r)}</span>
              <Marca r={r} />
            </Box>
            <ComoLlegar r={r} />
          </Box>
        ))}
      </Box>
    </Box>
  );
}

function Dia({ a }: { a: Asignacion }) {
  const [elegida, setElegida] = useState('');
  const mapa = useRef<HTMLDivElement>(null);
  const verEnElMapa = (clave: string): void => {
    setElegida(clave);
    mapa.current?.scrollIntoView({ behavior: 'smooth' });
  };
  if (!a.sale) return <Aviso>No tenés rutas asignadas para este día. Ante la duda, consultá con tu supervisor.</Aviso>;
  const medidores = a.rutas.reduce((t, r) => t + r.t1 + r.t2, 0);
  return (
    <>
      <Box component="section" id="rutas-estado" sx={{ ...tarjeta, borderLeft: `4px solid var(--${a.confirmada ? 'ok' : 'run'})` }}>
        <Box component="h2" sx={{ m: 0, mb: '4px', display: 'flex', alignItems: 'center', gap: 1, font: '600 18px var(--sans)' }}>
          <Luz tono={a.confirmada ? 'ok' : 'run'} />
          {a.confirmada ? 'Confirmada' : 'Probable'}
        </Box>
        <Box component="p" sx={{ m: 0, lineHeight: 1.5 }}>
          {a.confirmada ? `La confirmó ${a.confirmada.por}, ${cuandoAR(a.confirmada.cuando)}. Sincronizá la app de la distribuidora antes de salir a zona.` : 'Todavía puede cambiar. Volvé a mirar antes de salir.'}
        </Box>
        <Box component="p" sx={{ m: 0, mt: 1, fontWeight: 600 }}>
          {a.rutas.length ? `${cuantos(a.rutas.length, 'ruta', 'rutas')} · ${cuantos(medidores, 'medidor', 'medidores')}` : 'Sin rutas por ahora'}
        </Box>
      </Box>
      {a.rutas.length ? (
        <div ref={mapa}>
          <MapaRutas rutas={a.rutas} elegida={elegida} alElegir={setElegida} />
        </div>
      ) : null}
      {/* Los que no dicen desde cuando, al final. */}
      <Grupo titulo="Pendientes" ayuda="Quedaron de días anteriores: primero, los más viejos." rutas={a.rutas.filter((r) => r.tipo === 'recupero').sort((x, y) => (x.desde ?? '9').localeCompare(y.desde ?? '9'))} alElegir={verEnElMapa} />
      <Grupo titulo="Lectura del día" ayuda="Entran ese día." rutas={a.rutas.filter((r) => r.tipo === 'lectura')} alElegir={verEnElMapa} />
      <Box sx={{ color: 'var(--ap)', fontSize: 13 }}>Último cambio: {cuandoAR(a.actualizado)}</Box>
    </>
  );
}

export function PestanaRutas() {
  const movil = useMovil();
  const { mail, prueba } = useSesionPagina();
  const [elegido, setElegido] = useState('');
  const { data, error } = useQuery({
    queryKey: ['mis-rutas', mail],
    queryFn: () => leerMisRutas(mail, prueba),
    // Lo de la ultima vez se ve ya (y sin senal), mientras se lee lo de ahora.
    initialData: () => rutasGuardadas(mail),
    initialDataUpdatedAt: 0,
    staleTime: 60_000,
    refetchInterval: CADA,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    // Sin senal tambien se intenta: asi se avisa que lo que se ve es lo guardado.
    networkMode: 'always',
  });
  const dias = diasALaVista(data?.dias ?? [], hoyAR());
  // Sin elegir nada, el ultimo dia: el que viene.
  const buscado = dias.findIndex((d) => d.dia === elegido);
  const i = buscado < 0 ? dias.length - 1 : buscado;
  const a = dias[i];
  return (
    <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', p: movil ? '12px 12px 24px' : '20px 20px 32px', color: 'var(--tx)', font: '15px/1.4 var(--sans)' }}>
      <Box sx={{ maxWidth: 640, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box component="h1" sx={{ m: 0, font: '600 20px var(--sans)' }}>
          Mis rutas
        </Box>
        {error ? (
          <Box role="alert" sx={{ ...tarjeta, borderColor: 'var(--run)', background: 'var(--runbg)', color: 'var(--run)' }}>
            {error.message}
            {a ? ' Mientras tanto, abajo está lo último que se leyó.' : ''}
          </Box>
        ) : null}
        {a ? (
          <>
            <Box component="nav" aria-label="Día" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
              <BotonIcono icono="izquierda" nombre="Día anterior" disabled={i === 0} onClick={() => setElegido(dias[i - 1]!.dia)} sx={{ width: 44, height: 44 }} />
              <strong aria-live="polite">{mayuscula(diaSemana(a.dia))}</strong>
              <BotonIcono icono="derecha" nombre="Día siguiente" disabled={i === dias.length - 1} onClick={() => setElegido(dias[i + 1]!.dia)} sx={{ width: 44, height: 44 }} />
            </Box>
            <Dia key={a.dia} a={a} />
          </>
        ) : data ? (
          <Aviso>{data.legajo ? 'Todavía no hay rutas cargadas. Volvé a mirar más tarde.' : 'Tu cuenta todavía no tiene cargado tu número de legajo, y sin eso no se sabe qué rutas son tuyas. Pedile al administrador que lo cargue.'}</Aviso>
        ) : error ? null : (
          <Etiqueta>Cargando…</Etiqueta>
        )}
      </Box>
    </Box>
  );
}
