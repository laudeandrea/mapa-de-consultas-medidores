import { Fragment, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as TeclaReact } from 'react';
import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';
import type { DireccionesResponse, Suggestion } from '@visualizador/shared/contrato';
import { esCancelado, pedir } from '../api/api';
import { estado, ponerBusqueda, ponerPunto, useEstado, verEnElMapa } from '../estado/estado';
import { esPunto } from '../lib/coordenadas';
import { fmt, fold, nombrePropio } from '../lib/formato';
import { useMovil } from '../lib/movil';
import { recientes } from '../lib/recientes';
import type { Reciente } from '../lib/recientes';
import { Icono } from '../tema/Icono';
import { abrirMedidor } from '../fichas/abrir';
import { Resaltado } from '../componentes/Resaltado';
import { seleccionarTodo } from '../componentes/controles';
import { verDireccionesCercanas } from '../pestanas/mapa/vistas';

/*
 * El buscador de arriba: el filtro principal de la vista de medidores (como
 * en src/client/suggest.ts). Aplica lo escrito a los 300 ms (o con Enter en el
 * celular); la tecla / lo enfoca. Mientras se escribe, sugiere a que columna
 * corresponde lo tipeado (10002 -> medidor:10002305, ombu -> zona:OMBU,
 * lec -> lector:) y, si es una calle con altura ("rivadavia 1200"), las
 * direcciones cercanas. Flechas para moverse, Enter o Tab para elegir, Esc
 * para cerrar. Elegir una sugerencia reemplaza lo que se estaba escribiendo y
 * busca al instante. Con el buscador vacio, la lista son los ultimos
 * medidores consultados: elegir uno lo abre. Unas coordenadas (o un link de
 * Google Maps con ellas) no se buscan: el mapa va a ese punto y lo marca, sin
 * filtrar nada (lib/coordenadas.ts; el usuario, 2026-12-18).
 */

export const AYUDA_BUSCADOR = `Cada palabra tiene que aparecer en la fila (sin importar mayúsculas ni tildes).
Ejemplos:
  ombu en curso        → las dos palabras, en cualquier columna
  "paso hondo"           → la frase exacta
  ruta:125240           → solo en la columna Ruta
  125970                → un número completo de ruta, medidor o cliente busca solo ese
  lector:"juan perez"   → solo en la columna Lector
  -34.6497, -58.6199    → coordenadas (o un link de Google Maps): marca el punto en el mapa
Mientras escribís sugiere en qué columna está (10002 → medidor:10002305): flechas y Enter o Tab para elegir.
Una calle con altura (rivadavia 1200) sugiere también las direcciones cercanas, aunque el número o el nombre no coincidan justo.`;

/**
 * Las direcciones de esa calle, de la mas cercana a la mas lejana (la exacta,
 * si esta, primero), y al final "todas las cercanas" para verlas juntas.
 */
function cercanas(dirs: DireccionesResponse | null): Suggestion[] {
  if (!dirs || !dirs.items.length) return [];
  const out: Suggestion[] = dirs.items.slice(0, 5).map((d) => ({
    kind: 'valor',
    col: 'direccion',
    label: d.diferencia === 0 ? 'Dirección' : 'Cerca',
    value: d.direccion,
    count: d.medidores,
    insert: `direccion:"${d.direccion.replace(/"/g, '')}"`,
    from: dirs.desde,
    typed: '',
    detalle: [d.diferencia === 0 ? 'la misma altura' : d.diferencia !== null ? `a ${d.diferencia} ${d.diferencia === 1 ? 'número' : 'números'}` : '', d.localidad].filter(Boolean).join(' · '),
  }));
  if (dirs.valores.length > 1) {
    out.push({
      kind: 'cercanas',
      col: 'direccion',
      label: 'Cerca',
      value: `Todas las cercanas (${dirs.valores.length} direcciones)`,
      count: dirs.total,
      insert: '',
      from: dirs.desde,
      typed: '',
      valores: dirs.valores,
    });
  }
  return out;
}

type Lista = { tipo: 'sugerencias'; items: Suggestion[] } | { tipo: 'recientes'; items: Reciente[] } | null;

/** Una sugerencia que es un medidor solo: su numero o su placa, de un solo medidor. */
const esUnMedidor = (s: Suggestion): boolean => s.kind === 'valor' && (s.col === 'medidor' || s.col === 'placa') && s.count === 1;

export function Buscador({ onAyuda }: { onAyuda?: () => void }) {
  const movil = useMovil();
  const busqueda = useEstado((e) => e.search);
  const punto = useEstado((e) => e.punto);
  const [texto, setTexto] = useState(() => punto?.texto ?? busqueda);
  const [lista, setLista] = useState<Lista>(null);
  const [activa, setActiva] = useState(-1);
  const campo = useRef<HTMLInputElement>(null);
  const aplicar = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sugerir = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const control = useRef<AbortController | null>(null);

  // Si la busqueda cambia desde afuera (Limpiar filtros, una ficha que se quita), el campo la sigue; con un punto
  // pegado, muestra lo que se pego.
  useEffect(() => setTexto(punto ? punto.texto : busqueda), [busqueda, punto]);

  // La tecla / enfoca el buscador (si no se esta escribiendo en otro campo).
  useEffect(() => {
    const teclas = (ev: KeyboardEvent): void => {
      const t = document.activeElement?.tagName;
      if (ev.key === '/' && t !== 'INPUT' && t !== 'TEXTAREA' && t !== 'SELECT') {
        ev.preventDefault();
        campo.current?.focus();
      }
    };
    document.addEventListener('keydown', teclas);
    return () => document.removeEventListener('keydown', teclas);
  }, []);

  const cerrar = (): void => {
    clearTimeout(sugerir.current);
    control.current?.abort();
    setLista(null);
    setActiva(-1);
  };

  const mostrarRecientes = (): void => {
    const r = recientes();
    setActiva(-1);
    setLista(r.length ? { tipo: 'recientes', items: r } : null);
  };

  /** Pide las sugerencias de lo escrito (solo con el cursor al final: en el medio se esta corrigiendo otra cosa). */
  const cargar = async (valor: string): Promise<void> => {
    control.current?.abort();
    const input = campo.current;
    if (!input || document.activeElement !== input) return;
    if (!valor.trim()) {
      mostrarRecientes();
      return;
    }
    // Unas coordenadas no tienen sugerencias (se marcan en el mapa); tampoco con el cursor en el medio.
    if (input.selectionStart !== valor.length || esPunto(valor)) {
      cerrar();
      return;
    }
    const c = (control.current = new AbortController());
    try {
      // Una calle con altura ("rivadavia 1200"): tambien las direcciones cercanas.
      const conAltura = /[a-zA-ZñÑ]{3,}.*\s\d{1,5}$/.test(valor.trim());
      const [res, dirs] = await Promise.all([
        pedir('suggest', { text: valor }, c.signal),
        conAltura ? pedir('direcciones', { text: valor, limit: 5 }, c.signal).catch(() => null) : Promise.resolve(null),
      ]);
      if (c.signal.aborted || input.value !== valor || document.activeElement !== input) return;
      // Si parece una direccion, las de esa calle van primero (arriba quedaban numeros que solo coinciden en la altura).
      const dir = cercanas(dirs);
      const items = dir.length ? [...dir, ...res.suggestions.filter((s) => s.col !== 'direccion')].slice(0, 12) : res.suggestions;
      setActiva(-1);
      setLista(items.length ? { tipo: 'sugerencias', items } : null);
    } catch (err) {
      if (!esCancelado(err)) cerrar();
    }
  };

  const programar = (valor: string): void => {
    clearTimeout(sugerir.current);
    sugerir.current = setTimeout(() => void cargar(valor), 120);
  };

  /** Lo escrito, como busqueda o, si son coordenadas, como el punto que se marca en el mapa. */
  const aplicarTexto = (valor: string): void => {
    const c = esPunto(valor);
    if (c) ponerPunto({ lat: c.lat, lng: c.lng, texto: valor });
    else ponerBusqueda(valor);
  };

  const cambiar = (valor: string): void => {
    setTexto(valor);
    clearTimeout(aplicar.current);
    aplicar.current = setTimeout(() => aplicarTexto(valor), 300);
    programar(valor);
  };

  const aplicarYa = (valor: string): void => {
    clearTimeout(aplicar.current);
    aplicarTexto(valor);
    // Un lector entra en Mis rutas: lo que busca se ve en el Mapa.
    if (valor.trim() && estado().tab === 'rutas') verEnElMapa();
  };

  /**
   * Un medidor solo (su numero o su placa, que es de uno) se elige para verlo: ademas de filtrar el mapa, se abre su
   * ficha, como desde los ultimos consultados (2026-11-05 en el celular: antes habia que tocar el alfiler y despues
   * la ventanita; 2026-11-25 tambien en la PC, que seguia con los tres pasos).
   */
  const abrirSiEsUno = (s: Suggestion): void => {
    if (!esUnMedidor(s)) return;
    campo.current?.blur();
    void abrirMedidor(s.col === 'medidor' ? s.value : '', s.col === 'placa' ? s.value : undefined);
  };

  const elegir = (s: Suggestion): void => {
    if (s.kind === 'cercanas') {
      // Las direcciones cercanas como filtro de la Lista; lo escrito antes de la direccion queda.
      const resto = texto.slice(0, s.from).trim();
      cerrar();
      clearTimeout(aplicar.current);
      setTexto(resto ? `${resto} ` : '');
      verDireccionesCercanas(s.valores ?? [], resto);
      return;
    }
    // Reemplaza lo que se estaba escribiendo; un valor deja un espacio para seguir con otra palabra.
    const nuevo = texto.slice(0, s.from) + s.insert + (s.kind === 'valor' ? ' ' : '');
    setTexto(nuevo);
    cerrar();
    requestAnimationFrame(() => campo.current?.setSelectionRange(nuevo.length, nuevo.length));
    if (s.kind === 'columna') {
      // Con la columna elegida, se muestran sus valores mas comunes.
      requestAnimationFrame(() => void cargar(nuevo));
      return;
    }
    aplicarYa(nuevo);
    abrirSiEsUno(s);
  };

  const elegirReciente = (r: Reciente): void => {
    cerrar();
    campo.current?.blur();
    // Lo escrito recien se aplica ya: aplicado despues, cerraba la ficha que se abre.
    aplicarYa(texto);
    void abrirMedidor(r.medidor, r.placa || undefined);
  };

  const teclas = (ev: TeclaReact<HTMLInputElement>): void => {
    if (seleccionarTodo(ev)) return;
    const n = lista?.items.length ?? 0;
    if (lista && n) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        setActiva((a) => (ev.key === 'ArrowDown' ? (a + 1) % n : (a - 1 + n) % n));
        return;
      }
      if (ev.key === 'Enter' && activa >= 0) {
        ev.preventDefault();
        if (lista.tipo === 'recientes') elegirReciente(lista.items[activa]!);
        else elegir(lista.items[activa]!);
        return;
      }
      if (ev.key === 'Tab' && !ev.shiftKey) {
        if (lista.tipo === 'recientes') {
          cerrar();
          return;
        }
        ev.preventDefault();
        elegir(lista.items[Math.max(activa, 0)]!);
        return;
      }
      if (ev.key === 'Escape') {
        // Solo cierra la lista: sin esto, Esc en un campo de busqueda tambien lo borra.
        ev.preventDefault();
        ev.stopPropagation();
        cerrar();
        return;
      }
    }
    if (ev.key === 'Enter') {
      // Sin nada marcado, Enter cierra la lista y aplica lo escrito (en el celular, ademas, baja el teclado). Si lo
      // escrito es justo el numero o la placa de un medidor solo, ademas se abre su ficha.
      const unico = lista?.tipo === 'sugerencias' ? lista.items.find((s) => esUnMedidor(s) && fold(s.value) === fold(texto.trim())) : undefined;
      cerrar();
      aplicarYa(texto);
      if (movil) ev.currentTarget.blur();
      if (unico) abrirSiEsUno(unico);
    }
  };

  useEffect(() => {
    if (activa < 0) return;
    document.getElementById(`sugerencia-${activa}`)?.scrollIntoView({ block: 'nearest' });
  }, [activa]);

  const abierta = !!lista && lista.items.length > 0;
  return (
    <Box
      component="label"
      sx={{
        position: 'relative',
        flex: '1 1 auto',
        minWidth: movil ? 0 : 280,
        maxWidth: movil ? 'none' : 560,
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        height: movil ? 40 : 32,
        pl: '10px',
        pr: '6px',
        border: '1px solid var(--bd2)',
        borderRadius: '3px',
        background: 'var(--campo)',
        color: 'var(--ap)',
        '&:focus-within': { borderColor: 'var(--ac)' },
      }}
    >
      <Icono nombre="buscar" t={movil ? 18 : 16} />
      <Box
        component="input"
        ref={campo}
        id="global-search"
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-autocomplete="list"
        aria-controls="sugerencias"
        aria-expanded={abierta}
        aria-activedescendant={abierta && activa >= 0 ? `sugerencia-${activa}` : undefined}
        value={texto}
        onChange={(ev) => cambiar(ev.currentTarget.value)}
        onKeyDown={teclas}
        onFocus={(ev) => {
          if (ev.currentTarget.value.trim()) programar(ev.currentTarget.value);
          else mostrarRecientes();
        }}
        onBlur={cerrar}
        placeholder={movil ? 'Buscar medidor o calle' : 'Buscar medidor, dirección, ruta, lector, zona…'}
        aria-label="Buscar"
        sx={{ flex: 1, minWidth: 0, height: '100%', border: 0, outline: 0, background: 'transparent', color: 'var(--tx)', font: `${movil ? 15 : 13}px var(--sans)`, p: 0, '&::placeholder': { color: 'var(--ap)', opacity: 1 } }}
      />
      {!movil ? (
        <Box component="kbd" title="Atajo: tecla /" sx={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 18, height: 18, px: '4px', border: '1px solid var(--bd2)', borderBottomWidth: 2, borderRadius: '2px', font: '11px var(--mono)', color: 'var(--ap)' }}>
          /
        </Box>
      ) : null}
      <Tooltip title={movil ? '' : <Box sx={{ whiteSpace: 'pre', fontFamily: 'var(--mono)', fontSize: 11.5 }}>{AYUDA_BUSCADOR}</Box>} slotProps={{ tooltip: { sx: { maxWidth: 'none' } } }}>
        <Box
          component="button"
          type="button"
          // En el celular, 44 px de alto para el dedo (al lado esta la cruz de borrar: el ancho no crece).
          className="toque-alto"
          aria-label="Cómo buscar"
          onClick={(ev) => {
            ev.preventDefault();
            if (movil) onAyuda?.();
          }}
          sx={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: movil ? 26 : 20, height: movil ? 26 : 20, borderRadius: '50%', border: '1px solid var(--bd2)', background: 'var(--s2)', color: 'var(--ap)', font: '700 11px var(--sans)', cursor: 'help', p: 0, flexShrink: 0 }}
        >
          ?
        </Box>
      </Tooltip>
      {abierta ? (
        <Box
          id="sugerencias"
          role="listbox"
          onMouseDown={(ev) => ev.preventDefault()}
          sx={{
            position: movil ? 'fixed' : 'absolute',
            ...(movil ? { left: 8, right: 8, top: 60 } : { left: -1, right: -1, top: 'calc(100% + 4px)' }),
            zIndex: 1400,
            maxHeight: movil ? 'calc(var(--alto) - 140px)' : 420,
            overflowY: 'auto',
            background: 'var(--s1)',
            border: '1px solid var(--bd2)',
            borderRadius: '3px',
            boxShadow: 'var(--som)',
            color: 'var(--tx)',
            font: `${movil ? 14 : 12.5}px var(--sans)`,
          }}
        >
          {lista.tipo === 'recientes' ? (
            <>
              <Box sx={{ px: 1.25, pt: 1, pb: '4px', font: '600 10.5px var(--sans)', letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--ap)' }}>Últimos consultados</Box>
              {lista.items.map((r, i) => (
                <Box
                  key={`${r.placa}-${r.medidor}`}
                  id={`sugerencia-${i}`}
                  role="option"
                  aria-selected={i === activa}
                  onMouseDown={() => elegirReciente(r)}
                  onMouseMove={() => setActiva(i)}
                  sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minHeight: movil ? 44 : 30, px: 1.25, cursor: 'pointer', background: i === activa ? 'var(--hov)' : 'transparent' }}
                >
                  <Icono nombre="historial" t={15} style={{ color: 'var(--ap)', flexShrink: 0 }} />
                  <Box component="span" sx={{ fontFamily: 'var(--mono)', fontWeight: 600 }}>
                    {r.placa || r.medidor}
                  </Box>
                  {r.texto ? (
                    <Box component="span" title={r.texto} sx={{ color: 'var(--tx2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                      {r.texto}
                    </Box>
                  ) : null}
                </Box>
              ))}
            </>
          ) : (
            <>
              {lista.items.map((s, i) => {
                // Las seguidas del mismo tipo van bajo un titulo, sin repetir la etiqueta en cada una (el usuario,
                // 2026-11-11: "muy amigable"; antes cada renglon decia DIRECCIÓN). "Buscar solo en..." la sigue llevando.
                const grupo = s.kind === 'columna' ? '' : s.label;
                const anterior = lista.items[i - 1];
                const nuevoGrupo = grupo !== '' && (!anterior || anterior.kind === 'columna' || anterior.label !== grupo);
                return (
                  <Fragment key={`${s.kind}-${s.col}-${s.value}-${i}`}>
                    {nuevoGrupo ? (
                      <Box role="presentation" sx={{ px: 1.25, pt: i ? '10px' : 1, pb: '4px', borderTop: i ? '1px solid var(--bd)' : 0, font: '600 10.5px var(--sans)', letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--ap)' }}>
                        {grupo}
                      </Box>
                    ) : null}
                <Box
                  id={`sugerencia-${i}`}
                  role="option"
                  data-grupo={s.label}
                  aria-label={s.kind === 'columna' ? `Buscar solo en ${s.label}` : `${s.label}: ${s.value}${s.detalle ? `, ${s.detalle}` : ''}, ${fmt(s.count)} ${s.count === 1 ? 'medidor' : 'medidores'}`}
                  aria-selected={i === activa}
                  onMouseDown={() => elegir(s)}
                  onMouseMove={() => setActiva(i)}
                  sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minHeight: movil ? 44 : 30, px: 1.25, cursor: 'pointer', background: i === activa ? 'var(--hov)' : 'transparent' }}
                >
                  {s.kind === 'columna' ? (
                    <Box component="span" sx={{ flexShrink: 0, minWidth: 74, px: '6px', py: '1px', border: '1px solid var(--bd2)', borderRadius: '2px', background: 'var(--s2)', font: '600 10.5px var(--sans)', letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--tx2)', textAlign: 'center' }}>
                      {s.label}
                    </Box>
                  ) : null}
                  <Box component="span" sx={{ flex: '0 0 auto', maxWidth: '62%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: s.kind === 'columna' ? 'var(--ap)' : s.kind === 'cercanas' ? 'var(--ac)' : 'var(--tx)', fontWeight: s.kind === 'cercanas' ? 600 : 400 }}>
                    {s.kind === 'columna' ? `Buscar solo en ${s.label}` : s.kind === 'cercanas' ? s.value : <Resaltado texto={s.col === 'direccion' || s.col === 'entre_calles' ? nombrePropio(s.value) : s.value} buscado={s.typed ? [s.typed] : []} />}
                  </Box>
                  {s.detalle ? (
                    <Box component="span" title={s.detalle} sx={{ color: 'var(--ap)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, flex: '1 1 auto' }}>
                      {s.detalle}
                    </Box>
                  ) : (
                    <Box sx={{ flex: 1 }} />
                  )}
                  {s.kind !== 'columna' ? (
                    <Box component="span" sx={{ flexShrink: 0, font: `${movil ? 12.5 : 11.5}px var(--sans)`, fontVariantNumeric: 'tabular-nums', color: 'var(--ap)' }}>{`${fmt(s.count)} ${s.count === 1 ? 'medidor' : 'medidores'}`}</Box>
                  ) : null}
                </Box>
                  </Fragment>
                );
              })}
              {movil ? null : <Box sx={{ px: 1.25, py: '6px', borderTop: '1px solid var(--bd)', font: '11.5px var(--sans)', color: 'var(--ap)' }}>↑ ↓ para elegir · Enter o Tab para usar · Esc para cerrar</Box>}
            </>
          )}
        </Box>
      ) : null}
    </Box>
  );
}
