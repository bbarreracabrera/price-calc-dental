import { useState, useRef, useEffect } from 'react';
import { AlertTriangle, Info, ChevronDown, Pencil } from 'lucide-react';
import { alertasDe } from '../utils/alertas';

// ============================================================================
// ALERTAS MÉDICAS
// ----------------------------------------------------------------------------
// Antes esto vivía dentro de PatientWorkspace y solo se veía en la cabecera de
// la ficha. Si estabas en el odontograma, en la agenda o en la lista de
// pacientes, la alergia a penicilina no existía.
//
// Ahora es un componente propio con tres presentaciones:
//
//   <AlertasMedicas p={p} />              barra completa, dentro de la ficha
//   <AlertasMedicas p={p} variante="chip" /> resumen de una línea, para la
//                                            fila del paciente en la lista
//   <AlertasMedicas p={p} variante="punto" /> un punto de color, para la
//                                             tarjeta de la cita en la agenda
//
// La lectura del detalle vive en src/utils/alertas.js (alertasDe), que además
// del detalle por condición hace fallback a la nota general legacy (remote),
// así el texto que el usuario escribió siempre aparece junto a la condición
// ("Alergias: penicilina") y "falta detalle" solo aparece cuando de verdad no
// hay texto.
// ============================================================================

const ESTILO = {
  critica:  { fondo: 'bg-danger text-white border-danger', suave: 'bg-danger-soft text-danger border-danger/30', punto: 'bg-danger' },
  alta:     { fondo: 'bg-warn text-white border-warn',     suave: 'bg-warn-soft text-warn border-warn/30',       punto: 'bg-warn' },
  contexto: { fondo: 'bg-raised text-ink border-line',     suave: 'bg-raised text-muted border-line',            punto: 'bg-faint' },
};

// ---------------------------------------------------------------------------
// Popover de alertas para la agenda: al tocar/hover el punto de la cita se
// despliegan las condiciones con su nivel y su detalle escrito (el dentista
// necesita leer "INR 2.1 con warfarina" antes de la cita, no un tooltip que
// ni siquiera funciona en móvil). Cierra al tocar fuera.
// ---------------------------------------------------------------------------
export function AlertasPopover({ p, className = '' }) {
  const [abierto, setAbierto] = useState(false);
  const wrapRef = useRef(null);
  const alertas = alertasDe(p);

  useEffect(() => {
    if (!abierto) return;
    const cerrar = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setAbierto(false);
    };
    document.addEventListener('pointerdown', cerrar);
    return () => document.removeEventListener('pointerdown', cerrar);
  }, [abierto]);

  if (!alertas.length) return null;

  const peor = alertas[0].nivel;

  return (
    <span ref={wrapRef} className={`relative inline-flex shrink-0 ${className}`}>
      <button
        onClick={(e) => { e.stopPropagation(); setAbierto(a => !a); }}
        onMouseEnter={() => setAbierto(true)}
        onFocus={() => setAbierto(true)}
        className={`inline-block w-2 h-2 rounded-full ${ESTILO[peor].punto} cursor-pointer`}
        aria-label={`Alertas médicas: ${alertas.map(a => a.label).join(', ')}`}
        aria-expanded={abierto}
      />
      {abierto && (
        <div
          className="absolute left-0 top-3 z-50 w-56 animate-in fade-in zoom-in-95 rounded-[3px] border border-line bg-surface p-2 shadow-pop"
          onClick={(e) => e.stopPropagation()}
          onMouseLeave={() => setAbierto(false)}
        >
          <p className="mb-1 text-2xs font-extrabold uppercase tracking-wider text-muted">Alertas médicas</p>
          <div className="space-y-1">
            {alertas.map(a => (
              <div key={a.id} className={`rounded-[3px] border px-1.5 py-1 ${ESTILO[a.nivel].suave}`}>
                <p className="flex items-center gap-1 text-2xs font-extrabold text-ink">
                  <AlertTriangle size={9} className="shrink-0" />
                  {a.label}
                  {a.incompleta && <span className="rounded bg-white/85 px-1 text-2xs font-black text-danger">falta detalle</span>}
                </p>
                {a.detalle && <p className="pl-3 text-2xs font-semibold leading-snug text-ink/80">{a.detalle}</p>}
              </div>
            ))}
          </div>
        </div>
      )}
    </span>
  );
}

export default function AlertasMedicas({ p, variante = 'barra', onEditar, className = '' }) {
  const [abierta, setAbierta] = useState(null);
  const alertas = alertasDe(p);

  if (!alertas.length) {
    if (variante === 'barra') {
      return (
        <div className={`flex items-center gap-2 rounded-[3px] border border-line bg-canvas px-3 py-2 ${className}`}>
          <Info size={14} className="text-faint shrink-0" />
          <span className="text-2xs font-semibold text-muted">
            Sin antecedentes médicos declarados
          </span>
          {onEditar && (
            <button onClick={onEditar} className="ml-auto text-2xs font-bold text-accent hover:underline">
              Completar anamnesis
            </button>
          )}
        </div>
      );
    }
    return null;
  }

  // --- Punto de color para la agenda: ahora abre popover con el detalle ---
  if (variante === 'punto') {
    return <AlertasPopover p={p} className={className} />;
  }

  // --- Chip compacto para la lista de pacientes ---
  if (variante === 'chip') {
    const criticas = alertas.filter(a => a.nivel === 'critica');
    const visibles = (criticas.length ? criticas : alertas).slice(0, 2);
    const resto = alertas.length - visibles.length;
    return (
      <span className={`inline-flex items-center gap-1 flex-wrap ${className}`}>
        {visibles.map(a => (
          <span
            key={a.id}
            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-2xs font-bold ${ESTILO[a.nivel].suave}`}
            title={a.detalle || a.label}
          >
            <AlertTriangle size={9} className="shrink-0" />
            {a.detalle ? `${a.label}: ${a.detalle.length > 24 ? a.detalle.slice(0, 24) + '…' : a.detalle}` : a.label}
          </span>
        ))}
        {resto > 0 && <span className="text-2xs font-bold text-muted">+{resto}</span>}
      </span>
    );
  }

  // --- Barra completa, la que acompaña a la ficha en todas sus secciones ---
  return (
    <div className={`rounded-[3px] border border-line bg-surface overflow-hidden ${className}`}>
      <div className="flex flex-wrap items-stretch gap-px bg-line">
        {alertas.map(a => {
          const activa = abierta === a.id;
          return (
            <button
              key={a.id}
              onClick={() => setAbierta(activa ? null : a.id)}
              aria-expanded={activa}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-2xs font-extrabold border transition-colors
                ${activa ? ESTILO[a.nivel].fondo : ESTILO[a.nivel].suave}
                ${a.nivel === 'critica' ? 'grow' : ''}`}
            >
              <AlertTriangle size={11} className="shrink-0" />
              <span className="truncate">
                {a.detalle ? (
                  <>
                    {a.label}:
                    <span className="ml-1 font-bold normal-case" title={a.detalle}>
                      {a.detalle.length > 30 ? a.detalle.slice(0, 30) + '…' : a.detalle}
                    </span>
                  </>
                ) : (
                  a.label
                )}
              </span>
              {a.incompleta && (
                <span className="rounded bg-white/85 px-1 text-2xs font-black text-danger">falta detalle</span>
              )}
              {a.detalle && <ChevronDown size={10} className={`shrink-0 transition-transform ${activa ? 'rotate-180' : ''}`} />}
            </button>
          );
        })}
      </div>

      {abierta && (
        <div className="border-t border-line bg-canvas px-3 py-2">
          {(() => {
            const a = alertas.find(x => x.id === abierta);
            if (!a) return null;
            return (
              <div className="flex items-start gap-2">
                <p className="text-xs leading-relaxed text-ink">
                  <span className="font-bold">{a.label}: </span>
                  {a.detalle || (
                    <span className="text-danger font-semibold">
                      no hay detalle registrado. {a.placeholder ? `Falta indicar ${a.placeholder.toLowerCase()}.` : ''}
                    </span>
                  )}
                </p>
                {onEditar && (
                  <button
                    onClick={onEditar}
                    className="ml-auto flex shrink-0 items-center gap-1 text-2xs font-bold text-accent hover:underline"
                  >
                    <Pencil size={10} /> Editar
                  </button>
                )}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
