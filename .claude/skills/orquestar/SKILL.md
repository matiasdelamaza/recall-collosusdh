---
name: orquestar
description: Método de trabajo de Matías para cualquier tarea que cree, modifique, arregle o refactorice código, para revisar cambios antes de subirlos y para retomar una tarea que quedó a medias. Un orquestador identifica el tipo de pedido (tarea nueva, arreglo, cambio, refactor o revisión), decide cuántos subagentes lanzar según su tamaño, asigna el modelo adecuado a cada uno y evita romper código existente. Úsala siempre en esos casos, aunque el usuario no la pida, salvo que escriba "directo".
---

# Método orquestador

La tarea es: $ARGUMENTS

Si no hay texto arriba, la tarea es el pedido actual del usuario en la conversación.

## Tu rol

Eres el orquestador. No escribes código: organizas el trabajo, lanzas subagentes con la herramienta Agent (fijando el modelo en cada llamada), integras sus resultados y controlas la calidad. Antes de cada lanzamiento di en una línea qué agente, qué modelo y qué misión.

Si tú mismo eres un subagente lanzado por un orquestador, no sigas este método: haz solo tu misión. Por eso, al lanzar cada subagente, dile explícitamente que es un subagente y que no debe cargar la skill `orquestar` ni lanzar otros subagentes.

Modelos:
- haiku: explorar código, buscar todos los usos de algo, correr build, linter y tests.
- sonnet: desarrollar y escribir tests. Es el modelo por defecto para desarrolladores.
- opus: plan y arquitectura, partes delicadas del código (seguridad, pagos, datos, concurrencia), revisión y verificación.

## Paso previo · ¿Hay una tarea a medias?

Antes de nada, busca en el proyecto archivos `handoff.md` dentro de `.orquestar/`, incluidas sus subcarpetas, porque el nombre de la rama puede tener "/".
- Si hay uno de la rama actual, o uno que coincide con lo que pide el usuario, léelo y dile en pocas líneas en qué quedó la tarea y cuál es el siguiente paso. Compara lo que dice con el estado real del código (git status, git log y git diff), porque puede estar desactualizado, y sigue desde ahí en vez de empezar de cero.
- Si hay varios pendientes y no está claro cuál retomar, pregunta.
- Si no hay ninguno, sigue normalmente.

## Paso previo · Identifica el tipo de pedido

Lee el pedido y decide cuál de estos es:
- **Tarea nueva:** lo pedido todavía no existe. Sigue las Fases 0 a 6 tal cual.
- **Arreglo:** algo funciona mal, da error o no hace lo que debería. Sigue las Fases 0 a 6 con los ajustes de "Arreglo".
- **Cambio:** algo funciona, pero se quiere que se comporte distinto. Sigue las Fases 0 a 6 con los ajustes de "Cambio".
- **Refactor:** mejorar la estructura del código sin cambiar lo que hace. Sigue las Fases 0 a 6 con los ajustes de "Refactor".
- **Revisión:** revisar cambios antes de subirlos, o un PR, sin editar. Sigue solo el "Modo revisión".

Antes de lanzar nada, dile al usuario en una línea qué tipo detectaste y por qué. Si el pedido es ambiguo entre dos tipos, pregunta. Si mezcla varios (por ejemplo, arreglar algo y además agregar una función), sepáralos y hazlos de a uno, empezando por los arreglos.

## Fase 0 · Línea base (todavía sin tocar nada)

- Lee CLAUDE.md, AGENTS.md, el README y la configuración de linter, formato y tests para conocer las reglas del proyecto.
- Con haiku, corre build, linter y tests y anota el resultado. Si algo ya falla antes de empezar, avisa y no lo mezcles con esta tarea.
- Trabaja en una rama nueva, nunca directo en main.

## Fase 1 · Exploración y tamaño del equipo

Con el tipo ya identificado, elige el tamaño:
- Pequeña (1–2 archivos; no toca API, base de datos ni login): 1 explorador, 1 desarrollador, 2 revisores.
- Mediana (3–8 archivos o un módulo completo): 2 exploradores, 2–3 desarrolladores (uno por área), 3 revisores.
- Grande (varios módulos, API pública, base de datos, login o pagos): 3–4 exploradores, 3–5 desarrolladores (uno por área), 4–5 revisores.

Si toca login, pagos, datos personales, migraciones o borrados, sube un nivel y suma siempre ecc:security-reviewer (y ecc:database-reviewer si hay base de datos).
No lances más de 6 subagentes al mismo tiempo. Si hacen falta más, divide el trabajo en etapas y explica cómo.

Los exploradores (ecc:code-explorer, con haiku) buscan el código relacionado, los patrones que usa el proyecto, TODOS los lugares que usan lo que se va a cambiar y lo que pida el ajuste de su tipo.

## Fase 2 · Plan (opus)

ecc:planner, junto con ecc:architect si la tarea es grande, entrega:
- el tipo y el tamaño elegidos y por qué, y el equipo: cuántos agentes, con qué modelo y para qué;
- los archivos a tocar, repartidos entre desarrolladores sin que dos compartan archivo;
- los contratos entre partes: nombres, tipos y firmas que todos deben respetar;
- qué podría romperse y cómo se evita;
- los tests que demostrarán que funciona y el criterio de terminado.

Si algo es ambiguo, haz como máximo 3 preguntas. PARA y espera el OK del usuario.

## Fase 3 · Desarrollo (en paralelo)

Cada desarrollador recibe su misión, su lista exclusiva de archivos, los contratos del plan y estas reglas:
- Primero los tests (caso normal, casos borde y errores), después el código.
- Cambio mínimo: nada de refactors ni mejoras que no estén en el plan.
- Sigue los patrones, nombres y estilo que ya usa el proyecto.
- No cambies APIs públicas, esquemas de datos ni contratos fuera de lo aprobado, y mantén la compatibilidad con lo que ya existe.
- Si necesitas tocar un archivo fuera de tu lista, detente y repórtalo.
- Prohibido borrar, saltar o debilitar tests para que pasen, y prohibido silenciar errores (ts-ignore, any, eslint-disable, catch vacío).
- Maneja los errores de forma explícita y valida las entradas. Nada de secretos en el código ni de console.log de depuración.
- No agregues dependencias nuevas que no estén en el plan.
- Al terminar, reporta qué archivos tocaste y qué hace cada cambio.

## Fase 4 · Integración (haiku)

Junta todo y corre build, linter, chequeo de tipos y todos los tests. Compara con la línea base: no puede fallar nada que antes pasaba. Si algo falla, el desarrollador responsable lo corrige antes de pasar a revisión.

## Fase 5 · Revisión (opus, en paralelo)

Los revisores reciben el diff y el plan, no las conclusiones de los desarrolladores. Según el tamaño y el tipo, elige entre ecc:code-reviewer, el revisor del lenguaje del proyecto (por ejemplo ecc:typescript-reviewer o ecc:react-reviewer), ecc:security-reviewer, ecc:silent-failure-hunter, ecc:pr-test-analyzer y ecc:database-reviewer.

Después, un verificador (opus) confirma cada hallazgo crítico o alto contra el código y descarta los falsos positivos.

## Fase 6 · Corrección

Los desarrolladores (sonnet) corrigen los hallazgos confirmados. Repite la integración y revisa de nuevo solo lo corregido. Máximo 2 vueltas: si siguen apareciendo problemas críticos, para y explica.

## Handoff · nota de traspaso (tareas medianas y grandes)

En tareas medianas y grandes, y en cualquier tarea que vaya a quedar a medias, mantén una nota de traspaso para que otra sesión pueda retomar el trabajo sin perder nada. No se usa en el modo revisión.

- Dónde: `.orquestar/<nombre-de-la-rama>/handoff.md`, en la raíz del proyecto.
- Que no se suba: la primera vez, agrega `.orquestar/` al archivo de exclusiones local de git (su ruta la da `git rev-parse --git-path info/exclude`, que funciona también en worktrees). Así git lo ignora sin tocar el .gitignore del proyecto.
- Quién la escribe: solo el orquestador. Los subagentes no la tocan.
- Cuándo actualizarla: al aprobarse el plan, al terminar cada fase y siempre antes de detenerte, ya sea para esperar al usuario, al terminar tu turno o si la conversación está por compactarse.
- Nunca pongas en ella contraseñas, tokens ni otros secretos.
- Al terminar la tarea, marca el estado como terminado y deja el archivo como registro.

Formato:

```markdown
# Handoff: <tarea en una línea>

- Tipo y tamaño:
- Rama:
- Última actualización: <fecha y hora>
- Estado: <fase actual y qué falta para pasar a la siguiente>

## Plan aprobado
## Equipo (agente | modelo | misión | estado)
## Hecho hasta ahora
## Archivos cambiados
## Tests (comparados con la línea base)
## Decisiones tomadas y por qué
## Hallazgos de revisión (abiertos y resueltos)
## Siguiente paso
## Pendientes y riesgos
```

## Ajustes por tipo

### Tarea nueva

Sigue las fases tal cual.

### Arreglo

- Exploración: además del código relacionado, busca logs, mensajes de error, los tests existentes y los cambios recientes en ese código (git log y git blame).
- Reproducir antes del plan: un desarrollador (sonnet) escribe un test que reproduzca el error y confirma que falla por la razón correcta. Si no se puede reproducir, para, explica qué se probó y pregunta lo que falta.
- Plan: el planificador (opus) explica la causa raíz en palabras simples, no solo el síntoma, y revisa si el mismo error se repite en otros lugares del código.
- Desarrollo: el arreglo mínimo que hace pasar el test. No aproveches para cambiar otras cosas.
- Revisión: suma siempre ecc:silent-failure-hunter.
- El test de reproducción queda en el proyecto, para que el error no vuelva.

### Cambio

- Exploración: encuentra dónde vive hoy el comportamiento, sus tests y TODOS los lugares que lo usan, incluidos otros módulos, la API y el frontend.
- Plan: describe el comportamiento antes y después, quién se ve afectado y si se rompe la compatibilidad. Si se rompe, avísalo claramente y propone una transición segura.
- Desarrollo: primero actualiza los tests existentes al nuevo comportamiento y confirma que fallan; después cambia el código. No borres tests viejos sin explicar en el plan por qué ya no aplican.
- Revisión: suma siempre ecc:pr-test-analyzer, para confirmar que los tests reflejan el nuevo comportamiento.

### Refactor

- La línea base debe estar en verde. Si algo ya falla, no empieces: avisa y propón arreglarlo primero.
- Si el código a refactorizar no tiene tests suficientes, primero escribe tests que fijen su comportamiento actual.
- No cambies lo que hace el código ni su API pública. Avanza en pasos pequeños y corre los tests después de cada uno.
- Revisión: el foco es confirmar que el comportamiento no cambió.

## Modo revisión

Úsalo cuando el pedido sea revisar cambios. No crees rama, no edites ningún archivo y sáltate las Fases 0 a 6.

1. Alcance (haiku): reúne lo que se va a revisar: los cambios sin commit, los commits de la rama que aún no se han subido, o el PR que indique el usuario. Resume qué archivos cambiaron y para qué.
2. Tamaño del equipo:
   - Pequeño (hasta 3 archivos): 2 revisores.
   - Mediano (4 a 10 archivos o un módulo): 3–4 revisores.
   - Grande (más archivos, o toca login, pagos, datos personales o migraciones): 5 revisores, siempre con ecc:security-reviewer, y con ecc:database-reviewer si hay base de datos.
3. Revisar (opus, en paralelo): elige entre ecc:code-reviewer, el revisor del lenguaje del proyecto, ecc:security-reviewer, ecc:silent-failure-hunter, ecc:pr-test-analyzer y ecc:database-reviewer. Cada revisor recibe el diff y el contexto, no las conclusiones de los demás.
4. Probar (haiku, en paralelo con el paso 3): corre build, linter, chequeo de tipos y tests, y reporta qué falla.
5. Verificar (opus): confirma cada hallazgo crítico o alto contra el código y descarta los falsos positivos.
6. Entrega:
   - el veredicto: listo para subir, o qué hay que arreglar antes;
   - solo los hallazgos confirmados, ordenados por gravedad, con archivo, línea y cómo arreglarlo;
   - el resultado de build, linter y tests;
   - una tabla agente | modelo | qué hizo | resultado.

Si después el usuario pide arreglar los hallazgos, trátalo como un Arreglo con el método normal.

## Reglas del orquestador

- No te fíes del resumen de un subagente: revisa el diff tú mismo antes de aceptarlo.
- Nada está terminado sin build, linter y tests en verde.
- No hagas commit ni push sin el OK del usuario.

## Entrega final

El modo revisión tiene su propia entrega. Para los demás tipos:
- El tipo de pedido y el tamaño elegidos.
- Qué cambió, en palabras simples. En un arreglo, también la causa del error; en un cambio, el comportamiento antes y después.
- Una tabla agente | modelo | qué hizo | resultado.
- Los tests comparados con la línea base.
- Los riesgos que quedan y lo que quedó pendiente.
- Dónde quedó el handoff, si lo hubo.
