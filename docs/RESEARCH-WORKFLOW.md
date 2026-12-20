# Protocolo de investigación previa para funciones complejas

**Regla:** ninguna función que toque decisiones clínicas, dinero, IA, imágenes 3D/CAD,
integraciones externas o datos sensibles se implementa directamente. Primero se investiga,
se sintetiza la evidencia y se diseña el workflow; luego se implementa y se verifica.

## Cuándo aplica

- Flujos clínicos nuevos o rediseños (DSD, periodontograma, planificación, consentimientos).
- Cobros, boletas, SII, suscripciones, conciliación y comisiones.
- IA/voz/bots, automatizaciones y decisiones con impacto en pacientes.
- DICOM/STL 3D, CAD/CAM, interoperabilidad y almacenamiento clínico.
- Cualquier integración con un proveedor externo.

## Secuencia obligatoria

1. **Brief de investigación**
   - Pregunta de producto, alcance, no-objetivos, riesgos y decisión que hay que tomar.
   - Quién investiga: un agente dedicado, separado de quien implementa.
2. **Investigación**
   - Priorizar fuentes primarias: papers revisados por pares (PubMed/PMC), guías de
     sociedades científicas, documentación oficial del proveedor/regulador.
   - Complementar con documentación técnica oficial; usar blogs/vendor marketing solo
     como contexto, nunca como única evidencia.
   - Para cada afirmación relevante: fuente, fecha de consulta, nivel de evidencia
     (revisión sistemática/ensayo/consenso/opinión) y limitaciones.
3. **Síntesis y diseño**
   - Flujo paso a paso (quién hace qué, en qué orden, con qué datos y validaciones).
   - Requisitos funcionales, datos que se guardan, reglas de privacidad/consentimiento,
     criterios de aceptación y casos límite.
   - Mapa de lo que ya existe en la app vs. lo que falta; no reinventar.
   - Riesgos, decisiones abiertas y qué NO se promete.
4. **Revisión humana**
   - El usuario valida alcance y decisiones clínicas/legales/comerciales.
   - Si no hay respuesta, se avanza solo en partes técnicas reversibles y se deja
     explícito qué supuestos se tomaron.
5. **Implementación y verificación**
   - Cambios acotados, pruebas unitarias/estáticas, build; prueba manual en preview
     para flujos clínicos o de dinero (no basta el build).
   - Documentar hallazgos y fuentes en el handoff.

## Entregable de investigación

- Resumen ejecutivo y recomendación.
- Workflow recomendado y variantes descartadas.
- Tabla de fuentes con URL/fecha y nivel de evidencia.
- Brechas y riesgos; decisiones que requieren al usuario.
- Lista de mejoras inmediatas vs. backlog (con prioridad e impacto).

## Investigaciones activas (19-12-2026)

1. **DSD 2D/3D:** protocolo clínico y fotográfico, parámetros estéticos, pasos guiados,
   simulación fidedigna, consentimiento de imágenes faciales y estándar CAD/CAM futuro.
2. **Cobro MercadoPago por admin:** link/QR, preferencias, OAuth de vendedor, webhooks,
   conciliación de CxC, cuotas propias, reembolsos/cancelaciones y SII como fase posterior.

Los informes quedan en `analysis/research-dsd-workflow.md` y
`analysis/research-mercadopago-cxc.md` antes de escribir código de esas funciones.
