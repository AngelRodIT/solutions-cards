# Arranque local y trazabilidad (P0)

Esta guía documenta la base ejecutable inicial de Solutions-cards (fase P0, issue #3): aplicación Next.js con TypeScript sobre Node 24 y backend local de AWS Amplify Gen 3 con Docker.

## Alcance real de esta fase

Disponible en P0:

- Aplicación Next.js 16 (`16.5.3`) con React `19.3.1`, TypeScript `5.9.3` y ESLint `9.39.5` sobre Node `24.24.0`.
- Portada inicial en español (`/`) con las dos habilidades confirmadas para v1 (`/habilidades/presentarse` y `/habilidades/explicar-proyecto`), vista de diagnóstico seguro (`/estado`) y endpoint JSON sin secretos (`/api/status`).
- Configuración y arranque del backend local de AWS Amplify Gen 3 (`amplify.jsonc`, `migrations/`) verificable con Docker.
- Scripts reales `dev`, `lint`, `typecheck`, `test:ci` y `build`, más `package-lock.json` para GitHub Actions.

Pendiente para fases siguientes (no implementado todavía):

- Recorrido de invitado por texto y botón «Probar sin cuenta» operativo (P1).
- Carga de CV en PDF con texto seleccionable y confirmación de hechos (P2).
- Tablas de dominio en PostgreSQL, políticas RLS, registro opcional y control atómico de consumo (P3).
- Tutor de texto real en Amazon Bedrock (P4).
- Flujo completo de dos habilidades, transferencia y repaso (P5).
- Voz, pronunciación y entonación en frases guiadas con Azure Speech: permanece no configurado en esta base y sin métricas acústicas simuladas.

## Requisitos locales

- Node.js `24.24.0` (fijado en [mise.toml](../../mise.toml)) y `npm`.
- AWS CLI v2 con el grupo de comandos `aws amplifygen3`.
- Docker Engine (o Finch) en ejecución para levantar el backend local de Amplify Gen 3.

## Instalación y comandos disponibles

Con Node 24 activo (por ejemplo mediante `mise exec --`):

```bash
npm ci
npm run lint
npm run typecheck
npm run test:ci
npm run build
node scripts/check-repository.mjs
```

### Arranque recomendado con backend local de Amplify Gen 3

Para iniciar el stack local en Docker (gateway, PostgreSQL, autenticación y Mailpit) junto con el servidor de desarrollo Next.js confiado automáticamente por el backend:

```bash
mise exec -- aws amplifygen3 local run
```

Comandos de control del stack local:

```bash
aws amplifygen3 local status
aws amplifygen3 local migration list
aws amplifygen3 local db lint --level error
aws amplifygen3 local stop
```

- `aws amplifygen3 local run` inyecta `AMPLIFY_BACKEND_URL` y `AMPLIFY_BACKEND_PUBLISHABLE_KEY` en el servidor de desarrollo sin escribir archivos `.env`.
- `aws amplifygen3 local stop` detiene los contenedores y el servidor de desarrollo conservando los datos locales. No ejecutar `local destroy` o `local reset` sin confirmación explícita cuando haya datos que conservar.

### Arranque solo frontend sin claves cloud

La aplicación también compila y arranca sin variables de AWS, Bedrock ni Azure:

```bash
npm run dev
# o en modo producción tras npm run build:
npm run start
```

En ese modo, `/estado` y `/api/status` informan que el backend Amplify está `unconfigured`, el tutor Bedrock está `not_configured` (P4) y la voz permanece en `standby` (`acousticMetricsAvailable: false`), sin lanzar errores ni exponer configuración sensible.

## Rutas iniciales

| Ruta | Propósito |
| --- | --- |
| `/` | Portada en español con las dos habilidades v1, niveles de apoyo previstos y estado honesto de componentes. |
| `/habilidades/presentarse` | Alcance y estado actual de la habilidad «Presentarse». |
| `/habilidades/explicar-proyecto` | Alcance y estado actual de la habilidad «Explicar un proyecto». |
| `/estado` | Vista de diagnóstico seguro que muestra estados sin secretos ni datos de cuenta. |
| `/api/status` | Endpoint JSON (`Cache-Control: no-store`) con el estado de la base P0 y de los proveedores. |

## Estructura de `amplify.jsonc` y `migrations/`

- [amplify.jsonc](../../amplify.jsonc) define la configuración de despliegue Next.js de Gen 3 (`deploy.build` con `npx @aws-amplifygen3/adapter-nextjs`, salida `.amplify`) y el bloque `backend.auth`.
- [migrations/README.md](../../migrations/README.md) documenta las reglas de migraciones SQL de Amplify Gen 3. En P0 no se crea una migración `.sql` vacía o artificial: las tablas de dominio, grants explícitos y políticas RLS con `(select auth.uid())` se añadirán en P3 conforme al [plan de desarrollo](plan.md#p3-datos-permisos-y-consumo).

## Archivos locales excluidos de Git

El repositorio incluye únicamente [.env.example](../../.env.example) con nombres y valores de ejemplo. Permanecen fuera de Git mediante [.gitignore](../../.gitignore) y verificación en [scripts/check-repository.mjs](../../scripts/check-repository.mjs):

- `.secrets/` (contraseña local de base de datos y secretos locales).
- `amplify.local.json` (estado y puertos locales de esta máquina).
- `.amplify/` y `.next/` (artefactos generados de build).
- `.env` y `.env.*` (excepto `.env.example`).

## Resumen saneado de uso de la skill `aws-amplify` (concurso)

Este resumen público omite rutas personales del host, credenciales y datos de cuenta; los registros técnicos completos se conservan fuera del repositorio.

- **Skill instalada:** `aws-amplify` versión `v3` (instalada el 30 de diciembre de 2026 con `aws agent-toolkit add-skill --skill-name aws-amplify`).
- **Integridad de `SKILL.md` (SHA-256):** `14ff3d0279a0b3cd783ef6f13881cd97fbfe05a9ff7fe2bf0679a6974cfff551`.
- **Acreditación previa al código:** la implementación de P0 se ejecutó en una sesión nueva de agente el 31 de diciembre de 2026 (UTC), posterior a la instalación del 30 de diciembre, leyendo `SKILL.md` y las referencias de arranque y backend local Gen 3 antes de crear `package.json` o `amplify.jsonc`.
- **Uso aplicado en P0:**
  - Selección exclusiva de Amplify Gen 3 (`amplify.jsonc`, `aws amplifygen3`), sin Gen 2 (`ampx` ni `amplify/backend.ts`).
  - Next.js `16.5.3` (>= 16.2 compatible con `@aws-amplifygen3/adapter-nextjs`), Node `24.24.0` y `package.json` con `"build": "next build"`.
  - Inicialización local desde la raíz con `aws amplifygen3 local init --type fullstack --app solutions-cards`, que generó `amplify.jsonc`, `migrations/`, `.secrets/` (ignorado) e instaló los paquetes oficiales `@aws-amplifygen3/backend-client-js`, `auth-js`, `postgrest-js`, `db-js` y `@aws-amplifygen3/adapter-nextjs`.
  - Verificación con Docker mediante `aws amplifygen3 local run`, `local status`, `local migration list`, `local db lint --level error`, comprobación CORS al gateway local y detención limpia con `aws amplifygen3 local stop`.
  - Sin recursos cloud creados ni desplegados en P0.
