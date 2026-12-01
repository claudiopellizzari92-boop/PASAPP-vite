# servidor/ — el servidor de la app (antes en Render)

Desde el 1 de diciembre de 2026 el servidor corre dentro de Vercel, en este mismo repositorio.

- `servidor/` tiene el código fuente (copiado del repositorio Porta-Al-Sole, con los ajustes para Vercel).
- `api/_servidor.js` es el mismo servidor armado en un solo archivo. **Se genera** con `node servidor/build.mjs`; no se edita a mano.
- `api/[...ruta].js` es la puerta de entrada: atiende todas las direcciones `/api/...` que no tienen archivo propio.

Variables de entorno necesarias en Vercel: `DATABASE_URL` (Supabase), `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` y, si existía en Render, `SESSION_SECRET`.
