import { useState } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import type { CodigosResponse } from '@visualizador/shared/contrato';
import { Boton, Codigo } from '../../componentes/controles';
import { useMovil } from '../../lib/movil';
import { Icono } from '../../tema/Icono';
import { INICIO, PREGUNTAS } from './asistente';
import type { Opcion } from './asistente';

/*
 * "¿Que codigo uso?" (el usuario, 2026-10-10: "a prueba de tontos"): una
 * pregunta por vez, con botones grandes; arriba, lo ya respondido (tocandolo
 * se vuelve a esa pregunta) y, al final, el codigo con lo que conviene
 * recordar y "Ver el codigo", que lo abre en la pestana. Las preguntas y las
 * aclaraciones estan en asistente.ts, sacadas de la minuta.
 */

type Paso = { id: string; respuesta?: string };

export function AsistenteCodigo({ res, onVer }: { res: CodigosResponse; onVer: (codigo: string) => void }) {
  const movil = useMovil();
  const [pasos, setPasos] = useState<Paso[]>([{ id: INICIO }]);
  const [final, setFinal] = useState<{ texto: string; codigo: string; aclaracion: string } | null>(null);
  const actual = pasos[pasos.length - 1]!;
  const pregunta = PREGUNTAS[actual.id]!;
  const nombre = (codigo: string): string => {
    const c = res.codigos.find((x) => x.codigo === codigo);
    return c ? c.descripcion || c.titulo : '';
  };
  const elegir = (o: Opcion): void => {
    const respondidos = [...pasos.slice(0, -1), { ...actual, respuesta: o.texto }];
    if ('siguiente' in o) {
      setPasos([...respondidos, { id: o.siguiente }]);
      setFinal(null);
    } else {
      setPasos([...respondidos, { id: actual.id }]);
      setFinal(o);
    }
  };
  const volverA = (i: number): void => {
    setPasos([...pasos.slice(0, i), { id: pasos[i]!.id }]);
    setFinal(null);
  };
  const empezar = (): void => {
    setPasos([{ id: INICIO }]);
    setFinal(null);
  };
  // Lo ya respondido: cada pregunta con su respuesta (sin la que se esta mostrando).
  const respondidas = pasos.slice(0, -1).filter((p) => p.respuesta);
  return (
    <Box id="asistente-codigo" sx={{ display: 'flex', flexDirection: 'column', gap: movil ? '14px' : '16px', maxWidth: 680 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <Box component="h3" sx={{ m: 0, flex: 1, font: `600 ${movil ? 19 : 20}px/1.25 var(--sans)`, color: 'var(--tx)' }}>
          ¿Qué código uso?
        </Box>
        {pasos.length > 1 || final ? (
          <ButtonBase id="asistente-empezar" onClick={empezar} sx={{ font: `500 ${movil ? 14 : 13}px var(--sans)`, color: 'var(--ac)', py: '4px' }}>
            Empezar de nuevo
          </ButtonBase>
        ) : null}
      </Box>
      {pasos.length === 1 && !final ? (
        <Box component="p" sx={{ m: 0, font: `${movil ? 14.5 : 13.5}px/1.5 var(--sans)`, color: 'var(--tx2)' }}>
          Respondé estas preguntas y te digo qué código corresponde, con lo que dice la minuta.
        </Box>
      ) : null}
      {/* Siempre a la vista, tambien con la respuesta (el usuario, 2026-11-11). */}
      <Box
        id="asistente-aviso"
        role="note"
        sx={{ p: movil ? '10px 12px' : '8px 12px', borderLeft: '3px solid var(--run)', background: 'var(--runbg)', borderRadius: '2px', font: `${movil ? 13.5 : 12.5}px/1.5 var(--sans)`, color: 'var(--tx)' }}
      >
        Esta funcionalidad sirve como ayuda. Orienta sobre las causas más comunes, pero no reemplaza el criterio de un lector con la
        capacitación correcta ni asegura que el código sea el que corresponde. Ante la duda o en casos muy puntuales, consultá a tu
        supervisor.
      </Box>
      {respondidas.length ? (
        <Box className="asistente-camino" sx={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {respondidas.map((p, i) => (
            <ButtonBase
              key={i}
              title="Cambiar esta respuesta"
              onClick={() => volverA(pasos.indexOf(p))}
              sx={{ display: 'flex', alignItems: 'baseline', gap: '8px', justifyContent: 'flex-start', textAlign: 'left', font: `${movil ? 13.5 : 12.5}px/1.4 var(--sans)`, color: 'var(--tx2)', '&:hover': { color: 'var(--tx)' } }}
            >
              <Icono nombre="check" t={13} style={{ color: 'var(--ok)', flexShrink: 0 }} />
              <span>
                {PREGUNTAS[p.id]!.pregunta} <b style={{ color: 'var(--tx)', fontWeight: 600 }}>{p.respuesta}</b>
              </span>
            </ButtonBase>
          ))}
        </Box>
      ) : null}
      {final ? (
        <Box
          id="asistente-resultado"
          sx={{ display: 'flex', flexDirection: 'column', gap: '10px', p: movil ? '14px' : '16px 18px', border: '1px solid var(--acln)', borderLeft: '3px solid var(--ac)', borderRadius: '3px', background: 'var(--acbg)' }}
        >
          <Box sx={{ font: `500 ${movil ? 13 : 12}px var(--sans)`, color: 'var(--tx2)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Corresponde</Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <Codigo valor={final.codigo} grande />
            <Box sx={{ font: `600 ${movil ? 17 : 16}px/1.3 var(--sans)`, color: 'var(--tx)' }}>{nombre(final.codigo) || `Código ${final.codigo}`}</Box>
          </Box>
          <Box sx={{ font: `${movil ? 15 : 14}px/1.5 var(--sans)`, color: 'var(--tx)' }}>{final.aclaracion}</Box>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: '4px' }}>
            <Boton primario icono="derecha" onClick={() => onVer(final.codigo)}>
              {`Ver el código ${final.codigo}`}
            </Boton>
            <Boton onClick={() => volverA(pasos.length - 2)}>Elegir otra respuesta</Boton>
          </Box>
        </Box>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <Box component="h4" id="asistente-pregunta" sx={{ m: 0, font: `600 ${movil ? 17 : 16}px/1.35 var(--sans)`, color: 'var(--tx)' }}>
            {pregunta.pregunta}
          </Box>
          {pregunta.opciones.map((o) => (
            <ButtonBase
              key={o.texto}
              className="asistente-opcion"
              onClick={() => elegir(o)}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                justifyContent: 'flex-start',
                textAlign: 'left',
                minHeight: movil ? 52 : 42,
                p: movil ? '10px 14px' : '8px 14px',
                border: '1px solid var(--bd2)',
                borderRadius: '3px',
                background: 'var(--s1)',
                font: `${movil ? 15 : 14}px/1.4 var(--sans)`,
                color: 'var(--tx)',
                '&:hover, &:focus-visible': { borderColor: 'var(--ac)', background: 'var(--s2)' },
              }}
            >
              <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
                {o.texto}
              </Box>
              <Icono nombre="derecha" t={15} style={{ color: 'var(--ac)', flexShrink: 0 }} />
            </ButtonBase>
          ))}
        </Box>
      )}
    </Box>
  );
}
