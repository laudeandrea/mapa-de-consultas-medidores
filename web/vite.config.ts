import { cpSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FORMATO_DATOS } from '@visualizador/shared/reglas/formato';
import react from '@vitejs/plugin-react';
import ts from 'typescript';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

/*
 * Tres armados de la misma pagina (los hace server/herramientas/build.ts):
 *   - local (npm run build): la de la PC, que le pide los datos al servidor
 *     (server/) por /api; queda en dist/public;
 *   - web (--mode web, npm run web:desplegar): la de Firebase, sin servidor
 *     (el motor corre en el navegador con lo publicado); queda en dist/web;
 *   - prueba (--mode prueba, npm run web:probar): la de Firebase con los
 *     paquetes de dist/paquetes y sin iniciar sesion; tambien en dist/web.
 * Lo que cambia es la marca <meta name="visualizador-modo">, que la pagina lee
 * al arrancar, y lo que la pagina web lleva ademas (paginaWeb). En desarrollo
 * (npm run dev -w web) /api va al servidor de la PC.
 */

const aca = fileURLToPath(new URL('.', import.meta.url));
const raizDelProyecto = resolve(aca, '..');

/**
 * La pagina web se instala como una app (el usuario, 2026-11-04: "manejarlo
 * desde el celular"): manifest.webmanifest y los iconos de web/iconos/ (las
 * alfiler del logo, como el icono de la pestaña; el de mascara con margen para
 * los iconos redondos de Android, el de Apple para el iPhone). Solo en la web:
 * la de la PC la abre el .exe.
 */
const INSTALABLE = [
  '<link rel="manifest" href="manifest.webmanifest">',
  '<link rel="apple-touch-icon" href="icono-apple-180.png">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-title" content="Mapa">',
].join('\n');

const MANIFIESTO_APP = {
  name: 'Mapa de consultas',
  short_name: 'Mapa',
  lang: 'es',
  start_url: './',
  scope: './',
  display: 'standalone',
  background_color: '#11161d',
  theme_color: '#11161d',
  icons: [
    { src: 'icono-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icono-mascara-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};

function marcarModo(modo: string): Plugin {
  return {
    name: 'visualizador-modo',
    transformIndexHtml: (html) =>
      modo === 'web' || modo === 'prueba'
        ? html
            .replace('<meta name="visualizador-modo" content="local">', '<meta name="visualizador-modo" content="web">')
            .replace('</head>', `${INSTALABLE}\n</head>`)
        : html,
  };
}

/**
 * Lo que la pagina web lleva ademas de la pagina:
 * manifest.webmanifest y los iconos (INSTALABLE), config-web.json (el
 * proyecto de Firebase de .env; en la de prueba, sin Firebase, y los paquetes de dist/paquetes), el service worker (sw.js, la
 * pagina sin conexion: sw.ts sin los tipos, un script comun como lo carga el
 * navegador) y archivos-web.json, lo que el service worker guarda para abrir
 * sin conexion: la pagina, nunca los datos.
 *
 * Las librerias de los informes (SheetJS y JSZip, de web/vendor/), que se
 * cargan recien al usarse (en assets/, con su version en el nombre:
 * LIBRERIAS_INFORMES), no van en archivos-web.json: son 1 MB que el celular
 * de un lector no necesita (los informes son solo del admin).
 */
const LIBRERIAS_INFORMES = /^assets\/(xlsx|jszip)-\d/;

function paginaWeb(modo: string): Plugin {
  let salida = '';
  return {
    name: 'visualizador-pagina-web',
    apply: 'build',
    configResolved: (c) => {
      salida = resolve(c.root, c.build.outDir);
    },
    closeBundle: () => {
      if (modo !== 'web' && modo !== 'prueba') return;
      // formato: el de los datos que sabe leer esta pagina (publicar lo lee antes de subir: shared/src/reglas/formato.ts).
      let config: { apiKey: string; proyecto: string; prueba?: boolean; formato: number };
      if (modo === 'prueba') {
        const paquetes = join(raizDelProyecto, 'dist', 'paquetes');
        if (!existsSync(join(paquetes, 'manifiesto.json'))) throw new Error('Falta dist/paquetes: corré primero  npm run publicar -- --probar');
        cpSync(paquetes, join(salida, 'paquetes'), { recursive: true });
        config = { prueba: true, apiKey: '', proyecto: '', formato: FORMATO_DATOS };
      } else {
        const apiKey = process.env['FIREBASE_API_KEY'] ?? '';
        const proyecto = process.env['FIREBASE_PROYECTO'] ?? '';
        if (!apiKey || !proyecto) throw new Error('Faltan FIREBASE_API_KEY y FIREBASE_PROYECTO en .env.');
        config = { apiKey, proyecto, formato: FORMATO_DATOS };
      }
      writeFileSync(join(salida, 'config-web.json'), JSON.stringify(config, null, 2) + '\n');
      cpSync(join(aca, 'iconos'), salida, { recursive: true });
      writeFileSync(join(salida, 'manifest.webmanifest'), JSON.stringify(MANIFIESTO_APP, null, 2) + '\n');
      const sw = ts.transpileModule(readFileSync(join(aca, 'src', 'plataforma', 'web', 'sw.ts'), 'utf8'), {
        fileName: 'sw.ts',
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
      });
      writeFileSync(join(salida, 'sw.js'), sw.outputText);
      const archivos: string[] = [];
      const recorrer = (dir: string, base = ''): void => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          const rel = base ? `${base}/${e.name}` : e.name;
          if (e.isDirectory()) {
            if (rel !== 'paquetes') recorrer(join(dir, e.name), rel);
          } else if (!rel.endsWith('.map') && rel !== 'sw.js' && !LIBRERIAS_INFORMES.test(rel)) archivos.push(rel);
        }
      };
      recorrer(salida);
      writeFileSync(join(salida, 'archivos-web.json'), JSON.stringify(archivos.sort()) + '\n');
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), marcarModo(mode), paginaWeb(mode)],
  // Rutas relativas: la sirven el servidor de la PC, el .exe y Firebase, siempre desde la raiz.
  base: './',
  build: {
    // En el dist/ de la raiz (ignorado por git): la de la PC en dist/public (la sirve el servidor y va en el
    // .exe); la de Firebase, y la de prueba, en dist/web (la que sube npm run web:desplegar).
    outDir: `../dist/${mode === 'web' || mode === 'prueba' ? 'web' : 'public'}`,
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: mode !== 'web',
    chunkSizeWarningLimit: 900,
  },
  // El motor en segundo plano de la pagina web (plataforma/web/motor-worker.ts), como modulo.
  worker: { format: 'es' },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8080' },
  },
}));
