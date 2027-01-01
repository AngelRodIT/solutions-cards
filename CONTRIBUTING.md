# Trabajo en GitHub

El backlog y el estado del desarrollo se mantienen en [GitHub Issues](https://github.com/AngelRodIT/solutions-cards/issues). El [plan técnico](docs/desarrollo/plan.md) describe dependencias y criterios; los issues registran su ejecución. La coordinación multiagente, los coders permitidos y la revisión independiente están documentados en [la metodología del proyecto](docs/desarrollo/metodologia.md) y en el manifiesto declarativo [equipo-t3/equipo.json](equipo-t3/equipo.json).

## Flujo de una tarea

1. Elegir un issue listo y comprobar sus dependencias. Azure y las tareas de voz permanecen en standby.
2. Crear una rama para ese issue (un coder por issue y un editor por archivo) y mantener acotado el cambio.
3. Ejecutar los checks locales, publicar la rama y abrir un pull request en borrador que enlace el issue, describa el resultado y aporte evidencia. Usar `Closes #N` solo si resuelve todos los criterios; en caso contrario, `Refs #N`. No hacer force-push.
4. Con `CI gate` en verde, marcar el pull request como listo y pasar la revisión independiente sobre el SHA exacto del head ya publicado. El veredicto es `SOL APROBADO <sha>` o `SOL CAMBIOS <sha>`; con Astra, `ASTRA APROBADO <sha>` o `ASTRA CAMBIOS <sha>`; en relevo declarado por límite de Codex, `CLAUDE APROBADO <sha>` o `CLAUDE CAMBIOS <sha>`. Un head nuevo necesita otro veredicto, salvo con las rondas agotadas.
5. Con la aprobación del head actual y `CI gate` en verde, Coordinación integra por squash sin pedir confirmación adicional al autor. [La secuencia de rondas](docs/desarrollo/metodologia.md#secuencia-de-rondas) define el tope. Con las rondas agotadas, esa secuencia sustituye la exigencia de aprobación de los pasos 4 y 5: se integra el head actual con `CI gate` en verde y se abre un issue de deuda. Conservar las protecciones de rama y comprobar que GitHub confirma el merge y que la CI de `main` queda en verde.
6. Cerrar el issue solo cuando se cumplan sus criterios. Registrar cualquier validación manual pendiente y mantener los registros locales de sesiones o tareas fuera de Git.

No se requiere contratar o conectar un runner propio. El workflow utiliza `ubuntu-24.04`, un runner estándar alojado por GitHub. Su cómputo está incluido para repositorios públicos, según [la documentación de GitHub](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).

## Checks actuales

Con Node 24 disponible, ejecutar:

```bash
node --test scripts/check-repository.test.mjs
node scripts/check-repository.mjs
```

El primer comando prueba el validador del repositorio. El segundo comprueba enlaces Markdown, fragmentos locales, rutas que no deben versionarse y el contrato de CI de la app.

Con `package.json` y `package-lock.json` presentes en la raíz, GitHub Actions detecta automáticamente la aplicación y ejecuta los cuatro scripts obligatorios (`npm run lint`, `npm run typecheck`, `npm run test:ci` y `npm run build`). Si alguno falta o falla, el `CI gate` falla. `npm run test:ci` incluye los tests del validador del repositorio y las pruebas de comportamiento de la aplicación.

Los tests de CI deben usar datos ficticios y servicios simulados cuando corresponda. Las llamadas reales a Bedrock y cualquier prueba cloud con costo se ejecutan aparte, con evidencia y límites. Azure no recibe solicitudes mientras esté en standby.

## Seguridad del workflow

CI usa permisos de lectura y acciones fijadas por SHA. No recibe claves AWS o Azure, no despliega y no usa `pull_request_target` para ejecutar cambios externos. No añadir credenciales a la aplicación cliente, fixtures, logs o artifacts.

Las pruebas del backend local y de aislamiento se incorporan al workflow al implementar esos módulos. El runner estándar dispone de un entorno apto para instalar las herramientas necesarias; la configuración concreta forma parte del issue de backend.

## Publicación y licencia

El repositorio es público para el concurso. La selección de licencia OSI sigue pendiente y se registra en el issue de entrega. La visibilidad pública por sí sola no concede una licencia open source.
