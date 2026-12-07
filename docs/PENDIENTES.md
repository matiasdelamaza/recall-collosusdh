# Pendientes antes del lanzamiento (brief §39 y §40)

Nada de esta lista debe inventarse. Mientras un ítem esté pendiente, el sitio muestra `[POR DEFINIR]` o la marca equivalente. Para cada punto se indica **dónde** se refleja en el código o en la configuración.

## A. A la espera de Polygon

| | Ítem | Dónde se refleja |
|---|---|---|
| [ ] | Base oficial completa de números de serie afectados | Importar con `npm run serials:import -- archivo.csv` o desde `/admin/series` (tabla `affected_serials`). Hasta entonces el ajuste `serial_database_status` queda en `PENDING` (modo interino) |
| [ ] | Confirmación de los modelos exactamente afectados (DH7 / DH9 / otros) | Opciones del formulario: `FORM.options.model` en `src/lib/copy/es.ts` y enum `BIKE_MODELS` en `src/db/schema.ts`; columna `model` del CSV |
| [ ] | Confirmación de los lotes de producción | Columna `production_batch` del CSV; se guarda en `affected_serials.production_batch` |
| [ ] | Confirmación de tallas afectadas (si aplica) | Columna `size` del CSV; opciones `FORM.options.size` |
| [ ] | Terminología oficial de la versión del cuadro de reemplazo | Hoy se usa "cuadro de nueva versión": `RESULT_AFFECTED.body3`, `STEPS.items[4]`, `FAQ` ("¿Qué solución recibiré?") y plantillas de correo en `src/lib/email/templates.ts`. No usar "cuadro reforzado" sin confirmación |
| [ ] | Texto para las series OK de Polygon — "no afectada" (BORRADOR) | `RESULT_REINFORCED` en `src/lib/copy/es.ts` y correo `customerResultReinforcedEmail` en `src/lib/email/templates.ts`. Desde el 27-10-2026 (pedido de Cross Mountain) dice "Tu bicicleta no pertenece a la tanda afectada" y "Puedes seguir usando tu bicicleta con normalidad". Si el cliente ve fisuras, grietas o deformaciones, se le pide dejar de usarla y completar el formulario (caso de revisión manual, prioridad alta). Confirmar con Polygon y revisión legal; no usa la palabra "segura" |
| [ ] | Formato oficial del número de serie | `validateSerial` y `normalizeSerial` en `src/lib/serial.ts`. Hoy acepta letras, números y guiones; espacios y guiones no se igualan entre sí |
| [ ] | Disponibilidad estimada de cuadros de reemplazo | No se publica ninguna fecha. Si Polygon la confirma por escrito, agregar un texto en `FAQ` y en la sección "¿Qué sucede ahora?" (`STEPS`) |
| [ ] | Declaración técnica oficial aprobada para publicación | Hasta entonces el sitio dice "posible falla estructural del cuadro en la zona de la dirección / pipa de dirección": `SAFETY` y `FAQ` en `src/lib/copy/es.ts` |
| [x] | Logos oficiales de Polygon | `public/brand/polygon-logo.png` (cabecera) y `polygon-logo-white.png` (pie), entregados por Cross Mountain el 27-10-2026 |

## B. Decisiones de Cross Mountain

| | Ítem | Dónde se refleja |
|---|---|---|
| [x] | Correo de soporte del recall | `contacto@crossmountain.cl`, entregado por Cross Mountain el 27-10-2026 (`CONTACT.defaultEmail` en `src/lib/copy/es.ts`). `NEXT_PUBLIC_CONTACT_EMAIL`, si se define, tiene prioridad |
| [ ] | WhatsApp / teléfono del recall | `NEXT_PUBLIC_CONTACT_WHATSAPP` en `.env` |
| [ ] | Horario de atención | `NEXT_PUBLIC_CONTACT_HOURS` en `.env` |
| [ ] | Correos internos que reciben las alertas de casos | `INTERNAL_NOTIFICATION_EMAILS` en `.env` |
| [ ] | Responsable / equipo de Postventa | Campo "Asignado a" en `/admin`; acceso al panel (`ADMIN_PASSWORD`) |
| [ ] | Redacción final del aviso de privacidad y plazo de retención | `PRIVACY` en `src/lib/copy/es.ts` (contiene marcas `[POR DEFINIR]`) y `docs/SEGURIDAD_Y_PRIVACIDAD.md` §4 |
| [ ] | Logística exacta del reemplazo (dónde se entrega / retira la bicicleta) | Guion y notas en `docs/OPERACION.md`; si se publica, agregar a `FAQ` y `STEPS` |
| [ ] | Si la mano de obra de instalación está incluida y dónde se realiza | Hoy el sitio solo dice "sin costo para el propietario" respecto del reemplazo (`FAQ` "¿Tiene costo?"). Ajustar el texto cuando se decida |
| [ ] | Participación de tiendas / dealers | Campo "Lugar de compra" se recopila (`FORM.fields.dealer`); el portal de dealers es Fase 2 |
| [ ] | Si se exigirá comprobante de compra | Hoy **no** bloquea el registro (`FAQ` "No tengo la boleta original"). Si se exige, ajustar `FAQ` y añadir campo/validación en `src/lib/recall/register.ts` |
| [ ] | Si los propietarios de bicicletas usadas siguen el mismo proceso | Hoy sí (`FAQ` "Compré mi bicicleta usada"). Ajustar si cambia |
| [ ] | Revisión legal final | Textos públicos en `src/lib/copy/es.ts`; correos en `src/lib/email/templates.ts` |
| [ ] | Procedimiento de notificación del recall ante las autoridades chilenas | Ver §C |
| [ ] | Logos oficiales de Cross Mountain | `public/` (marca tipográfica provisional) |
| [ ] | Fecha de "Última actualización" del pie | Se muestra la fecha de build; si se prefiere una fecha editorial, definirla en `FOOTER` en `src/lib/copy/es.ts` |
| [ ] | Montos de los topes de reembolso por categoría (mano de obra del taller, flete, protector de cuadro, otros) | `/admin/rendiciones` → Topes de reembolso (ajuste `expense_limits`). Mientras una categoría esté "Por definir" el cliente no puede rendirla |

## C. Nota regulatoria (brief §40)

Este proyecto corresponde a un recall de un producto de consumo en Chile. Antes del lanzamiento público, Cross Mountain debe validar con su asesor legal la comunicación y el procedimiento de notificación conforme a la normativa de protección al consumidor vigente y a los procedimientos aplicables de **SERNAC** (Servicio Nacional del Consumidor). Este repositorio **no** describe ni asume ningún procedimiento regulatorio específico ni incorpora afirmaciones legales.

Para facilitar la elaboración de reportes, el panel permite exportar: unidades afectadas cargadas (`/admin/series` y resumen de métricas), casos registrados (`/api/admin/exportar/casos.csv`), reemplazos completados y casos abiertos (filtros de estado + exportación), y el resumen de indicadores (`/api/admin/exportar/resumen.csv`).

## D. Información que nunca debe publicarse (brief §4)

Conversaciones privadas con Polygon; declaraciones de responsabilidad legal; identidad del rider accidentado o de sus familiares; información médica; especulaciones sobre la causa (soldadura, etc.) sin informe oficial; afirmaciones de que todas las Collosus DH son defectuosas; cifras internas de fallas o garantías; discusiones comerciales internas; historial de garantía de generaciones anteriores salvo inclusión oficial en el alcance.

## E. Fase 2 (no bloquea el lanzamiento, brief §42)

Consulta de estado de caso por el cliente; portal de dealers; asignación automática de cuadros; notificaciones automáticas por correo/WhatsApp en cada cambio de estado; integración con Monday.com; integración con registros de compra de Shopify; cruce automático con compradores conocidos; dashboard de avance; reporte para Polygon; soporte multilingüe.

## Actualización 27-10-2026 — modelos y fotografías

- **Modelos afectados confirmados por Cross Mountain:** Collosus DH7 y Collosus DH9. Reflejado en la sección "Modelos incluidos en la campaña" (`MODELS` en `src/lib/copy/es.ts`, componente `src/components/public/ModelsSection.tsx`). La inclusión de cada unidad sigue determinándose por número de serie.
- **Fotografías oficiales de producto:** listas (27-10-2026) en `public/modelos/collosus-dh7.webp` (negra) y `collosus-dh9.webp` (azul); se muestran en el inicio y en "Modelos incluidos".

## Estado al 27-10-2026 (madrugada) — qué falta para ver el sitio publicado

Hecho sin intervención: código en GitHub (`matiasdelamaza/recall-collosusdh`), proyecto Supabase `recall-collosusdh` con esquema, RLS y bucket privado.

Pendiente y **solo puede hacerlo Cross Mountain** (por permisos o por tratarse de credenciales que no deben pasar por el asistente):

1. ~~Autorizar el conector de Vercel y crear el proyecto~~ **Hecho**: proyecto `recall-collosusdh` desplegado en https://recall-collosusdh.vercel.app con base efímera (ver `docs/DESPLIEGUE.md`).
2. ~~Conectar la base de datos y las fotos~~ **Hecho**: Vercel usa Supabase (rol `recall_app`) para los datos y Vercel Blob privado para las fotos (ver `docs/DESPLIEGUE.md`).
3. ~~Panel interno~~ **Hecho**: `ADMIN_PASSWORD` inicial cargada (léela en Vercel → Settings → Environment Variables y cámbiala por una propia). **Variables que aún faltan**, cuando Cross Mountain tenga los datos:
   - Correo transaccional: `EMAIL_PROVIDER=resend` + `RESEND_API_KEY` (o SMTP), `EMAIL_FROM`, `INTERNAL_NOTIFICATION_EMAILS`
   - Contacto público: `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_CONTACT_WHATSAPP`, `NEXT_PUBLIC_CONTACT_HOURS`
   - Al lanzar con dominio: `NEXT_PUBLIC_SITE_URL=https://recallcollosusdh.cl` y `NEXT_PUBLIC_NOINDEX=false`
4. **Redesplegar** tras cambiar variables (Deployments → Redeploy).
5. Comprobar: `/api/health?storage=1` → `{"ok":true,"db":"ok","storage":{"provider":"vercel-blob","ok":true}}`; `/` muestra el aviso de modo interino; `/admin` pide contraseña.

## Pendientes técnicos (07-12-2026)

- **Next.js 16.4.3 con aviso de seguridad**: actualizar a la versión parcheada en cuanto esté disponible (`npm view next versions`), correr `npm run typecheck`, `npm test` y un build antes de desplegar.
- **`npm run audit:copy` tiene un hallazgo preexistente** en `src/lib/email/templates.ts:318` (la palabra `AFFECTED` dentro de una URL interna del panel en un correo interno, no visible para clientes). Revisar si corresponde marcarlo con `// audit-copy: ignore` o reescribir esa URL.
- **Migración 0008** (`docs/supabase/0008_rendicion_despacho.sql`) debe aplicarse en Supabase antes de desplegar la rendición de gastos (ver `docs/DESPLIEGUE.md` §5).
