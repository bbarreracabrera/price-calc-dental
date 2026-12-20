// Token HMAC para link de baja de recordatorios por email. Sin dependencias.
function b64url(bytes: Uint8Array): string {
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function unb64url(text: string): Uint8Array {
    const pad = text.length % 4 ? "=".repeat(4 - (text.length % 4)) : "";
    const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/") + pad);
    return Uint8Array.from(bin, c => c.charCodeAt(0));
}
async function hmacKey(secret: string): Promise<CryptoKey> {
    return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
export async function signUnsubscribeToken(patientId: string, adminEmail: string, ttlDays = 90): Promise<string> {
    const secret = Deno.env.get("UNSUBSCRIBE_SECRET");
    if (!secret) throw new Error("UNSUBSCRIBE_SECRET no configurado");
    const payload = b64url(new TextEncoder().encode(JSON.stringify({
        p: patientId, a: adminEmail, e: Math.floor(Date.now() / 1000) + ttlDays * 86400,
    })));
    const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), new TextEncoder().encode(payload));
    return `${payload}.${b64url(new Uint8Array(sig))}`;
}
export async function verifyUnsubscribeToken(token: string): Promise<{ p: string; a: string; e: number } | null> {
    const secret = Deno.env.get("UNSUBSCRIBE_SECRET");
    if (!secret) return null;
    const parts = String(token || "").split(".");
    if (parts.length !== 2) return null;
    try {
        const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), unb64url(parts[1]), new TextEncoder().encode(parts[0]));
        if (!ok) return null;
        const payload = JSON.parse(new TextDecoder().decode(unb64url(parts[0])));
        if (!payload?.p || !payload?.a || !payload?.e || payload.e < Math.floor(Date.now() / 1000)) return null;
        return { p: String(payload.p), a: String(payload.a), e: Number(payload.e) };
    } catch {
        return null;
    }
}
