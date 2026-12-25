import { useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CambioRuta, CambioRutaResponse } from '@visualizador/shared/contrato';
import { cambioDe, NOTA_MAX } from '@visualizador/shared/reglas/cambios';
import { hayServidor, pedir } from '../api/api';
import { esAdmin } from '../app/pestanas';
import { useEstado } from '../estado/estado';
import { useMovil } from '../lib/movil';
import { useSesionPagina } from '../plataforma/pagina';
import { leer, reemplazarConHora } from '../plataforma/web/firestore';
import { Boton, Campo } from '../componentes/controles';
import { consultaRuta, secuenciaDe, secuenciaSugerida } from './ruta';
import type { PuntoDeRuta } from './ruta';
import { Plegable } from './secciones';

/*
 * Corregir la ruta o la secuencia de un medidor a mano (el usuario,
 * 2026-11-16: "algunos medidores estan mal secuenciados o seccionados en la
 * ruta por parte de la distribuidora y se necesite hacer un cambio manual"). Solo el
 * admin (la PC, npm start, es admin). Ver shared/src/reglas/cambios.ts:
 *
 *   en la PC     se guarda en medidores.db y queda en el padron en el momento
 *                (se ve al Recargar); la forma de las rutas se rehace en la
 *                proxima actualizacion (o con npm run poligonos);
 *   en la web    se guarda en la nube (Firestore, cambios_ruta); npm run
 *                publicar (o la actualizacion automatica) lo trae a la base,
 *                lo aplica, rehace las formas y lo publica.
 *
 * La secuencia sugerida mete al medidor entre los dos de la ruta que menos
 * alargan el recorrido (secuenciaSugerida): las rutas se toman por mano
 * derecha. Cerrado de entrada, como todo lo desplegable de la ficha.
 */

const mensajeDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** El cambio del medidor: de la PC (la base) o de la nube (la pagina web). */
async function leerCambio(placa: string, web: boolean): Promise<CambioRutaResponse> {
  if (!web) return pedir('cambio-ruta/ver', { placa });
  const doc = await leer(`cambios_ruta/${encodeURIComponent(placa)}`);
  return { cambio: doc ? cambioDe(doc as Partial<Record<keyof CambioRuta, unknown>>) : null, aplicado: false };
}

/** "Ruta 437615 · Sec. 7850". */
const rutaYSec = (ruta: string, sec: number | null): string => `Ruta ${ruta || '?'}${sec !== null ? ` · Sec. ${sec}` : ''}`;

function Formulario({ placa, dato }: { placa: string; dato: (col: string) => string }) {
  const meta = useEstado((e) => e.meta);
  const movil = useMovil();
  const sesion = useSesionPagina();
  const web = !hayServidor();
  const cliente = useQueryClient();
  const rutaAhora = dato('ruta');
  const secAhora = secuenciaDe(dato('orden'));
  const r = useQuery({ queryKey: ['cambio-ruta', placa], queryFn: () => leerCambio(placa, web) });
  const vigente = r.data?.cambio && !r.data.cambio.deshecho ? r.data.cambio : null;
  const [ruta, setRuta] = useState(rutaAhora);
  const [sec, setSec] = useState(secAhora);
  const [nota, setNota] = useState('');
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    setRuta(rutaAhora);
    setSec(secAhora);
  }, [rutaAhora, secAhora]);

  // La secuencia sugerida en la ruta elegida (la misma consulta que la ficha de la ruta: si ya se abrio, no se pide).
  const rutaValida = /^\d{4,8}$/.test(ruta.trim());
  const destino = useQuery({ ...consultaRuta(meta, ruta.trim()), enabled: rutaValida });
  const lat = Number(dato(meta.lat ?? ''));
  const lng = Number(dato(meta.lng ?? ''));
  const sugerida = useMemo(() => {
    if (!destino.data || !Number.isFinite(lat) || !Number.isFinite(lng) || (!lat && !lng)) return null;
    const col = (n: string): number => meta.columns.find((c) => c.name === n)?.index ?? -1;
    const [iPlaca, iOrden, iLat, iLng] = [col('placa'), col('orden'), col(meta.lat ?? ''), col(meta.lng ?? '')];
    const num = (v: string | undefined): number | null => (v && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
    const puntos: PuntoDeRuta[] = destino.data.rows.map((v) => ({ placa: v[iPlaca] ?? '', orden: num(v[iOrden]) ?? NaN, lat: num(v[iLat]), lng: num(v[iLng]) }));
    return secuenciaSugerida(puntos, { lat, lng }, placa);
  }, [destino.data, lat, lng, placa, meta]);

  const guardar = async (deshacer: boolean): Promise<void> => {
    setAviso(null);
    const secuencia = sec.trim() === '' ? null : Number(sec.trim());
    if (!deshacer) {
      if (!rutaValida) return setAviso({ ok: false, texto: 'La ruta es un número de 4 a 8 cifras.' });
      if (secuencia !== null && (!Number.isInteger(secuencia) || secuencia < 0)) return setAviso({ ok: false, texto: 'La secuencia es un número entero (o vacía, para dejar la que tiene).' });
      if (ruta.trim() === rutaAhora && (secuencia === null || String(secuencia) === secAhora)) return setAviso({ ok: false, texto: 'Es la misma ruta y la misma secuencia que ya tiene.' });
    }
    const pedido = {
      placa,
      ruta: deshacer ? (vigente?.ruta ?? rutaAhora) : ruta.trim(),
      secuencia: deshacer ? (vigente?.secuencia ?? null) : secuencia,
      nota: deshacer ? (vigente?.nota ?? '') : nota.trim().slice(0, NOTA_MAX),
      rutaAntes: vigente?.rutaAntes ?? rutaAhora,
      secuenciaAntes: vigente ? vigente.secuenciaAntes : secAhora === '' ? null : Number(secAhora),
    };
    setGuardando(true);
    try {
      if (!web) {
        await pedir('cambio-ruta', { ...pedido, deshacer });
        setAviso({ ok: true, texto: deshacer ? 'Deshecho: el medidor vuelve a su ruta y secuencia (Recargar para verlo).' : 'Guardado en la base: tocá Recargar para verlo en el mapa. La forma de las rutas se rehace en la próxima actualización (o con npm run poligonos).' });
      } else if (sesion.prueba) {
        throw new Error('En la página de prueba no se guarda: en la publicada va a la nube.');
      } else {
        // subido: la hora del servidor (con la del equipo, un reloj corrido mas de 10 minutos hacia rechazar el guardado).
        await reemplazarConHora(
          `cambios_ruta/${placa}`,
          { ...pedido, usuario: sesion.mail.toLowerCase(), cuando: new Date().toISOString(), deshecho: deshacer },
          'subido',
        );
        setAviso({ ok: true, texto: deshacer ? 'Deshecho en la nube: se aplica en la próxima actualización de la página.' : 'Guardado en la nube: se aplica (con la forma de las rutas) en la próxima actualización de la página.' });
      }
      setNota('');
      await cliente.invalidateQueries({ queryKey: ['cambio-ruta', placa] });
    } catch (e) {
      setAviso({ ok: false, texto: `No se pudo guardar: ${mensajeDe(e)}` });
    } finally {
      setGuardando(false);
    }
  };

  const texto = { font: `${movil ? 14 : 12.5}px/1.4 var(--sans)`, color: 'var(--tx)' } as const;
  const apagado = { font: `${movil ? 13 : 12}px/1.4 var(--sans)`, color: 'var(--ap)' } as const;
  const rotulo = { display: 'flex', flexDirection: 'column', gap: '4px', ...apagado } as const;
  return (
    <Box id="cambio-ruta" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      {vigente ? (
        <Box role="note" sx={{ display: 'flex', flexDirection: 'column', gap: '4px', p: '10px 12px', border: '1px solid var(--run)', background: 'var(--runbg)', borderRadius: '3px', ...texto }}>
          <Box component="strong" sx={{ color: 'var(--run)', fontWeight: 600 }}>{`Cambiado a mano: ${rutaYSec(vigente.ruta, vigente.secuencia)}`}</Box>
          <span>{`Antes: ${rutaYSec(vigente.rutaAntes, vigente.secuenciaAntes)}${vigente.usuario ? ` · ${vigente.usuario}` : ''}${vigente.cuando ? ` · ${vigente.cuando.slice(0, 10).split('-').reverse().join('/')}` : ''}`}</span>
          {vigente.nota ? <span>{`Nota: ${vigente.nota}`}</span> : null}
          <Box component="span" sx={apagado}>
            {web ? 'Se aplica en la próxima actualización de la página (si ya se ve así en el mapa, ya está aplicado).' : r.data?.aplicado ? 'Ya está en el padrón.' : 'Se aplica en la próxima actualización.'}
          </Box>
          <Boton id="cambio-deshacer" disabled={guardando} onClick={() => void guardar(true)} titulo="Vuelve a la ruta y la secuencia de la distribuidora" sx={{ alignSelf: 'flex-start', mt: '4px', ...(movil ? { minHeight: 44 } : {}) }}>
            Deshacer el cambio
          </Boton>
        </Box>
      ) : null}
      <Box sx={apagado}>{`Ahora: ${rutaYSec(rutaAhora, secAhora === '' ? null : Number(secAhora))}. Si la distribuidora lo tiene mal secuenciado o en otra ruta, poné la correcta: el mapa y la forma de las rutas se rehacen con el cambio.`}</Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: movil ? '1fr 1fr' : '140px 140px', gap: 1 }}>
        <Box component="label" sx={rotulo}>
          Ruta
          <Campo id="cambio-ruta-ruta" inputMode="numeric" autoComplete="off" value={ruta} onChange={(ev) => setRuta(ev.currentTarget.value.replace(/\D/g, ''))} ancho="100%" mono />
        </Box>
        <Box component="label" sx={rotulo}>
          Secuencia
          <Campo id="cambio-ruta-sec" inputMode="numeric" autoComplete="off" value={sec} onChange={(ev) => setSec(ev.currentTarget.value.replace(/\D/g, ''))} ancho="100%" mono />
        </Box>
      </Box>
      {sugerida ? (
        <Box id="cambio-sugerida" sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px', ...apagado }}>
          <span>
            {sugerida.entre
              ? `Sugerida: ${sugerida.secuencia}, entre la ${sugerida.entre[0]} y la ${sugerida.entre[1]} (las más cercanas en el recorrido, por mano derecha)${sugerida.sinLugar ? '; no queda un número libre entre las dos' : ''}.`
              : `Sugerida: ${sugerida.secuencia}, en la punta de la ruta (es donde menos alarga el recorrido).`}
          </span>
          <ButtonBase className="toque" onClick={() => setSec(String(sugerida.secuencia))} sx={{ font: `500 ${movil ? 14 : 12.5}px var(--sans)`, color: 'var(--ac)', '&:hover, &:focus-visible': { textDecoration: 'underline' } }}>
            Usar la sugerida
          </ButtonBase>
        </Box>
      ) : null}
      <Box component="label" sx={rotulo}>
        Nota (opcional)
        <Campo id="cambio-ruta-nota" autoComplete="off" maxLength={NOTA_MAX} placeholder="Por qué se cambia" value={nota} onChange={(ev) => setNota(ev.currentTarget.value)} ancho="100%" />
      </Box>
      <Boton id="cambio-guardar" primario lleno disabled={guardando} onClick={() => void guardar(false)} titulo="Guarda la ruta y la secuencia corregidas" sx={{ alignSelf: 'flex-start', ...(movil ? { minHeight: 44 } : {}) }}>
        {guardando ? 'Guardando…' : 'Guardar el cambio'}
      </Boton>
      {aviso ? (
        <Box id="cambio-aviso" role="status" sx={{ ...texto, color: aviso.ok ? 'var(--ok)' : 'var(--mal)' }}>
          {aviso.texto}
        </Box>
      ) : null}
      {r.error ? <Box sx={apagado}>{`No se pudo ver si tiene un cambio: ${mensajeDe(r.error)}`}</Box> : null}
    </Box>
  );
}

/** La seccion de la ficha (solo el admin), cerrada de entrada. */
export function CambioDeRuta({ placa, dato }: { placa: string; dato: (col: string) => string }) {
  const sesion = useSesionPagina();
  const meta = useEstado((e) => e.meta);
  // El admin de la pagina web, o la PC (sin sesion: es admin). Solo con la vista que tiene ruta y secuencia.
  const puede = (hayServidor() || esAdmin() || sesion.rol === 'admin') && !!placa && meta.columns.some((c) => c.name === 'ruta');
  if (!puede) return null;
  return (
    <Plegable titulo="Corregir ruta o secuencia" ayuda="Si la distribuidora tiene este medidor mal secuenciado o en otra ruta: tocá para abrir o cerrar">
      {() => <Formulario placa={placa} dato={dato} />}
    </Plegable>
  );
}
