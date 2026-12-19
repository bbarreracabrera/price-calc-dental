/**
 * Pruebas del verificador de firma de webhooks de MercadoPago.
 *
 * Usa el algoritmo oficial como oráculo independiente:
 * HMAC-SHA256(secret, manifest), SIN incluir el body de la petición.
 * Ejecutar con: npm test  (o node --test tests)
 */
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
    buildMercadoPagoManifest,
    verifyMercadoPagoSignature,
} from '../supabase/functions/_shared/mp-signature.ts';

const SECRET = 'test-webhook-secret';
const DATA_ID = '1234567890';
const REQUEST_ID = '2066ca19-c6f1-498a-be75-1923005edd06';
const TS = '1742505638683';
const BODY = '{"type":"payment","data":{"id":"1234567890"}}';

let env = {};
const originalWarn = console.warn;

beforeEach(() => {
    env = { MP_WEBHOOK_SECRET: SECRET };
    console.warn = () => {};
});

afterEach(() => {
    console.warn = originalWarn;
});

globalThis.Deno = {
    env: {
        get: (key) => env[key],
    },
};

function hmac(secret, message) {
    return createHmac('sha256', secret).update(message).digest('hex');
}

function officialManifest({ dataId = DATA_ID, requestId = REQUEST_ID, ts = TS } = {}) {
    let manifest = "";
    if (dataId) manifest += `id:${String(dataId).toLowerCase()};`;
    if (requestId) manifest += `request-id:${requestId};`;
    if (ts) manifest += `ts:${ts};`;
    return manifest;
}

function makeRequest({
    urlDataId = DATA_ID,
    requestId = REQUEST_ID,
    signature,
    body = BODY,
} = {}) {
    const headers = new Headers({ "content-type": "application/json" });
    if (signature !== undefined) headers.set("x-signature", signature);
    if (requestId !== undefined && requestId !== null) headers.set("x-request-id", requestId);
    const url = new URL("https://example.supabase.co/functions/v1/mercadopago-webhook");
    url.searchParams.set("data.id", urlDataId);
    url.searchParams.set("type", "payment");
    return new Request(url, { method: "POST", headers, body });
}

function headerFor({
    manifest = officialManifest(),
    secret = SECRET,
    ts = TS,
    extraHashes = [],
} = {}) {
    const hashes = [...extraHashes, hmac(secret, manifest)];
    return [`t=${ts}`, ...hashes.map((hash) => `v1=${hash}`)].join(",");
}

test("buildMercadoPagoManifest: normaliza data.id y omite campos ausentes", () => {
    assert.equal(
        buildMercadoPagoManifest({ dataId: "ORD01JQ4S4KY8HWQ6NA5PXB65B3D3", requestId: "req-1", ts: "1704908010" }),
        "id:ord01jq4s4ky8hwq6na5pxb65b3d3;request-id:req-1;ts:1704908010;",
    );
    assert.equal(
        buildMercadoPagoManifest({ dataId: DATA_ID, ts: TS }),
        `id:${DATA_ID};ts:${TS};`,
    );
});

test("acepta una firma oficial válida (HMAC del manifest, sin body)", async () => {
    const result = await verifyMercadoPagoSignature(makeRequest({ signature: headerFor() }));
    assert.equal(result.ok, true);
    assert.equal(result.dataId, DATA_ID);
});

test("rechaza la firma histórica que incluía el body (regresión del bug crítico)", async () => {
    const legacySignature = headerFor({ manifest: officialManifest() + BODY });
    const result = await verifyMercadoPagoSignature(makeRequest({ signature: legacySignature }));
    assert.equal(result.ok, false);
});

test("el body no participa de la firma: un body distinto no invalida una firma oficial", async () => {
    const signature = headerFor();
    const result = await verifyMercadoPagoSignature(
        makeRequest({ signature, body: '{"type":"payment","data":{"id":"999"}}' }),
    );
    assert.equal(result.ok, true);
});

test("normaliza data.id alfanumérico en mayúsculas antes de calcular el manifest", async () => {
    const dataId = "ORD01JQ4S4KY8HWQ6NA5PXB65B3D3";
    const manifest = officialManifest({ dataId });
    const result = await verifyMercadoPagoSignature(
        makeRequest({ urlDataId: dataId, signature: headerFor({ manifest }) }),
    );
    assert.equal(result.ok, true);
    assert.equal(result.dataId, dataId);
});

test("omite request-id cuando el header no viene", async () => {
    const manifest = officialManifest({ requestId: "" });
    const result = await verifyMercadoPagoSignature(
        makeRequest({ requestId: null, signature: headerFor({ manifest }) }),
    );
    assert.equal(result.ok, true);
});

test("acepta si al menos uno de los v1 coincide", async () => {
    const header = headerFor({ extraHashes: ["0".repeat(64)] });
    const result = await verifyMercadoPagoSignature(makeRequest({ signature: header }));
    assert.equal(result.ok, true);
});

test("rechaza una firma inválida o con otro secreto", async () => {
    const wrongSecret = headerFor({ secret: "otro-secreto" });
    const result = await verifyMercadoPagoSignature(makeRequest({ signature: wrongSecret }));
    assert.equal(result.ok, false);
});

test("rechaza firma con formato inválido o alterada", async () => {
    const valid = headerFor();
    const altered = valid.slice(0, -1) + (valid.endsWith("0") ? "1" : "0");
    assert.equal((await verifyMercadoPagoSignature(makeRequest({ signature: altered }))).ok, false);
    assert.equal((await verifyMercadoPagoSignature(makeRequest({ signature: `t=${TS}` }))).ok, false);
    assert.equal((await verifyMercadoPagoSignature(makeRequest({ signature: "v1=" + "a".repeat(64) }))).ok, false);
});

test("falla cerrado sin header x-signature o sin secreto", async () => {
    assert.equal((await verifyMercadoPagoSignature(makeRequest())).ok, false);
    delete env.MP_WEBHOOK_SECRET;
    assert.equal((await verifyMercadoPagoSignature(makeRequest({ signature: headerFor() }))).ok, false);
});

test("tolerancia de timestamp desactivada por defecto; si se configura, rechaza firmas viejas", async () => {
    const oldTsSeconds = String(Math.floor(Date.now() / 1000) - 600);
    const oldManifest = officialManifest({ ts: oldTsSeconds });
    const oldHeader = headerFor({ manifest: oldManifest, ts: oldTsSeconds });

    assert.equal((await verifyMercadoPagoSignature(makeRequest({ signature: oldHeader }))).ok, true);

    env.MP_WEBHOOK_TOLERANCE_SECONDS = "300";
    assert.equal((await verifyMercadoPagoSignature(makeRequest({ signature: oldHeader }))).ok, false);

    const freshTsSeconds = String(Math.floor(Date.now() / 1000));
    const freshHeader = headerFor({ manifest: officialManifest({ ts: freshTsSeconds }), ts: freshTsSeconds });
    assert.equal((await verifyMercadoPagoSignature(makeRequest({ signature: freshHeader }))).ok, true);

    const freshTsMs = String(Date.now());
    const freshMsHeader = headerFor({ manifest: officialManifest({ ts: freshTsMs }), ts: freshTsMs });
    assert.equal((await verifyMercadoPagoSignature(makeRequest({ signature: freshMsHeader }))).ok, true);
});
