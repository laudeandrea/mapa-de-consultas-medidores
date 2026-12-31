import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import { create } from 'zustand';
import { useMovil } from '../lib/movil';
import { Hoja } from './Hoja';

/*
 * "Privacidad y uso" de la pagina web (como src/client/privacidad.ts): que
 * muestra, que se registra de cada usuario, donde se guarda, por cuanto
 * tiempo y las condiciones de uso. Es un borrador (el texto final lo tiene
 * que revisar la empresa): se abre desde el acceso y desde la barra de arriba (en el
 * celular, en el menu). Tiene que decir la verdad: si cambia lo que la pagina
 * guarda o anota (plataforma/web: arranque, fallos, sesion, datos; y
 * server/pipeline/publicar.ts), se cambia aca.
 */

export const usePrivacidad = create<{ abierta: boolean }>()(() => ({ abierta: false }));
export const abrirPrivacidad = (): void => usePrivacidad.setState({ abierta: true });

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  const movil = useMovil();
  return (
    <Box component="section" sx={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <Box component="h3" sx={{ m: 0, font: `600 ${movil ? 15 : 14}px var(--sans)`, color: 'var(--tx)' }}>
        {titulo}
      </Box>
      {children}
    </Box>
  );
}

const Lista = ({ items }: { items: string[] }) => (
  <Box component="ul" sx={{ m: 0, pl: '20px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
    {items.map((t) => (
      <li key={t}>{t}</li>
    ))}
  </Box>
);

const P = ({ children }: { children: ReactNode }) => (
  <Box component="p" sx={{ m: 0 }}>
    {children}
  </Box>
);

export function PanelPrivacidad() {
  const movil = useMovil();
  const abierta = usePrivacidad((p) => p.abierta);
  return (
    <Hoja titulo="Privacidad y uso" abierta={abierta} onCerrar={() => usePrivacidad.setState({ abierta: false })} ancho={640}>
      <Box className="priv" sx={{ display: 'flex', flexDirection: 'column', gap: '16px', p: movil ? '14px 16px 24px' : '16px 20px 24px', font: `${movil ? 14.5 : 13.5}px/1.5 var(--sans)`, color: 'var(--tx2)' }}>
        <Box component="p" sx={{ m: 0, p: '8px 12px', border: '1px solid var(--run)', background: 'var(--runbg)', color: 'var(--run)', borderRadius: '3px', fontWeight: 600 }}>
          En uso. Este texto está pendiente de revisión por la empresa.
        </Box>
        <Seccion titulo="Qué es">
          <P>
            Una herramienta interna para consultar la lectura de medidores de la distribuidora que hace la empresa. Solo entran las personas que invita el administrador, con su mail y su contraseña. Es solo para mirar: desde acá no se cambia ningún dato.
          </P>
        </Seccion>
        <Seccion titulo="Qué datos muestra">
          <P>
            Los medidores (número, dirección y ubicación), las rutas, las lecturas y los ordenativos (con las fotos de ejemplo de la minuta de controles de calidad y de las auditorías internas), y quién hizo cada visita (solo supervisores y administrador). A cada lector le muestra las rutas que tiene asignadas, también en un mapa, y quién se las confirmó. No muestra el nombre, la cuenta, el teléfono ni el mail de los clientes (si un lector los escribió en una observación, se tapan, igual que un DNI o el nombre de una persona), ni el DNI de los lectores. Los datos salen de los sistemas y archivos de la distribuidora y de la empresa.
          </P>
        </Seccion>
        <Seccion titulo="Qué se registra cuando la usás">
          <Lista
            items={[
              'Cada vez que entrás con tu mail y contraseña, y cada vez que abrís la página con conexión (como mucho una vez cada media hora), se anotan tu mail, la fecha y la hora, si entraste desde un celular o una PC, el navegador y el sistema (por ejemplo, Chrome en Android), el tamaño de la pantalla y el idioma del equipo.',
              'Si tu cuenta es de lector, solo puede estar abierta en un equipo a la vez: se anotan cuándo entraste por última vez con tu contraseña y cuándo usaste la página por última vez. Si la abrís en otro equipo, en el anterior se cierra la sesión y se borran los datos bajados.',
              'Cada archivo que descargás (Excel, PDF o CSV) lleva tu mail y la fecha. La imagen de un medidor para pasarle a un lector (administrador y supervisores) no lleva tu mail: se arma en tu celular o PC, no se guarda en ningún lado y no dice quién hizo cada lectura.',
              'En los informes de errores de bolsón y de auditorías internas (solo el administrador), el Excel que elegís se lee en tu celular o PC: no se sube ni se guarda en ningún lado. Se recuerdan el nombre que pusiste en "Elaborado por" (en los de bolsón) y en "Auditor" (en los de auditorías), en tu celular o PC, y un resumen de lo que generaste (lector, legajo, ruta, fechas, quién auditó, muestra, errores y porcentaje, o casos por tipo y motivo de multa, sin datos de clientes), con tu mail y la hora: queda guardado en la página para que las cuentas de administrador lo vean desde cualquier navegador, y se puede bajar en PDF o en imagen y borrar desde la misma pestaña. El PDF y las imágenes se arman en tu celular o PC. Los Word que arma llevan ese nombre, no tu mail.',
              'Si la página tiene un error en tu celular o PC, se anota qué falló, en qué pestaña y si era celular o PC, sin ningún dato de la página, para poder arreglarlo.',
              'No se registra qué mirás ni qué buscás. "Cerca mío" y "Dónde estoy" (en Mis rutas) usan tu ubicación solo en tu celular o PC: no se guarda ni se manda a ningún lado. Las coordenadas que pegás en el buscador tampoco: el punto se busca en tu celular o PC (solo "Cómo llegar", si lo tocás, lo abre en Google Maps).',
            ]}
          />
        </Seccion>
        <Seccion titulo="Dónde se guarda">
          <Lista
            items={[
              'Los datos, el registro de accesos y el resumen de los informes generados, en Firebase (un servicio de Google), en servidores de San Pablo, Brasil. Las cuentas (mail y contraseña) las maneja Google.',
              'Cuando el administrador carga un reporte de lecturas desde la página, el archivo se lee en su navegador y a Firebase va solo el historial de visitas (fecha, hora, lector, tipo de visita, si se leyó y los ordenativos), sin datos de los clientes; cada reporte cargado queda anotado con el mail de quien lo cargó, y esa lista la ve solo el administrador.',
              'En tu celular o PC quedan los datos bajados (también tus rutas, si sos lector), tus preferencias, los últimos medidores que abriste, tu última búsqueda y dónde estaba el mapa, para que la página abra rápido y ande sin señal.',
              'Las imágenes del mapa se piden a Esri, que ve qué zona se está mirando, pero no recibe tu mail ni los datos de la página.',
              'La página no usa cookies ni herramientas de estadísticas.',
            ]}
          />
        </Seccion>
        <Seccion titulo="Quién ve qué">
          <Lista
            items={[
              'Los datos, solo las cuentas invitadas, de tres tipos. El administrador ve todo. Los supervisores ven todo menos los informes de errores de bolsón y de auditorías internas. Los lectores consultan sus propias rutas asignadas (las de los últimos 3 días planificados, hoy y el siguiente), el mapa de medidores (de cada uno, la dirección, la ruta, el ciclo, la zona, la ubicación, el día de la última lectura y, si tuvo más de una visita sin lectura en los últimos 4 meses, qué días) y qué significa cada código de ordenativo, y no pueden descargar nada: quién leyó cada visita, cómo se cerró, los ordenativos que se cargaron y las rutas asignadas a otros lectores no les llegan.',
              'El registro de accesos y el de errores, y el resumen de los informes generados, solo el administrador.',
            ]}
          />
        </Seccion>
        <Seccion titulo="Por cuánto tiempo">
          <Lista
            items={[
              'Si no abrís la página en 30 días, la sesión se cierra sola y se borra lo bajado.',
              '"Cerrar sesión" borra de tu celular o PC los datos bajados, los últimos medidores, tu última búsqueda y el mapa guardado.',
              'Cuando alguien deja de tener acceso, su cuenta se desactiva.',
              'El historial de visitas y lo que es por día (los ordenativos) llega a la página solo de los últimos 6 meses; lo más viejo no se publica.',
              'El registro de accesos y el de errores se borran a los 12 meses.',
              'Del resumen de los informes generados quedan los últimos 50 de cada tipo, hasta que el administrador los borre.',
            ]}
          />
        </Seccion>
        <Seccion titulo="Condiciones de uso">
          <Lista
            items={[
              'La cuenta es personal: no compartas tu contraseña ni dejes la sesión abierta en un equipo ajeno. Cada equipo desde el que se entra queda anotado.',
              'Usá los datos solo para tu trabajo.',
              'No mandes capturas ni archivos exportados a personas sin acceso.',
              'Nada de lo que muestra la página es una sanción.',
              'Si perdés el celular o creés que alguien usó tu cuenta, avisale al administrador.',
            ]}
          />
        </Seccion>
        <Seccion titulo="Consultas y pedidos">
          <P>
            Para saber qué datos hay sobre vos, pedir que se corrijan o se borren, o dar de baja tu cuenta, escribile al administrador de la página. Responsable de los datos: la empresa (a confirmar).
          </P>
        </Seccion>
        <Box component="p" sx={{ m: 0, fontSize: 12, color: 'var(--ap)' }}>
          Texto del 28/12/2026, pendiente de revisión por la empresa.
        </Box>
      </Box>
    </Hoja>
  );
}
