/*  ─────────────────────────────────────────────────────────────────────────────
 *  BANCO DE PRUEBAS (EVAL HARNESS): QUÉ MODELO Y CONFIGURACIÓN LEEN MEJOR TOAST
 *
 *  Pasa las MISMAS capturas completas de Toast a varios modelos, usando la cadena
 *  ACTUAL de la aplicación (INFERENCE_PROMPT + parseModelResponse + TICKETS_RESPONSE_SCHEMA),
 *  y mide precisión global y por campo (ticket, mesa, tiempo, tipo, listo), inventados,
 *  perdidos y segundos por lectura.
 *
 *  USO:
 *    node banco-de-pruebas/comparar.mjs
 *    MODELOS=google/gemma-4-e4b,qwen2.5-vl-7b-instruct STRUCTURED=1 node banco-de-pruebas/comparar.mjs
 *    AI_URL=http://otra-maquina:1234 AI_KEY=mi-clave node banco-de-pruebas/comparar.mjs
 *  ───────────────────────────────────────────────────────────────────────────── */

import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { INFERENCE_PROMPT, parseModelResponse } from '../src/libs/inference/modelResponse.js';
import { TICKETS_RESPONSE_SCHEMA } from '../src/libs/inference/aiServer.js';
import { aSegundosDeCronometro } from '../src/libs/tickets/cronometro.js';


const DIRECTORIO_ACTUAL = path.dirname(fileURLToPath(import.meta.url));
const CARPETA_CAPTURAS = path.join(DIRECTORIO_ACTUAL, 'capturas');
const ARCHIVO_VERDAD = path.join(DIRECTORIO_ACTUAL, 'verdad.json');

const AI_URL = process.env.AI_URL ?? 'http://localhost:1234';
const AI_KEY = process.env.AI_KEY ?? '';
const USAR_ESQUEMA = process.env.STRUCTURED === '1';
const MODELOS = (process.env.MODELOS ?? 'google/gemma-4-e4b').split(',').map(item => item.trim()).filter(Boolean);
const LIMITE_MS = Number(process.env.LIMITE_MS ?? 180000);


// normalizeText = «normalizar texto para comparar sin falsos fallos por mayúsculas o espacios»
const normalizeText = (value) => String(value ?? '').trim().toUpperCase();


/*  comparar = «puntuación exacta y por campo entre los tickets leídos y la verdad»
 *
 *  Un ticket cuenta como ACERTADO si coinciden ticket, mesa y cronómetro (y además
 *  se miden aparte aciertos de `tipo` y `listo` cuando la verdad los incluye).
 */
export function comparar(leidos, verdaderos) {
    const pendientes = verdaderos.map(item => ({ ...item, usado: false }));

    let aciertos = 0;
    let tipoTotal = 0;
    let tipoAciertos = 0;
    let listoTotal = 0;
    let listoAciertos = 0;
    const inventados = [];

    for (const leido of leidos) {
        const iguala = pendientes.find(esperado => !esperado.usado
            && normalizeText(esperado.mesa) === normalizeText(leido.mesa)
            && normalizeText(esperado.ticket) === normalizeText(leido.ticket)
            && aSegundosDeCronometro(esperado.tiempo) === aSegundosDeCronometro(leido.tiempo));

        if (iguala) {
            iguala.usado = true;
            aciertos += 1;

            if (iguala.tipo !== undefined) {
                tipoTotal += 1;
                if (normalizeText(iguala.tipo) === normalizeText(leido.tipo)) tipoAciertos += 1;
            }
            if (typeof iguala.listo === 'boolean') {
                listoTotal += 1;
                if (Boolean(iguala.listo) === Boolean(leido.listo)) listoAciertos += 1;
            }
        }
        else {
            inventados.push(leido);
        }
    }

    return {
        aciertos,
        total: verdaderos.length,
        tipoAciertos,
        tipoTotal,
        listoAciertos,
        listoTotal,
        inventados,
        perdidos: pendientes.filter(esperado => !esperado.usado),
    };
}


// leerImagen = «enviar una captura al servidor de IA y pasarla por parseModelResponse»
async function leerImagen(modelo, rutaPng) {
    const png = await fs.readFile(rutaPng);
    const dataUrl = `data:image/png;base64,${png.toString('base64')}`;

    const desde = Date.now();
    const control = new AbortController();
    const reloj = setTimeout(() => control.abort(), LIMITE_MS);

    const headers = { 'Content-Type': 'application/json' };
    if (AI_KEY) headers.Authorization = `Bearer ${AI_KEY}`;

    const payload = {
        model: modelo,
        input: [
            { type: 'text', content: INFERENCE_PROMPT },
            { type: 'image', data_url: dataUrl },
        ],
        reasoning: 'off',
        temperature: 0,
    };
    if (USAR_ESQUEMA) payload.response_format = TICKETS_RESPONSE_SCHEMA;

    try {
        const respuesta = await fetch(`${AI_URL}/api/v1/chat`, {
            method: 'POST',
            headers,
            signal: control.signal,
            body: JSON.stringify(payload),
        });

        if (!respuesta.ok) {
            return { error: `HTTP ${respuesta.status}`, segundos: (Date.now() - desde) / 1000, tickets: [], descartados: 0 };
        }

        const datos = await respuesta.json();
        const mensaje = Array.isArray(datos?.output)
            ? (datos.output.find(item => item?.type === 'message')?.content ?? datos.output[0]?.content ?? '')
            : '';

        const parsed = parseModelResponse(mensaje);
        if (!parsed.readable) {
            return {
                error: 'respuesta ilegible',
                segundos: (Date.now() - desde) / 1000,
                tickets: [],
                descartados: 0,
                muestra: String(mensaje).trim().slice(0, 120),
            };
        }

        return {
            segundos: (Date.now() - desde) / 1000,
            tickets: parsed.tickets,
            descartados: parsed.discarded.length,
            tokens: datos?.stats?.total_output_tokens ?? datos?.usage?.total_tokens ?? null,
        };
    }
    catch (error) {
        return {
            error: error?.name === 'AbortError' ? `sin respuesta en ${LIMITE_MS / 1000} s` : String(error?.message ?? error),
            segundos: (Date.now() - desde) / 1000,
            tickets: [],
            descartados: 0,
        };
    }
    finally {
        clearTimeout(reloj);
    }
}


async function main() {
    let verdad;
    try {
        verdad = JSON.parse(await fs.readFile(ARCHIVO_VERDAD, 'utf8'));
    }
    catch {
        console.error(`\nNo encuentro ${ARCHIVO_VERDAD}.\nLee banco-de-pruebas/LEEME.md para añadir tus capturas.\n`);
        process.exit(1);
    }

    const imagenes = Object.keys(verdad).filter(clave => !clave.startsWith('_'));
    if (imagenes.length === 0) {
        console.error('\nverdad.json está vacío: no hay nada que comparar.\n');
        process.exit(1);
    }

    console.log(`\nServidor:   ${AI_URL}`);
    console.log(`Esquema:    ${USAR_ESQUEMA ? 'json_schema estricto' : 'texto libre'}`);
    console.log(`Imágenes:   ${imagenes.length}`);
    console.log(`Modelos:    ${MODELOS.join(', ')}\n`);

    const resumen = [];

    for (const modelo of MODELOS) {
        let aciertos = 0;
        let total = 0;
        let tipoAciertos = 0;
        let tipoTotal = 0;
        let listoAciertos = 0;
        let listoTotal = 0;
        let inventados = 0;
        let descartados = 0;
        let segundos = 0;
        let fallos = 0;

        console.log(`── ${modelo} ${'─'.repeat(Math.max(0, 56 - modelo.length))}`);

        for (const imagen of imagenes) {
            const ruta = path.join(CARPETA_CAPTURAS, imagen);
            let existe = true;
            try { await fs.access(ruta); } catch { existe = false; }

            if (!existe) {
                console.log(`   ${imagen.padEnd(34)} NO ESTÁ en capturas/`);
                continue;
            }

            const lectura = await leerImagen(modelo, ruta);
            segundos += lectura.segundos;
            descartados += lectura.descartados ?? 0;

            if (lectura.error) {
                fallos += 1;
                console.log(`   ${imagen.padEnd(34)} ${lectura.segundos.toFixed(1).padStart(6)} s  ${lectura.error}${lectura.muestra ? `  «${lectura.muestra}»` : ''}`);
                continue;
            }

            const puntuacion = comparar(lectura.tickets, verdad[imagen] ?? []);
            aciertos += puntuacion.aciertos;
            total += puntuacion.total;
            tipoAciertos += puntuacion.tipoAciertos;
            tipoTotal += puntuacion.tipoTotal;
            listoAciertos += puntuacion.listoAciertos;
            listoTotal += puntuacion.listoTotal;
            inventados += puntuacion.inventados.length;

            const detalle = [
                `${puntuacion.aciertos}/${puntuacion.total} aciertos`,
                puntuacion.inventados.length ? `${puntuacion.inventados.length} inventados` : '',
                puntuacion.perdidos.length ? `${puntuacion.perdidos.length} sin ver` : '',
                lectura.descartados ? `${lectura.descartados} descartados` : '',
            ].filter(Boolean).join(' · ');

            console.log(`   ${imagen.padEnd(34)} ${lectura.segundos.toFixed(1).padStart(6)} s  ${detalle}`);
            for (const inventado of puntuacion.inventados.slice(0, 3)) {
                console.log(`      inventado: mesa ${inventado.mesa} · #${inventado.ticket} · ${inventado.tiempo}`);
            }
        }

        resumen.push({ modelo, aciertos, total, tipoAciertos, tipoTotal, listoAciertos, listoTotal, inventados, descartados, fallos, segundos });
        console.log('');
    }

    console.log('\n══ RESUMEN ' + '═'.repeat(66));
    console.log('modelo'.padEnd(30) + 'acierto'.padEnd(13) + 'listo'.padEnd(10) + 'invent.'.padEnd(9) + 's/lect.');

    for (const fila of resumen) {
        const pct = fila.total ? `${Math.round((fila.aciertos / fila.total) * 100)} %` : '—';
        const pctListo = fila.listoTotal ? `${Math.round((fila.listoAciertos / fila.listoTotal) * 100)} %` : '—';
        const medio = imagenes.length ? (fila.segundos / imagenes.length).toFixed(1) : '—';

        console.log(
            fila.modelo.slice(0, 29).padEnd(30)
            + `${pct} (${fila.aciertos}/${fila.total})`.padEnd(13)
            + pctListo.padEnd(10)
            + String(fila.inventados).padEnd(9)
            + `${medio} s`
            + (fila.fallos ? `   ${fila.fallos} fallos` : '')
        );
    }
    console.log('');
}


if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main();
}
