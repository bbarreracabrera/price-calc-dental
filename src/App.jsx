import React, { useState, useEffect, useMemo, useRef, useCallback, lazy, Suspense } from 'react';
import { Toaster, toast } from 'react-hot-toast';
import { supabase } from './supabase';
import { getLocalDate, THEMES, TEETH_UPPER, TEETH_LOWER, TEETH_UPPER_PED, TEETH_LOWER_PED, ANAMNESIS_TAGS } from './constants';

// --- ICONS ---
import { 
  Calculator, User, Users, Settings, Library, History, Moon, Sun, TrendingUp, Cloud, 
  Stethoscope, CalendarClock, Menu, ArrowLeft, Mail, Upload, Image as ImageIcon, 
  Wallet, Activity, FileQuestion, FileSignature, Printer, LogOut, ArrowRight, Droplets, 
  FileBarChart, MapPin, Phone, AlertTriangle, Shield, MessageCircle, FlaskConical, Box, X, Trash2,
  Clock
} from 'lucide-react';

// --- COMPONENTS & VIEWS ---
import { AuthScreen, TermsScreen } from './components/SystemModals';
import { useRealtimeNotifications } from './hooks/useRealtimeNotifications';
import Sidebar from './components/Sidebar';
import NetworkMonitor from './components/NetworkMonitor';
import LoadingScreen from './components/LoadingScreen';
import MainViewManager from './components/MainViewManager';
const LabDashboard     = lazy(() => import('./components/LabDashboard'));
// Tanda 1 Chronoa Lab: shell del lab auto-registrado (modelo enlazado)
const LabShell         = lazy(() => import('./components/lab/LabShell'));
// L6: pantalla de bloqueo por suscripción vencida (unificada clínicas/labs)
const SubscriptionBlocked = lazy(() => import('./components/SubscriptionBlocked'));
import { isVencida, applyReadOnlyGuard } from './utils/subscriptionGuard';
import { BILLING_DISABLED_MESSAGE, isBillingNotEnabled, readInvokeErrorPayload } from './utils/saasSubscribeErrors';
import { ReadOnlyChip } from './components/SubscriptionBlocked';
// --- CARGA DIFERIDA (code splitting) ---
// Rutas públicas y modales condicionales van lazy para no pesar en el bundle inicial.
const LandingPage = lazy(() => import('./components/LandingPage'));
const PublicBooking = lazy(() => import('./components/PublicBooking'));
const LandingPRA = lazy(() => import('./components/public/LandingPRA'));
const LandingCariogram = lazy(() => import('./components/public/LandingCariogram'));
const LandingLaboratorios = lazy(() => import('./components/LandingLaboratorios'));
const PrivacyPolicy = lazy(() => import('./components/PrivacyPolicy'));
const TermsPage = lazy(() => import('./components/TermsPage'));
const WelcomeTour = lazy(() => import('./components/WelcomeTour'));
const ImportPatientsModal = lazy(() => import('./components/ImportPatientsModal'));
const AddItemModal = lazy(() => import('./components/AddItemModal'));
const LoadPackModal = lazy(() => import('./components/LoadPackModal'));
const OnboardingModal = lazy(() => import('./components/OnboardingModal'));

// --- MODALS ---
import ToothModal from './components/ToothModal';
import ApptModal from './components/ApptModal';
import AbonoModal from './components/AbonoModal';
import CatalogModal from './components/CatalogModal';
import LabWorkModal from './components/LabWorkModal';
import { useDialog } from './components/DialogProvider';
import MPOAuthCallback from './components/MPOAuthCallback';
import CancelBooking from './components/CancelBooking';
import ResetPasswordPage from './components/ResetPasswordPage';

// --- UTILS & HOOKS ---
import { uploadLogo, uploadPatientImage } from './utils/uploadHandlers';
import { diffPerioSnapshot } from './utils/diffSnapshots';
import { computeBopStats, computeOlearyStats, buildPerioSnapshot, adjacentPerioTooth } from './utils/perioE2';
import { editablePerioTooth, updatePatientPerioTooth } from './utils/perioData';
import { useVoiceAssistant } from './hooks/useVoiceAssistant';
import { useClinicData } from './hooks/useClinicData';
import { getVaultItem, setVaultItem, clearVault } from './utils/cryptoVault';
import { isCancelledAppointment } from './utils/appointmentStatus';

export default function App() {
  const { confirm } = useDialog();

  // ==========================================
  // 1. ESTADOS GLOBALES (STATE)
  // ==========================================
  const [session, setSession] = useState(null);
  const [isInRecovery, setIsInRecovery] = useState(() => window.location.hash.includes('type=recovery'));
  const [linkError, setLinkError] = useState(null);
  const [runTour, setRunTour] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [themeMode, setThemeMode] = useState(() => localStorage.getItem('sc_theme_mode') || 'dark');
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [modal, setModal] = useState(null);
  const [publicClinicId, setPublicClinicId] = useState(null); 
  
  // Data
  const [config, setConfigLocal] = useState({ logo: null, hourlyRate: 25000, profitMargin: 30, name: "Profesional" });
  const [patientRecords, setPatientRecords] = useState({});
  const [appointments, setAppointments] = useState([]);
  const [financialRecords, setFinancialRecords] = useState([]); 
  const [protocols, setProtocols] = useState([]);
  const [inventory, setInventory] = useState([]); 
  const [sterilizationItems, setSterilizationItems] = useState([]); 
  const [catalog, setCatalog] = useState([]);
  const [labWorks, setLabWorks] = useState([]);
  const [supplyOrders, setSupplyOrders] = useState([]);
  const [team, setTeam] = useState([]); 
  const [userRole, setUserRole] = useState('admin');
  const [clinicOwner, setClinicOwner] = useState('');
  // Tanda 1 Chronoa Lab: tenant del lab auto-registrado (public.labs).
  // null = usuario de clínica (o lab invitado, que va por userRole 'lab').
  const [labProfile, setLabProfile] = useState(null);

  // === NOTIFICACIONES REALTIME ===
  const { notifications: rtNotifs, unreadCount: rtUnread, markAllRead: rtMarkAll, markRead: rtMarkOne, clearAll: rtClear } = useRealtimeNotifications(supabase, session, clinicOwner);

  // === LA LLAVE MAESTRA — verificada server-side vía Edge Function ===
  const [isMasterAdmin, setIsMasterAdmin] = useState(false);

  // L6: bloqueo unificado por suscripción vencida.
  // null = sin bloqueo; { kind: 'clinic'|'lab', sub } = bloqueado.
  const [subBlocked, setSubBlocked] = useState(null);
  // Tras "Ver mis datos en modo lectura": el overlay se retira pero el
  // guard de escritura (applyReadOnlyGuard) sigue activo.
  const [readOnlyMode, setReadOnlyMode] = useState(false);
  const [renewingSub, setRenewingSub] = useState(false);
  const restoreGuardRef = useRef(null);
  // F8/M4: tick de refetch de suscripción. Lo sube el listener de
  // visibilitychange (vuelta a la pestaña) y la vuelta desde MercadoPago
  // (?pago=exitoso); el guard L6 re-consulta saas_subscriptions con él.
  const [subRefreshTick, setSubRefreshTick] = useState(0);
  // F8/M4: vuelta desde MercadoPago parseada una sola vez al montar.
  const pagoExitosoRef = useRef(null);

  const [patientSearchQuery, setPatientSearchQuery] = useState('');

  const normalizeSearch = (str) =>
    (str || '').toString().toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[.\-\s]/g, '');

  const filteredPatientKeys = useMemo(() => {
    const keys = Object.keys(patientRecords);
    if (!patientSearchQuery || patientSearchQuery.length < 2) return keys;
    const q = normalizeSearch(patientSearchQuery);
    return keys.filter(k => {
      const p = patientRecords[k]?.personal || {};
      return (
        normalizeSearch(p.legalName).includes(q) ||
        normalizeSearch(p.rut).includes(q) ||
        normalizeSearch(p.phone).includes(q) ||
        normalizeSearch(p.email).includes(q) ||
        normalizeSearch(p.nickname).includes(q)
      );
    });
  }, [patientRecords, patientSearchQuery]);

  // Formularios y Vistas
  const [selectedPatientId, setSelectedPatientId] = useState(null);
  const [patientTab, setPatientTab] = useState('personal');
  const [activeFormType, setActiveFormType] = useState('general');
  const [viewingForm, setViewingForm] = useState(null);
  const [sessionData, setSessionData] = useState({ patientName: '', clinicalTime: 60, baseCost: 0, patientId: null });
  // El valor de quoteMode no se consume aquí; se conserva el estado porque MainViewManager recibe setQuoteMode.
  const [, setQuoteMode] = useState('calc');
  const [quoteItems, setQuoteItems] = useState([]);
  const [newQuoteItem, setNewQuoteItem] = useState({ name: '', price: '', tooth: '' });
  const [newCatalogItem, setNewCatalogItem] = useState({ name: '', price: '', id: null });
  const [prescription, setPrescription] = useState([]);
  const [medInput, setMedInput] = useState({ name: '', dosage: '' });
  const [newAppt, setNewAppt] = useState({ name: '', treatment: '', date: '', time: '', duration: 60, status: 'agendado', id: null }); 
  const [odontogramMode, setOdontogramMode] = useState('hallazgos');
  // Dentición única por paciente (clinical.dentition). Antes era un estado
  // global de la app y odontograma, periodontograma y voz podían discrepar.
  const odontogramType = (selectedPatientId && patientRecords[selectedPatientId]?.clinical?.dentition) || 'adulto';
  const [toothModalData, setToothModalData] = useState({ id: null, status: null, faces: { v: null, l: null, m: null, d: null, o: null }, notes: '', treatment: {name: '', status: 'planned'}, mode: 'hallazgos' });
  const [perioData, setPerioData] = useState({});
  const [consentTemplate, setConsentTemplate] = useState('general');
  const [consentText, setConsentText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [activeFolder, setActiveFolder] = useState('Radiografías');
  const [selectedImg, setSelectedImg] = useState(null);
  const [rxPatient, setRxPatient] = useState(null);
  const [newEvolution, setNewEvolution] = useState('');
  const [inventorySearch, setInventorySearch] = useState('');
  const [newItem, setNewItem] = useState({ name: '', stock: 0, min: 5, unit: 'u', id: null });
  const [paymentInput, setPaymentInput] = useState({ amount: '', method: 'Efectivo', date: getLocalDate(), receiptNumber: '' });
  const [selectedFinancialRecord, setSelectedFinancialRecord] = useState(null);
  const [newMember, setNewMember] = useState({ name: '', email: '', role: 'dentist' });
  const [financeTab, setFinanceTab] = useState('resumen');
  const [newLabWork, setNewLabWork] = useState({ patientId: '', patientName: '', workType: '', tooth: '', labName: '', sendDate: getLocalDate(), expectedDate: '', status: 'sent', id: null });
  const logoInputRef = useRef(null);

  // Al cambiar de paciente, la pieza/perio del modal anterior no debe seguir
  // viva (la voz y el modal podrían escribir en la ficha equivocada).
  useEffect(() => {
      setToothModalData(prev => ({ ...prev, id: null, perio: undefined, mode: 'hallazgos' }));
      setPerioData({});
  }, [selectedPatientId]);

  // ==========================================
  // 2. INICIALIZACIÓN Y HOOKS GLOBALES
  // ==========================================
  const notify = useCallback((m, variant = 'success') => {
      const base = { duration: 3000, style: { padding: '12px 16px', borderRadius: '16px', fontWeight: 'bold', fontSize: '13px' } };
      if (variant === 'error') {
          toast.error(m, { ...base, duration: 4000,
              style: { ...base.style, background: '#241F1B', color: '#fff', border: '1px solid #B92323' },
              iconTheme: { primary: '#B92323', secondary: '#fff' },
          });
      } else if (variant === 'info') {
          toast(m, { ...base, icon: 'ℹ️',
              style: { ...base.style, background: '#FBFAF8', color: '#241F1B', border: '1px solid #D9D2C7' },
          });
      } else {
          toast.success(m, { ...base,
              style: { ...base.style, background: '#46523C', color: '#fff' },
              iconTheme: { primary: '#fff', secondary: '#46523C' },
          });
      }
  }, []);

  useEffect(() => { document.title = "Chronoa Solutions | Software Dental"; }, []);

  // Densidad visual: aplicamos el zoom reducido en <html> (no en un div
  // anidado) para que las unidades `vh` se recalculen de forma consistente
  // en toda la app — igual que el zoom manual del navegador. Solo se activa
  // con sesión iniciada, para no afectar la landing page pública.
  useEffect(() => {
      const root = document.documentElement;
      if (session) {
          root.classList.add('app-zoomed');
      } else {
          root.classList.remove('app-zoomed');
      }
      return () => { root.classList.remove('app-zoomed'); };
  }, [session]);

  useEffect(() => {
      const hash = window.location.hash;
      if (!hash.includes('error=access_denied')) return;
      const params = new URLSearchParams(hash.slice(1));
      const errorCode = params.get('error_code');
      const errorDesc = params.get('error_description') || '';
      setLinkError({
          code: errorCode,
          description: errorDesc.replaceAll('+', ' ') || 'Enlace inválido',
          isExpired: errorDesc.includes('expired') || errorCode === 'otp_expired',
      });
      window.history.replaceState(null, '', window.location.pathname);
  }, []);
  
  useEffect(() => {
      const params = new URLSearchParams(window.location.search);
      if (params.get('reserva')) {
          setPublicClinicId(params.get('reserva'));
          return;
      }

      // Vuelta desde MercadoPago (?pago=...&cancel=...): las back_urls SIEMPRE
      // incluyen ?reserva=<slug> para caer en la reserva pública. Este fallback
      // cubre enlaces viejos/parciales para que el usuario vea el estado del
      // pago en lugar de la pantalla de cancelación (CancelBooking).
      if (params.get('pago') && params.get('cancel')) {
          setPublicClinicId(params.get('reserva') || '');
          return;
      }

      if (window.location.hash.includes('type=recovery')) setIsInRecovery(true);

      supabase.auth.getSession().then(({ data: { session } }) => {
          setSession(session);
      });

      const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
          if (event === 'PASSWORD_RECOVERY') setIsInRecovery(true);
          setSession(session);

          if (!session) {
              clearVault();
              setClinicOwner('');
              setUserRole('admin');
              setTeam([]);
          }
      });

      return () => subscription.unsubscribe();
  }, []);

  // Verifica estado master admin server-side al iniciar sesión
  // La validación se realiza mediante app_metadata del usuario en Supabase Auth
  useEffect(() => {
      if (!session) { setIsMasterAdmin(false); return; }
      supabase.functions.invoke('verify-master')
          .then(({ data }) => setIsMasterAdmin(data?.is_master === true))
          .catch(() => setIsMasterAdmin(false));
  }, [session]);

  // L6: detección de suscripción vencida (bloqueo unificado).
  // - Clínicas: fila saas_subscriptions propia (policy SELECT de la migración
  //   20261213100000). Sin fila (clínicas legacy previas al gate) NO bloquea.
  // - Labs del modelo enlazado (labProfile): labs.data.subscription.
  // - Labs INVITADOS (userRole 'lab', sin fila en labs): nunca se bloquean.
  // - Override master: isMasterAdmin (verificado server-side vía verify-master)
  //   nunca se bloquea.
  useEffect(() => {
      const email = session?.user?.email;
      if (!email || isMasterAdmin) { setSubBlocked(null); return; }
      // F5/A5: si el email tiene fila en labs, es lab tenant del modelo
      // enlazado AUNQUE también esté invitado en un team (userRole 'lab'):
      // el bloqueo unificado aplica vía labProfile (rama de abajo). Solo el
      // lab INVITADO puro (sin fila en labs) queda exento del bloqueo.
      if (userRole === 'lab' && !labProfile) { setSubBlocked(null); return; }
      let mounted = true;
      if (labProfile) {
          const sub = labProfile?.data?.subscription || null;
          setSubBlocked(isVencida(sub) ? { kind: 'lab', email, sub } : null);
          return;
      }
      supabase
          .from('saas_subscriptions')
          .select('status, next_billing_date, mp_preapproval_id')
          .eq('clinic_email', email)
          .maybeSingle()
          .then(({ data }) => {
              if (!mounted) return;
              setSubBlocked(data && isVencida(data) ? { kind: 'clinic', email, sub: data } : null);
          });
      return () => { mounted = false; };
  }, [session, isMasterAdmin, labProfile, userRole, subRefreshTick]);

  // L6: guard de escritura global en modo solo lectura. Se activa cuando hay
  // bloqueo (overlay o modo lectura) y se retira al renovar/desbloquear.
  useEffect(() => {
      const blocked = !!subBlocked && !isMasterAdmin;
      if (blocked && !restoreGuardRef.current) {
          restoreGuardRef.current = applyReadOnlyGuard(supabase, () => {
              toast.error('Suscripción vencida: modo solo lectura. Renueva tu plan para guardar cambios.');
          });
      } else if (!blocked && restoreGuardRef.current) {
          restoreGuardRef.current();
          restoreGuardRef.current = null;
          setReadOnlyMode(false);
      }
  }, [subBlocked, isMasterAdmin]);

  // F8/M4: refetch de suscripción al volver a la pestaña. Si MercadoPago
  // confirmó el pago (o llegó el webhook) mientras el usuario estaba fuera,
  // al pasar a visible se re-consulta saas_subscriptions (clínicas) vía el
  // guard L6 y el bloqueo se levanta sin recargar. Para labs del modelo
  // enlazado, LabShell refresca labs.data.subscription por su lado y el
  // mismo guard re-evalúa al llegar labProfile fresco.
  useEffect(() => {
      const onVisible = () => {
          if (document.visibilityState !== 'visible') return;
          setSubRefreshTick(t => t + 1);
      };
      document.addEventListener('visibilitychange', onVisible);
      return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // F8/M4: vuelta desde MercadoPago. saas-subscribe usa back_url
  // FRONTEND_URL/?pago=exitoso&entity=<tipo>&email=...: al montar se
  // detecta, se limpia la query de la URL (history.replaceState) y, con
  // sesión lista, se refresca la suscripción propia (tick del guard L6)
  // y se avisa al usuario con el notify normal de App.
  useEffect(() => {
      const params = new URLSearchParams(window.location.search);
      if (params.get('pago') !== 'exitoso') return;
      pagoExitosoRef.current = {
          entity: params.get('entity'),
          email: params.get('email'),
      };
      window.history.replaceState(null, '', window.location.pathname);
  }, []);

  useEffect(() => {
      const info = pagoExitosoRef.current;
      if (!info || !session) return;
      pagoExitosoRef.current = null;
      // El guard L6 re-consulta saas_subscriptions (clínicas); para labs,
      // LabShell recarga el tenant al montar y en visibilitychange.
      setSubRefreshTick(t => t + 1);
      notify('Pago registrado; si no se refleja, espera el webhook de Mercado Pago', 'info');
  }, [session, notify]);

  // Marca el lab como aceptado la primera vez que inicia sesión
  const markLabAsAccepted = async (labEmail, contextAdminEmail) => {
      try {
          // P1-7c: si el lab está enlazado a varias clínicas, la fila a
          // marcar se resuelve por el tenant del CONTEXTO de la UI
          // (admin_email actual, clinicOwner), no por "primera fila"
          // (antes: order admin_email + limit 1 => podía marcar la
          // aceptación en una clínica que el usuario ni está viendo).
          // Sin contexto no se adivina: no se escribe a ningún tenant.
          if (!contextAdminEmail) {
              console.warn('markLabAsAccepted: sin admin_email de contexto; no se marca aceptación.');
              return;
          }
          const { data: settingsRow, error: settingsReadError } = await supabase
              .from('settings')
              .select('admin_email, data')
              .eq('id', 'general')
              .eq('admin_email', contextAdminEmail)
              .filter('data->laboratories', 'cs', `[{"email":"${labEmail}"}]`)
              .maybeSingle();
          if (settingsReadError) throw settingsReadError;
          if (!settingsRow) return;
          const labs = settingsRow.data?.laboratories || [];
          const labIndex = labs.findIndex(l => l.email === labEmail);
          if (labIndex === -1 || labs[labIndex].accepted_at) return;
          labs[labIndex].accepted_at = new Date().toISOString();
          // Update acotado a la MISMA fila (id + admin_email), no a todas las
          // filas del admin ni a otros tenants.
          const { error: updateError } = await supabase
              .from('settings')
              .update({ data: { ...settingsRow.data, laboratories: labs } })
              .eq('id', 'general')
              .eq('admin_email', settingsRow.admin_email);
          if (updateError) throw updateError;
      } catch (e) {
          console.error('Error marcando lab como aceptado:', e);
      }
  };

  useEffect(() => {
      // clinicOwner es el admin_email cargado por useClinicData (equipo/
      // team o sesión): el tenant que la UI está mostrando. Esperarlo
      // evita resolver la fila por orden alfabético.
      if (!session || !userRole || !clinicOwner) return;
      if (userRole === 'lab' && session.user?.email) {
          markLabAsAccepted(session.user.email, clinicOwner);
      }
  }, [session, userRole, clinicOwner]);

  // TANDA 1 SHINING CLOUD LABS: detección del tenant de laboratorio.
  // Si el email de la sesión tiene fila en public.labs, el usuario es un lab
  // del modelo enlazado (auto-registrado) y la app se enruta al LabShell en
  // lugar del workspace de clínica. Los labs INVITADOS no tienen fila acá:
  // siguen por el flujo team/userRole 'lab' intacto. Si la migración aún no
  // está aplicada (tabla inexistente), data llega null y todo sigue igual.
  useEffect(() => {
      const email = session?.user?.email;
      if (!email) { setLabProfile(null); return; }
      let mounted = true;
      supabase
          .from('labs')
          .select('id, admin_email, data')
          .eq('admin_email', email)
          .is('deleted_at', null)
          .maybeSingle()
          .then(({ data, error }) => {
              if (!mounted) return;
              if (error && error.code !== '42P01') console.error('[labs] error detectando tenant:', error.message);
              setLabProfile(data || null);
          });
      return () => { mounted = false; };
  }, [session?.user?.email]);

  const {
      loadMorePatients, hasMorePatients, patientsLoading, totalPatients,
      isLoadingFinancials, hasOlderData, dateRange, setDateRange,
  } = useClinicData({
      session, setTeam, setUserRole, setClinicOwner, setConfigLocal,
      setPatientRecords, setAppointments, setFinancialRecords,
      setProtocols, setInventory, setCatalog, setLabWorks
  });

  // Migrar cola offline de texto plano al vault cifrado (ejecución única por sesión)
  useEffect(() => {
      const migrateOldVault = async () => {
          const userId = session?.user?.id;
          if (!userId) return;
          const oldQueue = localStorage.getItem('shining_offline_queue');
          if (oldQueue) {
              try {
                  const parsed = JSON.parse(oldQueue);
                  await setVaultItem('offline_queue', parsed, userId);
              } catch {
                  // dato corrupto — descartar
              } finally {
                  localStorage.removeItem('shining_offline_queue');
              }
          }
      };
      if (session?.user?.id) migrateOldVault();
  }, [session?.user?.id]);

  // Backfill: resolver patient_id en citas antiguas que solo tienen name
  useEffect(() => {
      if (!appointments?.length || !Object.keys(patientRecords).length) return;
      if (window.__apptBackfillDone) return;
      window.__apptBackfillDone = true;

      const needsBackfill = appointments.filter(a => !a.patient_id && a.name);
      if (!needsBackfill.length) return;

      const run = async () => {
          const duplicateNames = [];
          for (const appt of needsBackfill) {
              const matches = Object.values(patientRecords).filter(
                  p => p?.personal?.legalName === appt.name
              );
              if (matches.length === 1) {
                  await supabase
                      .from('appointments')
                      .update({ data: { ...appt, patient_id: matches[0].id } })
                      .eq('id', appt.id);
              } else if (matches.length > 1) {
                  duplicateNames.push(appt.name);
              }
          }
          const uniqueDuplicates = [...new Set(duplicateNames)];
          if (uniqueDuplicates.length >= 3 && userRole === 'admin' && !window.__duplicatesNotified) {
              window.__duplicatesNotified = true;
              notify(
                  `Hay ${uniqueDuplicates.length} pacientes con nombres duplicados ` +
                  `(${duplicateNames.length} citas sin vincular). Considera revisar la lista de pacientes.`,
                  'info'
              );
          }
      };
      run();
  }, [appointments, patientRecords, userRole, notify]);

  // --- CERRADURA DE SEGURIDAD PARA ROLES (Evita la Fuga de Rol) ---
  useEffect(() => {
      const verifyRole = async () => {
          if (session?.user?.email) {
              // Verificamos forzosamente si este correo es de un laboratorio en la base de datos
              const { data } = await supabase
                  .from('team')
                  .select('data')
                  .eq('data->>email', session.user.email)
                  .maybeSingle();
              
              if (data?.data?.role) {
                  setUserRole(data.data.role);
              }
          }
      };
      verifyRole();
  }, [session]);
  // ----------------------------------------------------------------

  useEffect(() => {
      if (!session || !clinicOwner) return;
      let mounted = true;
      const fetchSterilization = async () => {
          try {
              const { data, error } = await supabase
                  .from('sterilization')
                  .select('id, data')
                  .eq('admin_email', clinicOwner)
                  .is('deleted_at', null);
              if (!mounted) return;
              if (error) throw error;
              setSterilizationItems(data?.map(d => d.data) || []);
          } catch (err) {
              console.error('Error sterilization:', err);
          }
      };
      fetchSterilization();
      return () => { mounted = false; };
  }, [session, clinicOwner]);

  // ==========================================
  // 3. FUNCIONES DE BASE DE DATOS Y LÓGICA CORE
  // ==========================================
    const logAction = useCallback(async (action, details, patientId = null) => {
      try {
          if (!session?.user?.email) return;
          await supabase.from('audit_logs').insert({
              user_email: session.user.email, 
              action: action, 
              details: { ...details, id_paciente_ref: patientId },
              timestamp: new Date().toISOString(), 
              admin_email: clinicOwner || session.user.email
          });
      } catch (error) { 
          console.warn("Aviso de historial:", error); 
      }
  }, [session, clinicOwner]);

  const toggleTheme = () => { const modes = ['dark', 'light', 'blue']; const next = modes[(modes.indexOf(themeMode) + 1) % modes.length]; setThemeMode(next); localStorage.setItem('sc_theme_mode', next); };
  
const saveToOfflineVault = useCallback(async (table, id, data) => {
    const userId = session?.user?.id;
    if (!userId) return;
    console.warn(`Modo Offline: Guardando en bóveda cifrada [Tabla: ${table}]`);
    const queue = await getVaultItem('offline_queue', userId) || [];
    // P1-7d: estampar el tenant del dato al encolar (mismo email que usa
    // saveToSupabase). El replay NO debe usar el email global de la sesión:
    // si el contexto cambió entre encolar y sincronizar, el upsert golpearía
    // la fila de otro tenant (o fallaría por RLS).
    queue.push({
        table,
        id,
        data,
        admin_email: clinicOwner || session?.user?.email,
        timestamp: new Date().toISOString(),
    });
    await setVaultItem('offline_queue', queue, userId);
}, [session, clinicOwner]);

const saveToSupabase = useCallback(async (tableName, id, dataObj) => {
    if (navigator.onLine) {
        try {
            let payload = { id: id };
            if (tableName === 'clinic_config') {
                // Strip MP fields migrated to settings.data — they no longer exist as columns in clinic_config
                // Los alias con prefijo _ se extraen solo para excluirlos de safeData (no se usan).
                const {
                    mp_access_token: _mp_access_token,
                    mp_refresh_token: _mp_refresh_token,
                    mp_user_id: _mp_user_id,
                    mp_public_key: _mp_public_key,
                    mp_connected_at: _mp_connected_at,
                    appointment_price: _appointment_price,
                    require_payment_at_booking: _require_payment_at_booking,
                    ...safeData
                } = dataObj || {};
                payload = { id: id, ...safeData };
            } else if (tableName === 'clinical_evolutions') {
                payload = { id: id, ...dataObj };
            } else {
                payload.data = dataObj;
                payload.admin_email = clinicOwner || session?.user?.email;
            }

            // settings es multi-tenant: PK compuesta (id, admin_email). El
            // upsert DEBE declarar la PK completa; si no, PostgREST resolvería
            // ON CONFLICT (id) y una clínica nueva chocaría con la fila ajena
            // (UPDATE bloqueado por RLS => 403 => Modo Offline). Sólo settings
            // usa esta PK; el resto de tablas conserva el upsert de siempre.
            if (tableName === 'settings' && !payload.admin_email) {
                throw new Error('settings requiere admin_email para el upsert multi-tenant');
            }
            const upsertOptions = tableName === 'settings'
                ? { onConflict: 'id,admin_email' }
                : undefined;
            const { error } = await supabase.from(tableName).upsert([payload], upsertOptions);
            if (error) throw error;
            return true;
        } catch (err) {
            console.error(`Error guardando en ${tableName}:`, err);
            await saveToOfflineVault(tableName, id, dataObj);
            return false;
        }
    }
    else {
        await saveToOfflineVault(tableName, id, dataObj);
        return false;
    }
}, [clinicOwner, session, saveToOfflineVault]);
  
  const getPatient = useCallback((id) => {
      const base = { id, personal: { legalName: id }, anamnesis: { recent: '', remote: '', conditions: {} }, clinical: { teeth: {}, perio: {}, hygiene: {}, evolution: [] }, consents: [], images: [] };
      const existing = patientRecords[id];
      if (!existing) return base;
      return { ...base, ...existing, anamnesis: { ...base.anamnesis, ...(existing.anamnesis || {}) }, clinical: { ...base.clinical, ...(existing.clinical || {}) }, personal: existing.personal || base.personal };
  }, [patientRecords]);

  const savePatientData = useCallback(async (id, d, options = {}) => {
      const { skipLog = false } = options;
      setPatientRecords(prev => ({...prev, [id]: d}));
      await saveToSupabase('patients', id, d);
      if (!skipLog) {
          logAction('UPDATE_PATIENT', { patientName: d.personal?.legalName }, id);
      }
  }, [logAction, saveToSupabase]);

  const setOdontogramType = useCallback((type) => {
      if (!selectedPatientId || !['adulto', 'pediatrico', 'mixto'].includes(type)) return;
      const p = getPatient(selectedPatientId);
      if (p.clinical?.dentition === type) return;
      savePatientData(selectedPatientId, { ...p, clinical: { ...p.clinical, dentition: type } });
  }, [selectedPatientId, getPatient, savePatientData]);

  // ==========================================
  // 4. HANDLERS CLÍNICOS Y CEREBRO DE VOZ
  // ==========================================
  const handlePerioChange = (face, field, index, value) => {
      let val = value;
      if (value !== '' && value !== '-') { val = parseInt(value, 10); if(isNaN(val)) return; }
      setToothModalData(prev => {
          const currentPerio = prev.perio || {};
          const key = `${field}_${face}`; 
          const newArray = [...(currentPerio[key] || ['','',''])];
          newArray[index] = val;
          return { ...prev, perio: { ...currentPerio, [key]: newArray } };
      });
  };

  const calcNIC = (pd, mg) => {
      if (pd === '' || mg === '' || pd === undefined || mg === undefined || pd === '-' || mg === '-') return '-';
      return parseInt(pd) + parseInt(mg);
  };

  const getPerioStats = (dentition = odontogramType) => {
    if (!selectedPatientId) return { bop: 0, plaque: 0, nic: 0, sitesEvaluated: 0, sitesProbed: 0, bleedingSites: 0 };
    const p = getPatient(selectedPatientId);
    // Denominadores con fuente (docs/RESEARCH-PERIO-E2.md, Lang & Tonetti 2003
    // y O'Leary 1972): BOP se calcula sobre SITIOS SONDADOS (con dato de PD,
    // MG o marca BOP) y O'Leary sobre 4 superficies por pieza presente; en
    // ambos casos las piezas ausentes quedan fuera. Vacío ≠ 0: los sitios sin
    // dato no inflan ni el numerador ni el denominador.
    const piezasPerio = dentition === 'pediatrico'
        ? [...TEETH_UPPER_PED, ...TEETH_LOWER_PED]
        : dentition === 'mixto'
            ? [...TEETH_UPPER, ...TEETH_LOWER, ...TEETH_UPPER_PED, ...TEETH_LOWER_PED]
            : [...TEETH_UPPER, ...TEETH_LOWER];
    const bopStats = computeBopStats(p, piezasPerio);
    const olearyStats = computeOlearyStats(p, piezasPerio);
    let nicSum=0, nicCount=0;
    // NIC = PD + MG por sitio, solo sobre pares con dato real.
    piezasPerio.forEach(t => {
        const st = p.clinical?.teeth?.[t]?.status;
        const isMissing = Array.isArray(st) ? st.includes('missing') : st === 'missing';
        if (isMissing) return;
        const perio = p.clinical.perio?.[t] || {};
        const pdArr = [...(perio.pd_v || []), ...(perio.pd_l || [])];
        const mgArr = [...(perio.mg_v || []), ...(perio.mg_l || [])];
        pdArr.forEach((pd, i) => {
            const mg = mgArr[i];
            if (pd !== '' && pd !== undefined && pd !== '-' && mg !== '' && mg !== undefined && mg !== '-') {
                nicSum += parseInt(pd) + parseInt(mg);
                nicCount++;
            }
        });
    });
    return {
        bop: bopStats.pct,
        plaque: olearyStats.pct,
        nic: nicCount>0 ? Math.round(nicSum/nicCount) : 0,
        // sitesEvaluated ahora refleja los sitios realmente sondados (antes
        // era presencia×6); se conservan ambos nombres por compatibilidad.
        sitesEvaluated: bopStats.probed,
        sitesProbed: bopStats.probed,
        bleedingSites: bopStats.bleeding,
    };
  };

  const savePerioSnapshot = (dentition = odontogramType, examNote = '') => {
      const p = getPatient(selectedPatientId);
      if (!p) return;
      // Snapshot v2 (perioE2.js): agrega dateISO, examNote y schemaVersion:2
      // sobre el formato previo; los snapshots antiguos siguen leyéndose.
      const newSnapshot = buildPerioSnapshot({
          patient: p,
          dentition,
          stats: getPerioStats(dentition),
          examNote,
          now: new Date(),
      });
      savePatientData(selectedPatientId, { ...p, clinical: { ...p.clinical, perioHistory: [...(p.clinical.perioHistory || []), newSnapshot] }});
      notify(`Evolución Periodontal guardada con éxito (${newSnapshot.date})`);
  };

  const restoreSnapshot = async (snap) => {
      const p = getPatient(selectedPatientId);
      const diff = diffPerioSnapshot(snap, p.clinical);
      if (await confirm(diff, { confirmText: 'Aplicar' })) {
          savePatientData(selectedPatientId, { ...p, clinical: { ...p.clinical, perio: JSON.parse(JSON.stringify(snap.perio || {})), hygiene: JSON.parse(JSON.stringify(snap.hygiene || {})) }});
          notify(`Cargando evolución del ${snap.date}`);
          return true;
      }
      return false;
  };

  const sendWhatsApp = (phone, text) => {
      if (!phone) { notify("El paciente no tiene teléfono registrado."); return; }
      let cleanPhone = phone.replace(/\D/g, '');
      if (cleanPhone.length === 8 || cleanPhone.length === 9) cleanPhone = `56${cleanPhone}`;
      window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`, '_blank');
  };

  const getPatientPhone = (patientId, patientName) => {
      if (patientId && patientRecords[patientId]) {
          return patientRecords[patientId]?.personal?.phone || '';
      }
      if (patientName) {
          const matches = Object.values(patientRecords).filter(
              p => p?.personal?.legalName === patientName
          );
          if (matches.length === 1) return matches[0]?.personal?.phone || '';
          if (matches.length > 1) {
              console.warn(`Múltiples pacientes con nombre "${patientName}". Se requiere patient_id.`);
          }
      }
      return '';
  };

  const goToAdjacentTooth = (direction, explicitData = null) => {
      if (!toothModalData || !toothModalData.id) return;
      const currentId = toothModalData.id;
      const p = getPatient(selectedPatientId);
      if (!p) return;
      const dataToSave = explicitData || perioData;
      // FIX E2 (bug del informe E1, restauración de estado): la pieza origen
      // se guarda por el adaptador (preserva claves desconocidas/legadas y
      // sella schemaVersion) y la pieza destino se monta con
      // editablePerioTooth. Antes el modal destino arrancaba con perio
      // vacío: la UI mostraba blancos y "Guardar Clínica" escribía {}
      // sobre la pieza destino, borrando su periodontograma.
      let nextPatient = p;
      if (dataToSave && typeof dataToSave === 'object') {
          nextPatient = updatePatientPerioTooth(p, currentId, dataToSave);
          savePatientData(selectedPatientId, nextPatient);
      }
      const nextId = adjacentPerioTooth(currentId, direction);
      if (nextId) {
          const nextTooth = nextPatient.clinical?.teeth?.[nextId] || {};
          const nextPerio = editablePerioTooth(nextPatient.clinical?.perio?.[nextId]);
          setToothModalData({ id: nextId, mode: toothModalData.mode, ...nextTooth, faces: nextTooth.faces || {v:null, l:null, m:null, d:null, o:null}, treatment: nextTooth.treatment || {name:'', status:'planned'}, perio: nextPerio });
          setPerioData(nextPerio);
          notify(`Avanzando a pieza ${nextId}`);
      }
  };

    const setSelectedToothId = (id) => {
      if (id) {
          const p = getPatient(selectedPatientId);
          const tData = p.clinical?.teeth?.[id] || {};
          const pData = p.clinical?.perio?.[id] || {}; 

          setToothModalData({
              id: id,
              mode: patientTab === 'perio' ? 'perio' : odontogramMode,
              ...tData,
              faces: tData.faces || {v:null, l:null, m:null, d:null, o:null},
              treatment: tData.treatment || {name: '', status: 'planned'},
              // Base de edición normalizada: vacío ≠ 0, claves legadas y
              // desconocidas preservadas; nunca se monta perio crudo.
              perio: editablePerioTooth(pData) 
          });
          setModal('tooth');
      } else {
          setModal(null); 
      }
  };
  
  // Getter del estado VIVO del modal: el dictado por voz parte siempre del
  // estado actual del ToothModal, no del prop (que queda stale entre renders
  // y pisaba ediciones pendientes hechas a mano en el modal).
  const toothModalDataRef = useRef(toothModalData);
  useEffect(() => { toothModalDataRef.current = toothModalData; }, [toothModalData]);
  const getToothModalState = useCallback(() => toothModalDataRef.current, []);

  const { isListening, voiceStatus, isPerioVoiceActive, voiceFeedback, toggleVoice, startPerioDictation, voiceConfirmationEnabled, toggleVoiceConfirmation, micState, voiceBuffer, commitVoiceNotes, clearVoiceBuffer, undoLastVoice, strictMode, toggleStrictMode } = useVoiceAssistant({ notify, setToothModalData, setPerioData, goToAdjacentTooth, setSelectedToothId, odontogramType, getPatient, selectedPatientId, savePatientData, patientTab, activeTab, toothModalData, getToothModalState });

  const handleLogoUploadWrapper = useCallback((e) => uploadLogo(e, { setUploading, notify, clinicOwner, session, config, setConfigLocal, saveToSupabase }), [clinicOwner, session, config, saveToSupabase, notify]);
  const handleImageUploadWrapper = useCallback((file, optionsOrCategory) => {
    // Devolver la promesa/resultado es necesario para DSD (saber si subió,
    // en qué carpeta quedó y mostrar el error real). Antes se descartaba.
    const options = optionsOrCategory && typeof optionsOrCategory === 'object' ? optionsOrCategory : {};
    const category = typeof optionsOrCategory === 'string' ? optionsOrCategory : options.category;
    return uploadPatientImage(file, {
      selectedPatientId, setUploading, getPatient, activeFolder,
      folder: options.folder, category, savePatientData, notify, logAction,
    });
  }, [selectedPatientId, getPatient, activeFolder, savePatientData, logAction, notify]);

  // Puente visor DICOM/STL -> ficha: los visores (DicomViewerModal/StlViewerModal) llaman
  // window.__scUploadBridge(dataUrl) con la captura PNG para guardarla como imagen de la
  // ficha del paciente activo (mismo camino que uploadPatientImage). Efecto nulo si no hay paciente.
  useEffect(() => {
      if (!selectedPatientId) return;
      window.__scUploadBridge = (dataUrl) => {
          if (!dataUrl || !dataUrl.startsWith('data:image/png')) return false;
          try {
              const byteStr = atob(dataUrl.split(',')[1]);
              const bytes = new Uint8Array(byteStr.length);
              for (let i = 0; i < byteStr.length; i++) bytes[i] = byteStr.charCodeAt(i);
              const blob = new Blob([bytes], { type: 'image/png' });
              const ext = 'png';
              const name = `captura-visor-${Date.now()}.${ext}`;
              const file = new File([blob], name, { type: 'image/png' });
              handleImageUploadWrapper(file, 'captura-visor');
              return true;
          } catch (err) {
              console.error('[scUploadBridge]', err);
              return false;
          }
      };
      return () => { delete window.__scUploadBridge; };
  }, [selectedPatientId, handleImageUploadWrapper]);
  // generatePDF va por import dinámico: jsPDF y html2canvas salen del bundle inicial.
  // FIX C1: el import dinámico era el eslabón frágil — si el chunk no cargaba (Service
  // Worker con precache desactualizado tras un deploy, o red inestable), la promesa
  // rechazaba y el click moría en silencio sin notify. Ahora el error se reporta.
  const handleGeneratePDF = useCallback(async (type, data = null, opts = {}) => {
      try {
          const { generatePDF } = await import('./utils/pdfGenerator');
          return await generatePDF(type, data, { themeMode, config, selectedPatientId, getPatient, sessionData, patientRecords, prescription, notify, logAction, session, imprimir: !!opts.imprimir });
      } catch (e) {
          console.error('[pdf] No se pudo cargar el módulo de PDF (chunk lazy):', e);
          notify?.('No se pudo cargar el generador de PDF. Refresca la página (F5) para actualizar la app; si sigue fallando, revisa la nota del README sobre el Service Worker.', 'error');
          return null;
      }
  }, [themeMode, config, selectedPatientId, getPatient, sessionData, patientRecords, prescription, notify, logAction, session]);
  const saveToSupabaseWrapper = useCallback((t, id, d) => saveToSupabase(t, id, d), [saveToSupabase]);

  const handleOnboardingSave = async (form) => {
      // TANDA 1 SHINING CLOUD LABS: auto-registro del lab (modelo enlazado).
      // Se crea fila en public.labs (tenant propio), NO clinic_config/settings.
      // El enrutado al shell del lab lo hace el intercept de labProfile en el
      // render; los labs ya invitados (team) siguen por el flujo existente.
      if (form.accountType === 'lab') {
          const labId = `lab_${Date.now()}`;
          const labData = {
              name: form.name,
              rut: form.rut || '',
              phone: form.phone || '',
              address: form.address || '',
              schedule: '',
              logo: '',
              specialties: form.specialties || [],
              catalog: [],
              settings: {},
          };
          const { data, error } = await supabase
              .from('labs')
              .insert({ id: labId, admin_email: session.user.email, data: labData })
              .select('id, admin_email, data')
              .single();
          if (error) {
              console.error('[labs] error auto-registro:', error);
              notify('No se pudo crear el laboratorio: ' + error.message, 'error');
              return;
          }
          setLabProfile(data);
          notify(`¡Bienvenido/a, ${form.name.split(' ').slice(-1)[0]}! Tu laboratorio está listo.`);
          return;
      }
      const newConfig = { ...config, name: form.name, specialty: form.specialty, rut: form.rut, phone: form.phone || config.phone, address: form.address || config.address };
      setConfigLocal(newConfig);
      await saveToSupabase('settings', 'general', newConfig);
      notify(`¡Bienvenido/a, ${form.name.split(' ').slice(-1)[0]}!`);
  };

  // ==========================================
  // 5. DATOS DERIVADOS (UseMemo)
  // ==========================================
  const incomeRecords = useMemo(
      () => financialRecords.filter(f => {
          if (f.type && f.type !== 'income') return false;
          // financialRecords puede incluir un registro antiguo agregado para
          // registrarle un abono desde Deudores; los totales del rango no deben
          // incluir ese registro completo por su fecha antigua.
          if (!f.date || !dateRange?.start || !dateRange?.end) return true;
          return f.date >= dateRange.start && f.date <= dateRange.end;
      }),
      [financialRecords, dateRange]
  );
  const expenseRecords = useMemo(
      () => financialRecords.filter(f => f.type === 'expense' && (
          !f.date || !dateRange?.start || !dateRange?.end
          || (f.date >= dateRange.start && f.date <= dateRange.end)
      )),
      [financialRecords, dateRange]
  );
  const totalCollected = useMemo(
      () => incomeRecords.reduce((acc, rec) => {
          // Sumar pagos registrados en el arreglo 'payments'
          const paymentSum = (rec.payments || []).reduce((a, p) => a + (Number(p.amount) || 0), 0);
          // Si no hay arreglo de pagos, usar el campo 'paid' (legacy)
          const legacyPaid = (!rec.payments || rec.payments.length === 0) ? (Number(rec.paid) || 0) : 0;
          return acc + paymentSum + legacyPaid;
      }, 0),
      [incomeRecords]
  );
  const totalExpenses = useMemo(
      () => expenseRecords.reduce((a, b) => a + (Number(b.amount) || 0), 0),
      [expenseRecords]
  );
  const netProfit = useMemo(() => totalCollected - totalExpenses, [totalCollected, totalExpenses]);
  const totalDebt = useMemo(
      () => incomeRecords.reduce((acc, rec) => {
          const paid = (rec.payments || []).reduce((s, p) => s + Number(p.amount), 0) + (rec.paid && !rec.payments ? rec.paid : 0);
          const pending = (rec.total || 0) - paid;
          return acc + (pending > 0 ? pending : 0);
      }, 0),
      [incomeRecords]
  );
  
  const todaysAppointments = appointments
      .filter(a => a.date === getLocalDate() && !isCancelledAppointment(a))
      .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));

  const openApptModal = useCallback((apptData = {}) => {
    const now = new Date();
    const hour = now.getHours();
    const smartHour = (hour >= 8 && hour <= 17) ? `${String(hour + 1).padStart(2, '0')}:00` : '09:00';
    const targetPatientId = apptData.patient_id || selectedPatientId || null;
    const patientName = targetPatientId ? (getPatient(targetPatientId)?.personal?.legalName || '') : '';
    setNewAppt({
        name: patientName,
        treatment: 'Consulta general',
        date: getLocalDate(),
        time: smartHour,
        duration: 30,
        status: 'agendado',
        id: null,
        patient_id: targetPatientId,
        ...apptData
    });
    setModal('appt');
  }, [selectedPatientId, getPatient]);

  const updateAppointmentStatus = useCallback(async (appt, status) => {
      if (!appt?.id) {
          notify('La cita aún no está guardada. Ábrela para guardarla primero.', 'error');
          return false;
      }
      const updated = { ...appt, status };
      setAppointments(prev => prev.map(a => a.id === appt.id ? updated : a));
      const ok = await saveToSupabase('appointments', appt.id, updated);
      if (!ok) {
          setAppointments(prev => prev.map(a => a.id === appt.id ? appt : a));
          notify('No se pudo actualizar la cita. Revisa tu conexión e intenta de nuevo.', 'error');
          return false;
      }
      notify(status === 'atendida' ? 'Cita marcada como atendida' : 'Cita marcada como no asistió');
      return true;
  }, [saveToSupabase, notify]);

  const handleOrderCreate = useCallback(async (newOrder) => {
    if (!newOrder) return;
    const updatedOrders = [...supplyOrders, newOrder];
    setSupplyOrders(updatedOrders);
    await saveToSupabase('supply_orders', newOrder.id, newOrder);
    notify('Orden de insumos registrada');
  }, [supplyOrders, saveToSupabase, notify]);

  useEffect(() => {
    const handleKeyDown = (e) => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;
        if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
            e.preventDefault();
            document.querySelector('input[placeholder*="Buscar"]')?.focus();
            return;
        }
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        switch (e.key.toLowerCase()) {
            case 'n':
                setActiveTab('ficha');
                setSelectedPatientId(null);
                setTimeout(() => {
                    document.querySelector('input[placeholder="Buscar o Crear Paciente..."]')?.focus();
                }, 150);
                break;
            case 'a': openApptModal(); break;
            case 'p': setActiveTab('ficha'); break;
            case 'g': setActiveTab('agenda'); break;
            case 'f': setActiveTab('history'); break;
        }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openApptModal]);
  const filteredInventory = useMemo(() => { if(!inventorySearch) return inventory; return inventory.filter(i => i.name.toLowerCase().includes(inventorySearch.toLowerCase())); }, [inventory, inventorySearch]);
  
  const chartData = useMemo(() => {
      const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
      const today = new Date();
      const last6Months = [];

      for (let i = 5; i >= 0; i--) {
          const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
          last6Months.push({
              name: monthNames[d.getMonth()], 
              year: d.getFullYear(),
              month: d.getMonth(),
              ingresos: 0 
          });
      }

      incomeRecords.forEach(rec => {
          if (!rec.date) return;
          const recDate = new Date(rec.date);
          const paid = (rec.payments || []).reduce((s, p) => s + Number(p.amount), 0) + (rec.paid && !rec.payments ? Number(rec.paid) : 0);
          const targetMonth = last6Months.find(m => m.month === recDate.getMonth() && m.year === recDate.getFullYear());
          if (targetMonth) targetMonth.ingresos += paid; 
      });

      return last6Months.map(item => ({ name: item.name, ingresos: item.ingresos }));
  }, [incomeRecords]);

  const getRecalls = useMemo(() => {
      const now = new Date(); const sixMonthsAgo = new Date(); sixMonthsAgo.setMonth(now.getMonth() - 6);
      const futureAppts = appointments.filter(a => new Date(a.date) >= now);
      const futurePatientNames = new Set(futureAppts.map(a => a.name));
      const pastAppts = appointments.filter(a => new Date(a.date) <= sixMonthsAgo);
      const latestAppts = {};
      pastAppts.forEach(a => { if (!latestAppts[a.name] || new Date(a.date) > new Date(latestAppts[a.name].date)) latestAppts[a.name] = a; });
      return Object.values(latestAppts).filter(a => !futurePatientNames.has(a.name));
  }, [appointments]);

  const lowStockItems = useMemo(() => {
    return inventory.filter(item => {
        if (!item || !item.name || item.name.trim() === '') return false;
        const stockActual = Number(item.stock) || 0;
        const stockMinimo = Number(item.min) || 0;
        return stockActual <= stockMinimo;
    });
  }, [inventory]);

  const expirationAlerts = useMemo(() => {
      const today = new Date();
      const nextMonth = new Date();
      nextMonth.setDate(today.getDate() + 30);

      const alerts = { expired: [], near: [] };

      inventory.forEach(item => {
          item.batches?.forEach(batch => {
              if (batch.expiry) {
                  const expiryDate = new Date(batch.expiry);
                  if (expiryDate <= today) {
                      alerts.expired.push({ ...item, batch });
                  } else if (expiryDate <= nextMonth) {
                      alerts.near.push({ ...item, batch });
                  }
              }
          });
      });
      return alerts;
  }, [inventory]);

  // El temporizador del tour no debe reiniciarse si cambian otros campos de config:
  // los refs guardan el config y el saveToSupabase vigentes para el callback diferido.
  const tourConfigRef = useRef(config);
  const tourSaveRef = useRef(saveToSupabase);
  useEffect(() => {
      tourConfigRef.current = config;
      tourSaveRef.current = saveToSupabase;
  }, [config, saveToSupabase]);

  // --- TOUR DE BIENVENIDA ---
  useEffect(() => {
      if (!session?.user?.id) return;
      if (clinicOwner && config?.name === 'Profesional') return; // onboarding aún activo
      if (runTour) return;
      if (!clinicOwner) return; // datos aún no cargados
      if (!config?.name || config.name === 'Profesional') return;
      if (config?.tour_completed === true) return;

      const timer = setTimeout(async () => {
          const updatedConfig = { ...tourConfigRef.current, tour_completed: true };
          setConfigLocal(updatedConfig);
          await tourSaveRef.current('settings', 'general', updatedConfig);
          setRunTour(true);
      }, 2500);
      return () => clearTimeout(timer);
  }, [session?.user?.id, clinicOwner, config?.name, config?.tour_completed, runTour]);

  const handleTourComplete = useCallback(() => {
      setRunTour(false);
  }, []);

  const pendingLabWorks = useMemo(() => {
    return labWorks
        .filter(work => work.status !== 'Entregado' && work.status !== 'Finalizado')
        .sort((a, b) => new Date(a.expectedDate) - new Date(b.expectedDate))
        .slice(0, 5);
  }, [labWorks]);

  // ==========================================
  // 6. RENDERIZADO VISUAL
  // ==========================================
  
  if (publicClinicId) {
      return (
          <div className="min-h-screen bg-[#FBFAF8] text-[#241F1B] font-sans selection:bg-[#D3A9A0] selection:text-white flex flex-col">
              <Toaster position="bottom-center" />
              <Suspense fallback={null}>
                  <PublicBooking clinicId={publicClinicId} supabase={supabase} notify={notify} />
              </Suspense>
          </div>
      );
  }

  if (isInRecovery) {
    return <ResetPasswordPage 
        linkError={linkError}
        onComplete={() => { setIsInRecovery(false); window.location.href = '/'; }} 
    />;
  }

  const cancelToken = new URLSearchParams(window.location.search).get('cancel');
  if (cancelToken) {
    return <CancelBooking />;
  }

  if (window.location.pathname === '/mp-oauth-callback') {
    return <MPOAuthCallback />;
  }

  if (window.location.pathname === '/calculadora-periodontal') {
    return <Suspense fallback={null}><LandingPRA /></Suspense>;
  }

  if (window.location.pathname === '/calculadora-caries') {
    return <Suspense fallback={null}><LandingCariogram /></Suspense>;
  }

  if (window.location.pathname === '/privacidad') {
    return <Suspense fallback={null}><PrivacyPolicy /></Suspense>;
  }

  // C6: ruta de Términos y Condiciones (esqueleto borrador), junto a /privacidad.
  if (window.location.pathname === '/terminos') {
    return <Suspense fallback={null}><TermsPage /></Suspense>;
  }

  // F-A: la ruta /laboratorios solo renderizaba la landing: onLoginClick
  // hacía setShowLogin(true) pero el bloque de login (if !session, más
  // abajo) era inalcanzable desde acá, así que los CTA no hacían nada.
  // FIX: con showLogin se renderiza el MISMO patrón del bloque !session
  // (min-h-screen flex + botón Volver + <AuthScreen />). El botón Volver
  // usa setShowLogin(false): el estado no cambia la ruta, así que queda en
  // /laboratorios (vuelve a la landing de labs, no a la de clínicas).
  // El botón va con z-[200] porque AuthScreen es fixed inset-0 z-[100] y lo
  // taparía (en el patrón original del if !session quedaba debajo).
  // Tras autenticarse (session ≠ null) el flujo cae al enrutado de abajo:
  // labProfile → LabShell (lab tenant) o shell de clínica, según el tipo de
  // cuenta, exactamente como el resto de los logins.
  if (window.location.pathname === '/laboratorios' && !session) {
    if (showLogin) {
      return (
          <div className="min-h-screen flex bg-[#FBFAF8] text-[#2A2421] transition-all duration-500 font-sans">
              <button onClick={() => setShowLogin(false)} className="absolute top-6 left-6 z-[200] text-[#5C544D] hover:text-[#2A2421] flex items-center gap-2 font-bold text-sm transition-colors bg-white px-4 py-2 rounded-xl shadow-sm border border-stone-200">
                  <ArrowLeft size={16}/> Volver
              </button>
              <AuthScreen />
          </div>
      );
    }
    return <Suspense fallback={null}><LandingLaboratorios onLoginClick={() => setShowLogin(true)} /></Suspense>;
  }

  if (!session && linkError) {
      return (
          <div className="min-h-screen bg-[#FBFAF8] flex items-center justify-center p-4">
              <div className="bg-white rounded-3xl border border-[#D9D2C7] max-w-md w-full p-8 text-center shadow-lg">
                  <div className="w-16 h-16 rounded-2xl bg-[#D9A86C]/10 flex items-center justify-center mx-auto mb-4">
                      <Clock size={28} className="text-[#D9A86C]" />
                  </div>
                  <h1 className="text-2xl font-black text-[#241F1B] mb-2">
                      {linkError.isExpired ? 'Enlace expirado' : 'Enlace inválido'}
                  </h1>
                  <p className="text-sm text-[#5E554E] mb-6 leading-relaxed">
                      {linkError.isExpired
                          ? 'Este enlace ya no es válido. Los enlaces de acceso expiran después de 1 hora por seguridad.'
                          : 'No pudimos validar este enlace. Puede haber sido usado anteriormente o ser inválido.'}
                  </p>
                  <div className="bg-[#FBFAF8] border border-[#D9D2C7] rounded-2xl p-4 mb-6 text-left">
                      <p className="text-xs font-bold uppercase tracking-widest text-[#5E554E] mb-2">¿Qué hacer?</p>
                      <p className="text-sm text-[#241F1B] leading-relaxed">
                          Si la clínica te invitó, pídele que te <strong>reenvíe la invitación</strong>. Recibirás un email nuevo en unos minutos.
                      </p>
                  </div>
                  <button
                      onClick={() => { setLinkError(null); window.location.reload(); }}
                      className="w-full py-3 bg-[#241F1B] text-white font-bold rounded-2xl hover:opacity-90 transition-opacity"
                  >
                      Ir al inicio de sesión
                  </button>
              </div>
          </div>
      );
  }

  if (!session) {
      if (!showLogin) return <Suspense fallback={null}><LandingPage onLoginClick={() => setShowLogin(true)} /></Suspense>;
      return (
          <div className="min-h-screen flex bg-[#FBFAF8] text-[#2A2421] transition-all duration-500 font-sans">
              <button onClick={() => setShowLogin(false)} className="absolute top-6 left-6 z-50 text-[#5C544D] hover:text-[#2A2421] flex items-center gap-2 font-bold text-sm transition-colors bg-white px-4 py-2 rounded-xl shadow-sm border border-stone-200">
                  <ArrowLeft size={16}/> Volver al inicio
              </button>
              <AuthScreen />
          </div>
      );
  }

  // L6: pantalla de bloqueo boutique por suscripción vencida (clínicas y
  // labs del modelo enlazado; el master override nunca se bloquea y los
  // labs invitados llegan a acá con subBlocked null). "Ver mis datos en
  // modo lectura" entra al workspace con el guard de escritura activo.
  if (subBlocked && !isMasterAdmin && !readOnlyMode) {
      return (
          <Suspense fallback={<LoadingScreen />}>
              <SubscriptionBlocked
                  kind={subBlocked.kind}
                  email={subBlocked.email}
                  subscription={subBlocked.sub}
                  supabase={supabase}
                  onEnterReadOnly={() => setReadOnlyMode(true)}
              />
          </Suspense>
      );
  }

  // TANDA 1 SHINING CLOUD LABS: shell del lab del modelo enlazado.
  // F5/A5: la detección de tenant se resuelve ANTES del intercept del
  // portal invitado: si el email tiene fila en labs, el usuario ES lab
  // tenant → LabShell (con guard de suscripción, ver subBlocked). El
  // portal invitado (LabDashboard) queda solo para emails SIN fila en
  // labs: antes, un email con fila en labs E invitado en un team caía
  // acá y saltaba subBlocked (lab vencido operando sin bloqueo).
  if (labProfile) {
      return (
          <div className="min-h-screen bg-[#FBFAF8] text-[#241F1B] font-sans">
              <Toaster position="bottom-center" />
              <main className="min-h-screen overflow-y-auto">
                  <Suspense fallback={<LoadingScreen />}>
                      <LabShell
                          supabase={supabase}
                          session={session}
                          notify={notify}
                          labProfile={labProfile}
                          setLabProfile={setLabProfile}
                      />
                  </Suspense>
              </main>
          </div>
      );
  }
  
  // --- MAGIA: INTERCEPTAMOS AL LABORATORIO (portal invitado) ---
  // F5/A5: llega acá SOLO un userRole 'lab' SIN fila en labs (invitado
  // puro, sin cuenta propia): el portal invitado no evalúa suscripción.
  if (userRole === 'lab') {
      return (
          <div className="min-h-screen bg-[#FBFAF8] text-[#241F1B] font-sans">
              <Toaster position="bottom-center" />
              <main className="p-6 md:p-10 h-screen overflow-y-auto">
                  <Suspense fallback={<LoadingScreen />}>
                      <LabDashboard
                          config={config}
                          supabase={supabase}
                          notify={notify}
                          session={session}
                          clinicOwner={clinicOwner}
                      />
                  </Suspense>
              </main>
          </div>
      );
  }
  // ------------------------------------------
  
  const t = THEMES[themeMode] || THEMES.dark;
  const isWorkspaceActive = (activeTab === 'ficha' && selectedPatientId !== null) || activeTab === 'agenda';

  return (
    <div className="h-full flex bg-[#FBFAF8] text-[#2A2421] transition-all duration-500 font-sans overflow-hidden">
      <Toaster position="bottom-center" reverseOrder={false} />

      {readOnlyMode && subBlocked && (
          <ReadOnlyChip
              renewing={renewingSub}
              onRenew={async () => {
                  const email = session?.user?.email;
                  if (!email || renewingSub) return;
                  setRenewingSub(true);
                  try {
                      const body = { email };
                      if (subBlocked?.kind === 'lab') body.entity_type = 'lab';
                      const { data, error: invokeError } = await supabase.functions.invoke('saas-subscribe', { body });
                      // billing_not_enabled = cobro apagado por diseño: mensaje
                      // específico, no el genérico "intenta más tarde".
                      const payload = invokeError ? ((await readInvokeErrorPayload(invokeError)) ?? data) : data;
                      if (isBillingNotEnabled(payload)) {
                          toast.error(BILLING_DISABLED_MESSAGE);
                          setRenewingSub(false);
                          return;
                      }
                      if (data?.init_point) window.location.href = data.init_point;
                      else throw new Error('sin init_point');
                  } catch {
                      toast.error('No se pudo iniciar la renovación. Intenta más tarde.');
                      setRenewingSub(false);
                  }
              }}
          />
      )}
      
      {mobileMenuOpen && <div className="fixed inset-0 z-40 bg-[#2A2421]/30 backdrop-blur-sm md:hidden" onClick={()=>setMobileMenuOpen(false)}></div>}
      
      <Sidebar
          mobileMenuOpen={mobileMenuOpen} setMobileMenuOpen={setMobileMenuOpen}
          config={config} session={session} userRole={userRole}
          activeTab={activeTab} setActiveTab={setActiveTab}
          setSelectedPatientId={setSelectedPatientId} themeMode={themeMode}
          toggleTheme={toggleTheme} supabase={supabase}
          isWorkspaceActive={isWorkspaceActive}
          todayApptCount={todaysAppointments.length}
          isMasterAdmin={isMasterAdmin}
          notifications={rtNotifs}
          unreadCount={rtUnread}
          onMarkAllRead={rtMarkAll}
          onMarkRead={rtMarkOne}
          onClearAll={rtClear}
      />

      <MainViewManager 
        {...{
            activeTab, isMasterAdmin, supabase, notify, config, userRole, themeMode, t,
            totalCollected, totalExpenses, netProfit, chartData, todaysAppointments,
            setActiveTab, setFinanceTab, setModal, openApptModal, setSelectedPatientId,
            setQuoteMode, lowStockItems, pendingLabWorks, expirationAlerts, incomeRecords,
            financeTab, financialRecords, setFinancialRecords, expenseRecords, totalDebt,
            patientRecords, saveToSupabase, sendWhatsApp, getPatientPhone, onOpenAbonoModal: (record, pending) => { setSelectedFinancialRecord(record); setPaymentInput({amount: pending > 0 ? pending : '', method:'Efectivo', date: getLocalDate(), receiptNumber: '', quoteId: null}); setModal('abono'); },
            session, team, setTeam, clinicOwner, isLoadingFinancials, hasOlderData, dateRange, setDateRange,
            catalog, setCatalog, setNewCatalogItem, inventory, setInventory, filteredInventory,
            inventorySearch, setInventorySearch, setNewItem, labWorks, setLabWorks, setNewLabWork,
            setConfigLocal, logoInputRef, handleLogoUpload: handleLogoUploadWrapper, newMember, setNewMember,
            quoteItems, setQuoteItems, newQuoteItem, setNewQuoteItem, sessionData, setSessionData,
            getPatient, savePatientData, handleGeneratePDF, appointments, setAppointments, setNewAppt,
            onUpdateAppointment: updateAppointmentStatus,
            setPatientRecords, rxPatient, setRxPatient, medInput, setMedInput, prescription,
            setPrescription, getRecalls, supplyOrders, handleOrderCreate, sterilizationItems,
            setSterilizationItems, saveToSupabaseWrapper, setShowImportModal, setPatientSearchQuery,
            patientSearchQuery, filteredPatientKeys, totalPatients, hasMorePatients, loadMorePatients,
            patientsLoading, selectedPatientId, patientTab, setPatientTab, activeFormType,
            setActiveFormType, viewingForm, setViewingForm, odontogramMode, setOdontogramMode,
            odontogramType, setOdontogramType, toothModalData, setToothModalData, isListening,
            voiceStatus, toggleVoice, voiceConfirmationEnabled, toggleVoiceConfirmation,
            micState, voiceBuffer, commitVoiceNotes, clearVoiceBuffer, undoLastVoice, strictMode, toggleStrictMode,
            newEvolution, setNewEvolution, activeFolder, setActiveFolder,
            uploading, consentTemplate, setConsentTemplate, consentText, setConsentText, modal,
            setPerioData, restoreSnapshot, savePerioSnapshot, getPerioStats, logAction,
            handleImageUpload: handleImageUploadWrapper, setSelectedImg, setMobileMenuOpen, isWorkspaceActive
        }}
      />

      {/* --- RENDERIZADO DEL RADAR OFFLINE --- */}
      <NetworkMonitor />

      {/* --- MODALES --- */}
      {modal === 'tooth' && <ToothModal themeMode={themeMode} t={t} toothModalData={toothModalData} setToothModalData={setToothModalData} setModal={setModal} activeTab={activeTab} perioData={perioData} setPerioData={setPerioData} handlePerioChange={handlePerioChange} calcNIC={calcNIC} isPerioVoiceActive={isPerioVoiceActive} startPerioDictation={startPerioDictation} voiceFeedback={voiceFeedback} isListening={isListening} toggleVoice={toggleVoice}  catalog={catalog} getPatient={getPatient} selectedPatientId={selectedPatientId} savePatientData={savePatientData} notify={notify} goToAdjacentTooth={goToAdjacentTooth} setActiveTab={() => {setActiveTab('ficha'); setPatientTab('images');}}/>}   
      {modal === 'appt' && <ApptModal themeMode={themeMode} newAppt={newAppt} setNewAppt={setNewAppt} setModal={setModal} patientRecords={patientRecords} setPatientRecords={setPatientRecords} getPatient={getPatient} savePatientData={savePatientData} notify={notify} appointments={appointments} setAppointments={setAppointments} saveToSupabase={saveToSupabase} sendWhatsApp={sendWhatsApp} getPatientPhone={getPatientPhone} team={team} session={session} adminEmail={clinicOwner} />}
      {modal === 'abono' && selectedFinancialRecord && <AbonoModal themeMode={themeMode} selectedFinancialRecord={selectedFinancialRecord} setModal={setModal} paymentInput={paymentInput} setPaymentInput={setPaymentInput} financialRecords={financialRecords} setFinancialRecords={setFinancialRecords} saveToSupabase={saveToSupabase} notify={notify} session={session} team={team} patientRecords={patientRecords} handleGeneratePDF={handleGeneratePDF} />}      
      {modal === 'catalogItem' && <CatalogModal themeMode={themeMode} newCatalogItem={newCatalogItem} setNewCatalogItem={setNewCatalogItem} catalog={catalog} setCatalog={setCatalog} setModal={setModal} clinicOwner={clinicOwner} notify={notify} saveToSupabase={saveToSupabase} />}
      {modal === 'labWork' && (<LabWorkModal themeMode={themeMode} newLabWork={newLabWork} setNewLabWork={setNewLabWork} patientRecords={patientRecords} setModal={setModal} clinicOwner={clinicOwner} labWorks={labWorks} setLabWorks={setLabWorks} supabase={supabase} notify={notify} catalog={catalog} financialRecords={financialRecords} setFinancialRecords={setFinancialRecords} session={session} laboratories={config.laboratories || []} handleGeneratePDF={handleGeneratePDF} />)}
            {(modal === 'addItem' || modal === 'editItem') && <Suspense fallback={null}><AddItemModal themeMode={themeMode} newItem={newItem} setNewItem={setNewItem} setModal={setModal} inventory={inventory} setInventory={setInventory} saveToSupabase={saveToSupabaseWrapper} supabase={supabase} notify={notify} session={session} /></Suspense>}
      {modal === 'loadPack' && <Suspense fallback={null}><LoadPackModal themeMode={themeMode} setModal={setModal} protocols={protocols} setProtocols={setProtocols} sessionData={sessionData} setSessionData={setSessionData} supabase={supabase} notify={notify} /></Suspense>}
      
      {selectedImg && (
          <div className="fixed inset-0 z-[200] bg-[#2A2421]/90 backdrop-blur-md flex flex-col items-center justify-center p-4 cursor-pointer" onClick={()=>setSelectedImg(null)}>
              <img src={selectedImg} className="max-w-full max-h-[85%] rounded-2xl shadow-2xl border border-white/20 animate-in zoom-in-95" alt="Radiografía" />
              <span className="mt-6 px-6 py-2 rounded-full bg-white/10 text-white font-bold text-xs uppercase tracking-widest backdrop-blur-md">CLICK PARA CERRAR</span>
          </div>
      )}

      {clinicOwner && config.name === 'Profesional' && !labProfile && (
          <Suspense fallback={null}><OnboardingModal onSave={handleOnboardingSave} /></Suspense>
      )}

      <Suspense fallback={null}>
          <ImportPatientsModal
              isOpen={showImportModal}
              onClose={() => setShowImportModal(false)}
              session={session}
              clinicOwner={clinicOwner}
              onSuccess={() => window.location.reload()}
          />

          <WelcomeTour
              run={runTour}
              onComplete={handleTourComplete}
              setActiveTab={setActiveTab}
              setMobileMenuOpen={setMobileMenuOpen}
          />
      </Suspense>
    </div>
  );
}
