/**
 * Extracción de la IP real del request a partir de los encabezados que
 * la plataforma de edge agrega. Sin terceros: el dato no sale de la
 * plataforma antes de registrar el consentimiento (Ley 19.628; el
 * cliente ya no consulta api.ipify.org para el consentimiento firmado).
 *
 * Módulo ESM plano (sin tipos TS en runtime): lo importa el Edge Function
 * (Deno) y el test unitario (node tests/consent-ip.test.mjs).
 *
 * Orden de confianza:
 *   1. CF-Connecting-IP — Cloudflare escribe aquí la IP del cliente
 *      original; un caller no puede sobrescribirla en el edge gestionado.
 *   2. x-forwarded-for — el PRIMER valor es el cliente original; el resto
 *      son proxies intermedios. Tomar siempre el primero.
 *
 * Si no hay encabezado plausible la IP queda null (fail-closed): el
 * consentimiento se registra sin IP, nunca con una inventada ni con la
 * de un proxy interno.
 */

/** IPv4 con octetos 0-255 (los ceros a la izquierda se toleran). */
const IPV4_RE = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

/** IPv6 simplificada: grupos hex con `::` opcional una sola vez. */
const IPV6_RE = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/;

/**
 * ¿Es una IP privada/reservada (RFC 1918, loopback, link-local, etc.)?
 * Esas direcciones corresponden a proxies internos, no al paciente: no
 * se registran como IP del firmante.
 */
export function isPrivateIp(v) {
    if (IPV4_RE.test(v)) {
        const [a, b] = v.split('.').map(Number);
        return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127)
            || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
            || (a === 192 && b === 168) || a >= 224;
    }
    if (IPV6_RE.test(v)) {
        const low = v.toLowerCase();
        return low === '::1' || low === '::' || /^(f[cd]|fe[89ab])/.test(low) || /^::f(?:fff)?:/.test(low);
    }
    return true; // no plausible ⇒ tratarla como no registrable
}

/**
 * ¿El texto es una IP plausible (v4 o v6)? Rechaza basura, hostnames y
 * valores con puerto (una IP con puerto no es una IP a secas).
 */
export function isPlausibleIp(value) {
    if (typeof value !== 'string') return false;
    const v = value.trim().replace(/^\[|\]$/g, '');
    if (!v || v.length > 45) return false;
    return IPV4_RE.test(v) || IPV6_RE.test(v);
}

/**
 * Lee la IP del cliente desde un objeto tipo Headers (o un objeto plano
 * con los nombres de encabezado en minúscula).
 * @returns {{ ip: string|null, source: string|null }}
 */
export function extractClientIp(headers) {
    const get = (name) => {
        if (!headers) return '';
        const v = typeof headers.get === 'function' ? headers.get(name) : headers[name];
        return typeof v === 'string' ? v.trim() : '';
    };

    const cf = get('cf-connecting-ip');
    const cfFirst = cf ? cf.split(',')[0].trim() : '';
    if (cfFirst && isPlausibleIp(cfFirst) && !isPrivateIp(cfFirst)) {
        return { ip: cfFirst, source: 'cf-connecting-ip' };
    }

    const xff = get('x-forwarded-for');
    if (xff) {
        const first = xff.split(',')[0].trim();
        if (first && isPlausibleIp(first) && !isPrivateIp(first)) {
            return { ip: first, source: 'x-forwarded-for' };
        }
    }

    return { ip: null, source: null };
}
