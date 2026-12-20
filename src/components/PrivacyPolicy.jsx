import React from 'react';
import { Shield, ArrowLeft } from 'lucide-react';

// C6: versión del documento y fecha de actualización. Es un BORRADOR: el
// texto legal definitivo requiere redline del abogado (gate legal P0).
const PRIVACY_VERSION = 'v0.2';
const PRIVACY_UPDATED = '2026-12-21';

export default function PrivacyPolicy() {
    return (
        <div className="min-h-screen bg-[#FBFAF8] text-[#241F1B] font-sans">
            <div className="max-w-2xl mx-auto px-6 py-12">
                <a
                    href="/"
                    className="inline-flex items-center gap-2 text-xs font-bold text-[#5E554E] hover:text-[#241F1B] mb-10 transition-colors"
                >
                    <ArrowLeft size={14}/> Volver
                </a>

                <div className="flex items-center gap-3 mb-8">
                    <div className="w-10 h-10 bg-[#46523C]/10 rounded-2xl flex items-center justify-center">
                        <Shield size={20} className="text-[#46523C]"/>
                    </div>
                    <div>
                        <h1 className="text-2xl font-black tracking-tighter">Política de Privacidad</h1>
                    <p className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] mt-0.5">Chronoa Solutions · Vigente desde Diciembre 2026</p>
                        <p className="mt-2 flex flex-wrap items-center gap-2">
                            <span className="text-[10px] font-black uppercase tracking-widest bg-amber-100 text-amber-900 border border-amber-300 rounded px-2 py-0.5">Borrador {PRIVACY_VERSION} · pendiente de redline del abogado</span>
                            <span className="text-[10px] font-bold text-[#8A7F74]">Actualizado: {PRIVACY_UPDATED}</span>
                        </p>
                    </div>
                </div>

                <div className="space-y-8 text-sm leading-relaxed text-[#4a3f38]">

                    <section>
                        <h2 className="font-black text-[#241F1B] text-base mb-2">1. Responsable del Tratamiento</h2>
                        <p>
                            Chronoa Solutions es la plataforma de gestión clínica. Cada clínica que utiliza esta plataforma es responsable
                            del tratamiento de los datos de sus propios pacientes, en conformidad con la Ley N° 19.628 sobre Protección de la Vida Privada de Chile.
                        </p>
                    </section>

                    <section>
                        <h2 className="font-black text-[#241F1B] text-base mb-2">2. Datos que Recopilamos</h2>
                        <ul className="list-disc list-inside space-y-1 text-[#5a4f48]">
                            <li>Nombre completo y RUT (cuando se proporcione)</li>
                            <li>Número de teléfono y correo electrónico</li>
                            <li>Motivo de consulta o tratamiento solicitado</li>
                            <li>Fecha y hora de la cita agendada</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="font-black text-[#241F1B] text-base mb-2">3. Finalidad del Tratamiento</h2>
                        <p>
                            Sus datos se utilizan exclusivamente para coordinar su atención dental: confirmación de citas, recordatorios,
                            gestión del historial clínico y comunicación relacionada con su tratamiento. No se utilizan con fines comerciales
                            ni se ceden a terceros sin su consentimiento explícito.
                        </p>
                    </section>

                    <section>
                        <h2 className="font-black text-[#241F1B] text-base mb-2">4. Base Legal</h2>
                        <p>
                            El tratamiento se realiza sobre la base de su consentimiento expreso (Art. 4° Ley 19.628) y, en el caso de la
                            ficha clínica, en cumplimiento de la obligación legal establecida en la Ley N° 20.584 sobre derechos y deberes
                            de los pacientes.
                        </p>
                    </section>

                    <section>
                        <h2 className="font-black text-[#241F1B] text-base mb-2">5. Conservación de Datos</h2>
                        <p>
                            Los registros clínicos se conservan por un mínimo de <strong>15 años</strong> contados desde el
                            último ingreso de información de la ficha (Decreto N° 41/2012, art. 11; Ley N° 20.584, art. 13),
                            no desde el egreso del paciente. Los datos de contacto se mantienen mientras exista una relación
                            activa de atención o hasta que usted solicite su eliminación.
                        </p>
                    </section>

                    <section>
                        <h2 className="font-black text-[#241F1B] text-base mb-2">6. Sus Derechos</h2>
                        <p className="mb-2">En conformidad con la Ley 19.628, usted tiene derecho a:</p>
                        <ul className="list-disc list-inside space-y-1 text-[#5a4f48]">
                            <li><strong>Acceder</strong> a sus datos personales almacenados</li>
                            <li><strong>Rectificar</strong> información incorrecta o desactualizada</li>
                            <li><strong>Cancelar</strong> datos que ya no sean necesarios para la finalidad declarada</li>
                            <li><strong>Oponerse</strong> al tratamiento en los casos que la ley permite</li>
                        </ul>
                        <p className="mt-2">Para ejercer estos derechos, contáctenos directamente en su clínica.</p>
                    </section>

                    <section>
                        <h2 className="font-black text-[#241F1B] text-base mb-2">7. Seguridad</h2>
                        <p>
                            Sus datos se almacenan en servidores con cifrado en tránsito (TLS) y cifrado en reposo según la
                            configuración del proveedor de infraestructura (por confirmar con el proveedor). Implementamos controles
                            de acceso por rol para que solo el personal autorizado de su clínica pueda ver su información.
                        </p>
                    </section>

                    <section>
                        <h2 className="font-black text-[#241F1B] text-base mb-2">8. Imágenes clínicas, consentimiento y eliminación</h2>
                        <p className="mb-2">
                            Las fotografías intraorales y faciales, radiografías y estudios de imagen son datos sensibles.
                            Se almacenan en un bucket privado con acceso mediante URLs firmadas temporales y se exige un
                            consentimiento específico de imágenes clínicas y faciales antes de subirlas. Ese consentimiento
                            no autoriza redes sociales, publicidad, docencia ni investigación sin una autorización aparte.
                        </p>
                        <p className="mb-2">
                            Antes de subir fotografías JPG, PNG o WebP se re-codifican para retirar metadatos EXIF/GPS.
                            Los DICOM, PDF y STL no se re-codifican porque contienen información clínica propia. Al eliminar
                            una imagen se intenta borrar el objeto de Storage y sus copias en la ficha; si Storage falla,
                            la ficha no se modifica y se pide reintentar.
                        </p>
                        <p className="mb-2">
                            El responsable del tratamiento es la clínica usuaria; Chronoa Solutions provee la plataforma.
                            Los registros clínicos se conservan por el plazo legal aplicable (mínimo 15 años desde el
                            último ingreso de información, Decreto N° 41/2012 art. 11; Ley N° 20.584 art. 13) y las imágenes
                            siguen la misma política de la ficha. Las imágenes antiguas
                            sin consentimiento específico no se consideran autorizadas retroactivamente.
                        </p>
                        <p>
                            Este texto y el consentimiento de imágenes son una versión de trabajo pendiente de validación y deben ser revisados por
                            un abogado o delegado de protección de datos antes del lanzamiento público. La firma en pantalla
                            es un registro de consentimiento, no una firma electrónica avanzada certificada.
                        </p>
                    </section>

                    <section>
                        <h2 className="font-black text-[#241F1B] text-base mb-2">9. Encargados y subencargados [BORRADOR]</h2>
                        <p className="mb-2">
                            [BORRADOR] Listado preliminar de prestadores que procesan datos por cuenta de la plataforma,
                            pendiente de redline del abogado y de contratos de encargo (DPA) con cada proveedor y con cada
                            clínica. No constituye una declaración contractual definitiva.
                        </p>
                        <ul className="list-disc list-inside space-y-1 text-[#5a4f48]">
                            <li><strong>Vercel</strong> (hosting del frontend; los datos de pacientes no se almacenan en este servicio)</li>
                            <li><strong>Supabase</strong> (base de datos, autenticación y almacenamiento de archivos; infraestructura AWS, región us-east-1)</li>
                            <li><strong>Resend</strong> (envío de correos transaccionales: confirmaciones y recordatorios)</li>
                            <li><strong>MercadoPago</strong> (procesamiento de pagos de citas y suscripciones)</li>
                        </ul>
                        <p className="mt-2">
                            [BORRADOR] La región actual de hospedaje de la base de datos (AWS us-east-1) y las transferencias
                            internacionales asociadas requieren evaluación legal (art. 3 y 12 de la Ley 19.628 vigente hoy;
                            régimen de transferencias bajo la Ley 21.719, que rige desde el 15-10-2027).
                        </p>
                    </section>


                </div>

                <div className="mt-12 pt-6 border-t border-[#D9D2C7]/50 text-[11px] font-bold text-[#5E554E] uppercase tracking-widest">
                    Chronoa Solutions · Chile · Ley 19.628 · Ley 20.584 · Borrador {PRIVACY_VERSION} ({PRIVACY_UPDATED})
                </div>
            </div>
        </div>
    );
}
