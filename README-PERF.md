# README-PERF — Code splitting del bundle principal

Fecha: 2026-12-01 · Build: Node 20.18.1 · `npm run build` (Vite 7) · build OK en ~14 s

## Qué se lazy-cargó (React.lazy + Suspense)

1. **App.jsx**
   - Rutas públicas y pantallas fuera del flujo autenticado: `LandingPage`, `PublicBooking`, `LandingPRA`, `LandingCariogram`, `LandingLaboratorios`, `PrivacyPolicy`.
   - Modales condicionales: `AddItemModal`, `LoadPackModal`, `OnboardingModal` (render condicional `modal === 'x' && <Suspense><Comp/></Suspense>`), `ImportPatientsModal` y `WelcomeTour` (siempre montados, envueltos en un `Suspense fallback={null}`).
   - `generatePDF` pasó de import estático a **import dinámico dentro del callback** (`await import('./utils/pdfGenerator')` en `handleGeneratePDF`, que ya era async-compatible): jsPDF/html2canvas ya no pesan en el arranque.
   - `LabDashboard` ya era lazy (no cambió).
2. **PatientWorkspace.jsx**: las 16 pestañas de la ficha (`PatientPersonalTab`, `PatientAnamnesisTab`, `OdontogramTab`, `PerioTab`, `PatientEvolutionTab`, `PatientConsentTab`, `PatientImagesTab`, `ActiveQuotesTab`, `PRATab`, `CariogramTab`, `OrthodonticsTrackingTab`, `ImplantologyTrackingTab`, `EndodonticsTrackingTab`, `DSDTab`, `PatientSummaryTab`, `AlertasMedicas`) van lazy con **un solo Suspense compartido** en el contenedor de contenido (`fallback={<FormSkeleton />}`). El panel lateral de evolución y `AlertasMedicas` (fuera del contenedor) tienen boundaries propias con `fallback={null}`.
3. **UIComponents.jsx**: `SimpleLineChart` dejó de importar recharts directamente; ahora es un wrapper sobre `MiniChart` (`lazy(() => import('./MiniChart'))` + `Suspense`). El gráfico vive en `src/components/MiniChart.jsx` (nuevo), y recharts sale del bundle inicial (solo `DashboardView` lo usa, vía `AuthScreen` y demás en el main).
4. **SystemModals.jsx: NO tocado.** Los exports `PrivateImage`, `TermsScreen`, `PatientSelect` y `AuthScreen` quedan intactos para no romper a sus consumidores.

## Antes / después (chunk principal, sin gzip)

| Métrica | Antes | Después | Delta |
|---|---|---|---|
| `index-*.js` (main) | 2.432,45 kB | **592,20 kB** | **−1.840,25 kB (−75,7 %)** |
| Objetivo < 1,5 MB | — | Cumplido (0,59 MB) | — |

Medición exacta: baseline `index-BOSCNbfg.js` = 2.432.446 bytes; final `index-CL471eZs.js` = 592,20 kB.

## Chunks nuevos más pesados (top 8 relevantes)

| Chunk | Tamaño | gzip |
|---|---|---|
| pdfGenerator (jsPDF) | 441,26 kB | 144,22 kB |
| xlsx (ImportPatients) | 424,38 kB | 141,59 kB |
| AddItemModal | 383,92 kB | 113,69 kB |
| MiniChart (recharts) | 350,22 kB | 104,58 kB |
| html2canvas.esm | 201,04 kB | 47,43 kB |
| index.es (jspdf) | 158,63 kB | 52,93 kB |
| WelcomeTour (react-joyride) | 78,58 kB | 26,98 kB |
| PerioTab | 34,80 kB | 11,65 kB |

`PatientWorkspace` bajó de 268 kB a 23,31 kB: ahora es solo el shell de la ficha; cada pestaña es su propio chunk.

## Riesgos y notas

- **Delay la primera vez**: abrir por primera vez un modal/pestaña lazy descarga su chunk (xlsx ~424 kB, recharts ~350 kB, jsPDF ~441 kB). En 3G puede sentirse ~1 s; las siguientes veces es cache. El fallback de pestañas (`FormSkeleton`) evita el flash vacío; los modales usan `fallback={null}`.
- **PWA/Service worker**: el precache de `vite-plugin-pwa` incluye los 103 assets (3.463 kB totales), así que en usuarios recurrentes el "primer delay" desaparece tras la primera visita. `maximumFileSizeToCacheInBytes` ya está en 5 MB.
- Si un modal lazy tarda en condiciones de red mala, se puede migrar el fallback a un placeholder del propio modal.

## Fix #310 (incluido en esta tanda)

**Síntoma**: error "Rendered more hooks than during the previous render" en la reserva pública.

**Causa**: en `PublicBooking.jsx` el `useEffect` de `checkPaymentStatus` estaba declarado **después** del early return `if (loading) return ...`. En el primer render `loading === true` y React solo registra 1 hook; al terminar la carga, el render registra el hook extra, cambiando el orden/número de hooks entre renders (violación de las reglas de hooks → crash).

**Fix**: el `useEffect` se movió arriba del early return, junto al `useEffect` de `fetchClinicData` (~línea 38), con comentario explicativo. Comportamiento sin cambios: solo orden de declaración.
