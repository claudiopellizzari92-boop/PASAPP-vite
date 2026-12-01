// servidor/build.mjs — arma api/_servidor.js (todo el servidor en un archivo) para Vercel.
// Uso: node servidor/build.mjs   (desde la raíz del proyecto, con esbuild instalado)
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const aqui = path.dirname(fileURLToPath(import.meta.url));
await build({
  entryPoints: [path.join(aqui, 'app.ts')],
  outfile: path.join(aqui, '..', 'api', '_servidor.js'),
  bundle: true, platform: 'node', format: 'esm', target: 'node20',
  // Las librerías se instalan con package.json; solo se junta nuestro código
  packages: 'external',
  alias: { '@workspace/db': path.join(aqui, 'db', 'index.ts'), '@workspace/api-zod': path.join(aqui, 'api-zod', 'index.ts') },
  banner: { js: '// api/_servidor.js — GENERADO desde la carpeta servidor/ con «node servidor/build.mjs». No editar a mano.\n// Es el servidor de la app (antes en Render), ahora dentro de Vercel.' },
  legalComments: 'none',
});
console.log('listo: api/_servidor.js');
