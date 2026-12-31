import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { Logo, TITULO } from '../../armazon/Marca';
import { abrirPrivacidad, PanelPrivacidad } from '../../armazon/Privacidad';
import { Boton, Campo, Etiqueta } from '../../componentes/controles';
import { useMovil } from '../../lib/movil';
import { useAcceso } from './estadoAcceso';
import { entrar } from './sesion';

/*
 * La pantalla de acceso de la pagina web (como la de src/client/web/arranque.ts):
 * tapa todo mientras se entra o se cargan los datos. Pide el mail y la
 * contrasena (con "Privacidad y uso"; sin "Olvide mi contrasena": las
 * contrasenas las da y las cambia solo el administrador, el usuario
 * 2026-10-20), muestra la
 * barra de carga ("Bajando los datos: 2,1 MB de 5,3 MB", despues "Armando las
 * tablas...") o el error con "Probar de nuevo". Nada de los datos se ve antes
 * de confirmar la sesion y el permiso.
 */

const mb = (n: number): string => `${(n / 1048576).toFixed(1).replace('.', ',')} MB`;

/** El logo de la empresa y el titulo de la pagina (el usuario, 2026-10-07: que se note que es de la empresa). */
function Titulo() {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '12px' }}>
      <Logo alto={40} />
      <Box component="strong" sx={{ font: '600 18px var(--sans)', color: 'var(--tx)' }}>
        {TITULO}
      </Box>
    </Box>
  );
}

const Enlace = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
  <ButtonBase onClick={onClick} sx={{ alignSelf: 'center', font: '500 13.5px var(--sans)', color: 'var(--ac)', px: 1, py: '6px', borderRadius: '3px', '&:hover': { textDecoration: 'underline' } }}>
    {children}
  </ButtonBase>
);

function FormularioSesion({ aviso, listo }: { aviso: string; listo: () => void }) {
  const movil = useMovil();
  const [mail, setMail] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState(aviso);
  const [entrando, setEntrando] = useState(false);
  // "Mostrar contraseña" (el usuario, 2026-10-16): para ver lo escrito antes de entrar, sobre todo en el celular.
  const [verClave, setVerClave] = useState(false);
  const campoMail = useRef<HTMLInputElement>(null);
  const campoClave = useRef<HTMLInputElement>(null);
  useEffect(() => campoMail.current?.focus(), []);
  const enviar = (ev: FormEvent): void => {
    ev.preventDefault();
    setEntrando(true);
    setError('');
    entrar(mail, clave).then(listo, (err: unknown) => {
      setError((err as Error).message);
      setEntrando(false);
      campoClave.current?.select();
    });
  };
  const alto = movil ? '44px' : '36px';
  return (
    <>
      <Box component="p" sx={{ m: 0, fontSize: movil ? 14.5 : 13.5, color: 'var(--tx2)' }}>
        Entrá con el mail y la contraseña que te dio el administrador. Si no la recordás, pedísela al administrador.
      </Box>
      <Box component="form" onSubmit={enviar} sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <Box component="label" htmlFor="acceso-mail">
          <Etiqueta>Mail</Etiqueta>
        </Box>
        <Campo ref={campoMail} id="acceso-mail" type="email" autoComplete="username" required placeholder="nombre@mail.com" value={mail} onChange={(ev) => setMail(ev.currentTarget.value)} ancho="100%" sx={{ height: alto }} />
        <Box component="label" htmlFor="acceso-clave" sx={{ mt: '4px' }}>
          <Etiqueta>Contraseña</Etiqueta>
        </Box>
        <Campo ref={campoClave} id="acceso-clave" type={verClave ? 'text' : 'password'} autoComplete="current-password" required value={clave} onChange={(ev) => setClave(ev.currentTarget.value)} ancho="100%" sx={{ height: alto, '& input::-ms-reveal': { display: 'none' } }} />
        <Box component="label" htmlFor="acceso-ver-clave" sx={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: '8px', py: movil ? '6px' : '2px', font: `${movil ? 14 : 13}px var(--sans)`, color: 'var(--tx2)', cursor: 'pointer', userSelect: 'none' }}>
          <input id="acceso-ver-clave" type="checkbox" checked={verClave} onChange={(ev) => setVerClave(ev.currentTarget.checked)} style={{ width: movil ? 20 : 16, height: movil ? 20 : 16, margin: 0, accentColor: 'var(--ac)', cursor: 'pointer' }} />
          Mostrar contraseña
        </Box>
        <Box role="alert" sx={{ minHeight: 20, fontSize: 13, color: 'var(--mal)' }}>
          {error}
        </Box>
        <Boton primario type="submit" disabled={entrando} sx={{ height: alto, width: '100%' }}>
          {entrando ? 'Entrando…' : 'Entrar'}
        </Boton>
      </Box>
      <Enlace onClick={abrirPrivacidad}>Privacidad y uso</Enlace>
    </>
  );
}

export function Acceso() {
  const movil = useMovil();
  const paso = useAcceso((a) => a.paso);
  let cuerpo: ReactNode = null;
  if (paso.tipo === 'sesion') cuerpo = <FormularioSesion key={paso.aviso} aviso={paso.aviso} listo={paso.listo} />;
  else if (paso.tipo === 'carga') {
    const p = Math.min(100, Math.round((paso.bajado / Math.max(1, paso.total)) * 100));
    cuerpo = (
      <>
        <Box sx={{ fontSize: movil ? 14.5 : 13.5, color: 'var(--tx2)' }}>{paso.texto || (paso.bajado ? `Bajando los datos: ${mb(paso.bajado)} de ${mb(paso.total)}` : 'Bajando los datos…')}</Box>
        <Box role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} sx={{ height: 6, background: 'var(--s3)', borderRadius: '3px', overflow: 'hidden' }}>
          <Box sx={{ width: `${p}%`, height: '100%', background: 'var(--ac)', transition: 'width .2s' }} />
        </Box>
      </>
    );
  } else if (paso.tipo === 'error') {
    cuerpo = (
      <>
        <Box role="alert" sx={{ fontSize: 13.5, color: 'var(--mal)' }}>{`No se pudieron cargar los datos: ${paso.mensaje}`}</Box>
        <Boton onClick={() => location.reload()} sx={{ alignSelf: 'flex-start' }}>
          Probar de nuevo
        </Boton>
      </>
    );
  }
  return (
    <Box role="dialog" aria-modal="true" aria-label="Acceso" className="acceso" sx={{ position: 'fixed', inset: 0, zIndex: 1300, display: 'flex', p: '16px', background: 'var(--bg)', overflowY: 'auto' }}>
      {/* Centrada con margin auto: si no entra (un celular chico con el teclado abierto), se puede bajar sin que se corte arriba. */}
      <Box sx={{ m: 'auto', width: '100%', maxWidth: 380, display: 'flex', flexDirection: 'column', gap: '16px', p: movil ? '20px' : '24px', border: '1px solid var(--bd2)', borderTop: '2px solid var(--ac)', borderRadius: '4px', background: 'var(--s1)', boxShadow: 'var(--som)' }}>
        <Titulo />
        {cuerpo}
      </Box>
      <PanelPrivacidad />
    </Box>
  );
}
