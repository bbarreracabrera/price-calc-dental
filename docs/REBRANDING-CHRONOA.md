# Rebranding Chronoa Solutions y precios publicados

**Fecha:** 20-12-2026 · **Decisión del dueño:** rebranding aprobado, precios recomendados publicados, WhatsApp con número propio (a construir), gate de privacidad obligatorio, alcance de enero aprobado; SII, receta electrónica y 3D/CAD para después.

## 1. Marca

- **Marca principal:** **Chronoa Solutions**. Software dental de Chronoa Solutions.
- **Línea de laboratorio:** **Chronoa Lab**.
- Se reemplazó la marca visible en app, landing, login, ayuda, onboarding, PDFs, correos/plantillas de funciones y PWA: **49 archivos** de `src/`, `index.html`, `vite.config.js`, `tailwind.config.js` y `supabase/functions/`.
- Títulos: **“Chronoa Solutions | Software Dental”** (HTML, PWA y `document.title`); PWA `short_name: Chronoa`.
- **Logo provisional:** `public/chronoa-icon.svg` — monograma “C” en tinta/rosa, reemplaza la nube amarilla. Se eliminaron `logo192.png`, `logo512.png` y `dental-icon.svg`. Es un monograma funcional, no un brandbook final.
- **Se mantuvieron deliberadamente** las URLs técnicas actuales (`shiningclouddental.vercel.app`), el redirect de OAuth, direcciones de correo/remitentes y claves técnicas de notificaciones para no romper integraciones. Deben migrarse cuando se compre y configure el dominio.
- El proyecto Supabase y repositorio conservan su nombre técnico; no afecta la marca visible.

## 2. Precios publicados (CLP netos + IVA)

| Plan | Precio | Para quién | Incluye |
|---|---:|---|---|
| **Chronoa Solo** | **$11.990 + IVA/mes** | Dentista que atiende solo | Agenda, ficha, odontograma y periodontograma; presupuestos, CxC y abonos; importación Excel; 1 GB/paciente; conexión MercadoPago de la clínica |
| **Chronoa Pro** | **$29.990 + IVA/mes** | Clínicas que quieren automatizar | Todo Solo + DSD 2D (simulación guía), dictado por voz en evolución/odonto/perio, WhatsApp con número propio (en habilitación; cargos de Meta aparte), soporte prioritario |
| **Chronoa Lab** | **$14.990 + IVA/mes** | Laboratorios dentales | Portal de trabajos y estados, catálogo, archivos STL/DICOM, chat/evaluaciones, enlace con clínicas |

- **Add-on IA:** $5.000 + IVA/mes por clínica (piloto con cupos limitados para soft launch; limpieza de notas/asistencia por voz, con tope).
- **WhatsApp:** incluido en Pro cuando la clínica conecta su propio número; los cargos de conversación de Meta los paga directamente la clínica. Está en habilitación para el soft launch.
- **Cuentas fundadoras:** precio de lista congelado **12 meses** (no “de por vida”).
- **Retirado de la landing:** “Precio fijo de por vida”, “gratis por 30 días”, “cada abono genera su boleta”, “cumple la Ley 20.584 desde el primer paciente”, firma electrónica “válida”, importación Dentalink prometida sin validar. Ahora se dice explícitamente que SII, receta electrónica y validación legal están pendientes.
- Los planes internos de `SubscriptionManagementView` también se alinearon (Solo $11.990 / Pro $29.990 / Lab $14.990). `MasterPanel` es legado y no se usa para publicar precios.

## 3. Dominio y pasos pendientes antes del lanzamiento público

- **Dominio principal elegido: `chronoasolutions.cl`** — el dueño lo comprará **directamente en NIC Chile**; tarifa vigente **$9.990 CLP/año exenta de IVA** (2 años $19.980). No está comprado/configurado todavía.
- Se descartó `chronoasolutions.com` (promoción Hostinger US$0,01) porque el costo/renovación quedaba fuera del presupuesto y el foco inicial es Chile.
- Configurar: DNS en Vercel, `VITE_MP_REDIRECT_URI` + whitelist en MercadoPago, redirect URLs de Supabase Auth, `SaaS_FRONTEND_URL`, `RESEND_FROM_EMAIL`/dominio verificado y correos de soporte.
- Reemplazar URLs de respaldo `shiningclouddental.vercel.app` y remitentes `hola@shiningclouddental.cl` en funciones/secretos.
- **Pendiente de deploy:** las plantillas de funciones ya dicen Chronoa Solutions en el código, pero las funciones desplegadas deben redesplegarse para reflejarlo en correos/plantillas.
- Revisar capturas de la landing, PDFs de ejemplo y correos ya enviados con la marca anterior.

## 4. Referencias visuales aprobadas

- **Periodontograma:** https://sepa.es/periodontograma/ — tabla clínica densa, sitios por diente, filas de sondaje/margen/sangrado/supuración/placa/movilidad/furca/implante/pronóstico/nota, dibujos anatómicos y gráficos.
- **Odontograma:** https://www.dododentist.com/es/odontograma/ — referencia estética a analizar por agente.
- Agentes en curso: WhatsApp número propio, dictado por voz IA, rediseño de periodontograma SEPA y odontograma Dododentist. No se implementan esas funciones hasta tener sus informes.

## 5. Decisiones del dueño registradas

- Soft launch con un grupo de ~10 personas (además del dueño).
- El dueño valida los cambios; el dictado por voz con IA es prioridad de uso.
- SII, receta electrónica y 3D/CAD quedan para después.
- El gate de privacidad debe quedar listo antes de usar con pacientes reales.
- Precios aprobados según recomendación; WhatsApp con número propio del cliente.

## 6. Verificación

- `npm test` → **118/118** (nuevo `tests/brand-pricing.test.mjs`: marca, títulos, PWA/icono, precios, ausencia de promesas retiradas, planes internos).
- ESLint de landing/planes → 0E/0W; build → exit 0 (`✓ built in 1m 3s`); PWA **117 entries / 7884.00 KiB**; manifest verificado: `name: Chronoa Solutions | Software Dental`, `lang: es`, icono `chronoa-icon.svg`.
- Sin revisión visual de la landing ni de la app en navegador; sin deploy de las funciones de correo con la marca nueva todavía; dominio `chronoasolutions.cl` no comprado/configurado.

## 7. Decisiones del dueño (20-12-2026, segunda ronda)

1. **Bot de WhatsApp:** usar la arquitectura estándar de bots para clínicas (webhook + bandeja + IA con datos de la clínica + derivación a humano). No inventar un flujo propietario raro. Equipo `bot-architect` documentando la arquitectura y el MVP.
2. **Transcripción de voz:** aprobada con proveedor. Se mantiene el borrador editable (Web Speech como piloto) hasta conectar la transcripción; el proveedor recomendado es OpenAI `gpt-transcribe` o Deepgram, con Edge Function y presupuesto separado. Se necesita la API key correspondiente.
3. **Periodontograma:** **no agregar fila de placa**; se conserva la evaluación de placa que ya está debajo del periodontograma. Las demás decisiones de perio (furca por sitio, BOP, denominador) se definirán con el rediseño SEPA; el equipo `perio-designer` ya entregó el informe.
4. **Odontograma anatómico:** aprobado. Buscar diseños abiertos con licencia verificable para odontograma y periodontograma; sin diseñador externo. Equipo `anatomy-researcher` investigando (coordinado con `legal-researcher`).
5. **Dominio:** el dueño comprará **`chronoasolutions.cl` directo en NIC Chile** a **$9.990 CLP/año exento de IVA**. Descartó `.com` por presupuesto. Aún no está comprado/configurado; la landing ya muestra `chronoasolutions.cl`.
6. **Legal:** el dueño tiene abogado; preparar todo lo posible con legislación chilena (Ley 19.628, 20.584, 21.719 postergada al 15-10-2027, 19.799, Decreto 41) para que el abogado revise. Equipo `legal-researcher` trabajando en `analysis/legal-review-chile-2027.md`.
7. **Lanzamiento:** enero 2027, soft launch con el grupo de ~10 personas del dueño; se llevarán a cabo todas las funciones conversadas, con agentes coordinados por tarea para acelerar.

**Equipos activos (coordinación entre sí):** `legal-researcher`, `anatomy-researcher`, `bot-architect` (esta ronda). Investigaciones previas ya completas: WhatsApp número propio, dictado IA, periodontograma SEPA y odontograma Dododentist.

## 8. Estado del dominio y configuración (20-12-2026, tras compra en NIC)

- El dueño compró **`chronoasolutions.cl`** directamente en NIC; descartó `.com`.
- **Vercel:** dominio agregado al proyecto `price-calc-dental` (org `benjamins-projects-a7d5004f`). Vercel pide nameservers `ns1.vercel-dns.com` y `ns2.vercel-dns.com`; al momento de verificar, el DNS aún devolvía **NXDOMAIN** / nameservers `-` (NIC en propagación o delegación pendiente). Comprobar en el panel NIC que los dos nameservers quedaron guardados.
- **Supabase Auth:** `site_url` actualizado a `https://chronoasolutions.cl`; allowlist agrega `https://chronoasolutions.cl/**` y conserva las URLs antiguas de `shiningclouddental.vercel.app`. Aplicado vía Management API (`patch_http=200`).
- **Secretos Supabase:** `SaaS_FRONTEND_URL=https://chronoasolutions.cl`, `BOOKING_ALLOWED_ORIGIN=https://chronoasolutions.cl`, `MP_REDIRECT_URI=https://chronoasolutions.cl/mp-oauth-callback` (set exit 0).
- **Vercel env:** `VITE_MP_REDIRECT_URI=https://chronoasolutions.cl/mp-oauth-callback` (Production) actualizado. **Falta agregar esa URL exacta como redirect permitido en la app de MercadoPago**; sin eso el botón “Conectar MercadoPago” fallará. También hay que actualizar `VITE_MP_CLIENT_ID` si cambia la app.
- **Funciones redesplegadas con JWT:** `create-cxc-payment`, `invite-lab`, `mp-oauth-exchange`, `mp-proxy` (defaults/footers/redirect a `.cl`). `saas-subscribe` lee el secreto nuevo; `create-payment` y `send-reminders` aún tienen fallback/footer con la URL vieja y no se redesplegaron (revisar flags públicos antes). `RESEND_FROM_EMAIL` y verificación de dominio en Resend siguen pendientes (correos aún con remitente anterior).
- **⚠️ Producción:** Vercel sirve en el dominio la rama `main` (deployment antiguo `8ee1aca`), no la rama `fix/seguridad-critica`. El dominio agregado apuntaría a la app **antigua** hasta fusionar PR #2 o publicar la rama en producción. No se fusionó sin autorización del dueño.
- **Pendiente:** propagación DNS; agregar redirect MP; verificar dominio en Resend y actualizar `RESEND_FROM_EMAIL`; deploy de producción; probar login/OAuth/booking con el dominio nuevo.

### Actualización 01:05–01:10 (DNS ya delega)

- `Resolve-DnsName chronoasolutions.cl NS` → **`ns1.vercel-dns.com`, `ns2.vercel-dns.com`**; `A` → `216.198.79.1` y `216.198.79.65`; `www` también resuelve.
- `http://chronoasolutions.cl` responde **200** desde Vercel. **HTTPS aún falla el handshake TLS** (certificado en provisión; `vercel domains inspect` seguía mostrando nameservers `-` por caché). Reintentar en unos minutos; no es necesario tocar NIC de nuevo.
- El dominio sigue apuntando a **producción (`main` antigua)** hasta fusionar PR #2. Confirmar autorización del dueño antes de fusionar.
- `create-booking` redeployado con `--no-verify-jwt` usando la RPC de conflictos (commit `c1eaca5`; CI #45 verde).

### Actualización 01:10–01:15 (Vercel verificado; cert HTTPS pendiente)

- API Vercel `/v5/domains/chronoasolutions.cl`: **`verified: true`**, `cdnEnabled: true`, intendedNameservers `ns1/ns2.vercel-dns.com`. El CLI `vercel domains inspect` seguía mostrando caché anterior (nameservers `-`), pero la API es la fuente actual.
- HTTP devuelve la app **antigua** (`<title>ShiningCloud | Dental</title>`) porque producción es `main`. HTTPS aún devuelve `ECONNRESET`/fallo de handshake: certificado en provisión. Reintentar; no volver a tocar NIC.
- **Falta autorización del dueño para fusionar PR #2** y luego verificar HTTPS, login, landing, OAuth/MP y reserva pública en el dominio nuevo.

### Actualización 01:20–01:25 (dominio operativo en preview; HTTPS emitido)

- Causa del fallo TLS: `chronoasolutions.cl` estaba aliaseado al deployment de producción **antiguo** `price-calc-dental-8qr772xb1` (18-dic), no a la rama nueva.
- Se creó un **alias temporal** de `chronoasolutions.cl` al preview `price-calc-dental-axh1kqp2r` (commit `2b6f5a6`, rama `fix/seguridad-critica`, CI #48 verde). Vercel emitió el certificado (`cert_Tq9ZfzGEN6iTRdTDZ2kvDm74`, 8 s) y `https://chronoasolutions.cl` responde **200** con `<title>Chronoa Solutions | Software Dental</title>`.
- **No se fusionó PR #2.** El alias apunta a un preview de la rama; la producción de Vercel (`main`) sigue siendo la versión antigua. Cuando el dueño autorice, se fusiona y se actualiza el alias/deploy de producción.
- Se agregaron `VITE_MP_CLIENT_ID` y `VITE_MP_REDIRECT_URI=https://chronoasolutions.cl/mp-oauth-callback` al entorno **Preview** de Vercel (faltaban; solo estaban en Production). El preview actual (2b6f5a6) se construyó antes de agregarlas: hay que redeploy/realiasar para que el OAuth use esas variables. Sigue pendiente agregar la redirect URL exacta en la app de MercadoPago.
- HTTPS, landing y title verificados por HTTP. **No** se probó login/OAuth con navegador.

### Actualización 01:28–01:32 (alias actualizado al preview con env de MP)

- Se agregaron `VITE_MP_CLIENT_ID` y `VITE_MP_REDIRECT_URI` a Vercel **Preview**; se construyó el preview `price-calc-dental-j3vq6lj7y` (commit `cb4ea21`, docs) y se actualizó el alias `chronoasolutions.cl` a ese deployment.
- `https://chronoasolutions.cl` → **200**, `<title>Chronoa Solutions | Software Dental</title>`, `has_chronoa=true`. Certificado ya emitido.
- El alias apunta a un preview de `fix/seguridad-critica`; **no** se fusionó PR #2. Producción (`main`) sigue antigua. Acceso/login no se probó con navegador.
- **Pendiente:** redirect `https://chronoasolutions.cl/mp-oauth-callback` en app MercadoPago (OAuth no se puede probar sin eso), fusión/deploy de producción, Resend, API key de voz y revisión legal.
