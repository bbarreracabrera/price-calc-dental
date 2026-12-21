import { useEffect, useRef, useState } from 'react';
import { Menu, X, Check, Plus, Layers, Wallet, CalendarDays, Download, MessageSquare, Star, ArrowRight, FlaskConical } from 'lucide-react';
import ScreenShot, { FichaMock, PerioMock, StlMock } from './ScreenShot';

// ============================================================================
// LANDING PAGE
// ----------------------------------------------------------------------------
// Actualización de contenido: la landing anterior describía una versión
// temprana del producto. Esta versión muestra los puntos fuertes REALES que
// hoy existen en la app (todo verificado en el código, nada es promesa):
//
//   · Ficha clínica completa: odontograma anatómico con modo pincel,
//     periodontograma con 6 sitios por diente, gráficos SEPA y O'Leary,
//     historial comparado con diff visible y PDFs con folio + hash.
//   · Dictado por voz en español chileno (odontograma y periodontograma,
//     validación FDI, lexicón dental local, "deshacer", modo estricto).
//   · Visor DICOM/CBCT con MPR y visor STL con secciones y mediciones,
//     ambos dentro de la ficha del paciente.
//   · Importación desde Excel/CSV con perfiles Dentalink, Clinic Cloud,
//     Reservo y AgendaPro; dedupe y reporte de errores.
//   · Agenda pública por clínica (publicSlug) con notificaciones realtime.
//   · Plan de tratamiento con piezas FDI, estados y abonos con saldo en PDF.
//   · Caja: honorarios sobre histórico completo, boletas por abono, XLSX.
//   · Pagos con Mercado Pago (pago previo opcional, reintentos, expiración).
//   · Chronoa Lab: plan gratuito para laboratorios enlazados a clínicas
//     Chronoa (portal de trabajos, catálogo, chat y reputación); Lab Pro
//     $14.990 + IVA/mes en preparación, no se cobra hasta habilitarlo.
//
// Se conserva la estructura y el sistema visual boutique-clínico: Fraunces
// para titulares, un solo momento de animación en el hero, cero cifras
// presentadas como reales (el panel del hero va rotulado como vista de
// ejemplo) y copy sobrio en español chileno.
// ============================================================================

const NAV_LINKS = [
  { href: '#funciones', label: 'Funciones' },
  { href: '#labs', label: 'Laboratorios' },
  { href: '#comparativa', label: 'Comparativa' },
  { href: '#precio', label: 'Precio' },
  { href: '#faq', label: 'Preguntas' },
];

const WHATSAPP_URL =
  'https://wa.me/56932745439?text=' +
  encodeURIComponent('Hola, me interesa digitalizar mi clínica con Chronoa Solutions');

const FAQS = [
  {
    q: '¿Es difícil migrar mis pacientes desde otro sistema?',
    a: 'Incluye un asistente de importación para planillas Excel y CSV, con perfiles de mapeo para Dentalink, Clinic Cloud, Reservo y AgendaPro. Detecta duplicados y entrega un reporte de errores fila por fila. Se importan datos de contacto y antecedentes de la planilla; el historial clínico anterior no se migra. Los perfiles para Dentalink y Clinic Cloud están en validación con exports reales: no prometemos que cualquier archivo funcione sin revisión.',
  },
  {
    q: '¿El dictado por voz funciona de verdad?',
    a: 'El dictado por voz ya permite registrar hallazgos en odontograma y periodontograma con lexicón dental, validación FDI y confirmación en modo estricto. El dictado de notas clínicas con IA es parte del add-on IA, que está en preparación para el soft launch; siempre podrás revisar y editar antes de guardar. El profesional decide qué queda en la ficha.',
  },
  {
    q: '¿Cumple con la normativa chilena?',
    a: 'La ficha se inspira en la estructura del Decreto 41 y registra consentimientos con firma electrónica simple en pantalla (no es firma avanzada ni documento público). Las imágenes clínicas se guardan en un bucket privado con URL firmadas y consentimiento específico. Es un apoyo de gestión, no asesoría legal: la boleta electrónica SII, la receta electrónica oficial (MINSAL) y la validación legal formal están pendientes. La app genera una receta PDF imprimible para uso interno y registro, que no es una receta electrónica oficial. No sustituye tu evaluación clínica ni la asesoría de un abogado.',
  },
  {
    q: '¿Puedo usarlo en varios computadores a la vez?',
    a: 'Sí, es una plataforma en la nube. Entras desde el computador de la clínica, tu notebook o tu celular, sin límite de dispositivos.',
  },
  {
    q: '¿Qué pasa si dejo de usarlo?',
    a: 'No hay cláusula de permanencia. La clínica es responsable de sus registros y puedes descargar la ficha clínica en PDF, los presupuestos y consentimientos, y exportar tus reportes de caja. La exportación completa de la base de pacientes en un archivo está en preparación (hoy no está disponible como autoservicio).',
  },
  {
    q: '¿Los precios incluyen IVA?',
    a: 'No. Los planes Solo, Pro y Lab se publican netos en CLP y se les suma IVA. El add-on IA ($5.000 + IVA/mes) y Lab Pro ($14.990 + IVA/mes) están en preparación: no se cobran hasta habilitar su cobro. Los cargos de conversación de WhatsApp los paga la clínica directamente a Meta.',
  },
  {
    q: '¿Qué incluye Chronoa Lab y qué pasa con WhatsApp?',
    a: 'Chronoa Lab tiene hoy un plan gratuito para laboratorios enlazados a clínicas Chronoa: los laboratorios invitados usan el portal de trabajos (órdenes, archivos STL/DICOM, chat y estados); las cuentas propias suman catálogo, enlaces con clínicas, reputación y resumen de trabajos. Lab Pro cuesta $14.990 + IVA/mes y está en preparación: incluirá trabajos externos, multi-técnico, materiales y análisis; no se cobra hasta habilitarlo. El WhatsApp con tu propio número está en habilitación para el soft launch y aún no está disponible; cuando se active, irá incluido en Pro y los cargos de Meta los paga la clínica.',
  },
];

const PLANS = [
  {
    id: 'solo',
    name: 'Chronoa Solo',
    audience: 'Para el dentista que atiende solo',
    price: '$11.990',
    badge: null,
    features: [
      'Agenda, ficha clínica, odontograma y periodontograma',
      'Presupuestos, cuentas por cobrar y registro de abonos',
      'Importación desde planilla Excel',
      '1 GB de documentos por paciente',
      'Conexión MercadoPago de tu clínica',
    ],
    cta: 'Suscribirme',
    highlight: false,
  },
  {
    id: 'pro',
    name: 'Chronoa Pro',
    audience: 'Para clínicas que quieren automatizar',
    price: '$29.990',
    badge: 'Recomendado para clínicas',
    features: [
      'Todo lo de Chronoa Solo',
      'DSD 2D: simulación de sonrisa (guía editable, no predicción)',
      'Dictado por voz en evolución, odontograma y periodontograma',
      'WhatsApp con tu propio número (en habilitación; cargos de Meta aparte)',
      'Soporte prioritario por WhatsApp',
    ],
    cta: 'Suscribirme',
    highlight: true,
  },
  {
    id: 'lab',
    name: 'Chronoa Lab',
    audience: 'Para laboratorios dentales · Lab Pro en preparación',
    price: '$14.990',
    priceNote: 'Precio de Lab Pro. Hoy puedes usar el plan gratuito si tu laboratorio está enlazado a una clínica Chronoa.',
    badge: 'Lab Pro · en preparación',
    features: [
      'Hoy: plan gratuito para laboratorios enlazados a clínicas Chronoa',
      'Portal de trabajos y estados, catálogo con precios y plazos',
      'Archivos STL/DICOM por trabajo, chat y evaluaciones de clínicas',
      'Lab Pro en preparación: trabajos externos, multi-técnico, materiales y análisis',
      'Lab Pro no se cobra hasta habilitar sus funciones',
    ],
    cta: 'Conocer Chronoa Lab',
    href: '/laboratorios',
    highlight: false,
  },
];

/** Cuenta ascendente, una sola vez al montar. Respeta reduce-motion. */
function useCountUp(target, { prefix = '', suffix = '', duration = 1400, reduceMotion }) {
  const [value, setValue] = useState(reduceMotion ? target : 0);
  useEffect(() => {
    if (reduceMotion) return undefined;
    let raf; let start = null;
    const step = (ts) => {
      if (start === null) start = ts;
      const p = Math.min((ts - start) / duration, 1);
      const eased = 1 - (1 - p) ** 3;
      setValue(Math.round(eased * target));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration, reduceMotion]);
  // Con reduce-motion se muestra el valor final sin necesidad de sincronizar
  // estado dentro del efecto (evita un render en cascada).
  const displayValue = reduceMotion ? target : value;
  return `${prefix}${displayValue.toLocaleString('es-CL')}${suffix}`;
}

/* --- Visuales de las filas de funciones (mock estáticos, no imágenes) --- */

// Odontograma: fila de piezas FDI con hallazgos de colores distintos.
function OdontogramaMock() {
  const piezas = [
    { fdi: '18', mark: 'line-strong' }, { fdi: '17', mark: 'rose' }, { fdi: '16', mark: 'line-strong' },
    { fdi: '15', mark: 'accent' }, { fdi: '14', mark: 'line-strong' }, { fdi: '13', mark: 'rose' },
    { fdi: '12', mark: 'line-strong' }, { fdi: '11', mark: 'accent' },
  ];
  return (
    <div className="w-full max-w-[300px]">
      <div className="mb-3 flex items-center justify-between text-[11.5px] font-bold text-muted">
        <span>Odontograma · FDI</span>
        <span className="rounded-[3px] bg-accent-soft px-2 py-0.5 text-accent">Modo pincel</span>
      </div>
      <div className="grid grid-cols-4 gap-2.5">
        {piezas.map(p => (
          <div key={p.fdi} className={`rounded-[3px] border bg-surface p-2 text-center ${p.mark === 'rose' ? 'border-rose' : p.mark === 'accent' ? 'border-accent' : 'border-line'}`}>
            <svg viewBox="0 0 200 220" fill="currentColor" className={`mx-auto h-8 w-7 ${p.mark === 'rose' ? 'text-rose' : p.mark === 'accent' ? 'text-accent' : 'text-line-strong'}`}>
              <path d="M100 10C70 10 45 35 45 65c0 20 8 38 20 50L55 210h90l-10-95c12-12 20-30 20-50 0-30-25-55-55-55z" />
            </svg>
            <p className="mt-1 text-[10.5px] font-bold text-muted">{p.fdi}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3 text-[10.5px] font-semibold text-muted">
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-rose" /> Caries</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-accent" /> Restaurado</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-line-strong" /> Sano</span>
      </div>
    </div>
  );
}

// Dictado: burbujas de transcripción con chip FDI validado y botón deshacer.
function DictadoMock() {
  return (
    <div className="w-full max-w-[320px] space-y-2.5">
      <div className="flex items-center justify-between text-[11.5px] font-bold text-muted">
        <span>Dictado · español (Chile)</span>
        <span className="flex items-center gap-1.5 rounded-[3px] bg-rose-soft px-2 py-0.5 text-rose">
          <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-rose" /> Escuchando
        </span>
      </div>
      <div className="rounded-[3px] border border-line bg-surface p-3">
        <p className="text-[13px] font-semibold text-ink">"Distal oclusal, caries en dieciséis"</p>
      </div>
      <div className="flex items-center gap-2 rounded-[3px] border border-accent/30 bg-accent-soft p-3">
        <Check size={14} className="shrink-0 text-accent" />
        <p className="text-[12.5px] font-bold text-accent">Pieza 16 · Cara D-O · Caries</p>
        <span className="ml-auto rounded-[3px] border border-accent/30 px-2 py-0.5 text-[10.5px] font-bold text-accent">Deshacer</span>
      </div>
      <div className="rounded-[3px] border border-line bg-surface p-3">
        <p className="text-[13px] font-semibold text-ink">"Sangrado en el tres de veinticuatro"</p>
      </div>
      <div className="flex items-center gap-2 rounded-[3px] border border-line bg-canvas p-3">
        <Check size={14} className="shrink-0 text-muted" />
        <p className="text-[12.5px] font-semibold text-muted">Perio · Pieza 24 · Sitio 3 · Sangrado</p>
      </div>
    </div>
  );
}

// MPR: tres paneles axial / coronal / sagital + chip de medición STL.
function VisoresMock() {
  const planos = ['Axial', 'Coronal', 'Sagital'];
  return (
    <div className="w-full max-w-[320px]">
      <div className="mb-3 flex items-center justify-between text-[11.5px] font-bold text-muted">
        <span>Visor DICOM · CBCT</span>
        <span className="rounded-[3px] bg-sky-soft px-2 py-0.5 text-sky">MPR</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {planos.map((p, i) => (
          <div key={p} className="rounded-[3px] border border-line bg-ink p-2">
            <div className="relative h-16 overflow-hidden rounded-[2px] bg-[#111]">
              <div className={`absolute ${i === 0 ? 'left-2 right-2 top-1/2 h-5 rounded-[50%] bg-white/10' : i === 1 ? 'left-1/2 top-2 h-12 w-7 -translate-x-1/2 rounded-t-full bg-white/10' : 'left-1/2 top-1/2 h-10 w-6 -translate-x-1/2 -translate-y-1/2 rounded bg-white/10'}`} />
              <div className="absolute left-1/2 top-0 h-full w-px bg-white/20" />
              <div className="absolute left-0 top-1/2 h-px w-full bg-white/20" />
            </div>
            <p className="mt-1.5 text-center text-[10px] font-bold text-white/70">{p}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between rounded-[3px] border border-line bg-surface px-3 py-2.5">
        <span className="text-[11.5px] font-bold text-muted">Visor STL</span>
        <span className="text-[11px] font-semibold text-muted">Sección activa · medida <b className="text-ink">7,2 mm</b></span>
      </div>
    </div>
  );
}

// Plan: líneas de presupuesto con abono y saldo, estilo PDF.
function PlanMock() {
  const lineas = [
    { pieza: '16', item: 'Corona metal-porcelana', total: 320000, abonado: 160000 },
    { pieza: '26', item: 'Endodoncia', total: 180000, abonado: 180000 },
    { pieza: '37', item: 'Incrustación cerámica', total: 240000, abonado: 0 },
  ];
  return (
    <div className="w-full max-w-[320px] rounded-[3px] border border-line bg-surface p-4">
      <p className="mb-3 text-[11.5px] font-bold text-muted">Plan de tratamiento · Presupuesto 001</p>
      <div className="space-y-2.5">
        {lineas.map(l => (
          <div key={l.pieza} className="flex items-baseline gap-2 text-[12px] font-semibold">
            <span className="w-7 shrink-0 rounded-[3px] bg-raised px-1.5 py-0.5 text-center text-[10.5px] font-bold text-muted">{l.pieza}</span>
            <span className="truncate text-ink">{l.item}</span>
            <span className="mb-1 flex-1 border-b-[1.5px] border-dotted border-line" />
            <span className={l.abonado >= l.total ? 'text-ok' : 'text-ink'}>
              ${(l.total - l.abonado).toLocaleString('es-CL')}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-[12px]">
        <span className="font-bold text-muted">Saldo en PDF</span>
        <span className="font-extrabold text-ink">$400.000</span>
      </div>
    </div>
  );
}

// Caja: filas de honorarios + chip XLSX.
function CajaMock() {
  const filas = [
    { who: 'Dra. Riquelme', base: '$860.000', pct: '50%', tot: '$430.000' },
    { who: 'Dr. Fuentes', base: '$1.140.000', pct: '60%', tot: '$684.000' },
  ];
  return (
    <div className="w-full max-w-[300px]">
      <div className="mb-3 flex items-center justify-between text-[11.5px] font-bold text-muted">
        <span>Liquidación de honorarios</span>
        <span className="rounded-[3px] bg-ok-soft px-2 py-0.5 text-ok">Export XLSX</span>
      </div>
      <div className="overflow-hidden rounded-[3px] border border-line bg-surface">
        {filas.map(f => (
          <div key={f.who} className="flex items-center justify-between border-b border-line px-3 py-2.5 last:border-b-0">
            <span className="text-[12px] font-bold text-ink">{f.who}</span>
            <span className="text-[11.5px] font-semibold text-muted">{f.base} · {f.pct}</span>
            <span className="text-[12.5px] font-extrabold text-accent">{f.tot}</span>
          </div>
        ))}
      </div>
                    <p className="mt-3 text-[11px] leading-relaxed text-muted">Calculado sobre el histórico completo, con abonos registrados por tratamiento.</p>
    </div>
  );
}

function FeatureRow({ tag, title, text, visual, flip }) {
  return (
    <div className="group grid grid-cols-1 items-center gap-10 border-t border-line py-12 md:grid-cols-[0.85fr_1.15fr] md:gap-14">
      <div className={`flex min-h-[220px] items-center justify-center rounded-[20px] border border-line bg-raised p-8 transition-transform duration-300 ease-out group-hover:-translate-y-1 ${flip ? 'md:order-2' : ''}`}>
        <div className="w-full">{visual}</div>
      </div>
      <div className={flip ? 'md:order-1' : ''}>
        <span className="mb-4 inline-block rounded-[3px] bg-accent-soft px-3 py-1.5 text-[12.5px] font-bold text-accent">{tag}</span>
        <h3 className="mb-3 text-[27px] font-semibold tracking-tight">{title}</h3>
        <p className="max-w-[44ch] text-[15.5px] leading-relaxed text-muted">{text}</p>
      </div>
    </div>
  );
}

const OPERACION_ITEMS = [
  {
    icon: Download,
    title: 'Importación desde Excel con perfiles Dentalink y Clinic Cloud',
    text: 'Mapeo de campos, detección de duplicados y reporte de errores fila por fila. Traes tu base de pacientes y sus antecedentes; el historial clínico anterior queda en el sistema previo. Los perfiles para Dentalink y Clinic Cloud están en validación con exports reales.',
  },
  {
    icon: CalendarDays,
    title: 'Agenda pública por clínica',
    text: 'Cada clínica tiene su link de reserva (publicSlug) y las citas nuevas llegan con notificaciones en tiempo real, dentro y fuera de la app.',
  },
  {
    icon: Wallet,
    title: 'Pagos con Mercado Pago',
    text: 'Reserva con pago previo opcional, reintentos ante fallas, expiración automática de horas y pantalla de reintento para el paciente.',
  },
];

const LAB_ITEMS = [
  { icon: Layers, title: 'Catálogo con precios y plazos', text: 'Cada laboratorio publica su catálogo y la clínica lo ve al crear el trabajo, con precio y plazo de entrega.' },
  { icon: MessageSquare, title: 'Chat por trabajo', text: 'Conversación entre la clínica y el laboratorio sobre cada orden: instrucciones, ajustes y archivos, archivados junto al trabajo.' },
  { icon: Star, title: 'Evaluaciones y reputación pública', text: 'Las clínicas con enlace activo evalúan al laboratorio y su reputación es visible en el directorio.' },
];

export default function LandingPage({ onLoginClick }) {
  const [scrolled, setScrolled] = useState(false);
  const [progress, setProgress] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState(null);
  const [reduceMotion] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  // Preselección de plan: los CTA "Suscribirme" llevan el plan elegido en la
  // URL (?plan=solo|pro) y el modal de suscripción (AuthScreen/SystemModals)
  // lo preselecciona al abrir. replaceState evita recargar la landing.
  const openSignupWithPlan = (planId) => {
    try { window.history.replaceState({}, '', `/?plan=${planId}`); } catch { /* contexto no seguro: seguir sin param */ }
    onLoginClick?.();
  };

  const heroRef = useRef(null);
  const tiltRef = useRef(null);
  const magneticRef = useRef(null);

  useEffect(() => {
    const onScroll = () => {
      const h = document.documentElement;
      setScrolled(h.scrollTop > 40);
      const max = h.scrollHeight - h.clientHeight;
      setProgress(max > 0 ? (h.scrollTop / max) * 100 : 0);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [mobileOpen]);

  // Deep links desde las calculadoras públicas (`/#precio`): la landing se
  // monta después de la navegación, así que el salto nativo no encuentra el
  // ancla. Lo resolvemos una vez montado el DOM.
  useEffect(() => {
    if (!window.location.hash) return undefined;
    const target = document.getElementById(window.location.hash.slice(1));
    if (!target) return undefined;
    const timer = window.setTimeout(() => {
      target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [reduceMotion]);

  const closeMobile = () => setMobileOpen(false);

  // El único elemento que sigue al cursor: el panel del hero, con un tilt 3D
  // sutil. Reservado a un solo lugar a propósito — es el momento memorable,
  // no un efecto repetido por toda la página.
  const handleHeroMouseMove = (e) => {
    if (reduceMotion || !tiltRef.current || !heroRef.current) return;
    const r = heroRef.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    tiltRef.current.style.transform = `rotateY(${-6 + x * 10}deg) rotateX(${3 - y * 8}deg)`;
  };
  const handleHeroMouseLeave = () => {
    if (tiltRef.current) tiltRef.current.style.transform = 'rotateY(-6deg) rotateX(3deg)';
  };

  // El único botón magnético: el CTA principal del hero.
  const handleMagneticMove = (e) => {
    if (reduceMotion || !magneticRef.current) return;
    const r = magneticRef.current.getBoundingClientRect();
    const x = (e.clientX - r.left - r.width / 2) * 0.25;
    const y = (e.clientY - r.top - r.height / 2) * 0.4;
    magneticRef.current.style.transform = `translate(${x}px, ${y}px)`;
  };
  const handleMagneticLeave = () => {
    if (magneticRef.current) magneticRef.current.style.transform = 'translate(0,0)';
  };

  const pacientes = useCountUp(7, { reduceMotion });
  const ingresos = useCountUp(1240, { prefix: '$', suffix: 'k', reduceMotion });
  const asistencia = useCountUp(92, { suffix: '%', reduceMotion });
  const sparkHeights = [30, 55, 40, 70, 50, 85, 65];

  return (
    <div className="bg-canvas text-ink font-sans antialiased">

      {/* Barra de progreso de scroll */}
      <div
        className="fixed left-0 top-0 z-[100] h-[3px] bg-gradient-to-r from-rose to-accent transition-[width] duration-100"
        style={{ width: `${progress}%` }}
      />

      {/* ===== NAV ===== */}
      <nav className={`fixed inset-x-0 top-0 z-[90] transition-all duration-300 ${
        scrolled ? 'bg-canvas/95 py-3.5 shadow-[0_1px_0_rgba(0,0,0,0.04)] backdrop-blur-md' : 'py-5'
      }`}>
        <div className="mx-auto flex max-w-[1180px] items-center justify-between px-6">
          <div className="flex items-center gap-2.5 text-[17px] font-bold tracking-tight">
            <img
              src="/chronoa-icon.svg"
              alt=""
              aria-hidden="true"
              width="34"
              height="34"
              className="h-8.5 w-8.5 shrink-0 rounded-[10px]"
            />
            Chronoa <span className="text-accent">Solutions</span>
          </div>

          <div className="hidden items-center gap-8 md:flex">
            {NAV_LINKS.map(l => (
              l.href === '#labs' ? (
                <a key={l.href} href="/laboratorios" className="text-sm font-semibold text-muted transition-colors hover:text-ink">
                  {l.label}
                </a>
              ) : (
                <a key={l.href} href={l.href} className="text-sm font-semibold text-muted transition-colors hover:text-ink">
                  {l.label}
                </a>
              )
            ))}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={onLoginClick}
              className="rounded-full bg-ink px-5 py-2.5 text-[13px] font-bold text-white transition-all hover:-translate-y-px hover:bg-black"
            >
              Iniciar sesión
            </button>
            <button
              onClick={() => setMobileOpen(o => !o)}
              aria-label="Abrir menú"
              aria-expanded={mobileOpen}
              className="flex h-10 w-10 items-center justify-center rounded-[10px] text-ink transition-colors hover:bg-raised md:hidden"
            >
              {mobileOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="flex flex-col gap-0.5 border-b border-line bg-canvas/98 px-6 pb-5 backdrop-blur-md md:hidden">
            {NAV_LINKS.map(l => (
              l.href === '#labs' ? (
                <a
                  key={l.href} href="/laboratorios" onClick={closeMobile}
                  className="border-t border-line py-3.5 text-[15.5px] font-bold text-ink"
                >
                  {l.label}
                </a>
              ) : (
                <a
                  key={l.href} href={l.href} onClick={closeMobile}
                  className="border-t border-line py-3.5 text-[15.5px] font-bold text-ink"
                >
                  {l.label}
                </a>
              )
            ))}
            <button
              onClick={() => { closeMobile(); onLoginClick?.(); }}
              className="mt-3.5 rounded-full bg-ink py-3 text-center text-[13px] font-bold text-white"
            >
              Iniciar sesión
            </button>
          </div>
        )}
      </nav>

      {/* ===== HERO ===== */}
      <section
        ref={heroRef}
        onMouseMove={handleHeroMouseMove}
        onMouseLeave={handleHeroMouseLeave}
        className="relative overflow-hidden pb-24 pt-[150px]"
      >
        {/* Retícula de milímetro de fondo — el motivo propio del producto
            (como un periodontograma), no un blob de gradiente genérico. */}
        <div
          className="pointer-events-none absolute inset-0 -z-10 opacity-50"
          style={{
            backgroundImage:
              'linear-gradient(#E6DFD5 1px, transparent 1px), linear-gradient(90deg, #E6DFD5 1px, transparent 1px)',
            backgroundSize: '34px 34px',
            maskImage: 'radial-gradient(ellipse 70% 55% at 75% 20%, black, transparent)',
            WebkitMaskImage: 'radial-gradient(ellipse 70% 55% at 75% 20%, black, transparent)',
          }}
        />

        <div className="mx-auto grid max-w-[1180px] grid-cols-1 items-center gap-12 px-6 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
          <div>
            <div className="mb-4.5 flex items-center gap-2 text-sm font-semibold text-rose">
              <span className="h-[7px] w-[7px] animate-pulse-dot rounded-full bg-rose" />
              Hecho en Valdivia, para dentistas chilenos
            </div>

            <h1 className="font-serif text-[38px] font-medium leading-[1.04] tracking-[-0.02em] sm:text-[52px] lg:text-[66px]">
              <span className="block overflow-hidden">
                <span className="block translate-y-full animate-rise opacity-0 [animation-delay:.05s]">
                  Abriste tu consultorio.
                </span>
              </span>
              <span className="block overflow-hidden">
                <span className="block translate-y-full animate-rise text-accent opacity-0 [animation-delay:.18s]">
                  ¿Quién lleva la ficha?
                </span>
              </span>
            </h1>

            <p className="mt-6 max-w-[46ch] animate-fade-up-in text-lg font-medium leading-relaxed text-muted opacity-0 [animation-delay:.5s]">
              Ficha clínica con odontograma y periodontograma, dictado por voz, visores DICOM y STL, plan de tratamiento y caja. Diseñada para resguardar la privacidad de tus pacientes y ordenar el trabajo diario de la consulta.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-7 animate-fade-up-in opacity-0 [animation-delay:.65s]">
              <a
                ref={magneticRef}
                href="#precio"
                onMouseMove={handleMagneticMove}
                onMouseLeave={handleMagneticLeave}
                className="inline-flex items-center gap-2.5 rounded-2xl bg-ink px-7 py-4 text-[15px] font-bold tracking-tight text-white transition-[background-color] duration-200 hover:bg-black [&_span]:transition-transform [&_span]:duration-300 hover:[&_span]:translate-x-1"
              >
                Ver planes <span className="inline-flex">→</span>
              </a>
              <a
                href={WHATSAPP_URL}
                target="_blank" rel="noopener noreferrer"
                className="border-b-[1.5px] border-line-strong pb-0.5 text-sm font-bold text-ink transition-colors hover:border-ink"
              >
                Hablar por WhatsApp
              </a>
            </div>

            <div className="mt-10 max-w-[42ch] animate-fade-up-in border-t border-line pt-6 text-[13.5px] leading-relaxed text-muted opacity-0 [animation-delay:.8s]">
              <b className="font-bold text-muted">Estamos abriendo las primeras cuentas fundadoras.</b> Precio de lista congelado por 12 meses para quienes se suman antes del lanzamiento público. Estamos en soft launch con un grupo reducido de dentistas.
            </div>
          </div>

          {/* Panel instrumento — reemplaza el mockup de navegador genérico */}
          <div className="animate-fade-up-in opacity-0 [animation-delay:.35s]" style={{ perspective: '1400px' }}>
            <div
              ref={tiltRef}
              className="overflow-hidden rounded-[22px] border border-line bg-surface shadow-[0_2px_4px_rgba(70,82,60,.05),0_24px_60px_-20px_rgba(36,31,27,.18)] transition-transform duration-150 ease-out"
              style={{ transform: 'rotateY(-6deg) rotateX(3deg)' }}
            >
              <div className="flex items-center justify-between border-b border-line px-5.5 py-4.5">
                <div className="flex items-center gap-2.5">
                  <span className="relative h-2 w-2 rounded-full bg-rose">
                    <span className="absolute -inset-1.5 animate-ring rounded-full border-[1.5px] border-rose" />
                  </span>
                  <span className="text-[12.5px] font-bold text-muted">Panel de hoy · vista de ejemplo</span>
                </div>
                <span className="text-xs font-semibold text-muted">Lunes 30</span>
              </div>

              <div className="p-5.5">
                <div className="mb-4.5 grid grid-cols-3 gap-2.5">
                  <div className="rounded-[14px] border border-line bg-canvas p-3.5">
                    <p className="mb-1.5 text-[11.5px] font-semibold text-muted">Pacientes</p>
                    <p className="tabular-nums text-[21px] font-extrabold tracking-tight">{pacientes}</p>
                  </div>
                  <div className="rounded-[14px] border border-line bg-canvas p-3.5">
                    <p className="mb-1.5 text-[11.5px] font-semibold text-muted">Ingresos</p>
                    <p className="tabular-nums text-[21px] font-extrabold tracking-tight text-accent">{ingresos}</p>
                  </div>
                  <div className="rounded-[14px] border border-line bg-canvas p-3.5">
                    <p className="mb-1.5 text-[11.5px] font-semibold text-muted">Asistencia</p>
                    <p className="tabular-nums text-[21px] font-extrabold tracking-tight text-rose">{asistencia}</p>
                  </div>
                </div>

                <div className="flex h-16 items-end gap-1.5 px-0.5">
                  {sparkHeights.map((h, i) => (
                    <div
                      key={i}
                      className={`flex-1 origin-bottom scale-y-0 animate-grow rounded-t-[5px] rounded-b-[2px] ${
                        i === sparkHeights.length - 1 ? 'bg-accent' : 'bg-accent-soft'
                      }`}
                      style={{ height: `${h}%`, animationDelay: `${0.9 + i * 0.05}s` }}
                    />
                  ))}
                </div>

                {/* Notificación realtime de ejemplo: es un flujo real de la app */}
                <div className="mt-4 flex items-start gap-2.5 rounded-[3px] border border-line bg-canvas p-3">
                  <CalendarDays size={15} className="mt-0.5 shrink-0 text-accent" />
                  <div>
                    <p className="text-[12px] font-bold text-ink">Nueva cita agendada</p>
                    <p className="text-[11px] font-medium text-muted">Reserva pública · martes 10:30</p>
                  </div>
                </div>
              </div>

              <div className="flex justify-between border-t border-line bg-canvas px-5.5 py-3.5 text-xs text-muted">
                <span>Actualizado en tiempo real</span>
                <span>chronoasolutions.cl</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== Franja de confianza — honesta, sin logos inventados ===== */}
      <div className="border-y border-line py-7">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-center gap-10 px-6 text-[13.5px] font-bold text-muted">
                {['Ficha clínica estructurada', 'Consentimiento de imágenes', 'Bucket privado y URL firmadas'].map(t => (
            <span key={t} className="flex items-center gap-2">
              <Check size={15} className="shrink-0 text-accent" /> {t}
            </span>
          ))}
        </div>
      </div>

      {/* ===== FUNCIONES: filas alternadas con visuales reales ===== */}
      <section id="funciones" className="py-24 sm:py-28">
        <div className="mx-auto max-w-[1180px] px-6">
          <div className="mb-16 max-w-[640px]">
            <h2 className="font-serif text-[30px] font-medium leading-[1.1] tracking-[-0.02em] sm:text-[40px]">
              Un sistema clínico completo, no una agenda con extras.
            </h2>
            <p className="mt-4 max-w-[52ch] text-base leading-relaxed text-muted sm:text-[16.5px]">
              Todo lo que está acá abajo ya está construido y funciona dentro de la app. Sin lista de deseos: es lo que reemplaza al cuaderno, la carpeta de fichas y el Excel de cobros.
            </p>
          </div>

          {/* 1 — Ficha clínica */}
          <FeatureRow
            tag="Ficha clínica"
            title="La ficha completa, diente por diente"
            text="Odontograma anatómico con modo pincel, periodontograma con 6 sitios por diente y gráficos SEPA y O'Leary. El historial se compara entre sesiones con un diff visible, y cada PDF sale con folio y hash de trazabilidad."
            visual={<ScreenShot slot="dental-odontograma" fallback={<OdontogramaMock />} />}
          />

          {/* 2 — Dictado por voz */}
          <FeatureRow
            flip
            tag="Dictado por voz"
            title="Dicta el registro sin soltar el instrumental"
            text="Dictado en español chileno con lexicón dental local: comandos para el odontograma y el periodontograma, validación de numeración FDI, 'deshacer' de inmediato y modo estricto que confirma antes de guardar nada."
            visual={<DictadoMock />}
          />

          {/* 3 — Visores DICOM/STL */}
          <FeatureRow
            tag="Visores DICOM y STL"
            title="El CBCT y el escaneo, dentro de la ficha"
            text="Visor DICOM/CBCT con reconstrucción multiplanar (axial, coronal y sagital) y visor STL con secciones y mediciones en milímetros. Todo dentro de la ficha del paciente, sin descargar nada ni cambiar de programa."
            visual={<ScreenShot slot="dental-dicom" fallback={<VisoresMock />} />}
          />

          {/* 4 — Plan de tratamiento */}
          <FeatureRow
            flip
            tag="Plan de tratamiento"
            title="Presupuesto por pieza, cobrado por abonos"
            text="El plan se arma por piezas FDI con su ciclo de estados. Los abonos se imputan al plan y el PDF de presupuesto muestra el saldo real: lo abonado, lo pendiente y qué falta por hacer."
            visual={<ScreenShot slot="dental-presupuesto" fallback={<PlanMock />} />}
          />

          {/* 5 — Caja */}
          <FeatureRow
            tag="Caja"
            title="Honorarios, abonos y caja en un solo lugar"
            text="Los honorarios se calculan sobre el histórico de la clínica, cada abono queda registrado y la liquidación sale como export XLSX. La boleta tributaria se emite en el portal del SII y se marca en la ficha; aún no hay emisión automática ni integración SII."
            visual={<ScreenShot slot="dental-caja" fallback={<CajaMock />} />}
          />

          {/* 6 — Vistas de la ficha (captura real por slot; si no existe, mock ilustrativo) */}
          <div className="mt-4 border-t border-line pt-12">
            <h3 className="mb-2 font-serif text-[24px] font-medium leading-[1.1] tracking-[-0.02em] sm:text-[28px]">La ficha, en pantalla</h3>
            <p className="mb-8 max-w-[62ch] text-[13.5px] leading-relaxed text-muted">
              Una mirada a la ficha completa, el periodontograma y el visor STL. Mientras no haya capturas reales de estos módulos, mostramos vistas ilustrativas; las capturas reales se incorporan a medida que estén disponibles.
            </p>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              <ScreenShot slot="dental-ficha" caption="Ficha del paciente · resumen y pestañas" fallback={<FichaMock />} />
              <ScreenShot slot="dental-periodontograma" caption="Periodontograma · 6 sitios por diente" fallback={<PerioMock />} />
              <ScreenShot slot="dental-stl" caption="Visor STL · secciones y medición" fallback={<StlMock />} />
            </div>
          </div>

          {/* 7 — Operación diaria: tres tarjetas compactas */}
          <div className="border-t border-line pt-12">
            <h3 className="mb-8 font-serif text-[24px] font-medium tracking-tight sm:text-[28px]">La operación diaria, resuelta</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {OPERACION_ITEMS.map(item => (
                <div key={item.title} className="rounded-[3px] border border-line bg-surface p-6">
                  <item.icon size={22} strokeWidth={1.8} className="mb-4 text-accent" />
                  <h4 className="mb-2 text-[15.5px] font-bold">{item.title}</h4>
                  <p className="text-[13.5px] leading-relaxed text-muted">{item.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ===== SHINING CLOUD LABS ===== */}
      <section id="labs" className="py-24 sm:py-28">
        <div className="mx-auto max-w-[1180px] px-6">
          <div className="overflow-hidden rounded-[20px] bg-ink text-white">
            <div className="grid grid-cols-1 gap-10 p-10 sm:p-14 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
              <div>
                <div className="mb-5 flex items-center gap-2.5 text-[12.5px] font-bold uppercase tracking-[0.18em] text-white/60">
                  <FlaskConical size={16} /> Chronoa Lab
                </div>
                <h2 className="font-serif text-[30px] font-medium leading-[1.1] tracking-[-0.02em] sm:text-[40px]">
                  El laboratorio, conectado a la clínica.
                </h2>
                <p className="mt-4 max-w-[48ch] text-[15.5px] leading-relaxed text-white/70">
                  Cuando una clínica Chronoa te invita, recibes sus órdenes técnicas con archivos STL y DICOM, estados y chat por trabajo. Con tu cuenta propia de laboratorio publicas tu catálogo, gestionas enlaces con clínicas y construyes tu reputación. Sin correos ni llamadas para preguntar "¿cómo va la corona?".
                </p>
                <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {LAB_ITEMS.map(item => (
                    <div key={item.title} className="rounded-[3px] border border-white/15 bg-white/[0.04] p-4">
                      <item.icon size={18} strokeWidth={1.8} className="mb-3 text-[#D3A9A0]" />
                      <h4 className="mb-1.5 text-[13.5px] font-bold">{item.title}</h4>
                      <p className="text-[12px] leading-relaxed text-white/60">{item.text}</p>
                    </div>
                  ))}
                </div>
                <a
                  href="/laboratorios"
                  className="mt-9 inline-flex items-center gap-2.5 rounded-2xl bg-white px-6 py-3.5 text-[14px] font-bold text-ink transition-colors hover:bg-white/90"
                >
                  Ver la landing de laboratorios <ArrowRight size={16} />
                </a>
              </div>

              {/* Mock del flujo clínica → lab */}
              <div className="space-y-3 rounded-[14px] border border-white/10 bg-white/[0.04] p-6">
                <div className="rounded-[3px] border border-white/10 bg-ink/60 p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-white/40">Orden enviada</p>
                  <p className="mt-1 text-[13px] font-semibold text-white">Corona zirconio · pieza 36</p>
                  <p className="text-[11.5px] text-white/50">Color A2 · STL adjunto · entrega viernes</p>
                </div>
                <div className="rounded-[3px] border border-white/10 bg-ink/60 p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-white/40">Estado</p>
                  <p className="mt-1 text-[13px] font-semibold text-white">En cerámica</p>
                  <p className="text-[11.5px] text-white/50">El dentista recibe la actualización al instante</p>
                </div>
                <div className="rounded-[3px] border border-[#D3A9A0]/30 bg-[#D3A9A0]/10 p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-[#D3A9A0]/70">Evaluación</p>
                  <p className="mt-1 text-[13px] font-semibold text-white">5 / 5 · "Ajuste perfecto, quedó contactal"</p>
                  <p className="text-[11.5px] text-white/50">Suma a la reputación pública del lab</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== COMPARATIVA ===== */}
      <section id="comparativa" className="py-24 sm:py-28">
        <div className="mx-auto max-w-[1180px] px-6">
          <div className="mb-16 max-w-[640px]">
            <h2 className="font-serif text-[30px] font-medium leading-[1.1] tracking-[-0.02em] sm:text-[40px]">
              Cuaderno, otro software, o esto.
            </h2>
            <p className="mt-4 max-w-[52ch] text-base leading-relaxed text-muted sm:text-[16.5px]">
              Una comparación sin adornos de lo que de verdad cambia cuando dejas el papel. Las columnas de otros sistemas son referenciales; la de Chronoa refleja lo que existe hoy.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse">
              <thead>
                <tr>
                  <th className="pb-4" />
                  <th className="pb-4 text-center text-[13.5px] font-bold text-muted">Cuaderno o Excel</th>
                  <th className="pb-4 text-center text-[13.5px] font-bold text-muted">Otro software</th>
                  <th className="rounded-t-xl bg-accent-soft pb-4 text-center text-[13.5px] font-bold text-muted">Chronoa</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['Ficha con odontograma, perio y diff de historial', 'no', 'a veces', 'si'],
                  ['Dictado por voz en español', 'no', 'no', 'si'],
                  ['Visor DICOM y STL dentro de la ficha', 'no', 'a veces', 'si'],
                  ['Plan con abonos y saldo en PDF', 'no', 'a veces', 'si'],
                  ['Importación de pacientes desde Excel/CSV', 'si', 'a veces', 'si'],
                  ['Chat por trabajo con tu laboratorio dental', 'no', 'no', 'si'],
                  ['Soporte en español, por WhatsApp', 'no', 'no', 'si'],
                ].map(([label, a, b]) => (
                  <tr key={label}>
                    <td className="border-t border-line px-4 py-4 text-[14.5px] font-semibold">{label}</td>
                    {[a, b].map((v, j) => (
                      <td key={j} className={`border-t border-line px-4 py-4 text-center text-[14.5px] font-semibold ${
                        v === 'no' ? 'text-muted' : v === 'si' ? 'text-accent' : 'text-sand'
                      }`}>
                        {v === 'no' ? 'No' : v === 'si' ? 'Sí' : 'A veces'}
                      </td>
                    ))}
                    <td className="border-t border-line bg-accent-soft px-4 py-4 text-center text-[14.5px] font-bold text-accent">
                      Sí
                    </td>
                  </tr>
                ))}
                <tr>
                  <td className="border-t border-line px-4 py-4 text-[14.5px] font-semibold">Costo mensual</td>
                  <td className="border-t border-line px-4 py-4 text-center text-[14.5px] font-semibold">$0*</td>
                  <td className="border-t border-line px-4 py-4 text-center text-[14.5px] font-semibold">De pago</td>
                  <td className="rounded-b-xl border-t border-line bg-accent-soft px-4 py-4 text-center text-[14.5px] font-extrabold text-accent">
                    Desde $11.990 <span className="text-[11px] font-bold">+ IVA</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-[13px] text-muted">*El cuaderno no tiene costo de licencia, pero consume horas administrativas y puede dificultar el cumplimiento de la Ley 20.584. El costo de otros software varía según plan y cantidad de profesionales.</p>
        </div>
      </section>

      {/* ===== PRECIOS ===== */}
      <section id="precio" className="py-24 sm:py-28">
        <div className="mx-auto max-w-[1180px] px-6">
          <div className="mx-auto mb-14 max-w-[680px] text-center">
            <h2 className="font-serif text-[30px] font-medium leading-[1.1] tracking-[-0.02em] sm:text-[40px]">
              Tres planes. Para cada forma de trabajar.
            </h2>
            <p className="mx-auto mt-4 max-w-[56ch] text-base leading-relaxed text-muted sm:text-[16.5px]">
              Precios netos en CLP + IVA; sin contrato de permanencia. Lo que está en preparación no se cobra hasta habilitarse.
            </p>
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            {PLANS.map(plan => (
              <div
                key={plan.id}
                className={`flex flex-col rounded-3xl border bg-surface p-7 shadow-[0_20px_50px_-30px_rgba(36,31,27,.22)] ${plan.highlight ? 'border-accent ring-1 ring-accent/30' : 'border-line'}`}
              >
                {plan.badge && (
                  <span className={`mb-4 inline-flex w-fit rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-widest ${
                    plan.highlight
                      ? 'bg-accent/10 text-accent'
                      : 'border border-line-strong bg-canvas text-muted'
                  }`}>
                    {plan.badge}
                  </span>
                )}
                <h3 className="text-xl font-semibold text-ink">{plan.name}</h3>
                <p className="mt-1 text-sm font-medium text-muted">{plan.audience}</p>
                <div className="mt-6 flex items-baseline gap-2">
                  <span className="font-serif text-4xl font-medium tracking-tight text-ink">{plan.price}</span>
                  <span className="text-sm font-bold text-muted">+ IVA / mes</span>
                </div>
                {plan.priceNote && (
                  <p className="mt-2 text-xs font-semibold leading-relaxed text-muted">{plan.priceNote}</p>
                )}
                <div className="mt-6 space-y-2.5 border-t border-dashed border-line-strong pt-5">
                  {plan.features.map(item => (
                    <p key={item} className="flex gap-2 text-[14px] font-semibold leading-snug text-muted">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                      {item}
                    </p>
                  ))}
                </div>
                <div className="mt-auto pt-7">
                  {plan.href ? (
                    <a
                      href={plan.href}
                      className="block w-full rounded-2xl border border-line-strong bg-canvas py-3.5 text-center text-[14px] font-bold text-ink transition-colors hover:bg-white"
                    >
                      {plan.cta}
                    </a>
                  ) : (
                    <button
                      onClick={() => openSignupWithPlan(plan.id)}
                      className={`w-full rounded-2xl py-3.5 text-[14px] font-bold transition-colors ${plan.highlight ? 'bg-ink text-white hover:bg-black' : 'bg-canvas text-ink border border-line-strong hover:bg-white'}`}
                    >
                      {plan.cta}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 grid gap-4 rounded-2xl border border-line bg-canvas p-6 md:grid-cols-2">
            <div>
              <p className="text-[13px] font-bold text-ink">Add-on IA: $5.000 + IVA / mes por clínica (en preparación)</p>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">
                Pensado para el piloto con cupos limitados del soft launch: limpieza de notas y asistencia por voz, con tope de uso por clínica. Por ahora es lista de espera: no se cobra hasta habilitar el piloto.
              </p>
            </div>
            <div>
              <p className="text-[13px] font-bold text-ink">WhatsApp con tu propio número</p>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">
                En habilitación para el soft launch: aún no está disponible. Cuando se active, irá incluido en Pro al conectar tu cuenta de WhatsApp Business; los cargos de conversación de Meta los paga directamente la clínica a Meta.
              </p>
            </div>
          </div>

          <p className="mt-6 text-center text-xs leading-relaxed text-muted">
            Los precios de lista pueden ajustarse antes del lanzamiento público. Las primeras cuentas fundadoras mantienen el precio congelado por 12 meses. Lab Pro y el add-on IA están en preparación y no se cobran hasta habilitar su cobro. La boleta tributaria SII y la receta electrónica oficial (MINSAL) aún no están integradas; la app emite una receta PDF imprimible para uso interno que no reemplaza la receta electrónica oficial.
          </p>
        </div>
      </section>

      {/* ===== FAQ ===== */}
      <section id="faq" className="py-24 sm:py-28">
        <div className="mx-auto max-w-[1180px] px-6">
          <div className="mb-16 max-w-[640px]">
            <h2 className="font-serif text-[30px] font-medium leading-[1.1] tracking-[-0.02em] sm:text-[40px]">
              Preguntas antes de partir
            </h2>
            <p className="mt-4 max-w-[52ch] text-base leading-relaxed text-muted sm:text-[16.5px]">
              Lo que más nos preguntan los dentistas que están por dejar el papel.
            </p>
          </div>

          <div>
            {FAQS.map((item, i) => {
              const open = openFaq === i;
              return (
                <div key={item.q} className={`border-t border-line ${i === FAQS.length - 1 ? 'border-b' : ''}`}>
                  <button
                    onClick={() => setOpenFaq(open ? null : i)}
                    aria-expanded={open}
                    // text-ink explícito: un <button> no siempre hereda el color
                    // de texto del contenedor en todos los navegadores, así que
                    // sin esto la pregunta puede salir con el color por defecto
                    // del sistema en vez del de la marca.
                    className="flex w-full items-center justify-between gap-5 py-5.5 text-left text-[16px] font-semibold text-ink"
                  >
                    {item.q}
                    <Plus size={18} className={`shrink-0 text-muted transition-transform duration-300 ${open ? 'rotate-45 text-ink' : ''}`} />
                  </button>
                  <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
                    <div className="overflow-hidden">
                      <p className="max-w-[60ch] pb-6 text-[15px] leading-relaxed text-muted">{item.a}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ===== FOOTER ===== */}
      <footer className="border-t border-line px-6 py-24 text-center sm:py-28">
        <div className="mx-auto max-w-[1180px]">
          <h2 className="mx-auto mb-8 max-w-[16ch] font-serif text-[32px] font-medium leading-[1.12] tracking-[-0.02em] sm:text-[42px]">
            ¿Lista tu clínica para dejar el papel?
          </h2>
          <button
            onClick={onLoginClick}
            className="inline-flex items-center gap-2.5 rounded-2xl bg-ink px-7 py-4 text-[15px] font-bold tracking-tight text-white transition-colors hover:bg-black"
          >
              Quiero mi cuenta <span>→</span>
          </button>
          <div className="mt-5">
            <a
              href="/laboratorios"
              className="text-sm font-bold text-muted underline decoration-line-strong underline-offset-4 transition-colors hover:text-ink"
            >
              ¿Eres laboratorio dental? Conoce Chronoa Lab →
            </a>
          </div>

          <div className="mt-14 flex flex-col items-center justify-between gap-5 border-t border-line pt-7 text-[12.5px] font-semibold text-muted sm:flex-row">
            <span>© 2026 Chronoa Solutions · chronoasolutions.cl</span>
            <span className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
              <a href="/laboratorios" className="transition-colors hover:text-ink">Chronoa Lab</a>
              <a href="/calculadora-caries" className="transition-colors hover:text-ink">Calculadora de caries</a>
              <a href="/calculadora-periodontal" className="transition-colors hover:text-ink">Calculadora periodontal</a>
              <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-ink">WhatsApp</a>
              <a href="/privacidad" className="transition-colors hover:text-ink">Privacidad</a>
              <span>Hecho en Valdivia, Chile</span>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
