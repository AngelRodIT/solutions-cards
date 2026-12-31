# Migraciones de Amplify Gen 3 (`migrations/`)

Este directorio almacena las migraciones SQL ordenadas que aplica AWS Amplify Gen 3 tanto en el stack local (`aws amplifygen3 local run` / `aws amplifygen3 local migration apply`) como en despliegues futuros (`aws amplifygen3 deploy`).

## Por qué no hay archivos `.sql` en P0

En la fase P0 solo se inicializa la base ejecutable de Next.js/TypeScript y el backend local de Amplify Gen 3. Crear una migración `.sql` vacía o de relleno generaría una entrada inmutable en `amplify.migrations` sin valor de dominio.

## Reglas para P3 y entregas siguientes

1. **Crear migraciones solo con la CLI:** `aws amplifygen3 local migration create --description "<descripcion>"` genera archivos con el formato `<14-digit-UTC>_<descripcion>.sql`. No añadir archivos `.sql` con otro nombre en este directorio.
2. **Inmutabilidad:** nunca editar una migración ya aplicada (`checksum_mismatch`). Cualquier cambio posterior requiere una nueva migración.
3. **Esquema `public`:** las tablas expuestas por la Data API van en `public`; no crear ni alterar objetos en los esquemas de plataforma `amplify` o `auth`.
4. **Permisos y RLS en la misma migración:** cada tabla privada debe declarar `owner_id text not null default auth.uid()` (con índice), activar `enable row level security`, definir políticas separadas por operación usando `(select auth.uid()) = owner_id` y otorgar `grant` explícitos únicamente al rol correspondiente (`authenticated`), nunca `USING (true)` ni `SECURITY DEFINER` sobre datos de usuarios.
5. **Auditoría local:** verificar cada migración con `aws amplifygen3 local migration apply`, `aws amplifygen3 local migration list` y `aws amplifygen3 local db lint --level error`.

## Qué queda para P3

El esquema de dominio y sus políticas RLS se incorporarán en P3 ([plan de desarrollo](../docs/desarrollo/plan.md#p3-datos-permisos-y-consumo)): preparaciones, hechos confirmados con versión, preguntas vistas, intentos con modalidad y apoyo utilizado, repasos y registro atómico de consumo de uso exclusivo del servidor.
