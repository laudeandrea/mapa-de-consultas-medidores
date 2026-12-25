import { useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import { fragmentosDe } from '@visualizador/shared/motor/paquete';
import type { FilaHistorial } from '@visualizador/shared/reglas/reporte';
import { claveVisita } from '@visualizador/shared/reglas/reporte';
import { diaCorto, fechaHoraAR } from '@visualizador/shared/reglas/fechas';
import { Boton } from '../../componentes/controles';
import { Franja } from '../../componentes/Franja';
import { fmt } from '../../lib/formato';
import { useMovil } from '../../lib/movil';
import { Icono } from '../../tema/Icono';
import { useSesionPagina } from '../../plataforma/pagina';
import type { CargaHistorial } from '../../plataforma/web/historial-indice';
import { AvanceYError, Panel, Paso, plural, Resumen, Titulo } from '../informes/comun';
import { leerReporte } from './leer';
import { cargadosPorDia, elegidosPorDia } from './orden';
import type { ReporteLeido } from './leer';

/*
 * Cargar reportes (solo el admin, solo en la pagina web; el usuario,
 * 2026-11-19: "un apartado que me permita cargar los reportes de zona
 * contratista por dia", "solo actualizamos el historial de lecturas", "debería
 * mostrarse en la pagina web solo lo que ya se venia mostrando"). Se eligen
 * uno o varios reportes crudos; la pagina los lee en el navegador, arma el
 * historial de visitas con las reglas de la PC y lo suma al de cada medidor
 * (plataforma/web/historial.ts). Al admin tambien le suma sus ordenativos a
 * Ordenativos y su fecha a la de lectura del mapa (fuente-web.ts). El resto (las
 * ubicaciones y las rutas) se actualiza desde la PC, que tambien incorpora estos reportes y los
 * saca de aca cuando los tiene (npm run publicar).
 */

type Estado =
  | { paso: 'elegir' }
  | { paso: 'leyendo'; archivo: string; hechos: number; total: number }
  | { paso: 'subiendo'; hechos: number; total: number }
  | { paso: 'listo'; visitas: number; dias: string[] };

/** Las cargas anotadas en el indice (datos/historial), para la lista de abajo. */
type Carga = CargaHistorial;

const listaDias = (dias: string[]): string => (dias.length > 3 ? `${diaCorto(dias[0]!)} al ${diaCorto(dias.at(-1)!)} (${dias.length} días)` : dias.map(diaCorto).join(', '));

export function PestanaCargar() {
  const movil = useMovil();
  const prueba = useSesionPagina((s) => s.prueba);
  const [leidos, setLeidos] = useState<ReporteLeido[]>([]);
  const [estado, setEstado] = useState<Estado>({ paso: 'elegir' });
  const [error, setError] = useState('');
  const [cargas, setCargas] = useState<Carga[] | null>(null);
  const ocupado = estado.paso === 'leyendo' || estado.paso === 'subiendo';

  // Lo que ya se cargo desde la pagina (en la de prueba no hay Firebase).
  const leerCargas = (): void => {
    if (prueba) {
      setCargas([]);
      return;
    }
    void import('../../plataforma/web/historial-indice').then(({ leerCargas: cargadas }) =>
      cargadas().then(
        (lista) => setCargas(lista),
        () => setCargas([]),
      ),
    );
  };
  useEffect(leerCargas, [prueba]);

  const elegir = async (archivos: File[]): Promise<void> => {
    if (!archivos.length) return;
    setError('');
    const nuevos: ReporteLeido[] = [];
    for (const [i, f] of archivos.entries()) {
      setEstado({ paso: 'leyendo', archivo: f.name, hechos: i, total: archivos.length });
      try {
        nuevos.push(await leerReporte(f));
      } catch (err) {
        setError((err as Error).message);
      }
    }
    // El mismo archivo elegido otra vez reemplaza al de antes.
    setLeidos((antes) => [...antes.filter((a) => !nuevos.some((n) => n.archivo === a.archivo)), ...nuevos]);
    setEstado({ paso: 'elegir' });
  };

  // Todas las visitas de los reportes elegidos (la misma visita en dos reportes, una vez: la del ultimo). Se juntan
  // solo cuando cambian los reportes: al leer y al subir, la pantalla se vuelve a dibujar a cada paso del avance.
  const { total, dias, medidores } = useMemo(() => {
    const todas = new Map<string, FilaHistorial>();
    for (const r of leidos) for (const v of r.visitas) todas.set(claveVisita(v), v);
    const total = [...todas.values()];
    return { total, dias: [...new Set(total.map((v) => v.dia))].sort(), medidores: new Set(total.map((v) => v.placa)).size };
  }, [leidos]);

  const subir = async (): Promise<void> => {
    setError('');
    setEstado({ paso: 'subiendo', hechos: 0, total: 1 });
    try {
      const [{ subirHistorial }, { manifiestoGuardado }, { usuario }] = await Promise.all([
        import('../../plataforma/web/historial'),
        import('../../plataforma/web/datos'),
        import('../../plataforma/web/sesion'),
      ]);
      const man = (await manifiestoGuardado())?.man;
      const fragmentos = man ? fragmentosDe(Object.keys(man.paquetes)) : 0;
      const ahora = new Date().toISOString();
      const anotadas = leidos.map((r) => ({ archivo: r.archivo, dias: r.dias, lecturas: r.visitas.length, medidores: r.medidores, usuario: usuario(), cuando: ahora }));
      await subirHistorial(total, anotadas, fragmentos, (hechos, de) => setEstado({ paso: 'subiendo', hechos, total: de }));
      setEstado({ paso: 'listo', visitas: total.length, dias });
      setLeidos([]);
      leerCargas();
    } catch (err) {
      setError(`No se pudo subir: ${(err as Error).message}`);
      setEstado({ paso: 'elegir' });
    }
  };

  const avance =
    estado.paso === 'leyendo'
      ? { texto: `Leyendo ${estado.archivo}${estado.total > 1 ? ` (${estado.hechos + 1} de ${estado.total})` : ''}…`, parte: estado.hechos / estado.total }
      : estado.paso === 'subiendo'
        ? { texto: `Sumando al historial: ${estado.hechos} de ${estado.total} grupos de medidores…`, parte: estado.hechos / Math.max(1, estado.total) }
        : null;
  const celda = { px: '8px', py: '6px', borderBottom: '1px solid var(--bd)', verticalAlign: 'top' } as const;

  return (
    <>
      <Franja titulo="Cargar reportes" />
      <Box id="cargar" sx={{ flex: 1, minHeight: 0, overflow: 'auto', p: movil ? '12px 12px 24px' : '20px 20px 32px' }}>
        <Box sx={{ maxWidth: 860, mx: 'auto', display: 'flex', flexDirection: 'column', gap: '16px', font: `${movil ? 14 : 13}px/1.4 var(--sans)`, color: 'var(--tx)' }}>
          <Panel>
            <Box sx={{ color: 'var(--tx2)' }}>
              Sumá al historial de cada medidor las lecturas de los reportes de lecturas por Zona-Contratista, tal como los bajás (uno o varios días). Se ven enseguida en la ficha de cada medidor (su historial y la última lectura) y, con tu cuenta, en Ordenativos y en la fecha de lectura del mapa (por ejemplo, “leídos en los últimos 7 días”). Las ubicaciones y las rutas se actualizan cuando se actualiza desde la PC.
            </Box>
            <Box id="cargar-privacidad" sx={{ display: 'flex', alignItems: 'center', gap: '8px', p: '8px 10px', border: '1px solid var(--ok)', background: 'var(--okbg)', borderRadius: '3px' }}>
              <Icono nombre="escudo" t={16} style={{ color: 'var(--ok)', flexShrink: 0 }} />
              El archivo se lee en tu navegador. Solo se sube el historial (fecha, hora, lector, tipo de visita, si se leyó y los ordenativos): nada del cliente.
            </Box>

            <Paso n={1}>Reportes</Paso>
            <Box
              component="label"
              sx={{
                position: 'relative',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px',
                minHeight: 96,
                p: '16px',
                textAlign: 'center',
                border: '1px dashed var(--bd2)',
                borderRadius: '4px',
                background: 'var(--s2)',
                color: 'var(--ap)',
                cursor: ocupado ? 'default' : 'pointer',
                '&:hover, &:focus-within': { borderColor: 'var(--ac)', background: 'var(--acbg)', color: 'var(--ac)' },
              }}
            >
              <Box
                component="input"
                id="cargar-archivos"
                type="file"
                multiple
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                disabled={ocupado}
                onChange={(ev) => {
                  const input = ev.currentTarget as HTMLInputElement;
                  void elegir([...(input.files ?? [])]);
                  input.value = '';
                }}
                sx={{ position: 'absolute', width: '1px', height: '1px', opacity: 0 }}
              />
              <Icono nombre="subir" t={22} />
              <Box component="span" sx={{ fontWeight: 600, color: 'var(--tx)' }}>
                Elegí uno o varios reportes
              </Box>
              <Box component="span" sx={{ color: 'var(--tx2)', fontSize: 12 }}>
                "Reporte de lecturas por Zona-Contratista_….xlsx", sin cambiarle nada
              </Box>
            </Box>

            {leidos.length ? (
              <>
                <Resumen
                  datos={[
                    ['Reportes', fmt(leidos.length)],
                    ['Días', listaDias(dias)],
                    ['Visitas', fmt(total.length)],
                    ['Medidores', fmt(medidores)],
                  ]}
                />
                <Box component="table" id="cargar-leidos" sx={{ width: '100%', borderCollapse: 'collapse', border: '1px solid var(--bd)', borderRadius: '3px' }}>
                  <thead>
                    <tr>
                      <Titulo>Reporte</Titulo>
                      <Titulo>Días</Titulo>
                      <Titulo alinear="right">Visitas</Titulo>
                      <Titulo ancho={44} />
                    </tr>
                  </thead>
                  <tbody>
                    {/* Por sus dias, no por el orden en que se eligieron (el usuario, 2026-12-08). */}
                    {elegidosPorDia(leidos).map((r) => (
                      <tr key={r.archivo}>
                        <Box component="td" sx={{ ...celda, overflowWrap: 'anywhere' }}>
                          {r.archivo}
                        </Box>
                        <Box component="td" sx={{ ...celda, whiteSpace: 'nowrap' }}>
                          {listaDias(r.dias)}
                        </Box>
                        <Box component="td" sx={{ ...celda, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {fmt(r.visitas.length)}
                        </Box>
                        <Box component="td" sx={{ ...celda, textAlign: 'center' }}>
                          <Boton titulo={`Sacar ${r.archivo}`} icono="cerrar" disabled={ocupado} onClick={() => setLeidos((l) => l.filter((x) => x !== r))} />
                        </Box>
                      </tr>
                    ))}
                  </tbody>
                </Box>
              </>
            ) : null}

            <Paso n={2}>Sumar al historial</Paso>
            <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <Boton id="cargar-subir" primario icono="subir" disabled={ocupado || !leidos.length || prueba} onClick={() => void subir()}>
                {leidos.length ? `Sumar ${plural(total.length, 'visita', 'visitas')}` : 'Sumar al historial'}
              </Boton>
              {prueba ? <Box sx={{ color: 'var(--tx2)', fontSize: 12 }}>En la página de prueba no se sube nada.</Box> : null}
            </Box>
            <AvanceYError prefijo="cargar" avance={avance} error={error} />
            {estado.paso === 'listo' ? (
              <Box id="cargar-listo" role="status" sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px', p: '8px 10px', border: '1px solid var(--ok)', background: 'var(--okbg)', borderRadius: '3px' }}>
                <span>{`Listo: ${plural(estado.visitas, 'visita', 'visitas')} (${listaDias(estado.dias)}) en el historial. Para verlas en esta pestaña del navegador, recargá la página.`}</span>
                <Boton icono="recargar" onClick={() => location.reload()}>
                  Recargar
                </Boton>
              </Box>
            ) : null}
          </Panel>

          <Panel>
            <Paso n={3}>Reportes cargados desde la página</Paso>
            {cargas === null ? (
              <Box sx={{ color: 'var(--tx2)' }}>Cargando…</Box>
            ) : !cargas.length ? (
              <Box sx={{ color: 'var(--tx2)' }}>Todavía no se cargó ninguno.</Box>
            ) : (
              <Box component="table" id="cargar-anteriores" sx={{ width: '100%', borderCollapse: 'collapse', border: '1px solid var(--bd)' }}>
                <thead>
                  <tr>
                    <Titulo>Cargado</Titulo>
                    <Titulo>Reporte</Titulo>
                    <Titulo>Días</Titulo>
                    <Titulo alinear="right">Visitas</Titulo>
                  </tr>
                </thead>
                <tbody>
                  {/* Por sus dias, el mas nuevo arriba (el usuario, 2026-12-08). */}
                  {cargadosPorDia(cargas).map((c, i) => (
                    <tr key={`${c.cuando}-${i}`}>
                      <Box component="td" sx={{ ...celda, whiteSpace: 'nowrap' }} title={c.usuario}>
                        {fechaHoraAR(new Date(c.cuando))}
                      </Box>
                      <Box component="td" sx={{ ...celda, overflowWrap: 'anywhere' }}>
                        {c.archivo}
                      </Box>
                      <Box component="td" sx={{ ...celda, whiteSpace: 'nowrap' }}>
                        {listaDias(c.dias ?? [])}
                      </Box>
                      <Box component="td" sx={{ ...celda, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {fmt(c.lecturas)}
                      </Box>
                    </tr>
                  ))}
                </tbody>
              </Box>
            )}
          </Panel>
        </Box>
      </Box>
    </>
  );
}
