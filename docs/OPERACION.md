# Runbook de operación — Equipo de Postventa

Guía práctica para operar la campaña de recall Polygon Collosus DH desde el panel interno (`https://recallcollosusdh.cl/admin`). Léela completa antes de atender el primer caso.

## 1. Acceso al panel

- URL: `/admin/login`. Contraseña compartida por el responsable de Postventa (no la envíes por canales no seguros).
- La sesión dura 12 horas. Cierra sesión en equipos compartidos.
- Secciones: **Casos** (lista y detalle), **Métricas**, **Base de series**.

## 2. Flujo de un caso de principio a fin

1. **Llega un caso.** El propietario verificó su serie y completó el formulario. Recibirás un correo interno con el número de caso (`RCDH-XXXXX`), nombre, teléfono, serie, modelo, daño sí/no y accidente sí/no. Si el asunto empieza con `[ALTA PRIORIDAD]`, ve a §4.
2. **Revisa el caso** en `/admin/casos/RCDH-XXXXX`: datos del cliente, fotos (serie, bicicleta completa, zona de dirección, daños), estado de verificación y tipo de solicitud.
3. **Valida**: la foto de la serie coincide con la serie registrada, la bicicleta es una Collosus DH y el modelo/talla son razonables. Cambia el estado a **Validado**. Si la serie no coincide o no es una Collosus DH → **Serie inválida** y nota explicativa.
4. **Contacta al cliente** (correo, WhatsApp o teléfono) y deja una nota con fecha, canal y acuerdos. Estado → **Cliente contactado**. Si no responde tras varios intentos documentados → **Cliente no contactable** (revisar semanalmente).
5. **Asigna el cuadro de reemplazo** cuando Polygon confirme la unidad: registra la serie y la versión del nuevo cuadro en el caso. Estado → **Cuadro de reemplazo asignado**.
6. **Seguimiento logístico**: **Cuadro en tránsito** → **Cuadro recibido** → **Servicio agendado** (fecha del traspaso de componentes; registrar lugar y taller en nota).
7. **Reemplazo realizado** y bicicleta entregada → **Reemplazado**. Al terminar cualquier gestión pendiente → **Cerrado**.

Cada cambio de estado, nota y asignación queda en la bitácora del caso.

## 3. Estados: significado y cuándo usarlos

| Estado (panel) | Úsalo cuando… |
|---|---|
| Registrado | El caso acaba de llegar y nadie lo ha revisado. |
| Validado | Revisaste fotos y datos; todo es consistente. |
| Cliente contactado | Hubo contacto efectivo (no solo intento). |
| Cuadro de reemplazo asignado | Hay una unidad de nueva versión asignada a este caso (serie registrada). |
| Cuadro en tránsito | El cuadro viaja hacia Chile o hacia el punto de servicio. |
| Cuadro recibido | El cuadro está físicamente disponible para el servicio. |
| Servicio agendado | Hay fecha para el cambio de cuadro. |
| Reemplazado | El cambio se hizo y el cliente tiene su bicicleta. |
| Cerrado | No queda nada pendiente. |
| Revisión manual | La serie no apareció en la base, no se pudo verificar (ilegible o parcial: verificación "No verificable"), o llegó en modo interino y sigue sin coincidencia. Requiere decisión humana: comparar la foto del número de serie con la base de Polygon y, si corresponde, cambiar el caso a *Registrado* como reemplazo o a *Serie inválida*. |
| Serie inválida | La serie no corresponde (error de tipeo confirmado, otro modelo, etc.). Deja nota. |
| Caso duplicado | Otra persona ya registró la misma serie. Verifica identidad/propiedad antes de continuar (§5). |
| Cliente no contactable | Tres o más intentos documentados sin respuesta. Reintentar periódicamente. |

Tipos de solicitud: **Reemplazo de cuadro** (serie afectada), **Revisión manual** (no identificada / no verificable) y **Registro interino** (llegó antes de cargar la base de Polygon).

## 4. Prioridad ALTA (accidente declarado)

Un caso tiene prioridad **Alta** cuando el propietario declaró un incidente o caída posiblemente relacionado con una falla del cuadro. En la lista aparece destacado en rojo y el correo interno lleva `[ALTA PRIORIDAD]`.

Atención inmediata:
1. Contactar al cliente **el mismo día hábil**, con empatía y sin pedir información médica.
2. Confirmar que la bicicleta **no se está usando** y pedir que conserve el cuadro tal como está (no reparar, no soldar, no desechar).
3. Registrar en nota: fecha del incidente (si la entrega), estado del cuadro, fotos adicionales recibidas.
4. Escalar internamente al responsable de la campaña y, por el canal acordado, a Polygon.
5. No emitir opiniones sobre la causa de la falla ni sobre responsabilidades (§8).

Los casos con **daño declarado** (fisura, separación, deformación) sin accidente también deben contactarse con prioridad y recibir la instrucción explícita de no utilizar la bicicleta.

## 5. Duplicados

- **"Ya existe una solicitud" (EXISTING)**: la misma persona (mismo correo o RUT) volvió a registrar la misma serie. El sitio no crea un caso nuevo y le muestra su número de caso original. No requiere acción.
- **Caso duplicado (DUPLICATE_CASE)**: otra identidad registró una serie que ya tiene un caso activo. Posibles causas: venta de la bicicleta usada, error de tipeo en la serie, registro por un familiar, o intento indebido. Acción: compara fotos de la serie en ambos casos, contacta a ambos registrantes, determina quién posee la bicicleta hoy, conserva un caso activo y cierra el otro con estado **Cerrado** o **Serie inválida** y nota.
- Si una serie acumula varios casos activos de distintas personas, el sitio deja de aceptar registros para esa serie y pide contactar a Postventa.

## 6. Modo interino → base de Polygon → reproceso

Mientras Polygon no entregue la base de series, el sitio opera en **modo interino**: solo las series ya cargadas devuelven "afectada"; las demás reciben "pendiente de verificación" y se registran como **Registro interino**.

Cuando llegue la base:
1. **Base de series → Importar CSV** con la casilla "Solo validar" marcada. Revisa filas leídas, insertadas, omitidas y errores.
2. Repite sin la casilla para importar. Compara el total de series con lo informado por Polygon.
3. Verifica manualmente 2–3 series conocidas desde la portada.
4. Marca la base como **Cargada y validada (COMPLETE)**. Desde ese momento, una serie sin coincidencia recibe "no aparece actualmente dentro de las unidades incluidas" (nunca "es segura").
5. **Reprocesar casos pendientes**: primero con "Simular" para ver cuántos casos cambiarían; luego con "Notificar a clientes".

Correos que envía el reproceso:
- Caso cuya serie **sí** está en la base → pasa a *Unidad afectada / Reemplazo de cuadro* y el cliente recibe **"IMPORTANTE: tu bicicleta está incluida en el recall"** con la instrucción de no utilizarla.
- Caso cuya serie **no** está en la base (con base COMPLETE) → pasa a *No identificada / Revisión manual* y el cliente recibe **"Resultado de verificación"** con el texto "no aparece actualmente…" y la recomendación de contactar a Postventa ante cualquier daño. Postventa debe revisar y cerrar estos casos.

Si Polygon envía ampliaciones de la base más adelante, repite importación + reproceso: las series existentes se actualizan y solo cambian los casos cuyo resultado varía.

## 7. Exportar y reportar a Polygon

- **Casos → Exportar CSV** respeta los filtros aplicados (estado, prioridad, daño, accidente, tipo). Se abre en Excel (separador `;`, UTF-8).
- **Métricas → Exportar resumen** entrega los indicadores clave.

Indicadores que debes poder reportar (brief §31): total de series afectadas cargadas; total de consultas de serie; consultas con resultado afectada; bicicletas afectadas registradas; clientes contactados; cuadros de reemplazo asignados; reemplazos completados; casos abiertos; casos cerrados; casos con accidente; casos con daño en el cuadro; tasa de completitud (reemplazados / afectadas registradas).

Las exportaciones contienen datos personales: compártelas con Polygon solo de forma agregada o con los campos estrictamente necesarios, y elimínalas cuando dejen de usarse.

Para cobrar a Polygon los gastos del recall usa el **Informe para Polygon** y el paquete de comprobantes (ver §11.7). La planilla de casos incluye al final las columnas de despacho y devolución del cuadro.

## 8. Qué NO decir a los clientes (brief §4, §33, §36)

No afirmar ni sugerir:
- "Tu bicicleta es segura", "no hay riesgo", "100 % segura".
- "La falla fue por una soldadura / por un defecto de fabricación / por negligencia" (no hay informe técnico oficial).
- "Polygon reconoció su responsabilidad", "Polygon pagará…".
- "Todas las Collosus DH son defectuosas".
- Cualquier dato sobre el rider accidentado, su familia o su estado de salud.
- Porcentajes de fallas, cifras internas de garantía o conversaciones internas con Polygon.
- Plazos de llegada de cuadros que Polygon no haya confirmado por escrito.
- "Cuadro reforzado" (usa **"cuadro de nueva versión"** mientras Polygon no confirme otra terminología).

Sí decir: "campaña de recall / de seguridad", "unidades afectadas", "posible falla estructural del cuadro en la zona de la dirección", "número de serie", "cuadro de nueva versión", "no utilices la bicicleta", "sin costo para el propietario".

## 9. Guion breve de contacto

> Hola, le habla [nombre] del equipo de Postventa de Polygon Chile, Cross Mountain. Me comunico por su registro en la campaña de recall de seguridad Polygon Collosus DH, caso [RCDH-XXXXX].
>
> Su número de serie corresponde a una unidad incluida en la campaña. Lo más importante: **no utilice la bicicleta** hasta que se complete el reemplazo del cuadro. Polygon Bikes y Cross Mountain reemplazarán el cuadro por una nueva versión, sin costo para usted.
>
> Para coordinar, necesito confirmar [dirección / ciudad / taller de preferencia] y revisar las fotos que adjuntó. Le avisaremos en cuanto el cuadro de reemplazo esté asignado y nuevamente cuando esté disponible para el servicio. ¿Tiene alguna duda sobre los próximos pasos?

Si pregunta por plazos: "Aún no tenemos una fecha confirmada por Polygon; le informaremos apenas la tengamos." Si pregunta por la causa: "La campaña se originó por reportes de una posible falla estructural en la zona de la dirección; no existe aún un informe técnico oficial, por eso la medida es preventiva."

## 10. Rutinas sugeridas

- **Diario**: revisar casos nuevos y de prioridad Alta; responder correos; actualizar estados.
- **Semanal**: revisar *Revisión manual*, *Caso duplicado* y *Cliente no contactable*; exportar resumen de métricas para el responsable de la campaña y para Polygon.
- **Al recibir cuadros**: actualizar estados en lote (asignado → en tránsito → recibido) y agendar servicios.
- **Cierre de campaña**: todos los casos en *Reemplazado* / *Cerrado* / *Serie inválida*; aplicar la política de retención de datos definida por Cross Mountain.

## 11. Despacho, devolución del cuadro dañado y rendición de gastos

Polygon cubre todos los gastos del reemplazo. El cliente rinde lo que pagó (mano de obra del taller, flete de la devolución, protector si corresponde) en el portal de su caso, y Cross Mountain le transfiere lo aprobado.

### 11.1 Registrar el despacho del cuadro nuevo y enviar el enlace
1. En el caso (`/admin/casos/RCDH-XXXXX`), sección de despacho: transportista (si es "Otro", su nombre), N° de seguimiento, fecha, costo en CLP (opcional, lo que pagó Cross Mountain) y comprobante (opcional, foto o PDF).
2. Marca **"Enviar al cliente los datos del despacho y su enlace personal"**. El cliente recibe los datos del envío, las instrucciones para devolver el cuadro dañado, la tabla de topes y su enlace personal (`/mi-caso`, vigente 90 días; se valida con su RUT).
3. Si el cliente pierde el correo o el enlace venció: **"Reenviar enlace personal"** (el enlace anterior deja de funcionar).
4. Registra el costo del despacho siempre que lo tengas: los despachos sin costo no se suman al cobro a Polygon.

### 11.2 Devolución del cuadro dañado
- El cliente la registra en su portal (transportista, seguimiento, fecha y foto/PDF del comprobante de envío). Si informa el monto pagado, se crea automáticamente un ítem de flete en su rendición con el mismo comprobante.
- Postventa recibe un aviso interno. Cuando el cuadro llegue, en el caso o desde la lista usa **"Cuadro dañado recibido · cerrar caso"**: el caso pasa a *Cerrado* y el cliente recibe la confirmación. Cerrar el caso **no** detiene la rendición: el cliente puede seguir rindiendo y Postventa revisando y pagando.

### 11.3 Protector de cuadro
Solo se puede rendir si Postventa lo habilita en el caso (casilla **"Este caso incluye protector de cuadro"**). Por defecto está deshabilitado.

### 11.4 Topes de reembolso
En `/admin/rendiciones` → **Topes de reembolso**: un monto por categoría, que aplica por caso (la suma de los ítems de la categoría no puede superarlo). Una categoría sin tope queda "Por definir" y el cliente **no** puede rendirla. Los montos están pendientes de definición (ver `docs/PENDIENTES.md`).

### 11.5 Revisar una rendición
1. `/admin/rendiciones` lista las rendiciones por estado; abre el caso para revisarla.
2. Por cada ítem abre el comprobante y verifica que la **boleta o factura esté a nombre del cliente** (el cliente lo declara al subirla). Aprueba (puedes aprobar un monto menor al rendido, nunca mayor ni por sobre el tope) o rechaza indicando el motivo (lo ve el cliente).
3. Si el titular de la cuenta bancaria es distinto del cliente, el panel lo marca en rojo: confírmalo con el cliente antes de pagar.
4. Con todos los ítems revisados: **"Finalizar revisión"** (aprobada, aprobada parcialmente o rechazada; se avisa al cliente). Si falta información, **"Devolver al cliente"** con la indicación de qué corregir.

### 11.6 Pagar
Transfiere a la cuenta informada y luego **"Marcar pagada"** con la referencia de la transferencia (N° de operación). Solo se puede marcar una rendición aprobada; el cliente recibe el aviso.

### 11.7 Informe para Polygon y paquete de comprobantes
- **Informe para Polygon** (`/api/admin/exportar/polygon.xlsx`, botón en el panel): hojas *Resumen* (totales por categoría rendido / aprobado / pagado, costo de despachos de Cross Mountain y **total a cobrar = pagado a clientes + despachos del cuadro nuevo**; el flete de devolución ya está dentro de lo pagado a los clientes), *Casos*, *Gastos* y *Despachos*. No incluye datos bancarios, RUT ni datos de contacto.
- **Rendiciones (CSV)** (`/api/admin/exportar/rendiciones.csv`): una fila por ítem, para control interno (incluye el nombre del cliente; sin número de cuenta).
- **Paquete de comprobantes** (desde un computador con acceso a la base y al almacenamiento de producción):

  ```bash
  npm run reporte:comprobantes -- --out ./polygon
  ```

  Descarga cada comprobante a `./polygon/RCDH-XXXXX/gasto-{n}-{categoría}.ext` (p. ej. `gasto-1-frame-labor.pdf`) y `./polygon/RCDH-XXXXX/despacho-{ida|vuelta}.ext` (mismos nombres que la columna "Archivo de comprobante" del informe) y deja el informe Excel en la misma carpeta. Al final indica cuántos archivos descargó y cuáles faltan. Comprime la carpeta y envíala a Polygon por un canal seguro; bórrala de tu equipo cuando ya no se use.
