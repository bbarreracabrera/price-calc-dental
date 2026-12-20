import React, { useState, useEffect } from 'react';
import {
  ArrowRight, CheckCircle2, Menu, X, FlaskConical,
  Shield, ChevronDown, MessageCircle, Mail,
  Package, Star, Users, Lock,
  MessageSquare, Layers, Scan
} from 'lucide-react';
import ScreenShot, { CatalogoMock, ChatMock, ReputacionMock } from './ScreenShot';

// Mock del dashboard del lab (fallback del slot labs-dashboard: se conserva
// intacto y solo se muestra mientras no exista /public/screenshots/labs-dashboard.png).
function DashboardLabMock() {
  return (
    <div className="bg-white rounded-[16px] shadow-[0_2px_4px_rgba(70,82,60,.05),0_24px_60px_-20px_rgba(36,31,27,.18)] border border-[#D9D2C7] overflow-hidden transform rotate-[1.5deg] hover:rotate-0 transition-transform duration-700">
      <div className="bg-[#241F1B] px-6 py-3.5 flex items-center gap-2">
        <div className="w-2 h-2 rounded-full bg-[#D3A9A0]"></div>
        <span className="ml-3 text-[11px] text-white/40 font-mono tracking-widest uppercase">Panel del laboratorio</span>
      </div>
      <div className="p-7 bg-[#FBFAF8]/60 space-y-4">
        <div className="flex justify-between items-center">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-[#5E554E]">Trabajos activos</p>
            <p className="text-lg font-bold">7 órdenes en proceso</p>
          </div>
          <div className="px-3 py-1.5 bg-[#46523C]/10 text-[#46523C] text-[11px] font-semibold rounded-full">En línea</div>
        </div>
        <div className="space-y-2.5">
          {[
            { tipo: 'Corona zirconio', paciente: 'J. Rodríguez', estado: 'CAD/CAM', color: 'bg-[#46523C]/10 text-[#46523C]' },
            { tipo: 'Prótesis total', paciente: 'M. González', estado: 'Cerámica', color: 'bg-[#D3A9A0]/15 text-[#241F1B]' },
            { tipo: 'Incrustación', paciente: 'P. Soto', estado: 'Listo', color: 'bg-[#46523C]/10 text-[#46523C]' },
          ].map((item, i) => (
            <div key={i} className="flex items-center justify-between p-3 bg-white rounded-[3px] border border-[#D9D2C7]/60">
              <div>
                <p className="text-xs font-bold text-[#241F1B]">{item.tipo}</p>
                <p className="text-[11px] text-[#5E554E]">{item.paciente}</p>
              </div>
              <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${item.color}`}>{item.estado}</span>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2.5 rounded-[3px] border border-[#D9D2C7]/60 bg-white p-3">
          <MessageSquare size={15} className="shrink-0 text-[#46523C]" />
          <p className="text-[11.5px] text-[#5E554E]"><b className="text-[#241F1B]">Clínica Los Castaños:</b> "¿con contactal en la 36? gracias"</p>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// LANDING LABORATORIOS (/laboratorios)
// ----------------------------------------------------------------------------
// Actualización de contenido + ajuste de estilo al estándar boutique-clínico
// que ya usa el resto del sistema (tinta #241F1B, crema #FBFAF8, oliva
// #46523C, foco #D3A9A0, hairline #D9D2C7, esquinas de 3px): la versión
// anterior tenía tipografía "font-black uppercase tracking-widest" por toda
// la página y una franja de avatares ficticios de "laboratorios activos".
//
// Contenido: solo features reales del portal de laboratorio —
//   · Flujo INVITADO (portal de trabajos): la clínica invita al laboratorio;
//     recibe órdenes con archivos (STL/DICOM/PDF/imágenes), chat por trabajo
//     entre clínica y laboratorio, estados, filtros por fecha/estado/clínica,
//     estado en línea (última conexión). La clínica puede generar la orden de
//     laboratorio en PDF desde su ficha (no es una descarga del portal del lab).
//   · Cuenta propia de laboratorio (tenant): perfil, catálogo con precios y
//     plazos, enlaces con clínicas, reputación y resumen de trabajos.
//   · Enlace clínica↔lab con solicitud y aceptación desde ambos lados.
//   · Evaluaciones de clínicas (con enlace activo) y reputación pública.
//   · Plan gratuito disponible hoy para laboratorios enlazados a clínicas
//     Chronoa. Lab Pro ($14.990 + IVA/mes) en preparación: trabajos externos,
//     multi-técnico, materiales y análisis; no se cobra hasta habilitarlo.
// ============================================================================

export default function LandingLaboratorios({ onLoginClick }) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);

  const contactWhatsApp = "56932745439";
  const contactEmail = "b.barreracabrera.dent@gmail.com";

  const handleWhatsApp = () => {
    const msg = encodeURIComponent("Hola, soy técnico dental y quiero información sobre Chronoa Lab: plan gratuito para laboratorios y lista de espera de Lab Pro. ¿Me podrías orientar?");
    window.open(`https://wa.me/${contactWhatsApp}?text=${msg}`, '_blank');
  };

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 50);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const scrollToSection = (id) => {
    setMobileMenu(false);
    const element = document.getElementById(id);
    if (element) {
      const offset = 100;
      const bodyRect = document.body.getBoundingClientRect().top;
      const elementRect = element.getBoundingClientRect().top;
      const offsetPosition = elementRect - bodyRect - offset;
      window.scrollTo({ top: offsetPosition, behavior: 'smooth' });
    }
  };

  const FAQItem = ({ question, answer }) => {
    const [isOpen, setIsOpen] = useState(false);
    return (
      <div className="bg-white border border-[#D9D2C7] rounded-[3px] overflow-hidden transition-all duration-300">
        <button
          onClick={() => setIsOpen(!isOpen)}
          className="w-full px-6 py-5 flex items-center justify-between text-left group"
        >
          <span className="font-semibold text-[#241F1B] text-sm md:text-base">{question}</span>
          <ChevronDown className={`text-[#5E554E] transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`} size={20} />
        </button>
        {isOpen && (
          <div className="px-6 pb-6">
            <p className="text-[#5E554E] text-sm leading-relaxed">{answer}</p>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#FBFAF8] text-[#241F1B] font-sans selection:bg-[#D3A9A0] selection:text-white overflow-x-hidden">

      {/* Navigation */}
      <nav className={`fixed top-0 left-0 right-0 z-50 transition-all duration-500 ${scrolled ? 'bg-[#FBFAF8]/95 backdrop-blur-md border-b border-[#D9D2C7]/60 py-4' : 'bg-transparent py-7'}`}>
        <div className="max-w-6xl mx-auto px-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5 group cursor-pointer min-w-0 shrink" onClick={() => window.location.href = '/'}>
            <img
              src="/chronoa-icon.svg"
              alt=""
              aria-hidden="true"
              width="36"
              height="36"
              className="h-9 w-9 shrink-0 rounded-[10px] transition-transform group-hover:scale-105"
            />
            <span className="text-[17px] font-bold tracking-tight whitespace-nowrap">Chronoa<span className="text-[#46523C]"> Lab</span></span>
          </div>

          <div className="hidden md:flex items-center gap-8">
            <button onClick={() => scrollToSection('como-funciona')} className="text-[13px] font-semibold text-[#5E554E] hover:text-[#241F1B] transition-colors">Cómo funciona</button>
            <button onClick={() => scrollToSection('funciones')} className="text-[13px] font-semibold text-[#5E554E] hover:text-[#241F1B] transition-colors">Funciones</button>
            <button onClick={() => scrollToSection('planes')} className="text-[13px] font-semibold text-[#5E554E] hover:text-[#241F1B] transition-colors">Planes</button>
            <button onClick={() => scrollToSection('faq')} className="text-[13px] font-semibold text-[#5E554E] hover:text-[#241F1B] transition-colors">Preguntas</button>
            <a href="/" className="text-[13px] font-semibold text-[#5E554E] hover:text-[#241F1B] transition-colors">Para clínicas</a>
            <button
              onClick={onLoginClick}
              className="px-5 py-2.5 bg-[#241F1B] text-white rounded-full font-bold text-[13px] hover:bg-black transition-all flex items-center gap-2"
            >
              Iniciar sesión <ArrowRight size={14} />
            </button>
          </div>

          <button className="md:hidden p-2 text-[#241F1B]" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Abrir menú">
            {mobileMenu ? <X /> : <Menu />}
          </button>
        </div>

        {mobileMenu && (
          <div className="md:hidden absolute top-full left-0 right-0 bg-[#FBFAF8] border-b border-[#D9D2C7] p-6 space-y-4 shadow-lg">
            <button onClick={() => scrollToSection('como-funciona')} className="w-full text-left text-sm font-semibold text-[#5E554E]">Cómo funciona</button>
            <button onClick={() => scrollToSection('funciones')} className="w-full text-left text-sm font-semibold text-[#5E554E]">Funciones</button>
            <button onClick={() => scrollToSection('planes')} className="w-full text-left text-sm font-semibold text-[#5E554E]">Planes</button>
            <button onClick={() => scrollToSection('faq')} className="w-full text-left text-sm font-semibold text-[#5E554E]">Preguntas</button>
            <a href="/" className="block text-sm font-semibold text-[#5E554E]">Para clínicas</a>
            <button onClick={onLoginClick} className="w-full py-3.5 bg-[#241F1B] text-white rounded-full font-bold text-sm">Iniciar sesión</button>
          </div>
        )}
      </nav>

      {/* Hero */}
      <section className="relative pt-44 pb-24 px-6 overflow-hidden">
        <div className="absolute top-[-10%] right-[-5%] opacity-[0.03] pointer-events-none rotate-12">
          <FlaskConical size={500} />
        </div>

        <div className="max-w-6xl mx-auto">
          <div className="grid lg:grid-cols-2 gap-16 items-center">
            <div className="space-y-9">
              <div className="inline-flex items-center gap-2 px-4 py-2 bg-[#46523C]/10 text-[#46523C] rounded-full text-[12px] font-semibold border border-[#46523C]/10">
                <span className="w-2 h-2 bg-[#46523C] rounded-full animate-pulse"></span>
                Para técnicos dentales en Chile
              </div>

              <h1 className="font-serif text-[38px] font-medium leading-[1.04] tracking-[-0.02em] text-[#241F1B] sm:text-[52px] lg:text-[66px]">
                Tu laboratorio,<br/>
                <span className="text-[#46523C]">conectado a las clínicas.</span>
              </h1>

              <p className="text-lg md:text-xl text-[#5E554E] leading-relaxed max-w-xl">
                Cuando una clínica que usa Chronoa Solutions te invita, recibes sus órdenes con archivos, chat por trabajo, estados y filtros en el portal de trabajos. Y con tu propia cuenta de laboratorio publicas tu catálogo, gestionas enlaces con clínicas y construyes tu reputación.
              </p>

              <div className="flex flex-col sm:flex-row gap-4">
                <button
                  onClick={onLoginClick}
                  className="px-9 py-4 bg-[#241F1B] text-white rounded-[3px] font-bold text-[14px] hover:bg-black transition-all flex items-center justify-center gap-3 group"
                >
                  Iniciar sesión <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
                </button>
                <button
                  onClick={handleWhatsApp}
                  className="px-9 py-4 bg-white text-[#241F1B] border border-[#D9D2C7] rounded-[3px] font-bold text-[14px] hover:bg-[#F5F2ED] transition-all flex items-center justify-center gap-3"
                >
                  Hablar con soporte <MessageCircle size={16} />
                </button>
              </div>

              <div className="pt-7 border-t border-[#D9D2C7]/60 max-w-xl">
                <p className="text-sm text-[#5E554E] leading-relaxed">
                  <b className="text-[#241F1B]">El plan básico es gratis.</b> Tu cuenta de laboratorio se activa cuando una clínica que usa Chronoa te invita o acepta tu solicitud de enlace; las funciones Pro (trabajos externos, gestión del taller) están en preparación. ¿Aún no tienes cuenta? Escríbenos por WhatsApp y te orientamos.
                </p>
              </div>
            </div>

            {/* Captura real del panel del lab (slot labs-dashboard, con fallback al mock) */}
            <div className="relative hidden lg:block">
              <ScreenShot
                slot="labs-dashboard"
                caption="Panel del laboratorio · órdenes en proceso"
                fallback={<DashboardLabMock />}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Cómo Funciona */}
      <section id="como-funciona" className="py-28 px-6 bg-white">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-16 space-y-4">
            <div className="inline-block px-4 py-1.5 bg-[#46523C]/10 text-[#46523C] rounded-full text-[12px] font-semibold">Flujo de trabajo</div>
            <h2 className="font-serif text-[30px] font-medium leading-[1.1] tracking-[-0.02em] text-[#241F1B] sm:text-[40px]">De la orden a la entrega, <span className="text-[#46523C]">en un solo flujo.</span></h2>
            <p className="text-[#5E554E] text-base md:text-lg max-w-2xl mx-auto">Así funciona el portal de trabajos para laboratorios invitados por una clínica: desde que se crea la orden hasta que el trabajo se despacha, con el historial de estados y mensajes junto a cada trabajo.</p>
          </div>

          <div className="grid md:grid-cols-4 gap-6">
            {[
              { num: '01', icon: <Mail size={24} />, title: 'Recibes la orden', desc: 'La clínica crea una orden técnica con los detalles: tipo de trabajo, pieza FDI, color, instrucciones, plazo y archivos adjuntos (STL, DICOM, PDF o imágenes).' },
              { num: '02', icon: <Package size={24} />, title: 'Confirmas recepción', desc: 'Marcas la orden como recibida. La clínica ve en tiempo real que ya tienes el trabajo.' },
              { num: '03', icon: <MessageSquare size={24} />, title: 'Produces y conversas', desc: 'Avanzas el estado (CAD/CAM, cerámica, listo) y coordinas ajustes por el chat del propio trabajo.' },
              { num: '04', icon: <CheckCircle2 size={24} />, title: 'Despachas', desc: 'Marcas como despachado, adjuntas lo que corresponda y el historial queda registrado para ambos lados.' },
            ].map((step, i) => (
              <div key={i} className="relative">
                <div className="bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] p-7 space-y-4 h-full hover:border-[#46523C]/40 hover:shadow-lg transition-all">
                  <div className="flex items-start justify-between">
                    <div className="w-12 h-12 bg-[#241F1B] text-white rounded-[3px] flex items-center justify-center">
                      {step.icon}
                    </div>
                    <span className="text-4xl font-semibold text-[#D9D2C7] leading-none">{step.num}</span>
                  </div>
                  <h3 className="text-lg font-bold text-[#241F1B]">{step.title}</h3>
                  <p className="text-[#5E554E] text-sm leading-relaxed">{step.desc}</p>
                </div>
                {i < 3 && (
                  <div className="hidden md:flex absolute top-1/2 -right-4 z-10 w-8 h-8 bg-white border border-[#D9D2C7] rounded-full items-center justify-center shadow-sm">
                    <ArrowRight size={14} className="text-[#5E554E]" />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Funciones */}
      <section id="funciones" className="py-28 px-6 max-w-6xl mx-auto">
        <div className="text-center mb-16 space-y-4">
          <div className="inline-block px-4 py-1.5 bg-[#D3A9A0]/20 text-[#241F1B] rounded-full text-[12px] font-semibold">Funciones del portal</div>
          <h2 className="font-serif text-[30px] font-medium leading-[1.1] tracking-[-0.02em] text-[#241F1B] sm:text-[40px]">Lo que el portal <span className="text-[#46523C]">te da hoy.</span></h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[
            {
              icon: <Layers size={26} />,
              title: 'Catálogo con precios y plazos',
              desc: 'Publicas tu catálogo de trabajos con precio y plazo de entrega, y las clínicas lo ven al momento de crear la orden. Menos cotizaciones por WhatsApp.',
            },
            {
              icon: <MessageSquare size={26} />,
              title: 'Chat por trabajo',
              desc: 'Cada orden tiene su propia conversación entre la clínica y el laboratorio: instrucciones, ajustes de tono y mordida, y respuestas archivadas junto al trabajo. La clínica responde desde su pestaña Laboratorio.',
            },
            {
              icon: <Scan size={26} />,
              title: 'Archivos STL y DICOM',
              desc: 'Recibes escaneos, CBCT y radiografías directamente en la orden, con acceso mediante URLs firmadas.',
            },
            {
              icon: <Users size={26} />,
              title: 'Enlace con múltiples clínicas',
              desc: 'Conéctate con clínicas que usan Chronoa: el enlace se solicita y se acepta desde cualquiera de los dos lados. El historial de trabajos queda asociado a cada clínica.',
            },
            {
              icon: <Star size={26} />,
              title: 'Evaluaciones y reputación pública',
              desc: 'Las clínicas con enlace activo te evalúan con estrellas y comentario. Tu promedio y tus reseñas son visibles en el directorio de laboratorios.',
            },
            {
              icon: <Lock size={26} />,
              title: 'Cuenta propia y archivos protegidos',
              desc: 'Tu laboratorio tiene cuenta e ingreso propios. Los archivos de las órdenes del portal se guardan en un bucket privado y se acceden con URLs firmadas temporales; la validación legal está pendiente de revisión del abogado.',
            },
          ].map((f, i) => (
            <div key={i} className="bg-white border border-[#D9D2C7] rounded-[3px] p-8 space-y-5 hover:shadow-lg hover:border-[#46523C]/40 transition-all">
              <div className="w-12 h-12 bg-[#46523C]/10 text-[#46523C] rounded-[3px] flex items-center justify-center">
                {f.icon}
              </div>
              <div className="space-y-2.5">
                <h3 className="text-lg font-bold tracking-tight text-[#241F1B]">{f.title}</h3>
                <p className="text-sm leading-relaxed text-[#5E554E]">{f.desc}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Vistas del portal (captura real por slot; si no existe, mock ilustrativo) */}
        <div className="mt-14 border-t border-[#D9D2C7] pt-12">
          <h3 className="mb-2 text-center font-serif text-[24px] font-medium leading-[1.1] tracking-[-0.02em] sm:text-[28px]">El portal, en pantalla</h3>
          <p className="mx-auto mb-8 max-w-[62ch] text-center text-[13.5px] leading-relaxed text-[#5E554E]">
            Una mirada al catálogo, el chat por trabajo y la reputación del laboratorio. Mientras no haya capturas reales de estos módulos, mostramos vistas ilustrativas; las capturas reales se incorporan a medida que estén disponibles.
          </p>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <ScreenShot slot="labs-catalogo" caption="Catálogo con precios y plazos" fallback={<CatalogoMock />} />
            <ScreenShot slot="labs-chat" caption="Chat por trabajo" fallback={<ChatMock />} />
            <ScreenShot slot="labs-reputacion" caption="Evaluaciones y reputación pública" fallback={<ReputacionMock />} />
          </div>
        </div>

        <div className="mt-6 flex flex-col sm:flex-row items-center gap-4 justify-between bg-[#241F1B] text-white rounded-[3px] p-6 sm:p-7">
          <div className="flex items-center gap-4 text-center sm:text-left">
            <Shield size={24} className="shrink-0 text-[#D3A9A0]" />
            <p className="text-sm leading-relaxed text-white/80">
              Notificaciones en tiempo real: nueva orden, cambio de estado, enlace de clínica y evaluación recibida, dentro de la app y, si diste permiso, como notificación del navegador.
            </p>
          </div>
          <button
            onClick={onLoginClick}
            className="shrink-0 px-6 py-3 bg-white text-[#241F1B] rounded-full font-bold text-[13px] hover:bg-[#FBFAF8] transition-all"
          >
            Iniciar sesión
          </button>
        </div>
      </section>

      {/* Planes */}
      <section id="planes" className="py-28 px-6 bg-white">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-14 space-y-4">
            <div className="inline-block px-4 py-1.5 bg-[#46523C]/10 text-[#46523C] rounded-full text-[12px] font-semibold">Planes y precios</div>
            <h2 className="font-serif text-[30px] font-medium leading-[1.1] tracking-[-0.02em] text-[#241F1B] sm:text-[40px]">Hoy gratis. <span className="text-[#46523C]">Lab Pro en preparación.</span></h2>
            <p className="text-[#5E554E] text-base md:text-lg max-w-2xl mx-auto">Precios netos en CLP + IVA, sin contrato de permanencia. El plan gratuito está disponible para laboratorios enlazados a clínicas Chronoa; Lab Pro aún no se cobra.</p>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            {/* Plan Gratis */}
            <div className="bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] p-9 space-y-7">
              <div>
                <div className="inline-block px-3 py-1 bg-[#46523C]/10 text-[#46523C] rounded-full text-[11px] font-semibold mb-4">Plan gratuito · disponible hoy</div>
                <div className="flex items-end gap-2">
                  <span className="text-5xl font-semibold text-[#241F1B]">$0</span>
                  <span className="text-[#5E554E] font-semibold mb-1.5">/mes</span>
                </div>
                <p className="text-[#5E554E] text-sm mt-2">Para laboratorios que trabajan con clínicas que usan Chronoa. Sin tarjeta de crédito.</p>
              </div>
              <ul className="space-y-3.5">
                {[
                  'Portal de trabajos para laboratorios invitados: órdenes, archivos y chat',
                  'Estados y filtros por fecha, estado y clínica en el portal',
                  'Catálogo con precios y plazos',
                  'Enlace con clínicas Chronoa y evaluaciones de reputación',
                  'Cuenta propia con resumen de trabajos por clínica',
                  'Soporte por WhatsApp',
                ].map((f, i) => (
                  <li key={i} className="flex items-center gap-3 text-sm font-semibold text-[#241F1B]">
                    <CheckCircle2 size={16} className="text-[#46523C] shrink-0" /> {f}
                  </li>
                ))}
              </ul>
              <button
                onClick={onLoginClick}
                className="w-full py-4 border-2 border-[#241F1B] text-[#241F1B] rounded-[3px] font-bold text-sm hover:bg-[#241F1B] hover:text-white transition-all"
              >
                Iniciar sesión
              </button>
            </div>

            {/* Plan Pro */}
            <div className="bg-[#241F1B] rounded-[3px] p-9 space-y-7 text-white relative overflow-hidden shadow-xl">
              <div className="absolute top-0 right-0 p-8 opacity-5 pointer-events-none">
                <Star size={200} />
              </div>
              <div className="relative z-10">
                <div className="inline-block px-3 py-1 bg-[#D3A9A0]/20 text-[#D3A9A0] rounded-full text-[11px] font-semibold mb-4">Lab Pro · en preparación</div>
                <div className="flex items-end gap-2">
                  <span className="font-serif text-4xl font-medium">$14.990</span>
                  <span className="text-white/60 font-semibold mb-1.5">+ IVA / mes</span>
                </div>
                <p className="text-white/60 text-sm mt-2">Para laboratorios que quieren escalar su negocio. No se cobra hasta habilitar sus funciones.</p>
              </div>
              <ul className="space-y-3.5 relative z-10">
                {[
                  'Todo lo del plan gratuito',
                  'Soporte prioritario por WhatsApp',
                  'Acceso anticipado a funciones Pro',
                  'Trabajos externos, multi-técnico, materiales y análisis: en preparación',
                ].map((f, i) => (
                  <li key={i} className="flex items-center gap-3 text-sm font-semibold text-white/80">
                    <CheckCircle2 size={16} className="text-[#D3A9A0] shrink-0" /> {f}
                  </li>
                ))}
              </ul>
              <p className="relative z-10 text-[12px] leading-relaxed text-white/50">
                Las funciones Pro están en preparación y no se cobran hasta habilitarse. Hoy puedes usar el plan gratuito.
              </p>
              <button
                onClick={handleWhatsApp}
                className="w-full py-4 bg-white text-[#241F1B] rounded-[3px] font-bold text-sm hover:bg-[#FBFAF8] transition-all relative z-10"
              >
                Consultar por WhatsApp
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-28 px-6 max-w-4xl mx-auto">
        <div className="text-center mb-14 space-y-4">
          <div className="inline-block px-4 py-1.5 bg-[#46523C]/10 text-[#46523C] rounded-full text-[12px] font-semibold">Preguntas frecuentes</div>
          <h2 className="font-serif text-[30px] font-medium leading-[1.1] tracking-[-0.02em] text-[#241F1B] sm:text-[40px]">Antes de <span className="text-[#46523C]">empezar.</span></h2>
        </div>
        <div className="space-y-3">
          <FAQItem
            question="¿Necesito que la clínica ya use Chronoa para registrarme?"
            answer="Hoy sí para trabajar con el plan gratuito: tu cuenta de laboratorio se activa cuando una clínica que usa Chronoa te invita o acepta tu solicitud de enlace. Si te invita, trabajas en el portal de trabajos (órdenes, archivos, chat y estados). Si tienes cuenta propia de laboratorio, usas tu perfil, catálogo, enlaces, reputación y resumen de trabajos. Las funciones Pro (trabajos externos, multi-técnico, materiales y análisis) están en preparación; hoy el plan gratuito cubre el trabajo con clínicas Chronoa."
          />
          <FAQItem
            question="¿Cómo recibo las órdenes de trabajo?"
            answer="Si una clínica te invita al portal de trabajos, cada orden te llega con una notificación (en la app y, si diste permiso, como notificación del navegador): tipo de trabajo, pieza, color, instrucciones, plazo y archivos (STL, DICOM, PDF o imágenes). En el portal ves el detalle, avanzas el estado y respondes por el chat del trabajo; la clínica puede generar la orden de laboratorio en PDF desde su ficha. La cuenta propia de laboratorio muestra un resumen de sus trabajos por clínica; el portal de órdenes es el flujo de laboratorio invitado."
          />
          <FAQItem
            question="¿Los archivos STL y DICOM son seguros?"
            answer="Sí. Los archivos se almacenan en un bucket privado con políticas de acceso por fila (RLS). El acceso se entrega mediante URLs firmadas temporales. La validación legal y de cumplimiento está pendiente de revisión del abogado."
          />
          <FAQItem
            question="¿Puedo trabajar con varias clínicas al mismo tiempo?"
            answer="Sí. El enlace se solicita y se acepta desde cualquiera de los dos lados y puedes mantener varios enlaces activos. En el portal de trabajos (laboratorio invitado) puedes filtrar por fecha, estado y clínica, y la clínica ve el estado en línea del laboratorio (última conexión). La cuenta propia de laboratorio muestra un resumen de trabajos por clínica y tu reputación."
          />
          <FAQItem
            question="¿Cómo funciona la reputación pública?"
            answer="Cuando tienes un enlace activo con una clínica, ella puede evaluarte con estrellas y comentario (y actualizar su evaluación). Tu promedio y tus reseñas aparecen en el directorio de laboratorios que ven las clínicas, así que un buen trabajo se nota."
          />
          <FAQItem
            question="¿Hay app móvil?"
            answer="No hay app nativa: la plataforma es responsive y funciona desde el navegador del celular, pensada para revisar y actualizar estados desde el taller."
          />
          <FAQItem
            question="¿Cuánto cuesta Lab Pro y cuándo se cobra?"
            answer="Lab Pro cuesta $14.990 + IVA/mes y está en preparación: incluirá trabajos externos, multi-técnico, materiales y análisis. No se cobra hasta habilitar sus funciones; hoy puedes usar el plan gratuito. Si quieres que te avisemos cuando se abra, escríbenos por WhatsApp."
          />
          <FAQItem
            question="¿Cómo creo mi cuenta de laboratorio?"
            answer="Si una clínica que usa Chronoa te invita, recibes un enlace de acceso al portal de trabajos. Si ya tienes tu cuenta propia de laboratorio, puedes solicitar el enlace a una clínica y ella lo acepta. Si aún no tienes acceso, escríbenos por WhatsApp y te orientamos para sumar tu laboratorio. El plan gratuito no pide tarjeta de crédito."
          />
        </div>
      </section>

      {/* CTA Final */}
      <section className="py-28 px-6 bg-[#241F1B] relative overflow-hidden">
        <div className="absolute bottom-[-10%] left-[-5%] opacity-[0.03] pointer-events-none -rotate-12">
          <FlaskConical size={600} />
        </div>
        <div className="max-w-4xl mx-auto text-center space-y-10 relative z-10">
          <h2 className="font-serif text-[32px] font-medium leading-[1.12] tracking-[-0.02em] text-white sm:text-[42px]">
            Tu laboratorio merece<br/>
            <span className="text-[#D3A9A0]">herramientas profesionales.</span>
          </h2>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <button
              onClick={onLoginClick}
              className="px-10 py-4 bg-white text-[#241F1B] rounded-[3px] font-bold text-[14px] hover:bg-[#FBFAF8] transition-all flex items-center justify-center gap-3 group"
            >
              Iniciar sesión <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
            </button>
            <button
              onClick={handleWhatsApp}
              className="px-10 py-4 bg-white/10 text-white border border-white/20 rounded-[3px] font-bold text-[14px] hover:bg-white/20 transition-all flex items-center justify-center gap-3"
            >
              Hablar con soporte <MessageCircle size={16} />
            </button>
          </div>
          <p className="text-[12px] text-white/50">
            Sin tarjeta de crédito · Plan gratis para laboratorios enlazados
          </p>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-white border-t border-[#D9D2C7] py-14 px-6">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row justify-between items-center gap-8">
          <div className="flex items-center gap-2">
            <img
              src="/chronoa-icon.svg"
              alt=""
              aria-hidden="true"
              width="36"
              height="36"
              className="h-9 w-9 rounded-[10px]"
            />
            <span className="text-[17px] font-bold tracking-tight">Chronoa<span className="text-[#46523C]"> Lab</span></span>
          </div>
          <div className="flex flex-wrap justify-center gap-6 text-sm font-semibold text-[#5E554E]">
            <a href="/" className="hover:text-[#241F1B] transition-colors">Para clínicas</a>
            <a href="/calculadora-caries" className="hover:text-[#241F1B] transition-colors">Calculadora de caries</a>
            <a href="/calculadora-periodontal" className="hover:text-[#241F1B] transition-colors">Calculadora periodontal</a>
            <a href="/privacidad" className="hover:text-[#241F1B] transition-colors">Privacidad</a>
            <a href={`mailto:${contactEmail}`} className="hover:text-[#241F1B] transition-colors">Contacto</a>
          </div>
          <div className="flex gap-3">
            <button onClick={handleWhatsApp} aria-label="Hablar por WhatsApp" className="w-10 h-10 bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] flex items-center justify-center hover:bg-[#D9D2C7]/20 transition-colors">
              <MessageCircle size={18} />
            </button>
            <a href={`mailto:${contactEmail}`} aria-label="Enviar correo a Chronoa Lab" className="w-10 h-10 bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] flex items-center justify-center hover:bg-[#D9D2C7]/20 transition-colors">
              <Mail size={18} />
            </a>
          </div>
        </div>
        <div className="max-w-6xl mx-auto mt-8 pt-8 border-t border-[#D9D2C7]/50 text-center">
          <p className="text-[12px] text-[#5E554E]">© 2026 Chronoa Solutions · chronoasolutions.cl · Todos los derechos reservados.</p>
        </div>
      </footer>
    </div>
  );
}
