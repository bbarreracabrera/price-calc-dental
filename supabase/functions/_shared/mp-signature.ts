/**
 * Verificación de firma de webhooks de MercadoPago (algoritmo oficial).
 *
 * Header x-signature: t=<timestamp>,v1=<hash>,v1=<hash>,...
 * El hash es HMAC-SHA256(MP_WEBHOOK_SECRET, manifest), donde:
 *   id:{data.id};request-id:{x-request-id};ts:{t};
 *
 * IMPORTANTE: el body NO forma parte del manifest ni de la firma. La firma
 * oficial solo autentica los datos del manifest; el handler debe consultar el
 * recurso en la API de MercadoPago antes de confiar en el estado del pago.
 * Los campos ausentes (data.id o x-request-id) se omiten y data.id se normaliza
 * a minúsculas, tal como indica la documentación oficial:
 * https://www.mercadopago.com.ar/developers/es/docs/checkout-api-payments/additional-content/your-integrations/notifications/webhooks.md
 *
 * Variables de entorno:
 *  - MP_WEBHOOK_SECRET (obligatoria): secreto de la aplicación en MercadoPago.
 *  - MP_WEBHOOK_TOLERANCE_SECONDS (opcional): si es > 0, rechaza firmas cuyo
 *    timestamp esté fuera de esa ventana (segundos; se aceptan ts en s o ms).
 *    Por defecto está desactivada para no rechazar reintentos legítimos de MP.
 */
const MANIFEST_HEX_RE = /^[0-9a-f]{64}$/i;

function parseSignatureHeader(header: string): { ts: string; hashes: string[] } | null {
    const parts = header.split(",").map((part) => part.trim()).filter(Boolean);
    const tsPart = parts.find((part) => part.startsWith("t="));
    const hashes = parts
        .filter((part) => part.startsWith("v1="))
        .map((part) => part.slice(3).trim())
        .filter(Boolean);

    if (!tsPart || hashes.length === 0) return null;
    const ts = tsPart.slice(2).trim();
    if (!ts) return null;
    return { ts, hashes };
}

/** Construye el manifest oficial. Los valores ausentes se omiten. */
export function buildMercadoPagoManifest({
    dataId = "",
    requestId = "",
    ts = "",
}: {
    dataId?: string;
    requestId?: string;
    ts?: string;
}): string {
    const normalizedDataId = String(dataId ?? "").trim().toLowerCase();
    const normalizedRequestId = String(requestId ?? "").trim();
    const normalizedTs = String(ts ?? "").trim();
    let manifest = "";
    if (normalizedDataId) manifest += `id:${normalizedDataId};`;
    if (normalizedRequestId) manifest += `request-id:${normalizedRequestId};`;
    if (normalizedTs) manifest += `ts:${normalizedTs};`;
    return manifest;
}

function hexToBytes(hex: string): Uint8Array | null {
    if (!MANIFEST_HEX_RE.test(hex)) return null;
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return bytes;
}

/** Compara dos HMAC en hexadecimal sin cortocircuitar por contenido. */
function constantTimeEqualHex(a: string, b: string): boolean {
    const left = hexToBytes(a);
    const right = hexToBytes(b);
    if (!left || !right || left.length !== right.length) return false;
    let diff = 0;
    for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
    return diff === 0;
}

async function computeHmacHex(secret: string, message: string): Promise<string> {
    const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
    );
    const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
    return Array.from(new Uint8Array(signature))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
}

/** Acepta ts en segundos (como envía MP) o en milisegundos. */
function timestampToMs(ts: string): number | null {
    const value = Number(ts);
    if (!Number.isFinite(value) || value <= 0) return null;
    return value < 1_000_000_000_000 ? value * 1000 : value;
}

export async function verifyMercadoPagoSignature(req: Request): Promise<{ ok: boolean; dataId: string }> {
    const SECRET = Deno.env.get("MP_WEBHOOK_SECRET");

    // Si el webhook no viene firmado, se rechaza y se registra un warning:
    // el usuario debe actualizar la URL/configuración en el dashboard de
    // MercadoPago para que incluya la firma (MP_WEBHOOK_SECRET configurado).
    if (!SECRET) {
        console.warn("[mp-webhook] MP_WEBHOOK_SECRET no configurada: se rechaza el webhook. Configura el secret con `supabase secrets set MP_WEBHOOK_SECRET=...`");
        return { ok: false, dataId: "" };
    }

    const xSignature = req.headers.get("x-signature");
    const xRequestId = req.headers.get("x-request-id") ?? "";

    if (!xSignature) {
        console.warn("[mp-webhook] Petición sin header x-signature: se rechaza. Actualiza la configuración del webhook en el dashboard de MercadoPago.");
        return { ok: false, dataId: "" };
    }

    const parsed = parseSignatureHeader(xSignature);
    if (!parsed) {
        console.warn("[mp-webhook] Header x-signature malformado.");
        return { ok: false, dataId: "" };
    }

    // data.id se toma de la query string del webhook (el body no se firma).
    const url = new URL(req.url);
    const dataId = url.searchParams.get("data.id") ?? url.searchParams.get("id") ?? "";
    const manifest = buildMercadoPagoManifest({ dataId, requestId: xRequestId, ts: parsed.ts });
    const computed = await computeHmacHex(SECRET, manifest);

    // Basta con que el hash calculado coincida con alguno de los v1 enviados.
    let ok = parsed.hashes.some((hash) => constantTimeEqualHex(hash, computed));

    // Ventana anti-replay opcional. Desactivada por defecto: MP reintenta las
    // notificaciones durante un período prolongado y podría reutilizar el ts.
    const toleranceSeconds = Number(Deno.env.get("MP_WEBHOOK_TOLERANCE_SECONDS") ?? "0");
    if (ok && Number.isFinite(toleranceSeconds) && toleranceSeconds > 0) {
        const tsMs = timestampToMs(parsed.ts);
        const tooOld = tsMs === null || Math.abs(Date.now() - tsMs) > toleranceSeconds * 1000;
        if (tooOld) {
            ok = false;
            console.warn("[mp-webhook] Firma válida pero timestamp fuera de la tolerancia configurada.");
        }
    }

    if (!ok) console.warn("[mp-webhook] Firma HMAC inválida: se rechaza el webhook.");
    return { ok, dataId };
}
