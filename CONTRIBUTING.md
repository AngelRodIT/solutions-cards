# Trabajo en GitHub

El backlog y el estado del desarrollo se mantienen en [GitHub Issues](https://github.com/AngelRodIT/solutions-cards/issues). El [plan técnico](docs/desarrollo/plan.md) describe dependencias y criterios; los issues registran su ejecución.

## Flujo de una tarea

1. Elegir un issue listo y comprobar sus dependencias. Azure y las tareas de voz permanecen en standby.
2. Crear una rama para ese issue y mantener acotado el cambio.
3. Abrir un pull request que enlace el issue, describa el resultado y aporte evidencia de validación.
4. Esperar el check `CI gate` y resolver sus fallos antes de integrar.
5. Cerrar el issue solo cuando se cumplan sus criterios. Registrar cualquier validación manual pendiente.

No se requiere contratar o conectar un runner propio. El workflow utiliza `ubuntu-24.04`, un runner estándar alojado por GitHub. Su cómputo está incluido para repositorios públicos, según [la documentación de GitHub](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).

## Checks actuales

Con Node 24 disponible, ejecutar:

```bash
node --test scripts/check-repository.test.mjs
node scripts/check-repository.mjs
```

El primer comando prueba el validador del repositorio. El segundo comprueba enlaces Markdown, fragmentos locales, rutas que no deben versionarse y el contrato futuro de CI de la app.

Todavía no hay aplicación ni tests funcionales del producto. GitHub Actions lo indica y omite el job de aplicación. Al añadir `package.json`, el repositorio debe incluir `package-lock.json` y scripts `lint`, `typecheck`, `test:ci` y `build`. El job de aplicación los ejecuta automáticamente; si faltan, el check falla.

Los tests de CI deben usar datos ficticios y servicios simulados cuando corresponda. Las llamadas reales a Bedrock y cualquier prueba cloud con costo se ejecutan aparte, con evidencia y límites. Azure no recibe solicitudes mientras esté en standby.

## Seguridad del workflow

CI usa permisos de lectura y acciones fijadas por SHA. No recibe claves AWS o Azure, no despliega y no usa `pull_request_target` para ejecutar cambios externos. No añadir credenciales a la aplicación cliente, fixtures, logs o artifacts.

Las pruebas del backend local y de aislamiento se incorporan al workflow al implementar esos módulos. El runner estándar dispone de un entorno apto para instalar las herramientas necesarias; la configuración concreta forma parte del issue de backend.

## Publicación y licencia

El repositorio es público para el concurso. La selección de licencia OSI sigue pendiente y se registra en el issue de entrega. La visibilidad pública por sí sola no concede una licencia open source.
