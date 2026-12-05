# YouTube → Spotify (`GloodBuster Music`)

Convierte enlaces de YouTube (canciones sueltas de cualquier género, recopilatorios de openings/endings con timestamps o playlists completas) en coincidencias de Spotify, detecta al instante si ya las tienes en cualquiera de tus playlists y te permite agregarlas en 1 clic.

## Stack
- **Backend:** Node 24 + Hono + TypeScript + `node:sqlite` (caché multi-playlist e historial)
- **IA & APIs:** YouTube Data API v3 + Gemini 2.5 Flash + Spotify Web API (OAuth 2.0)
- **Frontend:** React 19 + Vite 8 + Tailwind CSS v4 + Motion + Lucide (*Emerald Studio*)

## Desarrollo local

1. Copia `.env.example` a `.env` y completa `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `YOUTUBE_API_KEY` y `GEMINI_API_KEY`.
2. Instala y ejecuta:

```bash
pnpm install
pnpm dev
```

Abre **[http://127.0.0.1:5176](http://127.0.0.1:5176)** *(usa `127.0.0.1`, ya que Spotify no permite `localhost` como Redirect URI)*.

## Despliegue en Docker (Dokploy)
- **Puerto interno:** `5176`
- **Healthcheck:** `GET /healthz` → `200 ok`
- **Volumen persistente recomendado:** montar `/app/data` para conservar sesiones, caché SQLite e historial entre despliegues.
- **Variables de entorno en Dokploy:**
  - `APP_URL=https://music.gloodbuster.dev`
  - `HUB_URL=https://gloodbuster.dev`
  - `SESSION_SECRET=...`
  - `SPOTIFY_CLIENT_ID=...`
  - `SPOTIFY_CLIENT_SECRET=...`
  - `YOUTUBE_API_KEY=...`
  - `GEMINI_API_KEY=...`
