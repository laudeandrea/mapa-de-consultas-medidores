/*
 * "¿Que codigo uso?" (el usuario, 2026-10-10: que sea "a prueba de tontos"):
 * unas pocas preguntas que llevan al codigo, cada respuesta con lo que dice la
 * minuta de controles de calidad (o un criterio agregado que dicto el usuario).
 * No inventa criterios: cada situacion y cada aclaracion sale del texto del
 * codigo (si la minuta cambia, revisar estas frases). Las situaciones sirven
 * tambien para el buscador de la pestana: "zanja" encuentra el 23 por "una
 * obra en la vereda".
 */

/** Una respuesta: lleva a otra pregunta o a un codigo (con lo que conviene recordar). */
export type Opcion = { texto: string } & ({ siguiente: string } | { codigo: string; aclaracion: string });

/** Una pregunta del asistente. */
export type Pregunta = { pregunta: string; opciones: Opcion[] };

export const INICIO = 'inicio';

// Preguntas y respuestas de ejemplo, inventadas: los criterios reales no se publican.
export const PREGUNTAS: Record<string, Pregunta> = {
  inicio: {
    pregunta: '¿Llegaste al gabinete?',
    opciones: [
      { texto: 'No: algo en el camino no me deja llegar', siguiente: 'camino' },
      { texto: 'Sí, pero no veo bien la pantalla', siguiente: 'pantalla' },
      { texto: 'Sí, y anoté el dato, pero hay algo más', siguiente: 'mas' },
    ],
  },
  camino: {
    pregunta: '¿Qué encontraste?',
    opciones: [
      { texto: 'Una obra en la vereda: vallas, zanja, andamio', codigo: '23', aclaracion: 'Texto de ejemplo: en la versión de trabajo, acá va el criterio del manual de procedimiento.' },
      { texto: 'La visita ya estaba cargada', codigo: '02', aclaracion: 'Texto de ejemplo: en la versión de trabajo, acá va el criterio del manual de procedimiento.' },
    ],
  },
  pantalla: {
    pregunta: '¿Qué le pasa al visor?',
    opciones: [{ texto: 'Está empañado', codigo: '34', aclaracion: 'Texto de ejemplo: en la versión de trabajo, acá va el criterio del manual de procedimiento.' }],
  },
  mas: {
    pregunta: '¿Qué notaste?',
    opciones: [{ texto: 'El dato es mucho menor que el anterior', siguiente: 'valorBajo' }],
  },
  valorBajo: {
    pregunta: '¿Cómo está el lugar?',
    opciones: [
      { texto: 'Hay gente o movimiento', codigo: '32', aclaracion: 'Texto de ejemplo: en la versión de trabajo, acá va el criterio del manual de procedimiento.' },
      { texto: 'Está cerrado y sin movimiento', codigo: '31', aclaracion: 'Texto de ejemplo: en la versión de trabajo, acá va el criterio del manual de procedimiento.' },
    ],
  },
};

/** Una situacion que lleva a un codigo (para el buscador): lo que dice la respuesta y su aclaracion. */
export type Situacion = { codigo: string; texto: string; aclaracion: string };

/** Todas las situaciones del asistente, una por respuesta que lleva a un codigo. */
export const SITUACIONES: Situacion[] = Object.values(PREGUNTAS).flatMap((p) =>
  p.opciones.flatMap((o) => ('codigo' in o ? [{ codigo: o.codigo, texto: o.texto, aclaracion: o.aclaracion }] : [])),
);
