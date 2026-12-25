import { forwardRef } from 'react';
import type { CSSProperties, InputHTMLAttributes, KeyboardEvent, MouseEvent, ReactNode, SelectHTMLAttributes } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import type { SxProps, Theme } from '@mui/material/styles';
import { Icono } from '../tema/Icono';
import type { NombreIcono } from '../tema/Icono';
import type { Tono } from '../tema/tokens';
import { tonoDe } from '../lib/estados';
import './controles.css';

/*
 * Las piezas chicas de la pantalla, con el aspecto aprobado en la maqueta:
 * etiquetas en mayusculas espaciadas, luces de estado (con el texto al lado:
 * el color nunca va solo), marcas de nivel, el ciclo con su color de siempre,
 * codigos en monoespaciada, botones, fichas de filtro y desplegables nativos
 * (en Android abren el selector del celular).
 */

/** Etiqueta chica en mayusculas (titulos de filtros, secciones y columnas). */
export function Etiqueta({ children, sx }: { children: ReactNode; sx?: SxProps<Theme> }) {
  // Sin retoques va con su clase (controles.css, las mismas reglas), sin pasar por el sx.
  if (sx === undefined) return <span className="c-etiqueta">{children}</span>;
  return (
    <Box component="span" sx={[{ font: '600 11px/1.2 var(--sans)', letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--ap)', whiteSpace: 'nowrap' }, ...(Array.isArray(sx) ? sx : [sx])]}>
      {children}
    </Box>
  );
}

/** Luz de estado: llena, o un aro para lo que no empezo (Pendiente). */
export function Luz({ tono, t = 8 }: { tono: Tono; t?: number }) {
  const base: CSSProperties = { display: 'inline-block', width: t, height: t, borderRadius: '50%', flexShrink: 0, boxSizing: 'border-box' };
  return tono === 'todo' ? (
    <span aria-hidden="true" style={{ ...base, border: '2px solid var(--todo)' }} />
  ) : (
    <span aria-hidden="true" style={{ ...base, background: `var(--${tono})`, boxShadow: `0 0 0 2px var(--${tono}bg)` }} />
  );
}

/** Un estado con su luz y el texto tal cual (asi coincide con lo que se busca). */
export function Estado({ valor, fs }: { valor: string; fs?: string }) {
  return (
    <span title={valor} className="c-estado" style={fs ? { fontSize: fs } : undefined}>
      <Luz tono={tonoDe(valor)} />
      <span className="c-recorte">{valor === '' ? '(vacío)' : valor}</span>
    </span>
  );
}

/** Marca con el fondo de su tono (Multable, Probable multa, 564 m). */
export function Marca({ children, tono, mono, luz = true, title }: { children: ReactNode; tono: Tono; mono?: boolean; luz?: boolean; title?: string }) {
  // El borde (controles.css) toma el color del texto: el del tono.
  return (
    <span title={title} className={mono ? 'c-marca is-mono' : 'c-marca'} style={{ background: `var(--${tono}bg)`, color: `var(--${tono})` }}>
      {luz ? <Luz tono={tono} t={6} /> : null}
      {children}
    </span>
  );
}

/** El ciclo: el numero con su color de siempre en un cuadradito. */
export function Ciclo({ valor, color }: { valor: string; color: string }) {
  return (
    <span title={`Ciclo ${valor}`} className="c-ciclo">
      <span aria-hidden="true" className="c-ciclo-color" style={{ background: color }} />
      {valor}
    </span>
  );
}

/** Codigo de ordenativo (monoespaciado, recuadrado). */
export function Codigo({ valor, title, grande }: { valor: string; title?: string; grande?: boolean }) {
  return (
    <span title={title} className={grande ? 'c-codigo is-grande' : 'c-codigo'}>
      {valor}
    </span>
  );
}

/** Numero en monoespaciada (placas, numeros de medidor, cantidades); las fechas y las horas van con Fecha. */
export function Mono({ children, apagado, peso, fs }: { children: ReactNode; apagado?: boolean; peso?: number; fs?: string }) {
  return <span style={{ fontFamily: 'var(--mono)', fontVariantNumeric: 'tabular-nums', color: apagado ? 'var(--ap)' : 'inherit', fontWeight: peso ?? 'inherit', ...(fs ? { fontSize: fs } : {}) }}>{children}</span>;
}

/**
 * Una fecha o una hora: la letra de siempre, con las cifras del mismo ancho
 * (el usuario, 2026-10-07: la monoespaciada, solo para numeros de medidor y
 * cantidades).
 */
export function Fecha({ children, apagado, peso }: { children: ReactNode; apagado?: boolean; peso?: number }) {
  return <span style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: apagado ? 'var(--ap)' : 'inherit', fontWeight: peso ?? 'inherit' }}>{children}</span>;
}

/** Divisor vertical entre grupos de una franja. */
export const Divisor = ({ alto = 20 }: { alto?: number }) => <span aria-hidden="true" style={{ width: '1px', height: alto, background: 'var(--bd)', flexShrink: 0 }} />;

export interface BotonProps {
  children?: ReactNode;
  icono?: NombreIcono;
  primario?: boolean;
  titulo?: string;
  onClick?: (ev: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  href?: string;
  target?: string;
  sx?: SxProps<Theme>;
  /** Para los botones que abren algo (la ficha de un medidor, un menu). */
  'aria-label'?: string;
  'aria-pressed'?: boolean;
  'aria-haspopup'?: 'menu';
  'aria-expanded'?: boolean;
  id?: string;
  /** Ocupa el lugar que sobra en su fila (dos botones parejos). */
  lleno?: boolean;
  /** 'submit' en un formulario (Enter lo aprieta). */
  type?: 'button' | 'submit';
}

/** Boton con icono y texto (o solo icono, con su nombre para lectores de pantalla). */
export const Boton = forwardRef<HTMLButtonElement, BotonProps>(function Boton({ children, icono, primario, titulo, onClick, disabled, href, target, sx, id, lleno, type, ...aria }, ref) {
  const contenido = (
    <>
      {icono ? <Icono nombre={icono} t={16} /> : null}
      {children}
    </>
  );
  const boton = (
    <Button
      ref={ref}
      id={id}
      variant={primario ? 'contained' : 'outlined'}
      color="primary"
      onClick={onClick}
      disabled={disabled}
      {...(type ? { type } : {})}
      {...(href ? { href, target, rel: 'noopener noreferrer' } : {})}
      aria-label={aria['aria-label']}
      aria-pressed={aria['aria-pressed']}
      aria-haspopup={aria['aria-haspopup']}
      aria-expanded={aria['aria-expanded']}
      sx={[lleno ? { flex: '1 1 0', width: '100%' } : {}, ...(Array.isArray(sx) ? sx : [sx])]}
    >
      {contenido}
    </Button>
  );
  return titulo ? (
    <Tooltip title={titulo}>
      <span style={{ display: 'inline-flex', ...(lleno ? { flex: '1 1 0', minWidth: 0 } : {}) }}>{boton}</span>
    </Tooltip>
  ) : (
    boton
  );
});

/** Boton de solo icono (siempre con su nombre). */
export function BotonIcono({ icono, nombre, titulo, onClick, t = 18, sx, disabled, id }: { icono: NombreIcono; nombre: string; titulo?: string; onClick?: (ev: MouseEvent<HTMLButtonElement>) => void; t?: number; sx?: SxProps<Theme>; disabled?: boolean; id?: string }) {
  return (
    <Tooltip title={titulo ?? nombre}>
      <span style={{ display: 'inline-flex' }}>
        <IconButton id={id} aria-label={nombre} onClick={onClick} disabled={disabled} sx={[{ width: 'var(--ctl)', height: 'var(--ctl)', border: '1px solid var(--bd2)', background: 'var(--s2)' }, ...(Array.isArray(sx) ? sx : [sx])]}>
          <Icono nombre={icono} t={t} />
        </IconButton>
      </span>
    </Tooltip>
  );
}

/** Ficha de filtro: el valor, su cuenta y si esta elegida (se prende y apaga al tocarla). */
export function Ficha({ children, cuenta, activa, onClick, cerrar, titulo }: { children: ReactNode; cuenta?: string | number | null; activa?: boolean; onClick?: (ev: MouseEvent<HTMLButtonElement>) => void; cerrar?: boolean; titulo?: string }) {
  // Un boton comun con las clases de controles.css (el aspecto del ButtonBase con el sx de antes): hay listas con muchas.
  return (
    <button type="button" className="c-boton c-ficha" onClick={onClick} aria-pressed={activa ? true : undefined} title={titulo}>
      {children}
      {cuenta != null && cuenta !== '' ? <span className="c-ficha-cuenta">{cuenta}</span> : null}
      {cerrar ? <Icono nombre="cerrar" t={12} style={{ color: 'var(--ap)' }} /> : null}
    </button>
  );
}

export interface OpcionSegmento<T extends string> {
  valor: T;
  texto: string;
  icono?: NombreIcono;
  /** Que muestra, al pasar el mouse. */
  titulo?: string;
}

/** Control segmentado (Mapa | Lista, Casos | Por lector...). */
export function Segmentado<T extends string>({ opciones, valor, onChange, nombre, parejo, sx }: { opciones: OpcionSegmento<T>[]; valor: T; onChange: (v: T) => void; nombre: string; parejo?: boolean; sx?: SxProps<Theme> }) {
  return (
    <Box role="group" aria-label={nombre} sx={[{ display: 'inline-flex', height: 'var(--ctl)', border: '1px solid var(--bd2)', borderRadius: '3px', overflow: 'hidden', background: 'var(--s2)', flexShrink: 0 }, ...(Array.isArray(sx) ? sx : [sx])]}>
      {opciones.map((o, i) => {
        const on = o.valor === valor;
        return (
          <ButtonBase
            key={o.valor}
            aria-pressed={on}
            title={o.titulo}
            onClick={() => onChange(o.valor)}
            sx={{
              display: 'inline-flex',
              gap: '6px',
              px: '12px',
              height: '100%',
              ...(parejo ? { flex: '1 1 0' } : {}),
              borderLeft: i ? '1px solid var(--bd2)' : 0,
              background: on ? 'var(--s3)' : 'transparent',
              color: on ? 'var(--tx)' : 'var(--tx2)',
              font: `${on ? 600 : 500} 12.5px var(--sans)`,
              '@media (max-width: 760px)': { fontSize: '14px' },
              boxShadow: on ? 'inset 0 -2px 0 var(--ac)' : 'none',
              whiteSpace: 'nowrap',
              '&:hover': { color: 'var(--tx)' },
            }}
          >
            {o.icono ? <Icono nombre={o.icono} t={15} /> : null}
            {o.texto}
          </ButtonBase>
        );
      })}
    </Box>
  );
}

const cajaCampo = {
  height: 'var(--ctl)',
  boxSizing: 'border-box',
  border: '1px solid var(--bd2)',
  borderRadius: '3px',
  background: 'var(--campo)',
  color: 'var(--tx)',
  font: '12.5px var(--sans)',
  '@media (max-width: 760px)': { fontSize: '15px' },
  outline: 0,
  '&:focus-visible, &:focus-within': { borderColor: 'var(--ac)' },
} as const;

/** Desplegable nativo (en Android abre el selector del celular), con la flecha del diseno. */
export const Desplegable = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { ancho?: number | string; sx?: SxProps<Theme> }>(function Desplegable(
  { ancho, sx, children, ...props },
  ref,
) {
  return (
    <Box sx={[{ position: 'relative', display: 'inline-flex', width: ancho ?? 'auto', flexShrink: 0 }, ...(Array.isArray(sx) ? sx : [sx])]}>
      <Box component="select" ref={ref} {...props} sx={{ ...cajaCampo, appearance: 'none', width: '100%', pl: '10px', pr: '28px', cursor: 'pointer', textOverflow: 'ellipsis' }}>
        {children}
      </Box>
      <Icono nombre="abajo" t={15} style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--ap)', pointerEvents: 'none' }} />
    </Box>
  );
});

/** Campo de texto (o de fecha: type="date" abre el calendario del celular). */
/**
 * Ctrl+A (Cmd+A) en un campo: selecciona todo lo escrito en el y no sigue de largo (el usuario, 2026-10-16: "que se pueda
 * apretar Ctrl + A en los buscadores, para poder copiar y pegar tranquilamente"). Devuelve si la atendio.
 */
export function seleccionarTodo(ev: KeyboardEvent<HTMLInputElement>): boolean {
  if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.key.toLowerCase() !== 'a') return false;
  ev.preventDefault();
  ev.stopPropagation();
  ev.currentTarget.select();
  return true;
}

export const Campo = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { ancho?: number | string; icono?: NombreIcono; mono?: boolean; sx?: SxProps<Theme> }>(function Campo(
  { ancho, icono, mono, sx, onKeyDown, ...props },
  ref,
) {
  return (
    <Box sx={[{ ...cajaCampo, display: 'inline-flex', alignItems: 'center', gap: '6px', px: '8px', width: ancho ?? 'auto', flexShrink: 0, colorScheme: 'inherit' }, ...(Array.isArray(sx) ? sx : [sx])]}>
      {icono ? <Icono nombre={icono} t={15} style={{ color: 'var(--ap)' }} /> : null}
      <Box
        component="input"
        ref={ref}
        {...props}
        onKeyDown={(ev: KeyboardEvent<HTMLInputElement>) => {
          if (!seleccionarTodo(ev)) onKeyDown?.(ev);
        }}
        sx={{ flex: 1, minWidth: 0, height: '100%', border: 0, outline: 0, background: 'transparent', color: 'var(--tx)', font: `inherit`, fontFamily: mono ? 'var(--mono)' : 'inherit', p: 0, '&::placeholder': { color: 'var(--ap)', opacity: 1 } }}
      />
    </Box>
  );
});

/** Encabezado de una seccion (ficha, tablero): etiqueta, algo a la derecha y una linea. */
export function Seccion({ titulo, derecha, plegada, onClick }: { titulo: ReactNode; derecha?: ReactNode; plegada?: boolean; onClick?: () => void }) {
  const cuerpo = (
    <>
      {plegada != null ? <Icono nombre={plegada ? 'derecha' : 'abajo'} t={14} style={{ color: 'var(--ac)' }} /> : null}
      <Etiqueta sx={{ color: 'var(--tx2)' }}>{titulo}</Etiqueta>
      <Box component="span" sx={{ flex: 1 }} />
      {derecha}
    </>
  );
  const estilo = { display: 'flex', alignItems: 'center', gap: '8px', width: '100%', pb: '6px', borderBottom: '1px solid var(--bd)', textAlign: 'left' } as const;
  return onClick ? (
    <ButtonBase className="seccion-plegable" onClick={onClick} aria-expanded={plegada === false} sx={{ ...estilo, justifyContent: 'flex-start' }}>
      {cuerpo}
    </ButtonBase>
  ) : (
    <Box sx={estilo}>{cuerpo}</Box>
  );
}
