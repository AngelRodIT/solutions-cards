# Verificación de acceso para jueces

Consulta realizada el 30 de diciembre de 2026. Esta revisión responde si el concurso prohíbe login para probar la aplicación.

## Resultado

No se encontró una prohibición expresa de login o registro en el texto completo publicado de las reglas. Sí se exige una aplicación pública y accesible para jueces humanos y el sistema de IA. No se verificó una excepción que garantice la evaluación de funciones bloqueadas tras registro.

La recomendación resultante fue ofrecer el recorrido central como invitado y permitir voz real sin crear cuenta, con registro opcional para conservar historial. El autor la aceptó después de esta revisión y se incorporó al MVP. Es una medida de accesibilidad para la evaluación, no una cláusula literal identificada en las reglas.

## Evidencia y alcance de la consulta

- [Reglas oficiales, Submission Requirements y Ship Gate](https://builder.aws.com/build/hackathons/f6996585-e410-3e91-911c-cffaf779e7ae/amplify-your-ideas?tab=rules). El texto declara actualización del 9 de diciembre. Se recuperó completo desde el campo `rulesContent` del HTML público, además de consultar la versión indexada. Exige disponibilidad pública y acceso de ambos tipos de evaluador. La falta de acceso impide avanzar.
- En Ship Gate aparece: "Be accessible to both the AI scoring system and human judges".
- Una búsqueda en ese texto no encontró referencias a login, contraseñas ni credenciales de acceso a la app. La mención a registro encontrada se refiere a participar en el concurso.
- [Artículo de Ben Fowler sobre la convocatoria](https://builder.aws.com/content/3Nf3J1dL47nHYBNjnDDww7EGWuQ/that-app-idea-you-keep-coming-back-to-could-win). Presenta una guía de creación de apps con base de datos y sign-in. Es contexto adicional, no una autorización para obligar a los evaluadores a registrarse.
- [FAQ, sección de evaluación de proyectos](https://builder.aws.com/faq#hackathons). Remite a los criterios de cada convocatoria. No se encontró allí una aclaración específica sobre login dentro de las apps.

Se hicieron búsquedas de aclaraciones públicas sobre login, registro, autenticación, credenciales y evaluación. No se localizó una respuesta oficial específica que resolviera ese punto. El fetch directo de Discussion falló. Esta revisión no acredita lectura exhaustiva de todos sus comentarios.

## Recorrido adoptado para esta app

1. Abrir la URL pública y elegir probar sin cuenta.
2. Crear una sesión de invitado aislada. No pedir email, contraseña o aprobación manual.
3. Elegir un CV ficticio de ejemplo o cargar un PDF admitido para la prueba.
4. Revisar hechos y practicar una de las dos habilidades.
5. Permitir grabación, análisis y corrección reales cuando estén integrados los proveedores. Identificar por separado los ejemplos precalculados.
6. Mostrar el resultado y el repaso sugerido sin exigir registro al terminar.

Debe existir también texto accesible y un ejemplo identificable para quien no pueda usar micrófono. No asumir que el evaluador automatizado puede o debe hablar. Esta alternativa no sustituye la prueba humana de la voz real.

Las cuotas de invitado deben controlar duración, turnos y consumo global dentro del máximo total de USD 50. Reiniciar una cookie no debe restablecer el presupuesto global. Falta dimensionar las cuotas para mantener acceso útil durante toda la evaluación.

Una sesión invitada necesita aislamiento y permisos. No equivale a hacer públicos CV, transcripciones o progreso. No se ha comprobado una función de autenticación anónima de Amplify. La implementación deberá validar un mecanismo compatible sin desactivar RLS en datos privados.

## Estado de la decisión

La petición inicial del autor fue condicional a las reglas. Después de recibir el resultado de la revisión, indicó seguir la recomendación y añadirla al MVP. Queda confirmado el modo invitado con voz real limitada y registro opcional para conservar historial.

Los criterios de aceptación están en [el alcance del MVP](preparacion-mvp.md#criterios-de-aceptación-del-modo-invitado). La funcionalidad aún no está implementada y no se cambiaron controles de acceso. Revisar las reglas publicadas de nuevo antes de entregar.

La instrucción posterior mantiene Azure en standby hasta resolver cuenta y reglas. El modo invitado se desarrolla primero con práctica escrita. La voz real sigue como requisito final, sujeto a [las condiciones de reactivación](desarrollo/plan.md#reactivación-de-la-voz).
