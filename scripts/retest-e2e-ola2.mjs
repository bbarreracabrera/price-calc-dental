#!/usr/bin/env node
/**
 * Chronoa Solutions — retest E2E post-deploy (Ola 2 y posteriores).
 * ================================================================
 * Verificación automatizada del smoke HTTP contra un despliegue real.
 * Complementa (NO reemplaza) el checklist manual de
 * docs/RETEST-E2E-CHECKLIST.md (§4 de analysis/PENDIENTES-FINAL-2026-12-20.md).
 *
 * Uso:
 *   node scripts/retest-e2e-ola2.mjs [URL_BASE]
 *   BASE_URL=https://chronoasolutions.cl node scripts/retest-e2e-ola2.mjs
 *
 * Verificaciones:
 *  1. apex `/` responde 200 y el <title> contiene "Chronoa Solutions"
 *  2. el bundle JS servido (`/assets/index-*.js`) responde 200
 *  3. `/laboratorios` responde 200
 *  4. `/mp-oauth-callback` responde 200
 *  5. `www` responde 308 (redirect) hacia el apex
 *  6. claims de precios en HTML + bundle + chunks lazy: contiene
 *     "12.990" (precio lab viejo) ni "LAB_PRO_PLAN_ID" (placeholder)
 *  7. `saas-subscribe` responde 503 `billing_not_enabled` con un payload
 *     válido de clínica (SAAS_BILLING_ENABLED apagado = fail-closed).
 *     Prueba la invocación real con fetch; NO usa credenciales de
 *     MercadoPago ni crea cobros. La URL/anon key de Supabase se leen del
 *     bundle (son públicos). Solo hace 1 POST (respeta el rate limit de
 *     5/hora/IP de la función).
 *
 * Sin dependencias: Node >= 24 (fetch nativo).
 */

const BASE_URL = (process.argv[2] || process.env.BASE_URL || "https://chronoasolutions.cl").replace(/\/+$/, "");
const TIMEOUT_MS = 20_000;
const RESULTS = [];
let hadFail = false;

function pass(label, detail = "") {
    RESULTS.push({ label, status: "PASS", detail });
    console.log(`✔ PASS  ${label}${detail ? ` — ${detail}` : ""}`);
}
function fail(label, detail = "") {
    RESULTS.push({ label, status: "FAIL", detail });
    hadFail = true;
    console.log(`✖ FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
}
function skip(label, detail = "") {
    RESULTS.push({ label, status: "SKIP", detail });
    console.log(`– SKIP  ${label}${detail ? ` — ${detail}` : ""}`);
}

async function get(url, { redirect = "follow" } = {}) {
    const res = await fetch(url, { redirect, headers: { "User-Agent": "chronoa-retest/1.0" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const body = await res.text();
    return { res, body };
}

/** Extrae las rutas de bundles JS (/assets/...js) del HTML de la SPA. */
/** Extrae los nombres de bundles JS de /assets/ referenciados por el HTML de la SPA. */
function extractBundlePaths(html) {
    const paths = new Set();
    for (const m of html.matchAll(/<script[^>]*\bsrc="(\/assets\/([^"]+?\.js))"/g)) paths.add(m[2]);
    for (const m of html.matchAll(/"(\/assets\/(index-[A-Za-z0-9_-]+\.js))"/g)) paths.add(m[2]);
    return [...paths];
}

/** Extrae los nombres de chunks lazy ("Nombre-hash.js") referenciados por el bundle principal. */
function extractLazyChunkNames(bundleJs) {
    const names = new Set();
    for (const m of bundleJs.matchAll(/([A-Za-z0-9_.\/-]*[A-Za-z0-9_-]+-[A-Za-z0-9]{8}\.js)/g)) names.add(m[1].replace(/.*\//, ""));
    return [...names].filter((n) => !n.startsWith("index-"));
}

/** Descarga en paralelo los chunks de /assets/ y devuelve su texto concatenado. */
async function fetchAssets(base, names, maxConcurrency = 8) {
    const parts = [];
    for (let i = 0; i < names.length; i += maxConcurrency) {
        const batch = names.slice(i, i + maxConcurrency);
        const results = await Promise.all(batch.map(async (n) => {
            try {
                const { res, body } = await get(`${base.origin}/assets/${n}`);
                return res.status === 200 ? body : "";
            } catch {
                return "";
            }
        }));
        parts.push(...results);
    }
    return parts.join("\n");
}

/** Lee URL y anon key de Supabase (valores públicos) dentro del bundle. */
function extractSupabaseConfig(bundleJs) {
    const urlMatch = bundleJs.match(/https:\/\/[a-z0-9]{10,}\.supabase\.co/i);
    const keyMatch = bundleJs.match(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/);
    return { url: urlMatch?.[0] ?? null, anonKey: keyMatch?.[0] ?? null };
}

function isLocalHost(hostname) {
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "0.0.0.0" || hostname === "::1" || !hostname.includes(".");
}

async function main() {
    console.log(`\n== Retest E2E post-deploy — ${BASE_URL} ==\n`);

    let base;
    try {
        base = new URL(BASE_URL);
    } catch {
        console.error(`URL base inválida: ${BASE_URL}`);
        process.exit(2);
    }

    // ---- 1) Apex: 200 + título + bundle servido -------------------------
    let html = "";
    try {
        const { res, body } = await get(`${base.origin}/`);
        if (res.status === 200) {
            pass("apex / responde 200", `status ${res.status}`);
            html = body;
            const title = (body.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? "").trim();
            if (title.includes("Chronoa Solutions")) {
                pass("título contiene 'Chronoa Solutions'", `"<title>${title}"`);
            } else {
                fail("título contiene 'Chronoa Solutions'", `title encontrado: "${title}"`);
            }
        } else {
            fail("apex / responde 200", `status ${res.status}`);
        }
    } catch (e) {
        fail("apex / responde 200", e.message);
    }

    const bundlePaths = extractBundlePaths(html);
    let bundleJs = "";
    if (bundlePaths.length > 0) {
        const mainPath = bundlePaths.find((p) => /index-/.test(p)) ?? bundlePaths[0];
        try {
            const { res, body } = await get(`${base.origin}/assets/${mainPath}`);
            const ct = res.headers.get("content-type") ?? "";
            if (res.status === 200 && body.length > 0) {
                pass(`bundle servido (/${mainPath})`, `status 200, ${body.length} bytes, content-type "${ct}"`);
                bundleJs = body;
            } else {
                fail(`bundle servido (/${mainPath})`, `status ${res.status}, content-type "${ct}", ${body.length} bytes`);
            }
        } catch (e) {
            fail(`bundle servido (/${mainPath})`, e.message);
        }
    } else {
        fail("bundle servido", "no se encontró ningún <script src=\"/assets/*.js\"> en el HTML");
    }

    // Chunks lazy: el precio Lab ($14.990 + IVA) vive en chunks cargados on-demand.
    let chunksJs = "";
    const chunkNames = bundleJs ? extractLazyChunkNames(bundleJs) : [];
    if (chunkNames.length > 0) {
        chunksJs = await fetchAssets(base, chunkNames);
        console.log(`  (chunks lazy descargados: ${chunkNames.length}, ${(chunksJs.length / 1024).toFixed(0)} KiB)`);
    }

    // ---- 2) Rutas SPA ----------------------------------------------------
    for (const route of ["/laboratorios", "/mp-oauth-callback"]) {
        try {
            const { res } = await get(`${base.origin}${route}`);
            if (res.status === 200) pass(`${route} responde 200`);
            else fail(`${route} responde 200`, `status ${res.status}`);
        } catch (e) {
            fail(`${route} responde 200`, e.message);
        }
    }

    // ---- 3) www 308 → apex ----------------------------------------------
    if (isLocalHost(base.hostname)) {
        skip("www 308 → apex", "host local, no aplica");
    } else {
        const apexHost = base.hostname.replace(/^www\./, "");
        const wwwHost = base.hostname.startsWith("www.") ? base.hostname : `www.${base.hostname}`;
        try {
            const { res } = await get(`${base.protocol}//${wwwHost}/`, { redirect: "manual" });
            const location = res.headers.get("location") ?? "";
            const locHost = (() => {
                try { return new URL(location, `${base.protocol}//${wwwHost}`).host; } catch { return ""; }
            })();
            if (res.status >= 300 && res.status < 400 && locHost === apexHost) {
                pass(`www 308 → apex (${wwwHost})`, `status ${res.status}, Location → ${location}`);
                if (res.status !== 308) {
                    console.log(`  ⚠ nota: el redirect es ${res.status}, no 308. Vercel debería devolver 308 (moved permanently, preserva método).`);
                }
            } else {
                fail(`www 308 → apex (${wwwHost})`, `status ${res.status}, Location "${location}" (host=${locHost}, esperado apex ${apexHost})`);
            }
        } catch (e) {
            fail(`www 308 → apex (${wwwHost})`, e.message);
        }
    }

    // ---- 4) Claims de precios en HTML + bundle ---------------------------
    const claimsHaystack = `${html}\n${bundleJs}\n${chunksJs}`;
    if (!claimsHaystack.trim()) {
        fail("claims de precios", "no hay HTML ni bundle para inspeccionar");
    } else {
        if (claimsHaystack.includes("14.990")) pass('contiene "14.990" (Lab + IVA)');
        else fail('contiene "14.990" (Lab + IVA)', "el precio 14.990 no aparece en HTML/bundle");

        if (claimsHaystack.includes("12.990")) fail('NO contiene "12.990" (precio lab viejo)', "12.990 sigue apareciendo");
        else pass('NO contiene "12.990" (precio lab viejo)');

        if (claimsHaystack.includes("LAB_PRO_PLAN_ID")) fail("NO contiene LAB_PRO_PLAN_ID", "placeholder visible en HTML/bundle");
        else pass("NO contiene LAB_PRO_PLAN_ID");
    }

    // ---- 5) saas-subscribe → 503 billing_not_enabled ----------------------
    if (isLocalHost(base.hostname)) {
        skip("saas-subscribe 503 billing_not_enabled", "host local: la función Edge no está desplegada aquí");
    } else {
        const overrideUrl = process.env.SAAS_SUBSCRIBE_URL;
        const { url: sbUrl, anonKey } = bundleJs ? extractSupabaseConfig(bundleJs) : { url: null, anonKey: null };
        const fnBase = overrideUrl ?? sbUrl;
        if (!fnBase) {
            fail("saas-subscribe 503 billing_not_enabled", "no se pudo determinar la URL de Supabase (no está en el bundle y SAAS_SUBSCRIBE_URL no está seteada)");
        } else if (!anonKey && !process.env.SUPABASE_ANON_KEY) {
            fail("saas-subscribe 503 billing_not_enabled", "no se pudo extraer la anon key del bundle (usa SUPABASE_ANON_KEY para override)");
        } else {
            const key = process.env.SUPABASE_ANON_KEY || anonKey;
            const fnUrl = fnBase.endsWith("/functions/v1/saas-subscribe") ? fnBase : `${fnBase.replace(/\/+$/, "")}/functions/v1/saas-subscribe`;
            const email = `qa-retest+${Date.now()}@example.com`;
            try {
                const res = await fetch(fnUrl, {
                    method: "POST",
                    headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
                    body: JSON.stringify({ email, plan_type: "solo" }),
                    signal: AbortSignal.timeout(TIMEOUT_MS),
                });
                const body = await res.text().catch(() => "");
                let parsed = {};
                try { parsed = JSON.parse(body); } catch { /* cuerpo no-JSON */ }
                if (res.status === 503 && parsed.error === "billing_not_enabled") {
                    pass("saas-subscribe 503 billing_not_enabled", `payload {email:"${email}", plan_type:"solo"} → 503 {error:"billing_not_enabled"} (fail-closed, sin cobro)`);
                } else {
                    fail("saas-subscribe 503 billing_not_enabled", `status ${res.status}, body: ${body.slice(0, 300)}`);
                }
            } catch (e) {
                fail("saas-subscribe 503 billing_not_enabled", `fetch a ${fnUrl} falló: ${e.message}`);
            }
        }
    }

    // ---- Resumen ----------------------------------------------------------
    const counts = { PASS: 0, FAIL: 0, SKIP: 0 };
    for (const r of RESULTS) counts[r.status] += 1;
    console.log(`\n== Resumen: ${counts.PASS} pass · ${counts.FAIL} fail · ${counts.SKIP} skip ==\n`);
    if (hadFail) {
        console.log("Resultado: FALLA — revisar los checks marcados con ✖ antes de dar el retest por cerrado.");
        process.exit(1);
    }
    console.log("Resultado: OK — smoke HTTP verde. Completar el checklist manual en docs/RETEST-E2E-CHECKLIST.md.");
}

main().catch((e) => {
    console.error(`Error inesperado: ${e.message}`);
    process.exit(1);
});
