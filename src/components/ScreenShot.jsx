import React from 'react';

// ============================================================================
// ScreenShot — capturas reales de la app por slot, con fallback a mock
// ----------------------------------------------------------------------------
// Petición explícita: "muestre realmente cómo es la aplicación en las imágenes
// y no simulaciones". Arquitectura: cada lugar del landing pide un SLOT
// (ej. "dental-odontograma"). Si existe /public/screenshots/<slot>.png, se
// muestra la captura real con marco boutique; si aún no existe, se renderiza
// el panel mock que corresponde (fallback), así el landing nunca queda roto.
//
// El usuario NO necesita tocar código: basta soltar los PNG en
// /public/screenshots/ con el nombre del slot (ver LEEME.md de esa carpeta).
// El import.meta.glob eager resuelve las URLs en build; el próximo deploy
// que corra `vite build` levanta los PNG nuevos automáticamente.
// ============================================================================

const shots = import.meta.glob('/public/screenshots/*.png', {
  eager: true,
  import: 'default',
});

export default function ScreenShot({ slot, caption, fallback }) {
  const src = shots[`/public/screenshots/${slot}.png`];

  // Sin captura aún: el panel mock actual (u otro fallback) hace el papel.
  if (!src) return fallback ?? null;

  return (
    <figure className="w-full">
      {/* Marco boutique: borde hairline, sombra suave, esquinas de 3px */}
      <div className="overflow-hidden rounded-[3px] border border-[#D9D2C7] bg-white shadow-[0_2px_4px_rgba(70,82,60,.05),0_18px_44px_-18px_rgba(36,31,27,.22)]">
        <img
          src={src}
          alt={caption || `Captura de la aplicación: ${slot}`}
          className="block h-auto w-full"
          loading="lazy"
          decoding="async"
        />
      </div>
      {caption ? (
        <figcaption className="mt-3 text-center text-[12px] font-semibold text-[#5E554E]">
          {caption}
        </figcaption>
      ) : null}
    </figure>
  );
}

/* ==========================================================================
   MOCKS DE FALLBACK (se muestran solo mientras no exista el PNG del slot).
   Estilo boutique-clínico con hex crudo para funcionar igual en ambas
   landings (clínicas usa tokens tailwind, labs usa hex directo).
   ========================================================================== */

// dental-ficha: resumen de ficha con pestañas y estados.
export function FichaMock() {
  const filas = [
    { k: 'Anamnesis', v: '8 condiciones · alerta penicilina', c: '#8A5A00' },
    { k: 'Odontograma', v: '3 hallazgos activos', c: '#7D4A43' },
    { k: 'Evoluciones', v: '12 registros · 9 selladas', c: '#46523C' },
  ];
  return (
    <div className="w-full max-w-[300px]">
      <div className="mb-3 flex items-center justify-between text-[11.5px] font-bold text-[#5E554E]">
        <span>Ficha clínica · J. Rodríguez</span>
        <span className="rounded-[3px] bg-[#E3E9DD] px-2 py-0.5 text-[#46523C]">Ficha 0142</span>
      </div>
      <div className="overflow-hidden rounded-[3px] border border-[#D9D2C7] bg-white">
        {filas.map(f => (
          <div key={f.k} className="flex items-center justify-between border-b border-[#E6DFD5] px-3 py-2.5 last:border-b-0">
            <span className="text-[12px] font-bold text-[#241F1B]">{f.k}</span>
            <span className="text-[11px] font-semibold" style={{ color: f.c }}>{f.v}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-[#5E554E]">Todo el historial del paciente en una sola vista, con PDF exportable con folio.</p>
    </div>
  );
}

// dental-periodontograma: 6 sitios por diente con sangrado/bolsillo.
export function PerioMock() {
  const sitios = [3, 2, 2, 3, 4, 3];
  return (
    <div className="w-full max-w-[300px]">
      <div className="mb-3 flex items-center justify-between text-[11.5px] font-bold text-[#5E554E]">
        <span>Periodontograma · pieza 24</span>
        <span className="rounded-[3px] bg-[#E0E7EC] px-2 py-0.5 text-[#3D5A80]">Sesión actual</span>
      </div>
      <div className="rounded-[3px] border border-[#D9D2C7] bg-white p-3">
        <p className="mb-2 text-[10.5px] font-bold uppercase tracking-widest text-[#5E554E]">Sondaje vestibular (mm)</p>
        <div className="grid grid-cols-6 gap-1.5">
          {sitios.map((v, i) => (
            <div key={i} className={`rounded-[2px] border py-1.5 text-center text-[11px] font-bold ${v >= 4 ? 'border-[#A62B21] bg-[#F7E0DD] text-[#A62B21]' : 'border-[#D9D2C7] bg-[#FBFAF8] text-[#241F1B]'}`}>{v}</div>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-3 text-[10.5px] font-semibold text-[#5E554E]">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#A62B21]" /> Bolsillo ≥ 4</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-[#1F6F63]" /> Dentro de rango</span>
        </div>
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-[#5E554E]">Gráficos SEPA y O'Leary comparables entre sesiones.</p>
    </div>
  );
}

// dental-stl: visor 3D con sección y medida.
export function StlMock() {
  return (
    <div className="w-full max-w-[300px]">
      <div className="mb-3 flex items-center justify-between text-[11.5px] font-bold text-[#5E554E]">
        <span>Visor STL · corona 16</span>
        <span className="rounded-[3px] bg-[#E3E9DD] px-2 py-0.5 text-[#46523C]">Sección activa</span>
      </div>
      <div className="relative overflow-hidden rounded-[3px] border border-[#D9D2C7] bg-[#111]">
        <div className="flex h-24 items-center justify-center">
          <svg viewBox="0 0 120 90" className="h-20 text-white/25" fill="currentColor">
            <path d="M60 8C42 8 30 22 30 40c0 14 6 24 14 30l-8 12h48l-8-12c8-6 14-16 14-30 0-18-12-32-30-32z" />
          </svg>
        </div>
        <div className="absolute left-1/2 top-0 h-full w-px bg-[#D3A9A0]/60" />
        <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-[2px] bg-black/50 px-2 py-0.5 text-[10px] font-bold text-white">corte mesial · 7,2 mm</span>
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-[#5E554E]">Secciones y mediciones en milímetros, sin salir de la ficha.</p>
    </div>
  );
}

// labs-catalogo: catálogo del laboratorio con precios y plazos.
export function CatalogoMock() {
  const items = [
    { t: 'Corona zirconio', p: '$45.000', d: '5 días' },
    { t: 'Prótesis total', p: '$120.000', d: '10 días' },
    { t: 'Incrustación cerámica', p: '$60.000', d: '7 días' },
  ];
  return (
    <div className="w-full max-w-[300px]">
      <div className="mb-3 flex items-center justify-between text-[11.5px] font-bold text-[#5E554E]">
        <span>Catálogo · Lab Los Andes</span>
        <span className="rounded-[3px] bg-[#E3E9DD] px-2 py-0.5 text-[#46523C]">Visible para clínicas</span>
      </div>
      <div className="overflow-hidden rounded-[3px] border border-[#D9D2C7] bg-white">
        {items.map(i => (
          <div key={i.t} className="flex items-center justify-between border-b border-[#E6DFD5] px-3 py-2.5 last:border-b-0">
            <div>
              <p className="text-[12px] font-bold text-[#241F1B]">{i.t}</p>
              <p className="text-[10.5px] font-semibold text-[#5E554E]">{i.d}</p>
            </div>
            <span className="text-[12.5px] font-extrabold text-[#46523C]">{i.p}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-[#5E554E]">La clínica lo ve al crear la orden: menos cotizaciones por WhatsApp.</p>
    </div>
  );
}

// labs-chat: conversación por trabajo.
export function ChatMock() {
  return (
    <div className="w-full max-w-[300px]">
      <div className="mb-3 flex items-center justify-between text-[11.5px] font-bold text-[#5E554E]">
        <span>Orden 0087 · corona 36</span>
        <span className="rounded-[3px] bg-[#E3E9DD] px-2 py-0.5 text-[#46523C]">CAD/CAM</span>
      </div>
      <div className="space-y-2 rounded-[3px] border border-[#D9D2C7] bg-white p-3">
        <div className="max-w-[85%] rounded-[3px] bg-[#F5F2ED] px-3 py-2">
          <p className="text-[11.5px] font-semibold text-[#241F1B]">Clínica Los Castaños: ¿con contactal en la 36?</p>
        </div>
        <div className="ml-auto max-w-[85%] rounded-[3px] bg-[#E3E9DD] px-3 py-2 text-right">
          <p className="text-[11.5px] font-semibold text-[#241F1B]">Sí, va con contactal. Sale el jueves.</p>
        </div>
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-[#5E554E]">Cada orden tiene su conversación: ajustes, tono y mordida archivados junto al trabajo.</p>
    </div>
  );
}

// labs-reputacion: evaluaciones de clínicas.
export function ReputacionMock() {
  const resenas = [
    { c: 'Clínica Los Castaños', t: 'Entrega impecable y a plazo.', s: '5,0' },
    { c: 'Clínica Providencia', t: 'Buena comunicación por el chat.', s: '4,8' },
  ];
  return (
    <div className="w-full max-w-[300px]">
      <div className="mb-3 flex items-center justify-between text-[11.5px] font-bold text-[#5E554E]">
        <span>Reputación · Lab Los Andes</span>
        <span className="rounded-[3px] bg-[#F6E7C8] px-2 py-0.5 text-[#8A5A00]">★ 4,9 · 23 evaluaciones</span>
      </div>
      <div className="overflow-hidden rounded-[3px] border border-[#D9D2C7] bg-white">
        {resenas.map(r => (
          <div key={r.c} className="flex items-center justify-between gap-3 border-b border-[#E6DFD5] px-3 py-2.5 last:border-b-0">
            <div className="min-w-0">
              <p className="truncate text-[12px] font-bold text-[#241F1B]">{r.c}</p>
              <p className="truncate text-[10.5px] font-medium text-[#5E554E]">"{r.t}"</p>
            </div>
            <span className="shrink-0 text-[12px] font-extrabold text-[#46523C]">{r.s}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-[#5E554E]">Visible en el directorio de laboratorios, con reseña por trabajo cerrado.</p>
    </div>
  );
}
