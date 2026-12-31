import { useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useQuery } from '@tanstack/react-query';
import { pedir } from '../../api/api';
import { Hoja } from '../../armazon/Hoja';
import { Boton, Seccion } from '../../componentes/controles';
import { useMovil } from '../../lib/movil';
import { Icono } from '../../tema/Icono';

/*
 * Las fotos de ejemplo de un codigo, sacadas de la minuta de controles de
 * calidad (el usuario, 2026-10-06: "usa las fotos de ejemplo de la minuta";
 * la pestana Ordenativos es para que los lectores consulten si dudan de un
 * codigo). Se piden recien al abrir el codigo (en la pagina web, su paquete
 * fotos-NN), en miniaturas; tocando una se ve grande, con anterior y
 * siguiente (las flechas del teclado tambien) y "atras" la cierra.
 *
 * Cada foto dice que muestra (el usuario, 2026-10-07: "es super confuso",
 * "que sea super descriptible cada caso"): el epigrafe va debajo de la
 * miniatura y entero debajo de la foto grande, y las seguidas con el mismo
 * subtitulo de la minuta ("Casos mal informados") van juntas. Lo publicado
 * antes no trae epigrafes: quedan solo las fotos.
 *
 * Cada clasificacion es un desplegable (el usuario, 2026-10-07: "asi uno
 * elige que se puede ver, y no necesariamente te obliga a bajar del todo"):
 * una fila con su nombre y cuantas fotos tiene, todas cerradas al abrir el
 * codigo (si tiene una sola, abierta), y "Abrir todas" / "Cerrar todas".
 * Las cerradas no dibujan sus fotos.
 *
 * Despues de las de la minuta van fotos de casos reales de las auditorias
 * internas (el usuario, 2026-10-10: "usarlas y ponerlas como ejemplo de foto
 * de las minutas de los ordenativos"), con grupos como "Auditoría interna ·
 * Mal informado"; por eso la seccion es "Fotos de ejemplo", sin "de la minuta".
 */

/** Como se llaman las fotos sin subtitulo de la minuta. */
const SIN_GRUPO = 'Ejemplos';

/** Las fotos seguidas con el mismo subtitulo de la minuta; la clave es la posicion de la primera. */
function porGrupo<T extends { grupo?: string }>(fotos: T[]): { clave: number; titulo: string; fotos: { f: T; i: number }[] }[] {
  const grupos: { clave: number; titulo: string; fotos: { f: T; i: number }[] }[] = [];
  fotos.forEach((f, i) => {
    const titulo = f.grupo || SIN_GRUPO;
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.titulo === titulo) ultimo.fotos.push({ f, i });
    else grupos.push({ clave: i, titulo, fotos: [{ f, i }] });
  });
  return grupos;
}

/*
 * Dos niveles (el usuario, 2026-10-10: el 24 tenia 23 clasificaciones una
 * abajo de la otra): las clasificaciones seguidas que empiezan igual antes de
 * " · " ("Comercial · ...", "Industrial · ...", "Auditoría interna · ...") van
 * juntas en una fila de categoria que se despliega, y adentro cada una con el
 * resto de su nombre. Una sola de su categoria queda como estaba. Adentro no
 * hay mas desplegables (el usuario, 2026-10-10: "si clickeo el desplegable de
 * Comercial que me salgan todas las opciones directamente... sino es exceso
 * de desplegables"): cada clasificacion con su titulo fijo y sus fotos.
 */
type Grupo<T> = { clave: number; titulo: string; fotos: { f: T; i: number }[] };
type Item<T> = { tipo: 'grupo'; g: Grupo<T> } | { tipo: 'categoria'; clave: number; titulo: string; grupos: Grupo<T>[] };

/** Las clasificaciones, juntas por categoria (lo de antes de " · ") cuando hay dos o mas seguidas. */
function enCategorias<T>(grupos: Grupo<T>[]): Item<T>[] {
  const cat = (t: string): string => (t.includes(' · ') ? t.slice(0, t.indexOf(' · ')) : '');
  const items: Item<T>[] = [];
  for (let k = 0; k < grupos.length; ) {
    const c = cat(grupos[k]!.titulo);
    let fin = k + 1;
    while (c && fin < grupos.length && cat(grupos[fin]!.titulo) === c) fin++;
    if (fin - k >= 2) items.push({ tipo: 'categoria', clave: grupos[k]!.clave, titulo: c, grupos: grupos.slice(k, fin).map((g) => ({ ...g, titulo: g.titulo.slice(c.length + 3) })) });
    else items.push({ tipo: 'grupo', g: grupos[k]! });
    k = fin;
  }
  return items;
}

/** Una foto con su lugar en el codigo (para abrirla grande). */
type FotoDelGrupo = { f: { url: string; epigrafe?: string }; i: number };

/*
 * El antes y el despues (el usuario, 2026-10-10: "que la foto del antes este
 * arriba de la foto del despues correspondiente"): dentro de un grupo, las
 * fotos seguidas cuyo epigrafe empieza con "Antes" y "Despues" son un par, y
 * los pares seguidos se dibujan en columnas, una por caso: arriba los antes
 * (A, B, C...) y abajo sus despues. Las demas fotos van en la grilla de siempre.
 */
const ES_ANTES = /^antes\b/i;
const ES_DESPUES = /^despu[eé]s\b/i;

/** Las fotos de un grupo en tramos: los pares antes/despues seguidos y las demas, en orden. */
function enTramos(fotos: FotoDelGrupo[]): ({ pares: [FotoDelGrupo, FotoDelGrupo][] } | { sueltas: FotoDelGrupo[] })[] {
  const tramos: ({ pares: [FotoDelGrupo, FotoDelGrupo][] } | { sueltas: FotoDelGrupo[] })[] = [];
  for (let k = 0; k < fotos.length; k++) {
    const a = fotos[k]!;
    const d = fotos[k + 1];
    const ultimo = tramos[tramos.length - 1];
    if (d && ES_ANTES.test(a.f.epigrafe ?? '') && ES_DESPUES.test(d.f.epigrafe ?? '')) {
      if (ultimo && 'pares' in ultimo) ultimo.pares.push([a, d]);
      else tramos.push({ pares: [[a, d]] });
      k++;
    } else if (ultimo && 'sueltas' in ultimo) ultimo.sueltas.push(a);
    else tramos.push({ sueltas: [a] });
  }
  return tramos;
}

/** Una miniatura con su epigrafe debajo; tocandola se abre grande. */
function Miniatura({ f, i, total, codigo, movil, onVer }: FotoDelGrupo & { total: number; codigo: string; movil: boolean; onVer: (i: number) => void }) {
  return (
    <Box component="figure" sx={{ m: 0, display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
      <ButtonBase
        className="foto-codigo"
        title={`Ver la foto ${i + 1} de ${total} más grande`}
        aria-label={`Foto de ejemplo ${i + 1} de ${total} del código ${codigo}${f.epigrafe ? `: ${f.epigrafe}` : ''}`}
        onClick={() => onVer(i)}
        sx={{ aspectRatio: '4 / 3', overflow: 'hidden', border: '1px solid var(--bd2)', borderRadius: '3px', background: 'var(--s2)', '&:hover, &:focus-visible': { borderColor: 'var(--ac)' } }}
      >
        <Box component="img" src={f.url} alt="" loading="lazy" decoding="async" sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      </ButtonBase>
      {f.epigrafe ? (
        <Box
          component="figcaption"
          className="epigrafe-foto"
          title={f.epigrafe}
          sx={{ font: `${movil ? 13 : 12.5}px/1.4 var(--sans)`, color: 'var(--tx2)', display: '-webkit-box', WebkitLineClamp: 6, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
        >
          {f.epigrafe}
        </Box>
      ) : null}
    </Box>
  );
}

/** Una clasificacion: la fila que se despliega (nombre y cuantas fotos) y, abierta, sus fotos con su epigrafe. */
function GrupoFotos(p: {
  titulo: string;
  fotos: FotoDelGrupo[];
  abierto: boolean;
  onAlternar: () => void;
  /** Dentro de una categoria: sin desplegable, el titulo fijo y las fotos siempre a la vista. */
  fijo?: boolean;
  onVer: (i: number) => void;
  total: number;
  codigo: string;
  movil: boolean;
}) {
  const { movil } = p;
  const abierto = p.fijo || p.abierto;
  return (
    <Box className="grupo-fotos" sx={{ display: 'flex', flexDirection: 'column' }}>
      {p.fijo ? (
        <Box component="h5" className="subtitulo-grupo" sx={{ m: 0, display: 'flex', alignItems: 'baseline', gap: '8px', pt: '4px', borderBottom: '1px solid var(--bd)', pb: '4px' }}>
          <Box component="span" sx={{ flex: 1, minWidth: 0, font: `600 ${movil ? 14 : 13}px/1.35 var(--sans)`, color: 'var(--tx)' }}>
            {p.titulo}
          </Box>
          <Box component="span" sx={{ flexShrink: 0, font: `${movil ? 12.5 : 12}px var(--sans)`, color: 'var(--tx2)' }}>
            {p.fotos.length === 1 ? '1 foto' : `${p.fotos.length} fotos`}
          </Box>
        </Box>
      ) : (
      <Box component="h4" sx={{ m: 0 }}>
        <ButtonBase
          className="titulo-grupo"
          aria-expanded={p.abierto}
          onClick={p.onAlternar}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            width: '100%',
            justifyContent: 'flex-start',
            textAlign: 'left',
            p: movil ? '11px 10px' : '7px 10px',
            border: '1px solid var(--bd)',
            borderRadius: '3px',
            background: p.abierto ? 'var(--s2)' : 'transparent',
            '&:hover, &:focus-visible': { background: 'var(--s2)', borderColor: 'var(--bd2)' },
          }}
        >
          <Icono nombre={p.abierto ? 'abajo' : 'derecha'} t={14} style={{ color: 'var(--ac)', flexShrink: 0 }} />
          <Box component="span" sx={{ flex: 1, minWidth: 0, font: `600 ${movil ? 14.5 : 13.5}px/1.35 var(--sans)`, color: 'var(--tx)' }}>
            {p.titulo}
          </Box>
          <Box component="span" sx={{ flexShrink: 0, font: `${movil ? 13 : 12.5}px var(--sans)`, color: 'var(--tx2)' }}>
            {p.fotos.length === 1 ? '1 foto' : `${p.fotos.length} fotos`}
          </Box>
        </ButtonBase>
      </Box>
      )}
      {abierto ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '12px', p: p.fijo ? '8px 0 10px' : '10px 0 12px' }}>
          {enTramos(p.fotos).map((t, k) => {
            const comun = { total: p.total, codigo: p.codigo, movil, onVer: p.onVer };
            if ('sueltas' in t)
              return (
                <Box key={k} sx={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${movil ? 150 : 200}px, 1fr))`, gap: '12px 10px' }}>
                  {t.sueltas.map((x) => (
                    <Miniatura key={x.i} {...x} {...comun} />
                  ))}
                </Box>
              );
            // Los pares, de a tantos como columnas entran (3 en la PC, 2 en el celular): una columna por caso,
            // el antes arriba y el despues abajo (el orden de los datos, antes-despues, llena columna por columna).
            const columnas = movil ? 2 : 3;
            const filas: [FotoDelGrupo, FotoDelGrupo][][] = [];
            for (let j = 0; j < t.pares.length; j += columnas) filas.push(t.pares.slice(j, j + columnas));
            return filas.map((fila, j) => (
              <Box
                key={`${k}-${j}`}
                className="antes-despues"
                sx={{ display: 'grid', gridTemplateColumns: `repeat(${columnas}, minmax(0, 1fr))`, gridTemplateRows: 'auto auto', gridAutoFlow: 'column', gap: '12px 10px' }}
              >
                {fila.flat().map((x) => (
                  <Miniatura key={x.i} {...x} {...comun} />
                ))}
              </Box>
            ));
          })}
        </Box>
      ) : null}
    </Box>
  );
}

export function FotosCodigo({ codigo, cantidad }: { codigo: string; cantidad: number }) {
  const movil = useMovil();
  const [abierta, setAbierta] = useState<number | null>(null);
  const r = useQuery({ queryKey: ['fotos-codigo', codigo], queryFn: () => pedir('fotos-codigo', { codigo }), staleTime: Infinity });
  const fotos = useMemo(() => (r.data?.fotos ?? []).map((f) => ({ ...f, url: `data:${f.tipo};base64,${f.datos}` })), [r.data]);
  const grupos = useMemo(() => porGrupo(fotos), [fotos]);
  const items = useMemo(() => enCategorias(grupos), [grupos]);
  // Todas las claves: las de las categorias (c) y las de las clasificaciones (g).
  // Las de arriba: las categorias (c) y las clasificaciones sueltas (g); las de adentro de una categoria no se pliegan.
  const claves = useMemo(() => items.map((it) => (it.tipo === 'grupo' ? `g${it.g.clave}` : `c${it.clave}`)), [items]);
  const n = fotos.length;
  // Lo abierto (por clave). Con una sola fila arriba, abierta de entrada.
  const [abiertos, setAbiertos] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const solo = items.length === 1 ? items[0]! : null;
    setAbiertos(solo ? new Set([solo.tipo === 'grupo' ? `g${solo.g.clave}` : `c${solo.clave}`]) : new Set());
  }, [items]);
  const alternar = (clave: string): void =>
    setAbiertos((a) => {
      const b = new Set(a);
      if (!b.delete(clave)) b.add(clave);
      return b;
    });
  const todasAbiertas = claves.length > 0 && claves.every((k) => abiertos.has(k));
  const ir = (paso: number): void => setAbierta((i) => (i === null || !n ? i : (i + paso + n) % n));

  // En la PC, las flechas pasan de foto.
  useEffect(() => {
    if (abierta === null) return undefined;
    const tecla = (ev: KeyboardEvent): void => {
      if (ev.key === 'ArrowRight') ir(1);
      else if (ev.key === 'ArrowLeft') ir(-1);
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  });

  const actual = abierta === null ? null : fotos[abierta];
  return (
    <Box component="section" data-ir="fotos" sx={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: 760 }}>
      <Seccion
        titulo={<span id="fotos-titulo">{`Fotos de ejemplo (${cantidad})`}</span>}
        derecha={
          grupos.length > 1 ? (
            <ButtonBase
              id="fotos-todas"
              onClick={() => setAbiertos(todasAbiertas ? new Set() : new Set(claves))}
              sx={{ font: `500 ${movil ? 13.5 : 12.5}px var(--sans)`, color: 'var(--ac)', py: movil ? '6px' : 0 }}
            >
              {todasAbiertas ? 'Cerrar todas' : 'Abrir todas'}
            </ButtonBase>
          ) : undefined
        }
      />
      {r.isPending ? (
        <Box sx={{ color: 'var(--ap)', fontSize: 13 }}>Cargando las fotos…</Box>
      ) : r.error ? (
        <Box sx={{ color: 'var(--ap)', fontSize: 13 }}>{`No se pudieron cargar las fotos: ${(r.error as Error).message}`}</Box>
      ) : (
        <Box id="fotos-codigo" sx={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {items.map((it) => {
            const grupo = (g: Grupo<(typeof fotos)[number]>, fijo = false) => (
              <GrupoFotos key={g.clave} fijo={fijo} titulo={g.titulo} fotos={g.fotos} abierto={abiertos.has(`g${g.clave}`)} onAlternar={() => alternar(`g${g.clave}`)} onVer={setAbierta} total={n} codigo={codigo} movil={movil} />
            );
            if (it.tipo === 'grupo') return grupo(it.g);
            const abierta = abiertos.has(`c${it.clave}`);
            const cuantas = it.grupos.reduce((t, g) => t + g.fotos.length, 0);
            return (
              <Box key={`c${it.clave}`} className="categoria-fotos" sx={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <Box component="h4" sx={{ m: 0 }}>
                  <ButtonBase
                    className="titulo-categoria"
                    aria-expanded={abierta}
                    onClick={() => alternar(`c${it.clave}`)}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      width: '100%',
                      justifyContent: 'flex-start',
                      textAlign: 'left',
                      p: movil ? '11px 10px' : '7px 10px',
                      border: '1px solid var(--bd2)',
                      borderRadius: '3px',
                      background: abierta ? 'var(--s2)' : 'var(--s1)',
                      '&:hover, &:focus-visible': { background: 'var(--s2)', borderColor: 'var(--bd2)' },
                    }}
                  >
                    <Icono nombre={abierta ? 'abajo' : 'derecha'} t={14} style={{ color: 'var(--ac)', flexShrink: 0 }} />
                    <Box component="span" sx={{ flex: 1, minWidth: 0, font: `700 ${movil ? 14.5 : 13.5}px/1.35 var(--sans)`, color: 'var(--tx)' }}>
                      {it.titulo}
                    </Box>
                    <Box component="span" sx={{ flexShrink: 0, font: `${movil ? 13 : 12.5}px var(--sans)`, color: 'var(--tx2)' }}>
                      {`${it.grupos.length} clasificaciones · ${cuantas === 1 ? '1 foto' : `${cuantas} fotos`}`}
                    </Box>
                  </ButtonBase>
                </Box>
                {abierta ? <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px', pl: movil ? '12px' : '18px', borderLeft: '2px solid var(--bd)', ml: '8px' }}>{it.grupos.map((g) => grupo(g, true))}</Box> : null}
              </Box>
            );
          })}
        </Box>
      )}
      <Hoja
        titulo={`Código ${codigo} · foto ${(abierta ?? 0) + 1} de ${n}`}
        abierta={actual !== null && actual !== undefined}
        onCerrar={() => setAbierta(null)}
        ancho={960}
        pie={
          n > 1 ? (
            <Box sx={{ display: 'flex', gap: 1, justifyContent: 'space-between', width: '100%' }}>
              <Boton icono="izquierda" onClick={() => ir(-1)} lleno={movil}>
                Anterior
              </Boton>
              <Boton icono="derecha" onClick={() => ir(1)} lleno={movil}>
                Siguiente
              </Boton>
            </Box>
          ) : undefined
        }
      >
        {actual ? (
          <Box component="figure" sx={{ m: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <Box
              id="foto-codigo-grande"
              component="img"
              src={actual.url}
              alt={actual.epigrafe ?? `Foto de ejemplo ${(abierta ?? 0) + 1} de ${n} del código ${codigo}, de la minuta de controles de calidad`}
              // Con epigrafe, la foto deja lugar para que se lea sin bajar (la Hoja mide hasta 80vh en la PC y 88 % de --alto en el celular).
              sx={{
                display: 'block',
                width: '100%',
                maxHeight: actual.epigrafe ? (movil ? 'calc(var(--alto) * 0.88 - 330px)' : 'calc(80vh - 250px)') : movil ? '56vh' : '66vh',
                objectFit: 'contain',
                background: 'var(--s2)',
                borderRadius: '3px',
              }}
            />
            {actual.epigrafe || actual.grupo ? (
              <Box component="figcaption" id="epigrafe-grande" sx={{ display: 'flex', flexDirection: 'column', gap: '2px', px: '16px', pb: '6px' }}>
                {actual.grupo ? <Box sx={{ font: `600 ${movil ? 13 : 12.5}px var(--sans)`, color: 'var(--tx2)' }}>{actual.grupo}</Box> : null}
                {actual.epigrafe ? <Box sx={{ font: `${movil ? 15 : 14}px/1.5 var(--sans)`, color: 'var(--tx)' }}>{actual.epigrafe}</Box> : null}
              </Box>
            ) : null}
          </Box>
        ) : null}
      </Hoja>
    </Box>
  );
}
