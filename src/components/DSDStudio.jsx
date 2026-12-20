// src/components/DSDStudio.jsx
import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
    X, Download, Save,
    Minus, Move, Palette, Presentation,
    PenTool, Square, Type, Eraser, Ruler, Check,
    AlertCircle, RefreshCw, Loader, Target, Circle, Trash2
} from 'lucide-react';
import {
    calculateToothBoxes, calculateSmileCurve, generateProportionReport
} from '../utils/dsdProportions';
import { getToothShapeType } from '../utils/dsdFdi';
import {
    DSD_DEFAULT_INCISOR_HEIGHT_MM,
    DSD_CALIBRATION_METHODS,
    computeCalibration,
    buildFallbackCalibration,
    normalizeCalibration,
    describeCalibration,
    lineLengthPx,
} from '../utils/dsdCalibration';
import { getAllSmileStyles, getSmileStyle } from '../utils/smileStyles';
import { loadDsdImage } from '../utils/dsdImages';
import { supabase as defaultSupabase } from '../supabase';
import DSDPresentationMode from './DSDPresentationMode';
import DSDAssistant from './DSDAssistant';

const COLORS = ['#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FF00FF', '#00FFFF', '#FFFFFF', '#000000'];
const BRUSH_SIZES = [1, 2, 4, 6, 8, 12];

// Altura promedio del incisivo central superior (fallback de calibración).
// La escala REAL mm/px viene de una referencia conocida dibujada en la foto
// (regla, contraster o el incisivo con valor ingresado); ver dsdCalibration.js
// y docs/RESEARCH-DSD-CALIBRACION.md. Este valor solo alimenta el modo
// "average" (sin calibración), que muestra aviso visible e incertidumbre ±9%.
const ALTURA_INCISIVO_PROMEDIO_MM = DSD_DEFAULT_INCISOR_HEIGHT_MM;

const STEPS = [
    { id: 'analysis', label: 'Análisis Facial', icon: Target },
    { id: 'proportions', label: 'Proporciones', icon: Ruler },
    { id: 'style', label: 'Estilo', icon: Palette },
    { id: 'refine', label: 'Ajuste Fino', icon: PenTool },
    { id: 'present', label: 'Presentación', icon: Presentation },
];

export default function DSDStudio({
    imageUrl,
    imagePath,
    onClose,
    onSave,
    onDownload,
    patientName,
    supabase,
    photoSlotLabel,
    notify: notifyProp,
    currentImageId = null,
    initialCalibration = null,
    onCalibrationChange,
}) {
    // --- REFERENCIAS ---
    const canvasRef = useRef(null);
    const containerRef = useRef(null);
    const imageRef = useRef(null);

    // --- ESTADOS DE PASO ---
    const [currentStep, setCurrentStep] = useState(0);
    const [stepCompleted, setStepCompleted] = useState([false, false, false, false, false]);

    // --- ESTADOS DE IMAGEN ---
    const [imageLoaded, setImageLoaded] = useState(false);
    const [imageError, setImageError] = useState(false);
    const [imageLoading, setImageLoading] = useState(true);
    const [imageErrorDetail, setImageErrorDetail] = useState('');
    const [imageRetryKey, setImageRetryKey] = useState(0);
    const [brightness, setBrightness] = useState(100);
    const [contrast, setContrast] = useState(100);
    const [saturation, setSaturation] = useState(100);
    const [rotation, setRotation] = useState(0);
    const [scale, setScale] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });

    // --- CALIBRACIÓN Y REFERENCIAS ---
    // Calibración real mm/px por foto: escala derivada de una referencia de
    // longitud conocida dibujada en ESTA foto (regla/contraster/incisivo).
    // Se guarda por foto en el proyecto vía onCalibrationChange(DSDTab).
    const [calibration, setCalibration] = useState(() => normalizeCalibration(initialCalibration));
    const [calibrationDraft, setCalibrationDraft] = useState(null); // {start, end} línea en curso
    const [calibrationMethod, setCalibrationMethod] = useState('reference_line');
    const [calibrationMm, setCalibrationMm] = useState('');
    const calibrationMeta = describeCalibration(calibration);
    const [pixelPerMM, setPixelPerMM] = useState(null);
    const [referencePoints, setReferencePoints] = useState(null);

    // --- OVERLAYS ---
    const [overlays, setOverlays] = useState({
        midline: false,
        interpupillary: false,
        commissural: false,
        smileCurve: false,
        teethBoxes: false,
        proportionGrid: false,
        toothShapes: false,
    });
    const [overlayOpacity] = useState(0.5);
    const [overlayPositions, setOverlayPositions] = useState({
        midline: 0.5,
        interpupillary: 0.25,
        commissural: 0.65,
        smileCurveIntensity: 0.5,
    });
    const [draggingOverlay, setDraggingOverlay] = useState(null);

    // --- PROPORCIONES ---
    const [proportionTheory, setProportionTheory] = useState('RED');
    const [referenceWidth, setReferenceWidth] = useState(8);
    const [teethBoxes, setTeethBoxes] = useState([]);

    // --- DIBUJO ---
    const [drawMode, setDrawMode] = useState('pointer');
    const [drawColor, setDrawColor] = useState('#FF0000');
    const [drawSize, setDrawSize] = useState(4);
    const [drawings, setDrawings] = useState([]);
    const [currentDrawing, setCurrentDrawing] = useState(null);
    const [isDrawing, setIsDrawing] = useState(false);

    // --- ESTILOS ---
    const [selectedStyleId, setSelectedStyleId] = useState('oval');
    const smileStyles = getAllSmileStyles();
    const currentStyle = getSmileStyle(selectedStyleId);

    // --- PRESENTACIÓN ---
    const [presentationMode, setPresentationMode] = useState(false);
    const [presentationImage, setPresentationImage] = useState(null);

    // --- UI ---
    const [showAssistant, setShowAssistant] = useState(false);
    const [, setAutoDesignGenerated] = useState(false);

    // --- NOTIFICACIÓN ---
    const notify = (msg, type = 'info') => {
        if (typeof notifyProp === 'function') notifyProp(msg, type);
        else if (window.notify) window.notify(msg, type);
        else alert(msg);
    };

    // Sincroniza pixelPerMM con la calibración activa (escala real si existe).
    useEffect(() => {
        if (calibration?.pixelsPerMM) setPixelPerMM(calibration.pixelsPerMM);
    }, [calibration]);

    // Persistencia por foto: notifica al padre (DSDTab guarda en dsdProject
    // .projectImages[img].calibration) cada vez que la calibración cambia.
    useEffect(() => {
        if (typeof onCalibrationChange === 'function' && calibration) {
            onCalibrationChange(calibration);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar la calibración
    }, [calibration]);

    // --- CARGA DE IMAGEN ---
    // Cliente de Storage: usa el prop y, si el editor se abrió desde la
    // galería sin pasarlo, cae al cliente global para poder firmar el path.
    const storageClient = supabase || defaultSupabase;

    useEffect(() => {
        if (!imageUrl) {
            setImageError(true);
            setImageErrorDetail('No se recibió una imagen para editar.');
            setImageLoading(false);
            return;
        }

        let cancelled = false;
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;

        setImageLoading(true);
        setImageError(false);
        setImageErrorDetail('');
        setImageLoaded(false);

        const loadImage = async () => {
            try {
                // Bucket privado: firma el path REAL de la ficha (patientId/...)
                // y descarga; loadDsdImage revoca su objectURL temporal (antes
                // se revocaba `urlToLoad`, que podía ser la URL firmada remota).
                const img = await loadDsdImage({
                    imageUrl,
                    imagePath,
                    supabase: storageClient,
                    signal: controller?.signal,
                });
                if (cancelled) return;
                imageRef.current = img;
                setImageLoaded(true);
                setImageLoading(false);
            } catch (error) {
                if (cancelled || error?.name === 'AbortError') return;
                console.error('Error loading image:', error);
                setImageError(true);
                setImageLoading(false);
                setImageErrorDetail(error?.message || 'No se pudo cargar la imagen.');
                notify('No se pudo cargar la foto: ' + (error?.message || 'verifica la imagen.'), 'error');
            }
        };

        loadImage();
        return () => {
            cancelled = true;
            controller?.abort();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- incluir drawCanvas/notify reiniciaría la carga de la imagen en cada render
    }, [imageUrl, imagePath, storageClient, imageRetryKey]);

    // --- REDIBUJAR ---
    useEffect(() => {
        if (imageLoaded) drawCanvas();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- drawCanvas usa exactamente estos estados; agregarlo re-dispara el render
    }, [
        imageLoaded,
        brightness, contrast, saturation, rotation, scale, pan,
        overlays, overlayOpacity, overlayPositions,
        proportionTheory, referenceWidth, pixelPerMM,
        drawings, selectedStyleId, teethBoxes
    ]);

    // --- CÁLCULO DE CAJAS DENTALES (separado del dibujo) ---
    // FIX: antes este cálculo vivía dentro de drawOverlays() y llamaba a
    // setTeethBoxes() en cada frame. Como calculateToothBoxes() devuelve un
    // array NUEVO cada vez, React detectaba un cambio de estado en cada
    // dibujo -> disparaba el useEffect de arriba (que depende de teethBoxes)
    // -> volvía a dibujar -> volvía a calcular -> volvía a setTeethBoxes...
    // un ciclo de renders infinito que se activaba justo al generar el
    // diseño automático (cuando overlays.teethBoxes pasa a true). Ahora el
    // cálculo ocurre en su propio efecto, solo cuando sus inputs reales
    // cambian, y el dibujo simplemente lee del estado.
    useEffect(() => {
        if (!overlays.teethBoxes || !imageLoaded || !canvasRef.current) return;
        const canvas = canvasRef.current;
        const style = getSmileStyle(selectedStyleId);
        const boxes = calculateToothBoxes({
            imageWidth: canvas.width,
            imageHeight: canvas.height,
            midlineX: canvas.width * overlayPositions.midline,
            toothStartY: canvas.height * 0.55,
            toothHeight: canvas.height * 0.25,
            proportionTheory,
            referenceWidth,
            pixelPerMM: pixelPerMM || 10,
            pdiRatio: style?.proportions?.pdi || 0.78
        });
        setTeethBoxes(boxes);
    }, [
        overlays.teethBoxes,
        overlayPositions.midline,
        proportionTheory,
        referenceWidth,
        pixelPerMM,
        imageLoaded,
        selectedStyleId
    ]);

    const drawCanvas = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas || !imageRef.current) return;
        const ctx = canvas.getContext('2d');
        const img = imageRef.current;

        canvas.width = img.width;
        canvas.height = img.height;

        // Imagen
        ctx.save();
        ctx.translate(pan.x, pan.y);
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((rotation * Math.PI) / 180);
        ctx.scale(scale, scale);
        ctx.translate(-canvas.width / 2, -canvas.height / 2);

        ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
        ctx.drawImage(img, 0, 0);
        ctx.restore();

        // Overlays
        ctx.save();
        ctx.globalAlpha = overlayOpacity;
        drawOverlays(ctx, canvas);
        ctx.restore();

        // Siluetas dentales
        if (overlays.toothShapes && teethBoxes.length > 0) {
            ctx.save();
            drawToothShapes(ctx);
            ctx.restore();
        }

        // Dibujos
        ctx.save();
        drawings.forEach(drawing => drawShape(ctx, drawing));
        ctx.restore();

        // Línea de calibración: borrador confirmado + línea en curso.
        ctx.save();
        ctx.strokeStyle = '#00E5FF';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        const drawCalLine = (line) => {
            if (!line?.start || !line?.end) return;
            ctx.beginPath();
            ctx.moveTo(line.start.x, line.start.y);
            ctx.lineTo(line.end.x, line.end.y);
            ctx.stroke();
        };
        drawCalLine(calibrationDraft);
        if (currentDrawing?.type === 'calibrate') drawCalLine(currentDrawing);
        ctx.setLineDash([]);
        ctx.fillStyle = '#00E5FF';
        ctx.font = 'bold 12px Arial';
        if (calibrationDraft?.lengthPx) {
            ctx.fillText(`Ref: ${Math.round(calibrationDraft.lengthPx)} px`, calibrationDraft.start.x + 6, calibrationDraft.start.y - 6);
        }
        ctx.restore();

        if (currentDrawing && isDrawing) {
            ctx.save();
            drawShape(ctx, currentDrawing);
            ctx.restore();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- drawOverlays/drawToothShapes se definen después y dependen de estos mismos estados
    }, [imageLoaded, brightness, contrast, saturation, rotation, scale, pan,
        overlays, overlayOpacity, overlayPositions,
        proportionTheory, referenceWidth, pixelPerMM,
        drawings, currentDrawing, isDrawing, selectedStyleId, teethBoxes,
        calibrationDraft]);

    const drawOverlays = (ctx, canvas) => {
        const w = canvas.width;
        const h = canvas.height;

        if (overlays.midline) {
            const x = w * overlayPositions.midline;
            ctx.strokeStyle = '#00FF00';
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 5]);
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#00FF00';
            ctx.font = 'bold 12px Arial';
            ctx.fillText('Midline', x + 5, 20);
        }

        if (overlays.interpupillary) {
            const y = h * overlayPositions.interpupillary;
            ctx.strokeStyle = '#FF00FF';
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 5]);
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#FF00FF';
            ctx.font = 'bold 12px Arial';
            ctx.fillText('Interpupillary', 5, y - 5);
        }

        if (overlays.commissural) {
            const y = h * overlayPositions.commissural;
            ctx.strokeStyle = '#FFFF00';
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 5]);
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#FFFF00';
            ctx.font = 'bold 12px Arial';
            ctx.fillText('Commissural', 5, y - 5);
        }

        if (overlays.smileCurve) {
            const points = calculateSmileCurve(w, h, overlayPositions.smileCurveIntensity, overlayPositions.commissural);
            ctx.strokeStyle = '#FF6B9D';
            ctx.lineWidth = 3;
            ctx.beginPath();
            points.forEach((p, i) => {
                if (i === 0) ctx.moveTo(p.x, p.y);
                else ctx.lineTo(p.x, p.y);
            });
            ctx.stroke();
            ctx.fillStyle = '#FF6B9D';
            ctx.font = 'bold 12px Arial';
            ctx.fillText('Smile Curve', 5, points[0].y + 20);
        }

        if (overlays.teethBoxes) {
            // FIX: ya no se calcula aquí (ver el useEffect dedicado más arriba).
            // Esto solo dibuja las cajas que ya están en el estado `teethBoxes`.
            ctx.strokeStyle = '#00CCFF';
            ctx.lineWidth = 2;
            ctx.font = 'bold 10px Arial';
            ctx.fillStyle = '#00CCFF';
            teethBoxes.forEach(box => {
                ctx.strokeRect(box.x, box.y, box.width, box.height);
                ctx.fillText(box.id, box.x + 5, box.y + 15);
                if (box.width && box.height) {
                    const ratio = (box.width / box.height).toFixed(2);
                    ctx.fillText(ratio, box.x + 5, box.y + box.height - 5);
                }
            });
        }

        if (overlays.proportionGrid) {
            const cellW = w / 3;
            const cellH = h / 3;
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 3]);
            for (let i = 1; i < 3; i++) {
                ctx.beginPath();
                ctx.moveTo(cellW * i, 0);
                ctx.lineTo(cellW * i, h);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(0, cellH * i);
                ctx.lineTo(w, cellH * i);
                ctx.stroke();
            }
            ctx.setLineDash([]);
        }
    };

    const drawToothShapes = (ctx) => {
        const style = getSmileStyle(selectedStyleId);
        if (!style || !style.toothShapes) return;

        const boxes = teethBoxes;
        if (!boxes || boxes.length === 0) return;

        const shapeColor = style.colorHex || '#00CCFF';
        ctx.strokeStyle = shapeColor;
        ctx.lineWidth = 2;
        ctx.fillStyle = shapeColor + '20';
        ctx.font = 'bold 10px Arial';
        ctx.fillStyle = '#FFF';

        boxes.forEach(box => {
            // FDI explícito: 11/21 central, 12/22 lateral, 13/23 canino,
            // 14/24 y 15/25 premolares, 16/26 a 18/28 molares.
            const toothType = getToothShapeType(box.id);

            const shapePoints = style.toothShapes[toothType];
            if (!shapePoints) return;

            const scaledPoints = shapePoints.map(p => ({
                x: box.x + p.x * box.width,
                y: box.y + p.y * box.height
            }));

            ctx.beginPath();
            scaledPoints.forEach((p, i) => {
                if (i === 0) ctx.moveTo(p.x, p.y);
                else ctx.lineTo(p.x, p.y);
            });
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#FFF';
            ctx.font = 'bold 10px Arial';
            ctx.fillText(box.id, box.x + 5, box.y + 15);
        });
    };

    const drawShape = (ctx, drawing) => {
        if (!drawing) return;
        ctx.save();
        ctx.strokeStyle = drawing.color || '#FF0000';
        ctx.fillStyle = drawing.color || '#FF0000';
        ctx.lineWidth = drawing.size || 2;
        ctx.globalAlpha = drawing.opacity || 1;

        switch (drawing.type) {
            case 'pen':
                if (drawing.points && drawing.points.length > 1) {
                    ctx.beginPath();
                    ctx.moveTo(drawing.points[0].x, drawing.points[0].y);
                    for (let i = 1; i < drawing.points.length; i++) {
                        ctx.lineTo(drawing.points[i].x, drawing.points[i].y);
                    }
                    ctx.stroke();
                }
                break;
            case 'line':
                if (drawing.start && drawing.end) {
                    ctx.beginPath();
                    ctx.moveTo(drawing.start.x, drawing.start.y);
                    ctx.lineTo(drawing.end.x, drawing.end.y);
                    ctx.stroke();
                }
                break;
            case 'rect':
                if (drawing.start && drawing.end) {
                    const x = Math.min(drawing.start.x, drawing.end.x);
                    const y = Math.min(drawing.start.y, drawing.end.y);
                    const w = Math.abs(drawing.end.x - drawing.start.x);
                    const h = Math.abs(drawing.end.y - drawing.start.y);
                    ctx.strokeRect(x, y, w, h);
                }
                break;
            case 'text':
                if (drawing.position && drawing.text) {
                    ctx.font = `${drawing.size * 4}px Arial`;
                    ctx.fillText(drawing.text, drawing.position.x, drawing.position.y);
                }
                break;
            default:
                break;
        }
        ctx.restore();
    };

    // --- MANEJADORES DE MOUSE ---
    const handleCanvasMouseDown = (e) => {
        if (currentStep !== 0 && currentStep !== 1 && currentStep !== 3) return;

        const rect = canvasRef.current.getBoundingClientRect();
        const x = (e.clientX - rect.left) * (canvasRef.current.width / rect.width);
        const y = (e.clientY - rect.top) * (canvasRef.current.height / rect.height);

        // Modo calibración: dibuja una línea sobre la referencia conocida
        // (regla, contraster o el incisivo central). Disponible en pasos 0 y 1.
        if (drawMode === 'calibrate') {
            setIsDrawing(true);
            setCurrentDrawing({ type: 'calibrate', start: { x, y }, end: { x, y } });
            return;
        }

        if (currentStep === 0) {
            const overlaysToCheck = [
                { id: 'midline', value: overlayPositions.midline, type: 'vertical' },
                { id: 'interpupillary', value: overlayPositions.interpupillary, type: 'horizontal' },
                { id: 'commissural', value: overlayPositions.commissural, type: 'horizontal' },
            ];
            for (const o of overlaysToCheck) {
                if (!overlays[o.id]) continue;
                const pos = o.type === 'vertical' ? overlayPositions[o.id] * canvasRef.current.width : overlayPositions[o.id] * canvasRef.current.height;
                const coord = o.type === 'vertical' ? x : y;
                if (Math.abs(coord - pos) < 15) {
                    setDraggingOverlay(o.id);
                    return;
                }
            }
            return;
        }

        if (currentStep === 3) {
            if (drawMode !== 'pointer') {
                setIsDrawing(true);
                const newDrawing = {
                    type: drawMode,
                    color: drawColor,
                    size: drawSize,
                    points: drawMode === 'pen' ? [{ x, y }] : [],
                    start: drawMode === 'line' || drawMode === 'rect' ? { x, y } : null,
                    end: null,
                    position: drawMode === 'text' ? { x, y } : null,
                    text: '',
                };
                setCurrentDrawing(newDrawing);
            }
        }
    };

    const handleCanvasMouseMove = (e) => {
        const rect = canvasRef.current.getBoundingClientRect();
        const x = (e.clientX - rect.left) * (canvasRef.current.width / rect.width);
        const y = (e.clientY - rect.top) * (canvasRef.current.height / rect.height);

        if (draggingOverlay) {
            const id = draggingOverlay;
            const isVertical = id === 'midline';
            const newPos = isVertical ? x / canvasRef.current.width : y / canvasRef.current.height;
            setOverlayPositions(prev => ({
                ...prev,
                [id]: Math.max(0, Math.min(1, newPos))
            }));
            return;
        }

        if (isDrawing && currentDrawing && (currentStep === 3 || drawMode === 'calibrate')) {
            const updated = { ...currentDrawing };
            if (drawMode === 'pen') {
                updated.points = [...updated.points, { x, y }];
            } else if (drawMode === 'line' || drawMode === 'rect' || drawMode === 'calibrate') {
                updated.end = { x, y };
            }
            setCurrentDrawing(updated);
        }
    };

    const handleCanvasMouseUp = () => {
        if (draggingOverlay) {
            setDraggingOverlay(null);
            return;
        }

        // Modo calibración: disponible en los pasos 0 y 1; al soltar la
        // línea se guarda el borrador para que el panel pida la longitud
        // conocida de la referencia y el método.
        if (isDrawing && currentDrawing && drawMode === 'calibrate') {
            const lengthPx = lineLengthPx(currentDrawing.start, currentDrawing.end);
            if (lengthPx && lengthPx >= 5) {
                setCalibrationDraft({ start: currentDrawing.start, end: currentDrawing.end, lengthPx });
                notify('Línea de referencia dibujada: ingresa su longitud real en mm.', 'info');
            } else {
                notify('La línea de referencia es demasiado corta. Dibuja sobre toda la referencia conocida.', 'error');
            }
            setCurrentDrawing(null);
            setIsDrawing(false);
            return;
        }

        if (isDrawing && currentDrawing && currentStep === 3) {
            let finalDrawing = { ...currentDrawing };
            if (drawMode === 'text') {
                const text = prompt('Texto:', '');
                if (text) {
                    finalDrawing.text = text;
                    setDrawings([...drawings, finalDrawing]);
                }
            } else if (drawMode === 'line' || drawMode === 'rect') {
                if (currentDrawing.start && currentDrawing.end) {
                    setDrawings([...drawings, finalDrawing]);
                }
            } else if (drawMode === 'pen') {
                if (currentDrawing.points && currentDrawing.points.length > 1) {
                    setDrawings([...drawings, finalDrawing]);
                }
            } else if (drawMode === 'eraser') {
                if (drawings.length > 0) {
                    setDrawings(drawings.slice(0, -1));
                }
            }
            setCurrentDrawing(null);
            setIsDrawing(false);
        }
    };

    // --- GENERACIÓN AUTOMÁTICA DE DISEÑO ---
    const generateAutoDesign = () => {
        if (!referencePoints) {
            notify('Primero ejecuta el Asistente para posicionar los puntos de referencia.', 'info');
            return;
        }

        const canvas = canvasRef.current;
        if (!canvas || !imageRef.current) return;
        const w = canvas.width;
        const h = canvas.height;

        // Extraer puntos del asistente
        const midline = referencePoints.midline || [{ x: w * 0.5, y: 0 }, { x: w * 0.5, y: h }];
        const commissure = referencePoints.commissure || [{ x: w * 0.2, y: h * 0.65 }, { x: w * 0.8, y: h * 0.65 }];
        const toothHeight = referencePoints.tooth_height || [{ x: w * 0.5, y: h * 0.55 }, { x: w * 0.5, y: h * 0.45 }];

        // Calcular posiciones
        const midlineX = (midline[0].x + midline[1].x) / 2;
        const smileY = (commissure[0].y + commissure[1].y) / 2;
        const toothHeightPx = Math.abs(toothHeight[1].y - toothHeight[0].y);

        // Verificar que la altura sea válida
        if (toothHeightPx < 1) {
            notify('La altura del diente es muy pequeña. Revisa los puntos del asistente.', 'error');
            return;
        }

        // Calibración
        // FIX: antes usaba window.prompt() para pedir la altura real en mm,
        // lo cual bloquea la UI y va en contra de que el flujo sea autónomo.
        // Ahora: si hay calibración real por referencia (regla/contraster/
        // incisivo con valor ingresado) se usa esa escala; si no, se usa el
        // promedio poblacional (10,4 mm) como fallback con aviso visible y
        // banda de incertidumbre (±9%), sin interrumpir el flujo. El dentista
        // puede calibrar en el Paso 1 para obtener mm reales.
        let ratio = pixelPerMM;
        if (!ratio) {
            const fallbackCal = buildFallbackCalibration(toothHeightPx, currentImageId);
            if (fallbackCal) {
                ratio = fallbackCal.pixelsPerMM;
                setCalibration(fallbackCal);
                setPixelPerMM(ratio);
            }
            notify(`Calibración automática: ${ratio.toFixed(2)} px/mm (basada en 10.4mm promedio, ajustable después). Calibra con una referencia conocida en el Paso 1 para mm reales.`, 'info');
        }

        // Calcular cajas dentales
        const boxes = calculateToothBoxes({
            imageWidth: w,
            imageHeight: h,
            midlineX: midlineX,
            toothStartY: smileY - toothHeightPx * 1.2,
            toothHeight: toothHeightPx * 0.9,
            proportionTheory,
            referenceWidth,
            pixelPerMM: ratio || 10,
            pdiRatio: currentStyle?.proportions?.pdi || 0.78
        });

        setTeethBoxes(boxes);
        setOverlayPositions({
            midline: midlineX / w,
            interpupillary: 0.25,
            commissural: smileY / h,
            smileCurveIntensity: 0.6
        });

        setOverlays({
            midline: true,
            interpupillary: true,
            commissural: true,
            teethBoxes: true,
            toothShapes: true,
            smileCurve: true,
            proportionGrid: false,
        });

        // FIX CRÍTICO: esto era `setAutoDesignGenerated = true;` — una
        // reasignación de la función setter (declarada con const), lo cual
        // lanza un TypeError en tiempo de ejecución y corta la ejecución
        // ANTES de llegar a setStepCompleted, notify() y setCurrentStep(3).
        // Por eso el flujo se quedaba "colgado" justo al generar el diseño
        // automático: las cajas y overlays sí se aplicaban, pero el paso
        // nunca avanzaba ni se mostraba el mensaje de éxito.
        setAutoDesignGenerated(true);
        setStepCompleted(prev => {
            const newCompleted = [...prev];
            newCompleted[1] = true;
            newCompleted[2] = true;
            return newCompleted;
        });
        notify('✨ ¡Diseño generado automáticamente! Revisa el resultado y ajústalo si lo deseas.', 'success');
        setCurrentStep(3);
    };

    // --- ACCIONES DE PASOS ---
    const goToStep = (step) => {
        // FIX: la condición original era
        // `step === 0 || stepCompleted[step] || step === 0` (duplicada y
        // demasiado estricta: solo dejaba entrar a un paso si ESE paso ya
        // estaba completo). Ahora también permite avanzar si el paso
        // ANTERIOR está completo, que es el comportamiento esperado.
        if (step === 0 || stepCompleted[step - 1] || stepCompleted[step]) {
            setCurrentStep(step);
        } else {
            notify('Completa los pasos anteriores primero.', 'info');
        }
    };

    const completeStep = (stepIndex) => {
        setStepCompleted(prev => {
            const newCompleted = [...prev];
            newCompleted[stepIndex] = true;
            return newCompleted;
        });
        if (stepIndex < STEPS.length - 1) {
            setCurrentStep(stepIndex + 1);
        }
    };

    // --- OTRAS ACCIONES ---
    const resetView = () => {
        setBrightness(100);
        setContrast(100);
        setSaturation(100);
        setRotation(0);
        setScale(1);
        setPan({ x: 0, y: 0 });
        setDrawings([]);
        setOverlayPositions({
            midline: 0.5,
            interpupillary: 0.25,
            commissural: 0.65,
            smileCurveIntensity: 0.5,
        });
    };

    // Export: toda imagen descargada/guardada lleva una banda de simulación.
    const getExportDataUrl = () => {
        const src = canvasRef.current;
        if (!src) return null;
        const out = document.createElement('canvas');
        out.width = src.width;
        out.height = src.height;
        const ctx = out.getContext('2d');
        ctx.drawImage(src, 0, 0);
        const bandH = Math.max(26, Math.round(out.height * 0.045));
        ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
        ctx.fillRect(0, out.height - bandH, out.width, bandH);
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `bold ${Math.max(11, Math.round(bandH * 0.42))}px Arial`;
        ctx.fillText('SIMULACIÓN 2D · Guía editable · No predice el resultado clínico · Medidas sujetas a calibración', out.width / 2, out.height - bandH / 2);
        return out.toDataURL('image/png');
    };

    const handleDownload = () => {
        if (canvasRef.current) {
            const dataUrl = getExportDataUrl();
            if (onDownload) {
                onDownload(dataUrl);
            } else {
                const link = document.createElement('a');
                link.href = dataUrl;
                link.download = `DSD_${Date.now()}.png`;
                link.click();
            }
        } else {
            notify('No hay imagen para descargar', 'error');
        }
    };

    const handleSave = () => {
        if (canvasRef.current && onSave) {
            onSave(getExportDataUrl());
        } else if (canvasRef.current && !onSave) {
            handleDownload();
        } else {
            notify('No hay imagen para guardar', 'error');
        }
    };

    const handleStyleChange = (styleId) => {
        setSelectedStyleId(styleId);
        const style = getSmileStyle(styleId);
        if (style) {
            const theoryMap = {
                'oval': 'GOLDEN',
                'triangular': 'RED',
                'rectangular': 'CHU',
                'square': 'PDI'
            };
            if (theoryMap[styleId]) setProportionTheory(theoryMap[styleId]);
            const curveMap = {
                'oval': 0.6,
                'triangular': 0.8,
                'rectangular': 0.4,
                'square': 0.5
            };
            if (curveMap[styleId] !== undefined) {
                setOverlayPositions(prev => ({
                    ...prev,
                    smileCurveIntensity: curveMap[styleId]
                }));
            }
            setOverlays(prev => ({ ...prev, toothShapes: true }));
            setStepCompleted(prev => {
                const newCompleted = [...prev];
                newCompleted[2] = true;
                return newCompleted;
            });
        }
    };

    const generateReport = () => {
        const report = generateProportionReport({
            proportionTheory,
            referenceWidth,
            pixelPerMM: pixelPerMM || 10
        });
        // Calibración activa incluida en el reporte: método, escala y
        // banda de incertidumbre (ver dsdCalibration.js y el research doc).
        report.calibration = {
            ...calibrationMeta,
            pixelsPerMM: calibration?.pixelsPerMM || null,
            knownLengthMm: calibration?.knownLengthMm || null,
            note: 'La banda de incertidumbre es una referencia de comunicación basada en la literatura, no un intervalo de confianza estadístico.',
        };
        alert(JSON.stringify(report, null, 2));
    };

    // --- CALIBRACIÓN: aplicar/descartar la línea dibujada ---
    const applyCalibration = () => {
        if (!calibrationDraft) return;
        const mm = Number(String(calibrationMm).replace(',', '.'));
        const cal = computeCalibration({
            method: calibrationMethod,
            knownLengthMm: mm,
            referencePixels: calibrationDraft.lengthPx,
            imageId: currentImageId ?? null,
        });
        if (!cal) {
            notify('Ingresa una longitud conocida válida en mm (1–120).', 'error');
            return;
        }
        setCalibration(cal);
        setPixelPerMM(cal.pixelsPerMM);
        setCalibrationDraft(null);
        setCalibrationMm('');
        setDrawMode('pointer');
        notify(`Calibración aplicada: ${cal.pixelsPerMM.toFixed(2)} px/mm (incertidumbre ±${Math.round(cal.uncertainty * 100)}%). Las medidas pasan a mm reales de esta foto.`, 'success');
    };

    const clearCalibration = () => {
        setCalibration(null);
        setCalibrationDraft(null);
        setCalibrationMm('');
        setPixelPerMM(null);
        setDrawMode('pointer');
        notify('Calibración eliminada. Se usará el promedio poblacional (10,4 mm) con aviso visible.', 'info');
    };

    const discardCalibrationDraft = () => {
        setCalibrationDraft(null);
        setCalibrationMm('');
        setDrawMode('pointer');
    };

    const handlePresentation = () => {
        if (canvasRef.current) {
            setPresentationImage(canvasRef.current.toDataURL('image/png'));
            setPresentationMode(true);
        } else {
            notify('No hay imagen para presentar', 'error');
        }
    };

    // --- RENDER DEL PANEL DERECHO POR PASO ---
    const renderStepPanel = () => {
        switch (currentStep) {
            case 0:
                return (
                    <div className="space-y-4">
                        <div className="bg-purple-900/20 border border-purple-500/30 rounded-lg p-4">
                            <h3 className="text-white font-bold text-sm flex items-center gap-2">
                                <Target size={16} className="text-purple-400" />
                                Análisis Facial
                            </h3>
                            <p className="text-gray-300 text-xs mt-2">
                                Coloca los puntos de referencia faciales para calibrar el diseño.
                            </p>
                        </div>

                        <div className="space-y-2">
                            <button
                                onClick={() => setShowAssistant(true)}
                                className="w-full py-3 bg-yellow-600 hover:bg-yellow-700 rounded-lg text-white font-bold text-sm flex items-center justify-center gap-2"
                            >
                                <Target size={16} /> Abrir Asistente
                            </button>
                            <p className="text-gray-400 text-[11px] text-center">
                                {referencePoints ? 'Puntos establecidos' : 'Sin puntos'}
                            </p>
                        </div>

                        {referencePoints && (
                            <div className="space-y-2">
                                <p className="text-gray-300 text-xs font-bold">Overlays disponibles:</p>
                                <div className="grid grid-cols-2 gap-1">
                                    {['midline', 'interpupillary', 'commissural'].map(key => (
                                        <button
                                            key={key}
                                            onClick={() => setOverlays(prev => ({ ...prev, [key]: !prev[key] }))}
                                            className={`px-2 py-1 rounded text-xs font-bold transition ${overlays[key] ? 'bg-purple-600 text-white' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'}`}
                                        >
                                            {key.replace(/([A-Z])/g, ' $1').trim()}
                                        </button>
                                    ))}
                                </div>
                                <p className="text-gray-400 text-[11px]">Arrastra las líneas para ajustarlas</p>
                            </div>
                        )}

                        {/* --- CALIBRACIÓN mm/px POR FOTO --- */}
                        <div className="bg-gray-800/60 border border-gray-700 rounded-lg p-3 space-y-2">
                            <p className="text-gray-200 text-xs font-bold flex items-center gap-2">
                                <Ruler size={14} className="text-cyan-400" /> Calibración (mm/px)
                            </p>
                            <p className="text-gray-400 text-[11px] leading-snug">
                                Dibuja una línea sobre una referencia de longitud conocida en la foto (regla, contraster o el incisivo central con su medida real) y entra su valor en mm. Sin calibración se usa el promedio poblacional con aviso.
                            </p>
                            <button
                                onClick={() => setDrawMode(drawMode === 'calibrate' ? 'pointer' : 'calibrate')}
                                className={`w-full py-2 rounded text-xs font-bold transition ${drawMode === 'calibrate' ? 'bg-cyan-600 text-white' : 'bg-gray-700 text-gray-200 hover:bg-gray-600'}`}
                            >
                                {drawMode === 'calibrate' ? 'Dibujando línea de referencia… (clic para cancelar)' : 'Calibrar: dibujar línea sobre la referencia'}
                            </button>

                            {calibrationDraft && (
                                <div className="space-y-2 border border-cyan-700/50 rounded p-2">
                                    <p className="text-cyan-300 text-[11px] font-bold">Línea dibujada: {Math.round(calibrationDraft.lengthPx)} px</p>
                                    <select
                                        value={calibrationMethod}
                                        onChange={(e) => setCalibrationMethod(e.target.value)}
                                        className="w-full bg-gray-700 text-white rounded p-1 text-xs"
                                    >
                                        <option value="reference_line">Referencia física (regla / contraster) ±3%</option>
                                        <option value="incisor">Incisivo central (valor ingresado) ±5%</option>
                                    </select>
                                    <p className="text-gray-400 text-[10px]">{DSD_CALIBRATION_METHODS[calibrationMethod].hint}</p>
                                    <div className="flex gap-1">
                                        <input
                                            type="number"
                                            min="1"
                                            max="120"
                                            step="0.1"
                                            value={calibrationMm}
                                            onChange={(e) => setCalibrationMm(e.target.value)}
                                            placeholder="Longitud real (mm)"
                                            className="flex-1 bg-gray-700 text-white rounded p-1 text-xs"
                                        />
                                        <button onClick={applyCalibration} className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 rounded text-white text-xs font-bold">Aplicar</button>
                                        <button onClick={discardCalibrationDraft} className="px-2 py-1 bg-gray-600 hover:bg-gray-500 rounded text-white text-xs">✕</button>
                                    </div>
                                </div>
                            )}

                            <div className={`rounded p-2 text-[11px] ${calibrationMeta.fallback ? 'bg-amber-900/30 border border-amber-600/40' : 'bg-emerald-900/20 border border-emerald-600/40'}`}>
                                {calibrationMeta.active ? (
                                    <>
                                        <p className="text-emerald-300 font-bold">Calibración activa ({calibrationMeta.methodLabel})</p>
                                        <p className="text-gray-300">Escala: {calibrationMeta.scaleText} · Incertidumbre ±{calibrationMeta.uncertaintyPct}%</p>
                                        {calibration?.knownLengthMm && (
                                            <p className="text-gray-400">Referencia: {calibration.knownLengthMm.toLocaleString('es-CL')} mm = {Math.round(calibration.referencePixels || 0)} px</p>
                                        )}
                                    </>
                                ) : (
                                    <p className="text-amber-300">⚠ {calibrationMeta.warning}</p>
                                )}
                                {calibrationMeta.active && (
                                    <button onClick={clearCalibration} className="mt-1 text-[10px] text-gray-400 underline hover:text-gray-200">Eliminar calibración</button>
                                )}
                            </div>
                        </div>

                        <button
                            onClick={() => {
                                if (referencePoints) {
                                    completeStep(0);
                                } else {
                                    notify('Ejecuta el asistente primero.', 'error');
                                }
                            }}
                            className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 rounded-lg text-white font-bold text-sm flex items-center justify-center gap-2"
                            disabled={!referencePoints}
                        >
                            <Check size={16} /> Completar Paso 1
                        </button>
                    </div>
                );
            case 1:
                return (
                    <div className="space-y-4">
                        <div className="bg-purple-900/20 border border-purple-500/30 rounded-lg p-4">
                            <h3 className="text-white font-bold text-sm flex items-center gap-2">
                                <Ruler size={16} className="text-purple-400" />
                                Proporciones Dentales
                            </h3>
                            <p className="text-gray-300 text-xs mt-2">
                                Selecciona la teoría de proporciones y ajusta los valores.
                            </p>
                        </div>

                        <div className="space-y-2">
                            <label className="text-gray-300 text-xs">Guía de proporciones (referencia editable)</label>
                            <select
                                value={proportionTheory}
                                onChange={(e) => setProportionTheory(e.target.value)}
                                className="w-full bg-gray-700 text-white rounded p-2 text-sm"
                            >
                                <option value="RED">RED (recurrente)</option>
                                <option value="GOLDEN">Áurea (guía)</option>
                                <option value="CHU">Chu (guía)</option>
                                <option value="PDI">PDI (ancho/alto)</option>
                            </select>
                        </div>
                        <div className="space-y-2">
                            <label className="text-gray-300 text-xs">Ancho del incisivo central (mm): {referenceWidth}</label>
                            <input type="number" min="4" max="12" value={referenceWidth} onChange={(e) => setReferenceWidth(Number(e.target.value))} className="w-full bg-gray-700 text-white rounded p-1" />
                            <p className="text-[10px] leading-snug text-gray-400">
                                Guías editables: no son universales ni predicen el resultado clínico.
                                {calibrationMeta.active
                                    ? ` Medidas en mm reales de la foto (${calibrationMeta.methodLabel}, ±${calibrationMeta.uncertaintyPct}%).`
                                    : ' Medidas estimadas con el promedio poblacional (10,4 mm, ±9%): calibra en el Paso 1 con una referencia conocida para mm reales.'}
                            </p>
                        </div>

                        {pixelPerMM && (
                            <div className={`rounded-lg p-3 ${calibrationMeta.fallback ? 'bg-amber-900/30 border border-amber-600/40' : 'bg-gray-800'}`}>
                                <p className="text-gray-300 text-xs font-bold">Calibración activa</p>
                                <p className="text-emerald-400 text-sm font-bold">{pixelPerMM.toFixed(2)} px/mm</p>
                                <p className="text-gray-400 text-[10px] mt-1">
                                    Método: {calibrationMeta.methodLabel} · Incertidumbre ±{calibrationMeta.uncertaintyPct}%
                                </p>
                                {calibrationMeta.fallback && (
                                    <p className="text-amber-300 text-[10px] mt-1">⚠ {calibrationMeta.warning}</p>
                                )}
                            </div>
                        )}

                        <div className="flex gap-2">
                            <button
                                onClick={() => {
                                    if (referencePoints) {
                                        generateAutoDesign();
                                    } else {
                                        notify('Primero completa el paso 1.', 'error');
                                    }
                                }}
                                className="flex-1 py-3 bg-blue-600 hover:bg-blue-700 rounded-lg text-white font-bold text-sm flex items-center justify-center gap-2"
                            >
                                <RefreshCw size={16} /> Recalcular
                            </button>
                            <button
                                onClick={generateReport}
                                className="flex-1 py-3 bg-gray-700 hover:bg-gray-600 rounded-lg text-white font-bold text-sm"
                            >
                                Ver Reporte
                            </button>
                        </div>

                        <button
                            onClick={() => {
                                if (teethBoxes.length > 0) {
                                    completeStep(1);
                                } else {
                                    notify('Genera o recarga el diseño primero.', 'error');
                                }
                            }}
                            className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 rounded-lg text-white font-bold text-sm flex items-center justify-center gap-2"
                            disabled={teethBoxes.length === 0}
                        >
                            <Check size={16} /> Completar Paso 2
                        </button>
                    </div>
                );
            case 2:
                return (
                    <div className="space-y-4">
                        <div className="bg-purple-900/20 border border-purple-500/30 rounded-lg p-4">
                            <h3 className="text-white font-bold text-sm flex items-center gap-2">
                                <Palette size={16} className="text-purple-400" />
                                Estilo de Sonrisa
                            </h3>
                            <p className="text-gray-300 text-xs mt-2">
                                Selecciona el estilo que mejor se adapte al paciente.
                            </p>
                        </div>

                        <div className="grid grid-cols-2 gap-1">
                            {smileStyles.map(style => (
                                <button
                                    key={style.id}
                                    onClick={() => handleStyleChange(style.id)}
                                    className={`px-2 py-2 rounded text-xs font-bold transition border ${
                                        selectedStyleId === style.id
                                            ? 'bg-purple-600 text-white border-purple-400'
                                            : 'bg-gray-700 text-gray-300 hover:bg-gray-600 border-gray-600'
                                    }`}
                                    style={{ borderColor: selectedStyleId === style.id ? style.colorHex : undefined }}
                                >
                                    <div className="flex items-center gap-1 justify-center">
                                        <span className="text-lg">{style.emoji}</span>
                                        <span>{style.name}</span>
                                    </div>
                                </button>
                            ))}
                        </div>

                        <div className="mt-2 p-2 bg-gray-800 rounded border border-gray-700">
                            <p className="text-gray-300 text-xs font-bold uppercase">Personalidad: {currentStyle?.personality?.primary || '—'}</p>
                            <p className="text-gray-400 text-[11px] mt-1">{currentStyle?.proposal?.description || ''}</p>
                        </div>

                        <div className="space-y-2">
                            <label className="text-gray-300 text-xs">Intensidad Curva: {Math.round(overlayPositions.smileCurveIntensity * 100)}%</label>
                            <input type="range" min="0" max="1" step="0.1" value={overlayPositions.smileCurveIntensity} onChange={(e) => setOverlayPositions(prev => ({ ...prev, smileCurveIntensity: Number(e.target.value) }))} className="w-full" />
                        </div>

                        <button
                            onClick={() => {
                                if (selectedStyleId) {
                                    completeStep(2);
                                }
                            }}
                            className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 rounded-lg text-white font-bold text-sm flex items-center justify-center gap-2"
                        >
                            <Check size={16} /> Completar Paso 3
                        </button>
                    </div>
                );
            case 3:
                return (
                    <div className="space-y-4">
                        <div className="bg-purple-900/20 border border-purple-500/30 rounded-lg p-4">
                            <h3 className="text-white font-bold text-sm flex items-center gap-2">
                                <PenTool size={16} className="text-purple-400" />
                                Ajuste Fino
                            </h3>
                            <p className="text-gray-300 text-xs mt-2">
                                Realiza ajustes manuales con las herramientas de dibujo.
                            </p>
                        </div>

                        <div className="flex flex-wrap gap-1">
                            <button
                                onClick={() => setDrawMode('pointer')}
                                className={`p-2 rounded ${drawMode === 'pointer' ? 'bg-purple-600' : 'bg-gray-700 hover:bg-gray-600'} text-white`}
                                title="Seleccionar / Mover"
                            >
                                <Move size={16} />
                            </button>
                            <button
                                onClick={() => setDrawMode('pen')}
                                className={`p-2 rounded ${drawMode === 'pen' ? 'bg-purple-600' : 'bg-gray-700 hover:bg-gray-600'} text-white`}
                                title="Lápiz"
                            >
                                <PenTool size={16} />
                            </button>
                            <button
                                onClick={() => setDrawMode('line')}
                                className={`p-2 rounded ${drawMode === 'line' ? 'bg-purple-600' : 'bg-gray-700 hover:bg-gray-600'} text-white`}
                                title="Línea"
                            >
                                <Minus size={16} />
                            </button>
                            <button
                                onClick={() => setDrawMode('rect')}
                                className={`p-2 rounded ${drawMode === 'rect' ? 'bg-purple-600' : 'bg-gray-700 hover:bg-gray-600'} text-white`}
                                title="Rectángulo"
                            >
                                <Square size={16} />
                            </button>
                            <button
                                onClick={() => setDrawMode('text')}
                                className={`p-2 rounded ${drawMode === 'text' ? 'bg-purple-600' : 'bg-gray-700 hover:bg-gray-600'} text-white`}
                                title="Texto"
                            >
                                <Type size={16} />
                            </button>
                            <button
                                onClick={() => setDrawMode('eraser')}
                                className={`p-2 rounded ${drawMode === 'eraser' ? 'bg-purple-600' : 'bg-gray-700 hover:bg-gray-600'} text-white`}
                                title="Borrador"
                            >
                                <Eraser size={16} />
                            </button>
                        </div>

                        <div className="flex items-center gap-2">
                            <select
                                value={drawColor}
                                onChange={(e) => setDrawColor(e.target.value)}
                                className="bg-gray-700 text-white rounded p-1 text-sm flex-1"
                            >
                                {COLORS.map(c => (
                                    <option key={c} value={c} style={{ backgroundColor: c, color: '#fff' }}>
                                        {c}
                                    </option>
                                ))}
                            </select>
                            <select
                                value={drawSize}
                                onChange={(e) => setDrawSize(Number(e.target.value))}
                                className="bg-gray-700 text-white rounded p-1 text-sm"
                            >
                                {BRUSH_SIZES.map(s => (
                                    <option key={s} value={s}>{s}px</option>
                                ))}
                            </select>
                            <button
                                onClick={() => {
                                    setDrawings([]);
                                    notify('Dibujos eliminados');
                                }}
                                className="p-2 bg-red-700 hover:bg-red-800 rounded text-white text-xs"
                            >
                                <Trash2 size={14} />
                            </button>
                        </div>

                        <div className="flex gap-2">
                            <button
                                onClick={() => {
                                    setOverlays(prev => ({ ...prev, toothShapes: !prev.toothShapes }));
                                }}
                                className={`flex-1 py-2 rounded text-xs font-bold transition ${overlays.toothShapes ? 'bg-purple-600 text-white' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'}`}
                            >
                                {overlays.toothShapes ? 'Siluetas ON' : 'Siluetas OFF'}
                            </button>
                            <button
                                onClick={() => {
                                    setOverlays(prev => ({ ...prev, teethBoxes: !prev.teethBoxes }));
                                }}
                                className={`flex-1 py-2 rounded text-xs font-bold transition ${overlays.teethBoxes ? 'bg-purple-600 text-white' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'}`}
                            >
                                {overlays.teethBoxes ? '📐 Cajas ON' : '📐 Cajas OFF'}
                            </button>
                        </div>

                        <button
                            onClick={() => {
                                completeStep(3);
                            }}
                            className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 rounded-lg text-white font-bold text-sm flex items-center justify-center gap-2"
                        >
                            <Check size={16} /> Finalizar Diseño
                        </button>
                    </div>
                );
            case 4:
                return (
                    <div className="space-y-4">
                        <div className="bg-purple-900/20 border border-purple-500/30 rounded-lg p-4">
                            <h3 className="text-white font-bold text-sm flex items-center gap-2">
                                <Presentation size={16} className="text-purple-400" />
                                Presentación
                            </h3>
                            <p className="text-gray-300 text-xs mt-2">
                                Tu diseño está listo. Preséntalo al paciente o genera el informe.
                            </p>
                        </div>

                        <div className="space-y-2">
                            <button
                                onClick={handlePresentation}
                                className="w-full py-3 bg-purple-600 hover:bg-purple-700 rounded-lg text-white font-bold text-sm flex items-center justify-center gap-2"
                            >
                                <Presentation size={16} /> Modo Presentación
                            </button>
                            <button
                                onClick={() => {
                                    // Toda descarga debe llevar la banda de simulación
                                    // (antes este botón exportaba el canvas crudo).
                                    handleDownload();
                                }}
                                className="w-full py-3 bg-blue-600 hover:bg-blue-700 rounded-lg text-white font-bold text-sm flex items-center justify-center gap-2"
                            >
                                <Download size={16} /> Descargar Imagen
                            </button>
                            <button
                                onClick={handleSave}
                                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 rounded-lg text-white font-bold text-sm flex items-center justify-center gap-2"
                            >
                                <Save size={16} /> Guardar en Paciente
                            </button>
                        </div>

                        <div className="bg-gray-800 rounded-lg p-3 text-center">
                            <p className="text-gray-400 text-xs">Diseño completado con éxito 🎉</p>
                            <p className="text-gray-500 text-[11px] mt-1">Estilo: {currentStyle?.name} | Teoría: {proportionTheory}</p>
                        </div>
                    </div>
                );
            default:
                return null;
        }
    };

    // --- RENDER PRINCIPAL ---
    return (
        <div className="fixed inset-0 bg-black/95 z-50 flex flex-col">
            {/* Header */}
            <div className="bg-gradient-to-r from-purple-900 to-indigo-900 text-white p-4 flex justify-between items-center shrink-0">
                <div>
                    <h2 className="text-xl font-bold flex items-center gap-2">
                        <Palette size={20} /> DSD Studio
                    </h2>
                    <p className="text-sm text-purple-200">{patientName || 'Nuevo Caso'}</p>
                    {photoSlotLabel && (
                        <p className="text-[11px] font-bold uppercase tracking-widest text-purple-200/80 mt-0.5">
                            Foto base: {photoSlotLabel}
                        </p>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    <button
                        onClick={onClose}
                        className="p-2 hover:bg-white/20 rounded-lg transition"
                    >
                        <X size={24} />
                    </button>
                </div>
            </div>

            <div className="flex-1 flex gap-4 p-4 overflow-hidden">
                {/* --- CANVAS --- */}
                <div className="flex-1 flex flex-col gap-2 bg-black rounded-lg p-2 overflow-hidden">
                    <div
                        ref={containerRef}
                        className="flex-1 flex items-center justify-center overflow-auto bg-black rounded relative"
                    >
                        {imageLoading && (
                            <div className="flex flex-col items-center justify-center text-white">
                                <Loader size={40} className="animate-spin text-purple-400 mb-4" />
                                <p className="text-sm font-bold">Cargando imagen...</p>
                            </div>
                        )}
                        {imageError && (
                            <div role="alert" className="flex flex-col items-center justify-center text-white px-6 text-center">
                                <AlertCircle size={40} className="text-red-400 mb-4" />
                                <p className="text-sm font-bold">No se pudo abrir la foto</p>
                                <p className="text-xs text-gray-400 mt-2 max-w-md">{imageErrorDetail || 'Verifica que la foto siga en la galería del paciente e inténtalo de nuevo.'}</p>
                                <button
                                    onClick={() => setImageRetryKey((key) => key + 1)}
                                    className="mt-4 px-4 py-2 bg-purple-600 hover:bg-purple-700 rounded-md text-white text-xs font-bold flex items-center gap-2"
                                >
                                    <RefreshCw size={14} /> Reintentar carga
                                </button>
                                <p className="text-[11px] text-gray-500 mt-3">Formatos admitidos: JPG, PNG o WEBP. Si la foto se subió en HEIC, vuelve a subirla como JPG.</p>
                            </div>
                        )}
                        {imageLoaded && (
                            <canvas
                                ref={canvasRef}
                                className="max-w-full max-h-full cursor-crosshair"
                                onMouseDown={handleCanvasMouseDown}
                                onMouseMove={handleCanvasMouseMove}
                                onMouseUp={handleCanvasMouseUp}
                                onMouseLeave={handleCanvasMouseUp}
                            />
                        )}
                    </div>

                    {/* Barra inferior de navegación entre pasos */}
                    <div className="bg-gray-800 p-2 rounded flex items-center justify-between shrink-0">
                        <div className="flex items-center gap-1">
                            {STEPS.map((step, index) => (
                                <button
                                    key={step.id}
                                    onClick={() => goToStep(index)}
                                    className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold transition ${
                                        currentStep === index
                                            ? 'bg-purple-600 text-white'
                                            : stepCompleted[index]
                                            ? 'bg-emerald-600/30 text-emerald-300 hover:bg-emerald-600/50'
                                            : 'bg-gray-700 text-gray-400 hover:bg-gray-600'
                                    }`}
                                    disabled={index > 0 && !stepCompleted[index - 1] && index !== currentStep}
                                >
                                    {stepCompleted[index] ? <Check size={12} /> : <Circle size={12} />}
                                    {step.label}
                                </button>
                            ))}
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                onClick={resetView}
                                className="p-1.5 bg-gray-700 hover:bg-gray-600 rounded text-white text-xs"
                                title="Resetear vista"
                            >
                                <RefreshCw size={14} />
                            </button>
                            <span className="text-white text-xs">
                                {Math.round(scale * 100)}%
                            </span>
                        </div>
                    </div>
                </div>

                {/* --- PANEL DERECHO (PASO ACTUAL) --- */}
                <div className="w-80 bg-gray-900 rounded-lg p-4 overflow-y-auto shrink-0">
                    {renderStepPanel()}
                </div>
            </div>

            {/* Assistant Modal */}
            {showAssistant && imageUrl && (
                <DSDAssistant
                    imageUrl={imageUrl}
                    imagePath={imagePath}
                    onComplete={(points) => {
                        setReferencePoints(points);
                        setShowAssistant(false);
                        // Auto-calcular calibración
                        // FIX: antes usaba window.prompt() (bloqueante) para pedir
                        // la altura real del incisivo. Ahora calibra sola con el
                        // promedio antropométrico, sin interrumpir el flujo.
                        if (points.tooth_height && points.tooth_height.length === 2) {
                            const canvas = canvasRef.current;
                            if (canvas) {
                                const toothHeightPx = Math.abs(points.tooth_height[1].y - points.tooth_height[0].y);
                                if (toothHeightPx > 0) {
                                    if (!calibration) {
                                        const fallbackCal = buildFallbackCalibration(toothHeightPx, currentImageId);
                                        if (fallbackCal) {
                                            setCalibration(fallbackCal);
                                            setPixelPerMM(fallbackCal.pixelsPerMM);
                                        }
                                    }
                                    notify(`Calibración automática: ${(calibration?.pixelsPerMM || (toothHeightPx / ALTURA_INCISIVO_PROMEDIO_MM)).toFixed(2)} px/mm (ajustable en el panel). Calibra con una referencia conocida para mm reales.`, 'info');
                                } else {
                                    notify('La altura del diente es 0. Verifica los puntos.', 'error');
                                }
                            }
                        }
                        // Activar overlays
                        setOverlays(prev => ({
                            ...prev,
                            midline: true,
                            interpupillary: true,
                            commissural: true,
                        }));
                        // Generar diseño automáticamente
                        if (points.midline && points.commissure && points.tooth_height) {
                            setTimeout(() => generateAutoDesign(), 500);
                        }
                        notify('Puntos guardados. El diseño se ha generado automáticamente.');
                    }}
                    onClose={() => setShowAssistant(false)}
                    selectedStyleId={selectedStyleId}
                    supabase={supabase}
                />
            )}

            {/* Presentation Mode */}
            {presentationMode && presentationImage && (
                <DSDPresentationMode
                    canvasImage={presentationImage}
                    patientName={patientName}
                    selectedStyle={selectedStyleId}
                    onClose={() => setPresentationMode(false)}
                    onDownload={() => {
                        handleDownload();
                    }}
                />
            )}
        </div>
    );
}
