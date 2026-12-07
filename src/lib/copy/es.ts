/**
 * TODO EL TEXTO VISIBLE AL USUARIO FINAL VIVE AQUÍ, EN ESPAÑOL.
 *
 * Regla del brief (§0): ningún texto visible para el usuario final puede quedar en inglés,
 * salvo nombres propios de marca o modelo (Polygon, Collosus DH7, Collosus DH9, Cross Mountain).
 *
 * Los valores "[POR DEFINIR]" son datos que Cross Mountain aún debe confirmar. NO inventar.
 */
import type { ExpenseCategory, ExpenseClaimStatus, ExpenseItemStatus, ShippingCarrier } from "@/db/schema";

export const BRAND = {
  manufacturer: "Polygon Bikes",
  distributor: "Cross Mountain SpA",
  distributorShort: "Cross Mountain",
  product: "Polygon Collosus DH",
  models: ["Collosus DH7", "Collosus DH9"],
  domain: "recallcollosusdh.cl",
} as const;

export const SEO = {
  title: "Aviso de suspensión de uso Polygon Collosus DH Chile | Verificación de Número de Serie",
  description:
    "Campaña oficial de seguridad Polygon Collosus DH en Chile. Ingresa el número de serie de tu bicicleta para verificar si está incluida en la campaña de seguridad y conocer los pasos para el cambio de cuadro.",
  siteName: "Aviso de suspensión de uso Polygon Collosus DH — Chile",
} as const;

export const HEADER = {
  eyebrow: "Collosus DH · Aviso de suspensión de uso",
  nav: {
    verify: "Verificar bicicleta",
    whatToDo: "Qué hacer",
    faq: "Preguntas frecuentes",
    contact: "Contacto",
  },
} as const;

export const HERO = {
  kicker: "POLYGON COLLOSUS DH",
  title: "AVISO DE SUSPENSIÓN DE USO",
  subtitle: "La seguridad de nuestros riders es nuestra máxima prioridad.",
  body1: "Polygon Bikes y Cross Mountain han iniciado una campaña de seguridad en Chile para determinadas unidades Polygon Collosus DH.",
  body2: "Si tienes una Polygon Collosus DH, verifica el número de serie de tu bicicleta.",
  serialLabel: "Número de serie",
  serialPlaceholder: "Ej.: A25012345",
  cta: "VERIFICAR MI BICICLETA",
  ctaLoading: "Verificando…",
  whereIsSerial: "¿Dónde encuentro mi número de serie?",
  interimNotice:
    "Ingresa el número de serie de tu bicicleta para saber si está incluida en esta campaña. Si lo está, te indicaremos cómo seguir.",
} as const;

/** Mensajes de validación del campo de serie (cliente y servidor). */
export const SERIAL_VALIDATION = {
  EMPTY: "Ingresa el número de serie de tu bicicleta.",
  TOO_SHORT: "El número de serie parece incompleto. Revisa que hayas ingresado todos los caracteres.",
  TOO_LONG: "El número de serie es demasiado largo. Revisa que no incluya texto adicional.",
  INVALID_CHARS: "El número de serie solo puede contener letras, números y guiones.",
} as const;

export const RESULT_AFFECTED = {
  badge: "Unidad afectada",
  title: "TU BICICLETA ESTÁ INCLUIDA EN ESTA CAMPAÑA DE SEGURIDAD",
  subtitle: "NO UTILICES LA BICICLETA",
  body1: "El número de serie ingresado corresponde a una unidad incluida en la campaña de seguridad Polygon Collosus DH.",
  body2: "No utilices la bicicleta hasta que se haya realizado el reemplazo del cuadro.",
  body3: "Polygon Bikes y Cross Mountain realizarán el reemplazo del cuadro afectado por una nueva versión sin costo para el propietario.",
  body4: "Para realizar el cambio, deberás enviarnos el cuadro afectado. Nuestro equipo de Postventa te indicará cómo hacerlo.",
  cta: "INICIAR PROCESO DE REEMPLAZO",
  serialLabel: "Número de serie verificado",
} as const;

/**
 * Paso previo al resultado de una serie afectada: se pide el correo antes de mostrar el aviso
 * (pedido de Cross Mountain, 27-10-2026). No adelanta el resultado.
 */
export const AFFECTED_GATE = {
  badge: "Un paso más",
  title: "INGRESA TU CORREO PARA VER EL RESULTADO",
  body: "Antes de mostrarte el resultado de esta serie necesitamos un correo electrónico de contacto, para que nuestro equipo de Postventa pueda comunicarse contigo.",
  emailLabel: "Correo electrónico",
  emailPlaceholder: "nombre@correo.cl",
  cta: "VER RESULTADO",
  ctaLoading: "ENVIANDO…",
  privacy: "Usaremos tu correo exclusivamente para la gestión de esta campaña de seguridad.",
  rateLimited: "Has realizado demasiados intentos en poco tiempo. Espera unos minutos e inténtalo nuevamente.",
} as const;

export const RESULT_NOT_IDENTIFIED = {
  badge: "No identificada actualmente",
  title: "TU NÚMERO DE SERIE NO APARECE ACTUALMENTE DENTRO DE LAS UNIDADES INCLUIDAS EN ESTA CAMPAÑA",
  body1: "El número ingresado no coincide con los números de serie actualmente identificados por Polygon Bikes para esta campaña de seguridad.",
  body2: "Esto no constituye una inspección técnica ni una certificación individual del estado de tu bicicleta.",
  body3: "Si observas cualquier fisura, separación, deformación o daño en el cuadro, suspende su uso y comunícate con nuestro equipo de Postventa.",
  ctaReview: "SOLICITAR REVISIÓN",
  ctaAnother: "VERIFICAR OTRO NÚMERO",
} as const;

/**
 * No afectada: la serie figura como OK en la lista de Polygon (cuadro con la última optimización),
 * es decir, NO incluida en la campaña. Internamente es el estado REINFORCED.
 * BORRADOR pendiente de revisión legal y de Polygon (ver docs/PENDIENTES.md). Reglas: no afirmar que
 * la bicicleta "es segura" ni usar "cuadro reforzado" hasta que Polygon confirme la terminología.
 */
export const RESULT_REINFORCED = {
  badge: "No afectada",
  title: "TU BICICLETA NO PERTENECE A LA TANDA AFECTADA",
  body1: "El número de serie ingresado no forma parte de las unidades incluidas en esta campaña.",
  body2: "Puedes seguir usando tu bicicleta con normalidad. No necesitas registrarla ni realizar ningún trámite.",
  body3: "Si ves fisuras, grietas o deformaciones en el cuadro, deja de usar la bicicleta y completa el formulario.",
  /** En el correo el cliente ya tiene un caso: responde el correo (llega a Postventa) en vez de llenar el formulario. */
  emailBody3: "Si ves fisuras, grietas o deformaciones en el cuadro, deja de usar la bicicleta y responde este correo con fotos de la zona.",
  serialLabel: "Número de serie verificado",
  ctaDamage: "COMPLETAR FORMULARIO",
  ctaAnother: "VERIFICAR OTRO NÚMERO",
} as const;

/** Base completa cargada y la serie no aparece en la lista: lo más probable es un error de tipeo. */
export const RESULT_NOT_FOUND = {
  badge: "Número no encontrado",
  title: "NO ENCONTRAMOS ESE NÚMERO DE SERIE",
  body1: "Revisa que hayas ingresado el número completo, sin espacios, tal como aparece en el cuadro, e inténtalo nuevamente.",
  formatLabel: "Cómo es el número",
  formatBody: "Por lo general tiene 9 caracteres: 1 letra seguida de 8 números. Si después de la letra inicial ves una \"O\", lo más probable es que sea un cero.",
  exampleLabel: "Ejemplo",
  locationLabel: "Dónde está",
  locationBody: "Grabado en la parte inferior del cuadro, bajo la caja del pedalier (donde se unen las bielas).",
  locationLink: "Ver foto de dónde está el número de serie",
  retry: "VOLVER A INTENTAR",
  /** Tras MANUAL_REVIEW_AFTER_ATTEMPTS intentos sin coincidencia: Postventa ayuda con fotos, modelo y talla. */
  helpTitle: "TE AYUDAMOS A VERIFICAR TU BICICLETA",
  helpBody: "El número sigue sin aparecer. Envíanos estos datos y nuestro equipo de Postventa verificará tu bicicleta y te contactará:",
  helpItems: [
    "Una foto del número de serie, bajo la caja del pedalier.",
    "Una foto de la bicicleta completa.",
    "El modelo (Collosus DH7 o DH9) y la talla. Si no los sabes, marca \"No estoy seguro/a\".",
  ],
  manualSafety: "Hasta recibir confirmación, recomendamos no utilizar la bicicleta.",
  manualCta: "ENVIAR FOTOS Y DATOS",
  retryAgain: "VOLVER A ESCRIBIR EL NÚMERO",
  contactLink: "Ver canales de contacto de Postventa",
} as const;


/** Modo interino: la base de Polygon aún no está cargada. */
export const RESULT_PENDING_DATABASE = {
  badge: "Verificación pendiente",
  title: "NÚMERO DE SERIE PENDIENTE DE VERIFICACIÓN",
  body1: "Todavía no podemos confirmar si este número de serie está incluido en la campaña: la lista oficial de unidades aún está en validación.",
  body2: "Registra tu bicicleta y te avisaremos apenas tengamos la confirmación.",
  safety: "Mientras no confirmemos el estado de tu bicicleta, como precaución te recomendamos no usarla.",
  cta: "REGISTRAR MI BICICLETA",
  ctaAnother: "VERIFICAR OTRO NÚMERO",
} as const;

export const RESULT_RATE_LIMITED = {
  title: "DEMASIADAS CONSULTAS",
  body: "Has realizado demasiadas verificaciones en poco tiempo. Espera unos minutos e inténtalo nuevamente. Si necesitas ayuda, contacta a nuestro equipo de Postventa.",
} as const;

export const RESULT_ERROR = {
  title: "NO PUDIMOS PROCESAR TU CONSULTA",
  body: "Ocurrió un problema temporal. Inténtalo nuevamente en unos minutos.",
  retry: "REINTENTAR",
} as const;

export const FORM = {
  title: {
    REPLACEMENT: "Registro para reemplazo de cuadro",
    MANUAL_REVIEW: "Solicitud de revisión manual",
    PENDING_DATABASE: "Registro de bicicleta",
    DAMAGE_REVIEW: "Revisión de daño en el cuadro",
  },
  intro: {
    REPLACEMENT: "Completa tus datos para generar tu caso. Nuestro equipo de Postventa se pondrá en contacto contigo para coordinar el reemplazo del cuadro.",
    MANUAL_REVIEW: "Adjunta una foto clara del número de serie y una de la bicicleta completa, e indica el modelo y la talla. Nuestro equipo de Postventa revisará tu caso y te contactará.",
    PENDING_DATABASE: "Completa tus datos. Una vez que Polygon Bikes confirme la base de números de serie, te notificaremos el resultado de la verificación.",
    DAMAGE_REVIEW: "Completa tus datos y adjunta fotos de la zona dañada del cuadro. Nuestro equipo de Postventa revisará tu caso y se pondrá en contacto contigo.",
  },
  sections: {
    customer: "Datos del propietario",
    bike: "Datos de la bicicleta",
    uploads: "Fotografías",
    incident: "Estado del cuadro",
    confirm: "Confirmación",
  },
  fields: {
    customerName: "Nombre completo",
    rut: "RUT",
    rutPlaceholder: "12.345.678-9",
    email: "Correo electrónico",
    phone: "Teléfono / WhatsApp",
    phonePlaceholder: "+56 9 1234 5678",
    region: "Región",
    regionPlaceholder: "Selecciona tu región",
    city: "Ciudad / comuna",
    serialNumber: "Número de serie",
    serialReadOnlyHint: "Verificado. No es editable.",
    model: "Modelo",
    size: "Talla",
    dealer: "Lugar de compra",
    dealerPlaceholder: "Tienda o canal donde compraste la bicicleta",
    purchaseDate: "Fecha aproximada de compra",
    purchaseDatePlaceholder: "Ej.: marzo 2026",
    serialPhoto: "Foto clara del número de serie del cuadro",
    bikePhoto: "Foto completa de la bicicleta",
    headtubePhoto: "Foto de la zona de la dirección / pipa de dirección (recomendada)",
    additionalPhotos: "Fotos adicionales de daños (opcional)",
    damageReported: "¿El cuadro presenta actualmente alguna fisura, separación, deformación o daño estructural?",
    acknowledge: "Confirmo que he leído la instrucción de no utilizar la bicicleta hasta completar el procedimiento de reemplazo.",
    acknowledgeDamage: "Confirmo que no utilizaré la bicicleta hasta que Postventa revise el cuadro.",
    privacy: "He leído el aviso de privacidad y autorizo el uso de mis datos exclusivamente para la gestión de esta campaña de seguridad.",
  },
  options: {
    model: { COLLOSUS_DH7: "Collosus DH7", COLLOSUS_DH9: "Collosus DH9", NOT_SURE: "No estoy seguro/a" },
    size: { S: "S", M: "M", L: "L", XL: "XL", NOT_SURE: "No estoy seguro/a" },
    tri: { YES: "Sí", NO: "No", NOT_SURE: "No estoy seguro/a" },
    yesNo: { YES: "Sí", NO: "No" },
  },
  uploadHint: "Formatos: JPG, PNG, WEBP o HEIC. Las fotos se reducen automáticamente antes de enviarse.",
  required: "Obligatorio",
  optional: "Opcional",
  submit: {
    REPLACEMENT: "REGISTRAR Y SOLICITAR REEMPLAZO",
    MANUAL_REVIEW: "ENVIAR SOLICITUD DE REVISIÓN",
    PENDING_DATABASE: "REGISTRAR MI BICICLETA",
    DAMAGE_REVIEW: "ENVIAR SOLICITUD DE REVISIÓN",
  },
  submitting: "Enviando…",
  back: "Volver",
} as const;

/** Mensajes de validación de formulario (cliente y servidor). */
export const FORM_VALIDATION = {
  required: "Este campo es obligatorio.",
  customerName: "Ingresa tu nombre completo.",
  rut: "Ingresa un RUT válido (ej.: 12.345.678-9).",
  email: "Ingresa un correo electrónico válido.",
  phone: "Ingresa un teléfono válido (ej.: +56 9 1234 5678).",
  region: "Selecciona tu región.",
  city: "Ingresa tu ciudad o comuna.",
  model: "Selecciona el modelo.",
  size: "Selecciona la talla.",
  damageReported: "Indica si el cuadro presenta daños.",
  accidentReported: "Indica si has tenido un incidente relacionado.",
  incidentDescription: "Describe brevemente lo ocurrido.",
  serialPhoto: "Adjunta una foto clara del número de serie.",
  bikePhoto: "Adjunta una foto completa de la bicicleta.",
  fileType: "Formato de archivo no permitido. Usa JPG, PNG, WEBP o HEIC.",
  fileSize: "La foto es demasiado grande. Usa una foto de menor resolución o tómala nuevamente.",
  tooManyFiles: "Has adjuntado demasiados archivos.",
  acknowledge: "Debes confirmar que has leído la instrucción de no utilizar la bicicleta.",
  privacy: "Debes aceptar el aviso de privacidad para continuar.",
  generic: "Revisa los campos marcados e inténtalo nuevamente.",
  serverError: "No pudimos registrar tu solicitud. Inténtalo nuevamente en unos minutos o contacta a nuestro equipo de Postventa.",
  rateLimited: "Has enviado demasiadas solicitudes en poco tiempo. Espera unos minutos e inténtalo nuevamente.",
  tooLarge: "Las fotos adjuntas superan el tamaño total permitido (4 MB). Adjunta menos fotos o usa fotos de menor resolución.",
  duplicateLimit: "Ya existen solicitudes activas para este número de serie. Nuestro equipo de Postventa revisará la situación y se pondrá en contacto contigo.",
} as const;

export const SUCCESS = {
  title: "HEMOS RECIBIDO TU SOLICITUD",
  subtitle: "NO UTILICES TU BICICLETA",
  body: "Nuestro equipo de Postventa revisará los antecedentes y se pondrá en contacto contigo para coordinar el reemplazo del cuadro.",
  bodyManualReview: "Nuestro equipo de Postventa revisará los antecedentes y se pondrá en contacto contigo con el resultado de la revisión.",
  bodyPendingDatabase: "Una vez que Polygon Bikes confirme la base de números de serie, te notificaremos el resultado de la verificación y los pasos a seguir.",
  caseIdLabel: "Número de caso",
  serialLabel: "Número de serie",
  emailNotice: "Te enviamos un correo de confirmación con estos datos. Guarda tu número de caso para futuras consultas.",
  existingTitle: "YA EXISTE UNA SOLICITUD PARA ESTA BICICLETA",
  existingBody: "Este número de serie ya cuenta con un caso activo registrado con tus datos. No es necesario registrarlo nuevamente. Si necesitas actualizar información, contacta a nuestro equipo de Postventa indicando tu número de caso.",
  backHome: "Volver al inicio",
} as const;

export const STEPS = {
  title: "¿QUÉ SUCEDE AHORA?",
  items: [
    { n: "01", title: "Verifica tu bicicleta", body: "Ingresa el número de serie." },
    { n: "02", title: "Si está afectada, deja de utilizarla", body: "No vuelvas a montar la bicicleta." },
    { n: "03", title: "Registra tus antecedentes", body: "Completa el formulario." },
    { n: "04", title: "Cross Mountain te contactará", body: "Nuestro equipo de Postventa coordina el procedimiento." },
    { n: "05", title: "Reemplazo del cuadro", body: "Envías el cuadro afectado y recibes un cuadro de nueva versión." },
  ],
} as const;

export const SAFETY = {
  title: "INFORMACIÓN DE SEGURIDAD",
  p1: "Se han recibido reportes relacionados con una posible falla estructural en determinados cuadros Polygon Collosus DH.",
  p2: "Una falla estructural en la zona de la dirección puede provocar una pérdida repentina del control de la bicicleta y generar riesgo de caída y lesiones.",
  p3: "Si tu número de serie corresponde a una unidad incluida en esta campaña, no utilices la bicicleta.",
  p4: "No intentes reparar, soldar o modificar el cuadro por cuenta propia.",
} as const;

export const WHERE_SERIAL = {
  title: "¿DÓNDE ENCUENTRO MI NÚMERO DE SERIE?",
  body1: "El número de serie está grabado en la parte inferior del cuadro, bajo la caja del pedalier (donde se unen las bielas).",
  body2: "Gira la bicicleta o inclínala con cuidado para leerlo. Ingresa todos los caracteres tal como aparecen, sin espacios.",
  body3: "Si el número está parcialmente ilegible, ingresa lo que puedas leer y solicita una revisión manual adjuntando una foto.",
  figureAlt: "Polygon Collosus DH9 azul vista en tres cuartos. Un círculo rojo marca la parte inferior del cuadro, bajo la caja del pedalier, donde está grabado el número de serie.",
  markerLabel: "Número de serie: bajo la caja del pedalier",
  /** Serie ficticia con el formato de la lista de Polygon (una letra + 8 dígitos); no corresponde a ninguna bicicleta. */
  exampleLabel: "Ejemplo de número de serie",
  exampleSerial: "A25012345",
  exampleNote: "Por lo general, una letra seguida de 8 números. Es solo un ejemplo de formato: ingresa el número de tu bicicleta.",
} as const;

export const FAQ = {
  title: "PREGUNTAS FRECUENTES",
  items: [
    {
      q: "¿Por qué se está realizando esta campaña de seguridad?",
      a: [
        "Se han recibido reportes relacionados con una posible falla estructural en determinados cuadros Polygon Collosus DH.",
        "Como medida preventiva, Polygon Bikes y Cross Mountain han iniciado esta campaña para identificar las unidades involucradas y reemplazar los cuadros afectados.",
      ],
    },
    {
      q: "¿Todas las Polygon Collosus DH están afectadas?",
      a: [
        "La campaña se está gestionando mediante los números de serie correspondientes a las unidades identificadas por Polygon Bikes.",
        "Ingresa el número de serie de tu bicicleta para verificarla.",
      ],
    },
    {
      q: "Mi bicicleta no tiene daños visibles. ¿Puedo seguir usándola?",
      a: ["Si tu número de serie corresponde a una unidad incluida en la campaña de seguridad, no debes utilizarla, aunque no presente daños visibles."],
    },
    {
      q: "¿Qué solución recibiré?",
      a: ["Las unidades afectadas recibirán el reemplazo del cuadro por una nueva versión proporcionada por Polygon Bikes. Para realizar el cambio, deberás enviarnos el cuadro afectado; nuestro equipo de Postventa te indicará cómo hacerlo."],
    },
    {
      q: "¿Tiene costo?",
      a: ["No. El reemplazo correspondiente a las unidades incluidas en esta campaña será realizado sin costo para el propietario."],
    },
    {
      q: "Compré mi bicicleta usada. ¿Puedo registrarla?",
      a: ["Sí. La campaña está asociada al número de serie de la bicicleta."],
    },
    {
      q: "No tengo la boleta original. ¿Puedo registrarme?",
      a: ["Sí. Puedes registrar tu bicicleta sin la boleta. Nuestro equipo de Postventa te indicará si se requiere algún antecedente adicional durante el proceso."],
    },
    {
      q: "Ya tuve una falla en mi cuadro",
      a: ["Deja de utilizar inmediatamente la bicicleta y registra tu caso indicando que existe daño."],
    },
    {
      q: "Tuve un accidente",
      a: ["Indícalo en el formulario y adjunta los antecedentes disponibles. Nuestro equipo de Postventa se pondrá en contacto contigo."],
    },
  ],
} as const;

export const CONTACT = {
  title: "¿NECESITAS AYUDA?",
  name: "Cross Mountain",
  channelsTitle: "Canales de contacto",
  /** Correo entregado por Cross Mountain (27-10-2026). La variable NEXT_PUBLIC_CONTACT_EMAIL, si se define, tiene prioridad. */
  defaultEmail: "contacto@crossmountain.cl",
  team: "Equipo de Postventa Polygon Chile",
  company: "Cross Mountain SpA",
  role: "Distribuidor Polygon Bikes en Chile",
  emailLabel: "Correo",
  whatsappLabel: "WhatsApp",
  hoursLabel: "Horario de atención",
  /** Se muestra cuando el dato aún no ha sido definido por Cross Mountain. NO inventar datos. */
  toDefine: "[POR DEFINIR]",
  pendingNotice: "Los canales de contacto se publicarán en breve.",
} as const;

export const FOOTER = {
  line1: "POLYGON BIKES × CROSS MOUNTAIN",
  line2: "COLLOSUS DH · AVISO DE SUSPENSIÓN DE USO — CHILE",
  lastUpdated: "Última actualización",
  links: {
    privacy: "Aviso de privacidad",
    recallInfo: "Información de la campaña",
    contact: "Contacto",
    crossMountain: "Cross Mountain",
    polygon: "Polygon Bikes",
  },
  legal: "Este sitio es el portal oficial de verificación y registro de la campaña de seguridad Polygon Collosus DH en Chile, operado por Cross Mountain SpA, distribuidor oficial de Polygon Bikes en Chile.",
} as const;

export const PRIVACY = {
  title: "AVISO DE PRIVACIDAD",
  intro: "Cross Mountain SpA recopila los datos de este formulario exclusivamente para gestionar la campaña de seguridad Polygon Collosus DH en Chile.",
  sections: [
    {
      h: "Qué datos recopilamos",
      p: "Nombre, RUT, correo electrónico, teléfono, región y ciudad; número de serie, modelo, talla, lugar y fecha aproximada de compra de la bicicleta; fotografías que adjuntes; y la información que entregues sobre el estado del cuadro.",
    },
    {
      h: "Para qué los usamos",
      p: "Para verificar si tu bicicleta está incluida en la campaña, contactarte, coordinar el reemplazo del cuadro, mantener registro del proceso y reportar el avance de la campaña a Polygon Bikes de forma agregada.",
    },
    {
      h: "Quién accede a ellos",
      p: "Solo el equipo de Postventa de Cross Mountain y, cuando sea necesario para el reemplazo, Polygon Bikes. No compartimos tus datos con terceros para fines comerciales ni publicitarios.",
    },
    {
      h: "Cuánto tiempo los conservamos",
      p: "Durante la vigencia de la campaña y el plazo necesario para cumplir obligaciones legales y de garantía. [POR DEFINIR: plazo de retención a confirmar por Cross Mountain]",
    },
    {
      h: "Tus derechos",
      p: "Puedes solicitar acceso, rectificación o eliminación de tus datos escribiendo a nuestro equipo de Postventa (canal de contacto indicado en este sitio).",
    },
  ],
  reviewNotice: "[POR DEFINIR: redacción final sujeta a revisión legal de Cross Mountain antes del lanzamiento]",
} as const;

/** Textos de correos. */
export const EMAIL = {
  customerSubject: "Confirmación de registro — Aviso de suspensión de uso Polygon Collosus DH",
  customerSubjectManualReview: "Solicitud de revisión recibida — Aviso de suspensión de uso Polygon Collosus DH",
  customerSubjectPending: "Registro recibido — Aviso de suspensión de uso Polygon Collosus DH",
  resultAffectedSubject: "IMPORTANTE: tu bicicleta está incluida en la campaña de seguridad — Polygon Collosus DH",
  resultNotIdentifiedSubject: "Resultado de verificación — Aviso de suspensión de uso Polygon Collosus DH",
  internalSubject: (caseId: string, high: boolean) => `${high ? "[ALTA PRIORIDAD] " : ""}Nuevo caso ${caseId} — Aviso de suspensión de uso Collosus DH`,
  /** Saluda solo con el primer nombre, con mayúscula inicial ("bruno eitel" → "Hola Bruno,"). */
  greeting: (name: string) => {
    const first = name.trim().split(/\s+/)[0] ?? "";
    return first ? `Hola ${first.charAt(0).toLocaleUpperCase("es-CL")}${first.slice(1)},` : "Hola,";
  },
  stopRiding: "NO UTILICES LA BICICLETA hasta que se haya completado el procedimiento de reemplazo.",
  caseIdLabel: "Número de caso",
  serialLabel: "Número de serie",
  nextSteps: "Nuestro equipo de Postventa revisará los antecedentes y se pondrá en contacto contigo para coordinar el reemplazo del cuadro.",
  nextStepsManualReview: "Nuestro equipo de Postventa revisará los antecedentes y se pondrá en contacto contigo con el resultado de la revisión.",
  nextStepsPending: "Una vez que Polygon Bikes confirme la base de números de serie, te notificaremos el resultado de la verificación y los pasos a seguir.",
  keepCaseId: "Guarda este número de caso para futuras consultas.",
  siteLink: "Más información en",
  signature: "Equipo de Postventa Polygon Chile\nCross Mountain SpA — Distribuidor Polygon Bikes en Chile",
  footer: "Este es un correo automático de la campaña de seguridad Polygon Collosus DH en Chile.",
} as const;

/**
 * Aviso directo a compradores y distribuidores (textos entregados por Cross Mountain, 27-10-2026).
 * Se envía uno por destinatario con scripts/enviar-aviso.ts; el enlace no se publica.
 */
export const OUTREACH = {
  signature: "Equipo Cross Mountain\nPolygon Bikes Chile",
  customer: {
    subject: "Aviso de suspensión de uso – Polygon Collosus DH",
    heading: "Verifica el número de serie de tu bicicleta",
    greeting: "Hola,",
    body1: "Te contactamos porque nuestros registros indican que compraste una bicicleta Polygon Collosus DH a través de Cross Mountain.",
    body2: "Polygon Bikes y Cross Mountain han iniciado una campaña de seguridad para determinadas unidades de este modelo.",
    body3: "Como medida preventiva, necesitamos que verifiques el número de serie de tu bicicleta antes de volver a utilizarla. Puedes hacerlo aquí:",
    body4: "El sistema verificará automáticamente tu número de serie con la base proporcionada por Polygon Bikes.",
    body5: "Si tu bicicleta corresponde a una de las unidades incluidas en esta campaña de seguridad, recibirás inmediatamente la instrucción de suspender su uso y se te solicitarán tus datos para que nuestro equipo de Postventa pueda contactarte y coordinar el reemplazo del cuadro sin costo.",
    important: "Te pedimos realizar esta verificación antes de volver a utilizar tu bicicleta.",
    body6: "Si tu unidad resulta afectada, no la utilices hasta completar el proceso de reemplazo coordinado por nuestro equipo.",
  },
  /**
   * Recordatorio automático (24 h) a quien consultó una serie afectada, dejó su correo y no registró caso
   * (27-10-2026, pedido de Cross Mountain). Usa los mismos textos del resultado "afectada" del sitio.
   */
  affectedReminder: {
    subject: "Recordatorio: no utilices tu bicicleta – Polygon Collosus DH",
    heading: "Tu bicicleta está incluida en la campaña de seguridad",
    greeting: "Hola,",
    body1: (serials: string) => `Consultaste en nuestro sitio el número de serie ${serials}, que corresponde a una unidad incluida en la campaña de seguridad Polygon Collosus DH.`,
    body2: "Aún no recibimos tu registro. Para coordinar el reemplazo del cuadro, ingresa nuevamente el número de serie y completa el formulario:",
    already: "Si ya completaste el registro, puedes ignorar este mensaje.",
  },
  /** Recordatorio con enlace personal (?r=código) a clientes que recibieron el aviso. */
  reminder: {
    subject: "Recordatorio: aviso de suspensión de uso – Polygon Collosus DH",
    heading: "Recordatorio: verifica el número de serie de tu bicicleta",
    greeting: "Hola,",
    body1: "Hace unos días te escribimos por la campaña de seguridad que Polygon Bikes y Cross Mountain iniciaron para determinadas unidades Polygon Collosus DH.",
    body2: "Si aún no lo has hecho, verifica el número de serie de tu bicicleta antes de volver a utilizarla. Este es tu enlace:",
    body3: "Si tu bicicleta corresponde a una de las unidades incluidas, el sistema te pedirá un correo de contacto, te indicará suspender su uso y te guiará para coordinar con nuestro equipo de Postventa el reemplazo del cuadro sin costo.",
    already: "Si ya verificaste tu número de serie y completaste el registro, o tu serie no está incluida, puedes ignorar este mensaje.",
  },
  distributor: {
    subject: "Aviso de suspensión de uso – Polygon Collosus DH",
    heading: "Campaña de seguridad Polygon Collosus DH",
    greeting: "Estimado distribuidor,",
    body1: "Te contactamos porque nuestros registros indican que has adquirido unidades Polygon Collosus DH a través de Cross Mountain.",
    body2: "Polygon Bikes y Cross Mountain han iniciado una campaña de seguridad para determinadas unidades de este modelo.",
    body3: "Hemos habilitado un sistema de verificación conectado directamente con la base de números de serie proporcionada por Polygon Bikes:",
    actionsTitle: "Necesitamos tu colaboración con las siguientes acciones:",
    action1: "1. Verificar todas las unidades Polygon Collosus DH que aún mantengas en stock ingresando su número de serie en la plataforma.",
    action2: "2. Contactar directamente a cada cliente al que hayas vendido una Polygon Collosus DH, por correo electrónico o WhatsApp, y pedirle que verifique su número de serie antes de volver a utilizar la bicicleta. Al final de este correo te dejamos un mensaje listo para enviar.",
    body4: "Si una unidad corresponde a esta campaña de seguridad, el sistema indicará inmediatamente la suspensión de su uso y solicitará los datos del propietario para que nuestro equipo de Postventa pueda gestionar directamente el reemplazo del cuadro.",
    stock: (email: string) => `Si tienes unidades afectadas actualmente en stock, suspende inmediatamente su venta y entrega y escríbenos a ${email} para coordinar los siguientes pasos.`,
    private:
      "Importante: esta comunicación se está realizando solo de forma directa a propietarios y distribuidores. Contacta a tus clientes de manera individual (correo o mensaje directo de WhatsApp). Te pedimos no publicar este enlace ni información relacionada con esta campaña en redes sociales, sitios web, estados de WhatsApp, grupos ni otros canales públicos.",
    body5: "Agradecemos tu colaboración para identificar rápidamente las unidades involucradas y gestionar los reemplazos de manera ordenada y segura.",
    forwardTitle: "Mensaje para enviar a tus clientes (correo o WhatsApp)",
    forward: (url: string, email: string) =>
      `Hola, te escribimos de [NOMBRE DE LA TIENDA]. Polygon Bikes y Cross Mountain iniciaron una campaña de seguridad para algunas unidades Polygon Collosus DH. Antes de volver a usar tu bicicleta, verifica su número de serie aquí: ${url} . Si tu unidad está incluida, el sistema te indicará los pasos para el reemplazo del cuadro sin costo. Dudas: ${email}`,
  },
} as const;

/** Etiquetas en español para estados técnicos (panel interno). */
/**
 * Seguimiento por correo a clientes con unidad afectada (29-10-2026, pedido de Cross Mountain):
 * aviso en cada cambio de etapa, novedad semanal si el caso no avanza y comunicados desde el panel.
 */
export const FOLLOW_UP = {
  /** Etapas del reemplazo que ve el cliente, en orden, con nombres para el cliente. */
  stages: [
    ["REGISTERED", "Registro recibido"],
    ["VALIDATED", "Registro validado"],
    ["CUSTOMER_CONTACTED", "Coordinación con Postventa"],
    ["REPLACEMENT_FRAME_ASSIGNED", "Cuadro de reemplazo asignado"],
    ["FRAME_IN_TRANSIT", "Cuadro en tránsito"],
    ["FRAME_RECEIVED", "Cuadro recibido"],
    ["SERVICE_SCHEDULED", "Servicio agendado"],
    ["REPLACED", "Reemplazo realizado"],
  ] as const,
  stagesTitle: "Etapas de tu caso",
  currentStageLabel: "Etapa actual",
  stage: {
    subject: (caseId: string) => `Tu caso ${caseId} avanzó – Polygon Collosus DH`,
    heading: "Tu caso avanzó a una nueva etapa",
    body: (stage: string) => `Tu caso de la campaña de seguridad Polygon Collosus DH avanzó a la etapa: ${stage}.`,
  },
  replaced: {
    subject: (caseId: string) => `Reemplazo realizado – caso ${caseId}`,
    heading: "El reemplazo de tu cuadro quedó registrado",
    body: "Nuestro equipo registró como realizado el reemplazo del cuadro de tu bicicleta. Gracias por tu paciencia durante esta campaña de seguridad.",
  },
  weekly: {
    subject: (caseId: string) => `Novedades de tu caso ${caseId} – Polygon Collosus DH`,
    heading: "Seguimos trabajando en tu caso",
    body: (stage: string) => `Tu caso sigue activo, en la etapa: ${stage}. Nuestro equipo de Postventa te contactará para coordinar los siguientes pasos.`,
  },
  broadcast: {
    heading: "Novedades de la campaña de seguridad",
  },
  nextContact: "Te escribiremos cada vez que tu caso avance. Si tienes dudas, responde este correo.",
  noCaseYet: "Si aún no registras tu bicicleta, ingresa el número de serie en nuestro sitio y completa el formulario:",
} as const;

export const STATUS_LABELS = {
  caseStatus: {
    REGISTERED: "Registrado",
    VALIDATED: "Validado",
    CUSTOMER_CONTACTED: "Cliente contactado",
    REPLACEMENT_FRAME_ASSIGNED: "Cuadro de reemplazo asignado",
    FRAME_IN_TRANSIT: "Cuadro en tránsito",
    FRAME_RECEIVED: "Cuadro recibido",
    SERVICE_SCHEDULED: "Servicio agendado",
    REPLACED: "Reemplazado",
    CLOSED: "Cerrado",
    MANUAL_REVIEW: "Revisión manual",
    INVALID_SERIAL: "Serie inválida",
    DUPLICATE_CASE: "Caso duplicado",
    CUSTOMER_UNREACHABLE: "Cliente no contactable",
  },
  verification: {
    AFFECTED: "Unidad afectada",
    REINFORCED: "No afectada (OK)",
    NOT_IDENTIFIED: "No identificada",
    UNVERIFIED: "No verificable",
    PENDING_DATABASE: "Pendiente (base no cargada)",
  },
  lookupResult: {
    AFFECTED: "Afectada",
    REINFORCED: "No afectada",
    NOT_IDENTIFIED: "No encontrada",
    INVALID: "Formato inválido",
    PENDING_DATABASE: "Pendiente (base no cargada)",
    RATE_LIMITED: "Bloqueada por límite",
  },
  requestType: {
    REPLACEMENT: "Reemplazo de cuadro",
    MANUAL_REVIEW: "Revisión manual",
    PENDING_DATABASE: "Registro interino",
  },
  priority: { NORMAL: "Normal", HIGH: "Alta" },
  model: { COLLOSUS_DH7: "Collosus DH7", COLLOSUS_DH9: "Collosus DH9", NOT_SURE: "No indicado" },
  size: { S: "S", M: "M", L: "L", XL: "XL", NOT_SURE: "No indicada" },
  tri: { YES: "Sí", NO: "No", NOT_SURE: "No está seguro/a" },
  fileKind: {
    SERIAL_PHOTO: "Foto del número de serie",
    BIKE_PHOTO: "Foto de la bicicleta",
    HEADTUBE_PHOTO: "Foto de la dirección",
    ADDITIONAL: "Foto adicional",
  },
  serialDatabase: { PENDING: "Pendiente (modo interino)", COMPLETE: "Cargada y validada" },
} as const;

export const COMMON = {
  skipToContent: "Ir al contenido principal",
  loading: "Cargando…",
  close: "Cerrar",
  yes: "Sí",
  no: "No",
  notFoundTitle: "PÁGINA NO ENCONTRADA",
  notFoundBody: "La página que buscas no existe. Vuelve al inicio para verificar tu bicicleta.",
  errorTitle: "OCURRIÓ UN ERROR",
  errorBody: "Ocurrió un problema inesperado. Inténtalo nuevamente en unos minutos.",
  retry: "Reintentar",
  backHome: "Volver al inicio",
} as const;

/** Textos adicionales del verificador (verificación humana / anti-abuso). */
export const RESULT_TURNSTILE = {
  title: "CONFIRMA QUE ERES UNA PERSONA",
  body: "Por seguridad, antes de continuar necesitamos una verificación rápida.",
  unavailableTitle: "VERIFICACIONES LIMITADAS TEMPORALMENTE",
  unavailableBody: "Por seguridad, hemos limitado temporalmente las verificaciones desde tu conexión. Espera unos minutos e inténtalo nuevamente, o contacta a nuestro equipo de Postventa.",
  failed: "No pudimos completar la verificación de seguridad. Inténtalo nuevamente.",
} as const;

/** Textos adicionales del flujo (enlaces secundarios, estados intermedios). */
export const FLOW = {
  manualFromInvalid: "¿El número aparece así en el cuadro? Solicita una verificación manual",
  verifiedSerialLabel: "Serie ingresada",
  serialEditableHint: "Corrige el número si es necesario, tal como aparece en el cuadro.",
  resultRegionLabel: "Resultado de la verificación",
  formRegionLabel: "Formulario de registro",
  successRegionLabel: "Confirmación de registro",
  stepsRegionLabel: "Pasos de la campaña",
  modelLabel: "Modelo",
  sizeLabel: "Talla",
  filesSelected: (n: number) => (n === 1 ? "1 archivo seleccionado" : `${n} archivos seleccionados`),
  noFileSelected: "Ningún archivo seleccionado",
  chooseFile: "Seleccionar archivo",
  chooseFiles: "Seleccionar archivos",
  formErrorsTitle: "Revisa los siguientes puntos:",
  privacyLinkText: "aviso de privacidad",
  externalLink: "(enlace externo)",
  devPageTitle: "Estados de la interfaz (solo desarrollo)",
  compact: {
    AFFECTED: "Unidad afectada · No utilices la bicicleta",
    PENDING_DATABASE: "Verificación pendiente",
    MANUAL_REVIEW: "Revisión manual",
    REINFORCED: "No afectada · Revisión de daño",
  },
} as const;

/** Modelos incluidos en la campaña (confirmados por Cross Mountain el 27-10-2026: Collosus DH7 y Collosus DH9). */
export const MODELS = {
  title: "MODELOS INCLUIDOS EN LA CAMPAÑA",
  intro: "La campaña abarca los modelos Polygon Collosus DH7 y Collosus DH9. La inclusión de cada unidad se confirma mediante su número de serie.",
  note: "Verifica el número de serie aunque tu bicicleta no presente daños visibles.",
  items: [
    {
      key: "dh7",
      name: "Collosus DH7",
      description: "Cuadro negro con logotipo dorado.",
      image: "/modelos/collosus-dh7.webp",
      alt: "Polygon Collosus DH7, bicicleta de descenso con cuadro negro y logotipo dorado",
    },
    {
      key: "dh9",
      name: "Collosus DH9",
      description: "Cuadro azul con logotipo dorado.",
      image: "/modelos/collosus-dh9.webp",
      alt: "Polygon Collosus DH9, bicicleta de descenso con cuadro azul y logotipo dorado",
    },
  ],
  photoPending: "Fotografía oficial pendiente",
} as const;

// ── Despacho del cuadro nuevo, devolución del cuadro dañado y rendición de gastos ──

/**
 * Dirección e instrucciones de devolución del cuadro dañado a Cross Mountain.
 * Confirmada por Cross Mountain el 07-12-2026.
 */
export const RETURN_ADDRESS = "Cross Mountain — Volcán Láscar 801, Bodega 2A, Pudahuel, Región Metropolitana";

/** Nombres visibles de los transportistas (correos y portal del cliente). */
export const SHIPPING_CARRIER_LABELS: Record<ShippingCarrier, string> = {
  STARKEN: "Starken",
  CHILEXPRESS: "Chilexpress",
  BLUE_EXPRESS: "Blue Express",
  FEDEX: "FedEx",
  CORREOS_CHILE: "Correos de Chile",
  OTHER: "Otro",
};

/** Categorías de gasto rendible (correos y portal del cliente). */
export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  FRAME_LABOR: "Mano de obra del taller (cambio de cuadro)",
  SHIPPING: "Envío / flete",
  FRAME_PROTECTOR: "Protector de cuadro",
  OTHER: "Otro",
};

/** Estados de la rendición tal como los ve el cliente. */
export const EXPENSE_CLAIM_STATUS_LABELS: Record<ExpenseClaimStatus, string> = {
  DRAFT: "En preparación",
  SUBMITTED: "Enviada a revisión",
  APPROVED: "Aprobada",
  PARTIALLY_APPROVED: "Aprobada parcialmente",
  REJECTED: "Rechazada",
  PAID: "Pagada",
};

/** Estado de revisión de cada gasto tal como lo ve el cliente. */
export const EXPENSE_ITEM_STATUS_LABELS: Record<ExpenseItemStatus, string> = {
  PENDING: "Pendiente de revisión",
  APPROVED: "Aprobado",
  REJECTED: "Rechazado",
};

/** Tipos de cuenta bancaria para la transferencia (la clave se guarda; el texto se muestra). */
export const BANK_ACCOUNT_TYPE_LABELS = {
  CORRIENTE: "Cuenta corriente",
  VISTA: "Cuenta vista",
  AHORRO: "Cuenta de ahorro",
  RUT: "Cuenta RUT",
} as const;

/** Mensajes de validación de gastos, datos de pago y envíos (portal del cliente y panel). */
export const EXPENSE_VALIDATION = {
  category: "Selecciona la categoría del gasto.",
  amount: "Ingresa un monto en pesos, sin decimales, entre $1 y $5.000.000.",
  description: "Describe brevemente el gasto (entre 3 y 300 caracteres).",
  provider: "Indica quién emitió el comprobante (taller, tienda o transportista).",
  documentDate: "Ingresa la fecha del comprobante.",
  documentDateFuture: "La fecha no puede ser posterior a hoy.",
  receiptInCustomerName: "Debes declarar que la boleta o factura está emitida a tu nombre.",
  carrier: "Selecciona el transportista.",
  carrierOther: "Indica el nombre del transportista.",
  tracking: "Ingresa el número de seguimiento.",
  shippedAt: "Ingresa la fecha de envío.",
  cost: "Ingresa un monto en pesos, sin decimales (máximo $5.000.000).",
  payeeName: "Ingresa el nombre del titular de la cuenta.",
  payeeRut: "Ingresa un RUT válido del titular (ej.: 12.345.678-9).",
  bankName: "Indica el banco.",
  bankAccountType: "Selecciona el tipo de cuenta.",
  bankAccountNumber: "Ingresa el número de cuenta: solo números, entre 4 y 30 dígitos.",
  comment: "El comentario no puede superar 500 caracteres.",
  limit: "Ingresa un monto entero en pesos (0 o más) o deja el campo vacío.",
} as const;

/** Reglas de la rendición y de los envíos que el sistema rechaza (mensajes en español). */
export const EXPENSE_ERRORS = {
  notDraft: "La rendición ya fue enviada: no se pueden modificar sus gastos.",
  categoryNotAllowed: "Esta categoría de gasto no está habilitada para tu caso.",
  itemNotFound: "No encontramos el gasto indicado.",
  itemFromReturn: "Este gasto se creó con la devolución del cuadro dañado: se actualiza al registrar nuevamente la devolución.",
  noItems: "Agrega al menos un gasto antes de enviar la rendición.",
  claimNotFound: "No encontramos la rendición de gastos.",
  notSubmitted: "La rendición no está en revisión.",
  overAmount: "El monto aprobado no puede superar el monto rendido.",
  overLimit: (category: string, limit: string, available: string) =>
    `El monto aprobado supera el tope de la categoría ${category} (${limit} por caso; disponible: ${available}).`,
  approvedOverLimit: (category: string, approved: string, limit: string) =>
    `Lo aprobado en ${category} (${approved}) supera el tope vigente (${limit} por caso): ajusta la revisión antes de finalizar.`,
  returnLocked: "Tu rendición ya fue enviada; contáctanos para corregir la devolución.",
  limitUndefined: "La categoría no tiene tope definido: no se puede aprobar todavía.",
  pendingItems: "Quedan gastos sin revisar: aprueba o rechaza cada uno antes de finalizar.",
  notApproved: "Solo se puede marcar como pagada una rendición aprobada.",
  paymentReference: "Ingresa la referencia de la transferencia.",
  returnNote: "Indica al cliente qué debe corregir.",
  noOutbound: "Aún no registramos el despacho de tu cuadro nuevo.",
  returnAlreadyReceived: "Ya recibimos el cuadro dañado: la devolución no se puede modificar.",
  noReturn: "El cliente aún no registra la devolución del cuadro dañado.",
} as const;

/** Textos de los correos de despacho, enlace personal, devolución y rendición de gastos. */
export const CASE_PORTAL_EMAIL = {
  carrierLabel: "Transportista",
  trackingLabel: "Número de seguimiento",
  shippedAtLabel: "Fecha de despacho",
  returnShippedAtLabel: "Fecha de envío",
  declaredCostLabel: "Monto pagado por el envío",
  portalButton: "Ir a mi caso",
  portalExpires: (date: string) => `Este enlace es personal y vence el ${date}. Para ingresar te pediremos tu RUT. No lo compartas.`,
  receiptsInName: "Todas las boletas y facturas deben estar emitidas a tu nombre. No podremos reembolsar comprobantes a nombre de otra persona.",
  limitsTitle: "Topes de reembolso por caso",
  limitsToDefine: "[POR DEFINIR]",
  limitsNote: "Las categorías con tope por definir aún no se pueden rendir: te avisaremos cuando estén disponibles.",
  dispatched: {
    subject: (caseId: string) => `Despachamos tu cuadro de reemplazo – caso ${caseId}`,
    heading: "Tu cuadro de reemplazo va en camino",
    body: "Despachamos el cuadro de reemplazo de tu bicicleta. Estos son los datos del envío:",
    returnTitle: "Devolución del cuadro dañado",
    returnBody:
      "Una vez realizado el cambio de cuadro, debes devolver el cuadro dañado a Cross Mountain para su destrucción. Paga el envío y guarda el comprobante: puedes rendirlo como gasto de envío.",
    returnAddressLabel: "Dirección e instrucciones de devolución",
    portalIntro:
      "En tu enlace personal puedes registrar la devolución del cuadro dañado (transportista, número de seguimiento y foto o PDF del comprobante de envío) y rendir los gastos asociados al cambio de cuadro:",
  },
  portalLink: {
    subject: (caseId: string) => `Tu enlace personal del caso ${caseId} – Polygon Collosus DH`,
    heading: "Tu enlace personal",
    body: "Te enviamos tu enlace personal para registrar la devolución del cuadro dañado y rendir los gastos asociados al cambio de cuadro. Los enlaces enviados anteriormente dejan de funcionar.",
    notRequested: "Si no esperabas este correo, respóndelo para avisarnos.",
  },
  returnRegistered: {
    subject: (caseId: string) => `Registramos la devolución del cuadro dañado – caso ${caseId}`,
    heading: "Registramos tu devolución",
    body: "Recibimos los datos de envío del cuadro dañado. Te avisaremos cuando llegue a Cross Mountain.",
    shippingItem: (amount: string) => `Agregamos el envío a tu rendición de gastos por ${amount}. Revisa y envía tu rendición desde tu enlace personal.`,
    internalSubject: (caseId: string) => `Devolución registrada · ${caseId}`,
    internalBody: "El cliente registró el envío del cuadro dañado. Cuando llegue, márcalo como recibido en el panel: el caso se cerrará automáticamente.",
  },
  returnReceived: {
    subject: (caseId: string) => `Recibimos tu cuadro dañado – caso ${caseId}`,
    heading: "Recibimos el cuadro dañado",
    body: "Recibimos en Cross Mountain el cuadro dañado que nos enviaste; será destruido según el procedimiento de la campaña. Con esto cerramos tu caso.",
    claimContinues: "Si tienes una rendición de gastos en curso, la seguiremos gestionando: el cierre del caso no la detiene.",
  },
  expenseSubmitted: {
    subject: (caseId: string) => `Recibimos tu rendición de gastos – caso ${caseId}`,
    heading: "Recibimos tu rendición de gastos",
    body: "Nuestro equipo revisará cada comprobante y te informaremos el resultado por correo.",
    itemsTitle: "Gastos rendidos",
    itemsCountLabel: "Gastos",
    claimedLabel: "Total rendido",
    accountLabel: "Cuenta de destino",
    internalSubject: (caseId: string) => `Rendición de gastos enviada · ${caseId}`,
    internalBody: "El cliente envió su rendición de gastos. Revisa cada comprobante (debe estar a nombre del cliente) y finaliza la revisión en el panel.",
    payeeDiffers: "El titular de la cuenta no es el cliente del caso: revisa antes de aprobar.",
  },
  expenseResult: {
    subject: (caseId: string) => `Resultado de tu rendición de gastos – caso ${caseId}`,
    heading: "Revisamos tu rendición de gastos",
    approved: "Aprobamos tu rendición de gastos.",
    partial: "Aprobamos parcialmente tu rendición de gastos. Abajo verás el detalle de cada gasto.",
    rejected: "No pudimos aprobar los gastos de tu rendición. Abajo verás el motivo de cada uno.",
    statusLabel: "Estado de la rendición",
    claimedLabel: "Total rendido",
    approvedLabel: "Total aprobado",
    itemsTitle: "Detalle de los gastos",
    noteTitle: "Comentario de Postventa",
    transferNext: (account: string) => `Realizaremos la transferencia a la cuenta ${account} y te avisaremos cuando esté hecha.`,
    returnedSubject: (caseId: string) => `Tu rendición de gastos necesita correcciones – caso ${caseId}`,
    returnedHeading: "Revisa tu rendición de gastos",
    returned:
      "Revisamos tu rendición de gastos y necesitamos que corrijas algunos datos antes de continuar. Ingresa con el enlace personal que te enviamos, haz los cambios y vuelve a enviarla.",
  },
  expensePaid: {
    subject: (caseId: string) => `Transferimos el reembolso de tus gastos – caso ${caseId}`,
    heading: "Transferimos tu reembolso",
    body: "Realizamos la transferencia del reembolso de tu rendición de gastos.",
    amountLabel: "Monto transferido",
    accountLabel: "Cuenta de destino",
    paidAtLabel: "Fecha de pago",
    referenceLabel: "Referencia de la transferencia",
  },
  /** Filas del despacho en el correo de cambio de etapa. */
  followUpCarrierLabel: "Transportista del despacho",
  followUpTrackingLabel: "Número de seguimiento",
  internalCaseButton: "Ver caso",
} as const;
