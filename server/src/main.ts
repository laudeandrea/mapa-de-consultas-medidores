import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearApp } from './app.js';
import { archivoAAbrir, carpetaDePagina, leerOpciones } from './config.js';
import { argumentos, empaquetado, pausaAlSalir } from './entorno.js';
import { abrirNavegador, escuchar } from './escuchar.js';
import { esLocal } from './middlewares/solo-local.js';
import { ServicioMotor } from './motor.js';

/*
 * Arranque del servidor: npm start / npm run serve (con Node) y el .exe
 * autocontenido (el mismo codigo, empaquetado por herramientas/exe.ts).
 * Carga los datos, arma el servidor y lo pone a escuchar.
 */
async function arrancar(): Promise<void> {
  const opciones = leerOpciones(argumentos());
  const pagina = carpetaDePagina(opciones);
  const servicio = new ServicioMotor(archivoAAbrir(opciones), opciones.tabla || undefined);
  await servicio.cargar();

  // La pagina: la de --pagina; si no, en el .exe viaja adentro y con Node es la que arma npm run build (dist/public, en la raiz).
  const carpetaPublica = pagina ?? (empaquetado() ? null : join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist', 'public'));
  // Escuchando solo en esta PC, ademas se controla a quien van dirigidos los pedidos (solo-local.ts).
  const controlarHost = esLocal(opciones.host);
  const servidor = createServer(crearApp({ servicio, carpetaPublica, controlarHost }));
  const puerto = await escuchar(servidor, opciones.puerto, opciones.host, opciones.puertoElegido);

  const url = `http://${opciones.host === '0.0.0.0' ? 'localhost' : opciones.host}:${puerto}/`;
  console.log(`\nVisualizador en ${url}`);
  if (!controlarHost) console.log(`Atención: escucha en ${opciones.host}, no solo en esta PC: cualquiera en la red puede ver los datos, sin contraseña.`);
  console.log('Cerrá esta ventana o presioná Ctrl+C para detenerlo.');
  if (opciones.abrir) abrirNavegador(url);
}

arrancar().catch(async (err: unknown) => {
  console.error('');
  console.error(String((err as Error)?.message ?? err));
  await pausaAlSalir();
  process.exit(1);
});
