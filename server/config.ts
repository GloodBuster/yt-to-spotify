import 'dotenv/config';
import path from 'node:path';

function optionalEnv(name: string, fallback = ''): string {
  return (process.env[name] ?? fallback).trim();
}

const isProd = process.env.NODE_ENV === 'production';
const rawPort = Number(process.env.PORT ?? (isProd ? 5176 : 5177));

export const config = {
  isProd,
  // In dev, Vite owns 5176 and proxies /api -> Hono on 5177.
  // In prod (Docker), Hono serves both /api and static client on PORT (5176).
  serverPort: isProd ? rawPort : Number(process.env.API_PORT ?? 5177),
  appUrl: optionalEnv('APP_URL', 'http://127.0.0.1:5176').replace(/\/+$/, ''),
  hubUrl: optionalEnv('HUB_URL', 'https://gloodbuster.dev'),
  sessionSecret: optionalEnv('SESSION_SECRET', 'dev-insecure-session-secret'),
  databasePath: path.resolve(optionalEnv('DATABASE_PATH', './data/yt-to-spotify.db')),
  spotify: {
    clientId: optionalEnv('SPOTIFY_CLIENT_ID'),
    clientSecret: optionalEnv('SPOTIFY_CLIENT_SECRET'),
  },
  youtubeApiKey: optionalEnv('YOUTUBE_API_KEY'),
  gemini: {
    apiKey: optionalEnv('GEMINI_API_KEY'),
    model: optionalEnv('GEMINI_MODEL', 'gemini-3.5-flash-lite'),
  },
};

export function getSpotifyRedirectUri(): string {
  return `${config.appUrl}/api/auth/callback`;
}

export function getMissingEnvKeys(): string[] {
  const missing: string[] = [];
  if (!config.spotify.clientId) missing.push('SPOTIFY_CLIENT_ID');
  if (!config.spotify.clientSecret) missing.push('SPOTIFY_CLIENT_SECRET');
  if (!config.youtubeApiKey) missing.push('YOUTUBE_API_KEY');
  if (!config.gemini.apiKey) missing.push('GEMINI_API_KEY');
  return missing;
}
