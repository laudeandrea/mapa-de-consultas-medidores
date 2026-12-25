import { useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import Box from '@mui/material/Box';
import { Boton, Etiqueta } from '../../componentes/controles';
import { avisar } from '../../estado/avisos';
import { esMovil, useMovil } from '../../lib/movil';
import { Icono } from '../../tema/Icono';
import { ErrorDeDatos } from './bolson/datos';
import { hojaPng, nombresDeImagenes } from './imagen';
import type { Lienzo } from './imagen';
import { bajar } from './librerias';

export { bajar, librerias, pintar } from './librerias';

/**
 * El resumen en imagenes, una por hoja (imagen.ts): en el celular, con el menu
 * de compartir (WhatsApp, mail...), todas juntas; si no se puede, o en la PC,
 * se bajan (con varias hojas, el navegador puede preguntar si deja bajar
 * varios archivos). Devuelve cuantas imagenes.
 */
export async function bajarImagenes(l: Lienzo, nombrePdf: string, titulo: string): Promise<number> {
  const nombres = nombresDeImagenes(nombrePdf, l.paginas);
  const archivos: File[] = [];
  for (let i = 0; i < l.paginas; i++) archivos.push(new File([await hojaPng(l, i)], nombres[i]!, { type: 'image/png' }));
  if (esMovil() && navigator.canShare?.({ files: archivos })) {
    try {
      await navigator.share({ files: archivos, title: titulo });
      return archivos.length;
    } catch (err) {
      // Cerro el menu sin elegir: no se baja nada (eligio no mandarlo).
      if ((err as Error).name === 'AbortError') return archivos.length;
    }
  }
  for (const a of archivos) bajar(a, a.name);
  return archivos.length;
}

/**
 * El boton del resumen en imagen: mientras se arman las imagenes (con muchas
 * hojas, unos segundos en un celular) dice "Armando…"; si no se pudo, avisa.
 */
export function BotonImagen({ id, texto, titulo, disabled = false, lleno = false, armar }: { id?: string; texto: string; titulo: string; disabled?: boolean; lleno?: boolean; armar: () => Promise<number> }) {
  const [armando, setArmando] = useState(false);
  const tocar = (): void => {
    setArmando(true);
    armar()
      .catch((err: unknown) => avisar(`No se pudo armar la imagen: ${err instanceof Error ? err.message : String(err)}`, true))
      .finally(() => setArmando(false));
  };
  return (
    <Boton {...(id ? { id } : {})} icono="imagen" titulo={titulo} disabled={disabled || armando} onClick={tocar} lleno={lleno}>
      {armando ? 'Armando…' : texto}
    </Boton>
  );
}

/*
 * Lo que comparten las pantallas de las pestanas de informes (Informes de
 * bolson y Auditoria interna, solo supervisores): el panel, los pasos
 * numerados, las casillas, el lugar donde se elige o se suelta el Excel, el
 * avance y el aviso de error. Los Excel tienen datos personales: se leen en
 * el navegador y no se mandan a ningun lado (los errores se muestran en la
 * pestana, no como avisos, asi tampoco van al registro de errores).
 */

export const mensaje = (e: unknown, que: string): string => (e instanceof ErrorDeDatos ? e.message : `${que}: ${e instanceof Error ? e.message : String(e)}`);
export const plural = (n: number, uno: string, varios: string): string => `${n} ${n === 1 ? uno : varios}`;

/** Un panel de la pestana (la caja con borde). */
export function Panel({ children }: { children: ReactNode }) {
  const movil = useMovil();
  return <Box sx={{ display: 'flex', flexDirection: 'column', gap: '12px', p: movil ? '14px' : '16px', background: 'var(--s1)', border: '1px solid var(--bd)', borderRadius: '4px' }}>{children}</Box>;
}

export function Paso({ n, children, derecha }: { n: number; children: ReactNode; derecha?: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 18, height: 18, border: '1px solid var(--bd2)', borderRadius: '3px', font: '600 11px var(--mono)', color: 'var(--tx2)' }}>
        {n}
      </Box>
      <Etiqueta>{children}</Etiqueta>
      {derecha ? (
        <Box component="span" sx={{ ml: 'auto', font: '600 12px var(--sans)', fontVariantNumeric: 'tabular-nums', color: 'var(--tx2)' }}>
          {derecha}
        </Box>
      ) : null}
    </Box>
  );
}

/** Una casilla de marcar; a medias (indeterminate) para la de todos cuando hay algunos marcados. */
export function Casilla({ marcada, aMedias = false, ...props }: { marcada: boolean; aMedias?: boolean; id?: string; disabled?: boolean; titulo?: string; onCambio: (si: boolean) => void }) {
  const movil = useMovil();
  return (
    <Box
      component="input"
      type="checkbox"
      id={props.id}
      title={props.titulo}
      aria-label={props.titulo}
      checked={marcada}
      disabled={props.disabled}
      ref={(el: HTMLInputElement | null) => {
        if (el) el.indeterminate = aMedias;
      }}
      onChange={(ev) => props.onCambio((ev.currentTarget as HTMLInputElement).checked)}
      sx={{ width: movil ? 20 : 16, height: movil ? 20 : 16, m: 0, verticalAlign: 'middle', accentColor: 'var(--ac)', cursor: props.disabled ? 'default' : 'pointer' }}
    />
  );
}

/** El aviso de que el Excel no sale del navegador. */
export function AvisoPrivacidad({ id }: { id: string }) {
  return (
    <Box id={id} sx={{ display: 'flex', alignItems: 'center', gap: '8px', p: '8px 10px', border: '1px solid var(--ok)', background: 'var(--okbg)', borderRadius: '3px' }}>
      <Icono nombre="escudo" t={16} style={{ color: 'var(--ok)', flexShrink: 0 }} />
      El archivo se procesa en tu navegador y no se sube a ningún servidor.
    </Box>
  );
}

/** Soltar un archivo en cualquier parte de la pestana: los manejadores para su caja. */
export function soltarArchivo(ocupado: boolean, setEncima: (si: boolean) => void, elegir: (f: File | undefined) => void) {
  return {
    onDragOver: (ev: DragEvent) => {
      if (!ev.dataTransfer.types.includes('Files')) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = ocupado ? 'none' : 'copy';
      setEncima(true);
    },
    onDragLeave: (ev: DragEvent) => {
      if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setEncima(false);
    },
    onDrop: (ev: DragEvent) => {
      ev.preventDefault();
      setEncima(false);
      elegir(ev.dataTransfer.files[0]);
    },
  };
}

/** Donde se elige el Excel (o se suelta: ver soltarArchivo). id: el del input (el de su detalle es `${prefijo}-detalle`). */
export function ElegirExcel({ prefijo, detalle, ayuda, encima, ocupado, onElegir }: { prefijo: string; detalle: string | null; ayuda: string; encima: boolean; ocupado: boolean; onElegir: (f: File | undefined) => void }) {
  const movil = useMovil();
  return (
    <Box
      component="label"
      sx={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '4px',
        minHeight: 104,
        p: '16px',
        textAlign: 'center',
        border: `1px dashed ${encima ? 'var(--ac)' : 'var(--bd2)'}`,
        borderRadius: '4px',
        background: encima ? 'var(--acbg)' : 'var(--s2)',
        color: encima ? 'var(--ac)' : 'var(--ap)',
        cursor: ocupado ? 'default' : 'pointer',
        '&:hover, &:focus-within': { borderColor: 'var(--ac)', background: 'var(--acbg)', color: 'var(--ac)' },
      }}
    >
      <Box
        component="input"
        id={`${prefijo}-archivo`}
        type="file"
        accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        disabled={ocupado}
        onChange={(ev) => {
          const input = ev.currentTarget as HTMLInputElement;
          onElegir(input.files?.[0]);
          // Asi elegir el mismo archivo de nuevo (ya cambiado en el Excel) lo vuelve a leer.
          input.value = '';
        }}
        sx={{ position: 'absolute', width: '1px', height: '1px', opacity: 0 }}
      />
      <Icono nombre="subir" t={22} />
      <Box component="span" sx={{ fontWeight: 600, color: 'var(--tx)' }}>
        {movil ? 'Elegí el Excel' : 'Elegí el Excel o arrastralo acá'}
      </Box>
      <Box component="span" id={`${prefijo}-detalle`} sx={{ color: 'var(--tx2)', fontSize: 12, overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums' }}>
        {detalle ?? ayuda}
      </Box>
    </Box>
  );
}

/** La barra de avance con su texto, y el aviso de error. */
export function AvanceYError({ prefijo, avance, error }: { prefijo: string; avance: { texto: string; parte: number } | null; error: string }) {
  return (
    <>
      {avance ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <Box sx={{ height: 6, borderRadius: '3px', background: 'var(--s3)', overflow: 'hidden' }}>
            <Box sx={{ height: '100%', width: `${Math.round(avance.parte * 100)}%`, background: 'var(--ac)', transition: 'width 0.15s' }} />
          </Box>
          <Box id={`${prefijo}-progreso`} role="status" sx={{ color: 'var(--tx2)', fontSize: 12 }}>
            {avance.texto}
          </Box>
        </Box>
      ) : null}
      {error ? (
        <Box id={`${prefijo}-error`} role="alert" sx={{ p: '8px 10px', border: '1px solid var(--mal)', background: 'var(--malbg)', borderRadius: '3px' }}>
          {error}
        </Box>
      ) : null}
    </>
  );
}

/** El resumen arriba de la lista: titulos chicos y valores, en 4 columnas (2 en el celular). */
export function Resumen({ datos }: { datos: [string, string][] }) {
  const movil = useMovil();
  return (
    <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: movil ? '1fr 1fr' : 'repeat(4, minmax(0, 1fr))', m: 0, border: '1px solid var(--bd)', borderRadius: '3px' }}>
      {datos.map(([dt, dd], i) => (
        <Box key={dt} sx={{ p: '8px 10px', minWidth: 0, borderLeft: (movil ? i % 2 : i % 4) ? '1px solid var(--bd)' : 0, borderTop: (movil ? i >= 2 : i >= 4) ? '1px solid var(--bd)' : 0 }}>
          <Box component="dt" sx={{ font: '600 10px/1 var(--sans)', letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ap)' }}>
            {dt}
          </Box>
          <Box component="dd" sx={{ m: '4px 0 0', font: '600 13px/1.3 var(--sans)', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
            {dd}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

/** El titulo de una columna de la lista. */
export function Titulo({ children, alinear = 'left', ancho }: { children?: ReactNode; alinear?: 'left' | 'center' | 'right'; ancho?: number }) {
  return (
    <Box
      component="th"
      sx={{ height: 26, px: '8px', width: ancho, textAlign: alinear, font: '600 10.5px/1 var(--sans)', letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ap)', background: 'var(--s2)', borderBottom: '1px solid var(--bd2)', whiteSpace: 'nowrap' }}
    >
      {children}
    </Box>
  );
}
