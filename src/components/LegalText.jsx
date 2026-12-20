import React from 'react';

// Sub-componente a nivel de mÃ³dulo para mantener el diseÃ±o consistente en cada
// bloque sin recrear el componente en cada render (identidad estable).
function LegalSection({ num, title, children }) {
    return (
        <section className="relative pl-6 md:pl-8 border-l border-[#D9D2C7]/60 hover:border-[#8A7F74] transition-colors group">
            {/* Punto decorativo en la lÃ­nea */}
            <div className="absolute -left-[5px] top-1.5 w-2 h-2 rounded-full bg-[#D9D2C7] group-hover:bg-[#D3A9A0] transition-colors"></div>
            
            <h3 className="text-lg font-black text-[#241F1B] mb-3 flex items-center gap-3 tracking-tight">
                <span className="text-[11px] font-black bg-[#FBFAF8] text-[#5E554E] px-2.5 py-1 rounded-md border border-[#D9D2C7]/50 tracking-widest shadow-sm">
                    {num}
                </span>
                {title}
            </h3>
            <div className="text-sm font-medium text-[#5E554E] leading-relaxed space-y-4">
                {children}
            </div>
        </section>
    );
}

export default function LegalText() {
    return (
        <div className="space-y-10 max-w-4xl mx-auto py-4">
            <LegalSection num="01" title="AceptaciÃ³n de los TÃ©rminos">
                <p>Al suscribirse y utilizar Chronoa Solutions, el Usuario acepta cumplir con estos tÃ©rminos. El servicio se presta "tal cual" y segÃºn disponibilidad, enfocado en optimizar la gestiÃ³n administrativa y operativa de clÃ­nicas dentales en Chile y LatinoamÃ©rica.</p>
            </LegalSection>

            <LegalSection num="02" title="Naturaleza del Servicio">
                <p>Chronoa es una herramienta de apoyo administrativo y clÃ­nico. <strong className="text-[#241F1B] font-black">El Proveedor no practica la odontologÃ­a.</strong> El diagnÃ³stico, plan de tratamiento y las decisiones clÃ­nicas son responsabilidad exclusiva del profesional usuario.</p>
                <div className="bg-[#FBFAF8] border border-[#D9D2C7]/50 p-4 rounded-2xl text-xs">
                    <span className="font-black text-[#8A7F74] uppercase tracking-widest block mb-1">Nota sobre IA:</span>
                    El software asistido por Inteligencia Artificial (como el periodontograma por voz) es una ayuda tÃ©cnica diseÃ±ada para agilizar el registro, pero en ningÃºn caso reemplaza el criterio, revisiÃ³n y juicio clÃ­nico del dentista tratante.
                </div>
            </LegalSection>

            <LegalSection num="03" title="Propiedad y Privacidad de Datos (Ley 19.628)">
                <ul className="space-y-4">
                    <li className="flex gap-3">
                        <div className="w-1.5 h-1.5 rounded-full bg-[#46523C] mt-2 shrink-0"></div>
                        <div>
                            <strong className="text-[#241F1B] font-black block mb-0.5">Titularidad de la ficha:</strong> 
                            Los datos de salud y fichas clÃ­nicas cargados pertenecen Ã­ntegramente al Usuario (la clÃ­nica o el dentista titular). El Proveedor actÃºa Ãºnicamente como custodio y procesador tecnolÃ³gico.
                        </div>
                    </li>
                    <li className="flex gap-3">
                        <div className="w-1.5 h-1.5 rounded-full bg-[#46523C] mt-2 shrink-0"></div>
                        <div>
                            <strong className="text-[#241F1B] font-black block mb-0.5">Seguridad e Infraestructura:</strong> 
                            Usamos cifrado en trÃ¡nsito (TLS) y controles de acceso por rol. No contamos con certificaciones de seguridad especiales; el Usuario es responsable de mantener la confidencialidad de sus claves y de cerrar su sesiÃ³n en dispositivos compartidos.
                        </div>
                    </li>
                    <li className="flex gap-3">
                        <div className="w-1.5 h-1.5 rounded-full bg-[#46523C] mt-2 shrink-0"></div>
                        <div>
                            <strong className="text-[#241F1B] font-black block mb-0.5">Privacidad Estricta:</strong> 
                            Nos comprometemos legal y Ã©ticamente a no vender, ceder ni perfilar comercialmente los datos de sus pacientes bajo ninguna circunstancia.
                        </div>
                    </li>
                </ul>
            </LegalSection>

            <LegalSection num="04" title="Responsabilidades del Usuario">
                <p>El Usuario se obliga a cumplir con la normativa sanitaria vigente (incluyendo la <strong className="text-[#241F1B]">Ley 20.584</strong> sobre Derechos y Deberes de los Pacientes en Chile). AdemÃ¡s, asume la responsabilidad de realizar exportaciones o respaldos periÃ³dicos de su informaciÃ³n financiera y clÃ­nica (a travÃ©s de los formatos Excel/PDF provistos) como medida de precauciÃ³n estÃ¡ndar.</p>
            </LegalSection>

            <LegalSection num="05" title="SuscripciÃ³n y Pagos">
                <p>Los pagos se procesan de forma segura a travÃ©s de <strong className="text-[#241F1B] font-black">Mercado Pago</strong> (o pasarelas certificadas similares). El servicio funciona bajo la modalidad de suscripciÃ³n mensual automÃ¡tica.</p>
                <p>El no pago de la suscripciÃ³n resultarÃ¡ en la limitaciÃ³n de la cuenta a un modo de "solo lectura" durante 30 dÃ­as. Durante este periodo no se perderÃ¡ informaciÃ³n, pero no se podrÃ¡n ingresar nuevos datos. Tras este plazo de gracia, la cuenta podrÃ­a ser suspendida definitivamente.</p>
            </LegalSection>

            <LegalSection num="06" title="LimitaciÃ³n de Responsabilidad">
                <p>En la mÃ¡xima medida permitida por la ley, el Proveedor no serÃ¡ responsable por lucro cesante, pÃ©rdida de datos derivada de un mal manejo de contraseÃ±as por parte del equipo de la clÃ­nica, ni por interrupciones del servicio originadas por cortes de proveedores de internet o de infraestructura general en la nube.</p>
                <p>La responsabilidad mÃ¡xima del Proveedor ante cualquier evento se limitarÃ¡ al equivalente a los Ãºltimos 3 meses de suscripciÃ³n pagados por el Usuario.</p>
            </LegalSection>
        </div>
    );
}
