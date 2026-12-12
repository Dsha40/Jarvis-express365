import test from 'node:test';
import assert from 'node:assert/strict';

import { screenSignature, shouldSkipInference, MAX_IDLE_RESYNC_MS } from '../src/libs/tracking/screenDiff.js';
import { mapCardIndexes, annotateScreenCards } from '../src/libs/inference/setOfMark.js';
import { TICKETS_RESPONSE_SCHEMA } from '../src/libs/inference/aiServer.js';
import { parseModelResponse } from '../src/libs/inference/modelResponse.js';
import {
    extractFloorPlanTables,
    isTimerCoherent,
    validateReadingAgainstFloorPlan,
    filterByTrackerConsensus,
} from '../src/libs/inference/readingGuard.js';
import { createEmptyGrid, updateProcessGrid, getGridRows } from '../src/libs/inference/processGrid.js';
import { createTracker, advance } from '../src/libs/tracking/cardTracker.js';
import { applyPixelSignals } from '../src/libs/tracking/cardReconcile.js';
import { comparar } from './comparar.mjs';


const sampleCard = (overrides = {}) => ({
    column: 0,
    left: 2,
    top: 56,
    bottom: 220,
    height: 164,
    border: 'mesa',
    continued: false,
    header: 'normal',
    body: 'blanco',
    checks: 0,
    fulfilled: false,
    ...overrides,
});

const defaultContext = { resolveType: () => 'PF', deviceTime: '12:00:00' };


// ── 1 · DIFF VISUAL PREVIO ─────────────────────────────────────────────

test('screenDiff salta pantallas idénticas y fuerza respaldo tras MAX_IDLE_RESYNC_MS', () => {
    const firstScreen = { offGrid: false, cards: [sampleCard({ top: 56 }), sampleCard({ column: 1, top: 60 })] };
    const sameScreen = { offGrid: false, cards: [sampleCard({ top: 58 }), sampleCard({ column: 1, top: 61 })] };
    const changedScreen = { offGrid: false, cards: [sampleCard({ top: 56, checks: 2, fulfilled: true }), sampleCard({ column: 1, top: 60 })] };

    assert.ok(screenSignature(firstScreen).length > 0);
    assert.equal(shouldSkipInference({ previousScreen: firstScreen, currentScreen: sameScreen, lastSentAt: 1000, now: 3000 }), true);
    assert.equal(shouldSkipInference({ previousScreen: firstScreen, currentScreen: sameScreen, lastSentAt: 1000, now: 1000 + MAX_IDLE_RESYNC_MS }), false);
    assert.equal(shouldSkipInference({ previousScreen: firstScreen, currentScreen: changedScreen, lastSentAt: 1000, now: 2000 }), false);
    assert.equal(shouldSkipInference({ previousScreen: firstScreen, currentScreen: sameScreen, lastSentAt: 1000, now: 2000, hasUnconfirmed: true }), false);
    // Pantalla simulada sin tarjetas detectadas nunca se salta
    assert.equal(shouldSkipInference({ previousScreen: { offGrid: false, cards: [] }, currentScreen: { offGrid: false, cards: [] }, lastSentAt: 1000, now: 2000 }), false);
});


// ── 2 · SET-OF-MARK SOBRE CAPTURA COMPLETA ─────────────────────────────

test('setOfMark numera tarjetas con cabecera en orden de columna y descarta trozos continued', async () => {
    const screen = {
        offGrid: false,
        cards: [
            sampleCard({ column: 1, top: 56 }),
            sampleCard({ column: 0, top: 240 }),
            sampleCard({ column: 0, top: 56 }),
            sampleCard({ column: 1, top: 240, continued: true }),
        ],
    };

    const marks = mapCardIndexes(screen);
    assert.equal(marks.length, 3);
    assert.deepEqual(marks.map(item => [item.markIndex, item.column, item.top]), [
        [1, 0, 56],
        [2, 0, 240],
        [3, 1, 56],
    ]);

    // En Node sin OffscreenCanvas devuelve el mismo blob sin lanzar error
    const fakeBlob = { size: 10 };
    const annotated = await annotateScreenCards(fakeBlob, screen);
    assert.equal(annotated.blob, fakeBlob);
    assert.equal(annotated.marks.length, 3);
});


// ── 3 · JSON SCHEMA ESTRICTO ───────────────────────────────────────────

test('TICKETS_RESPONSE_SCHEMA exige exactamente las cinco claves de lectura', () => {
    assert.equal(TICKETS_RESPONSE_SCHEMA.type, 'json_schema');
    const itemSchema = TICKETS_RESPONSE_SCHEMA.json_schema.schema.items;
    assert.deepEqual(itemSchema.required, ['ticket', 'mesa', 'tiempo', 'tipo', 'listo']);
    assert.equal(itemSchema.additionalProperties, false);
});


// ── 4 · GUARDIA DE COHERENCIA, CROQUIS Y CONSENSO ──────────────────────

test('extractFloorPlanTables y validateReadingAgainstFloorPlan marcan mesas desconocidas sin perder pedidos para llevar', () => {
    const plan = {
        piezas: [
            { kind: 'cuadrada', label: '12' },
            { kind: 'taburete', label: 'B7' },
            { kind: 'cuadrada', label: '20.1 y 20.2' },
            { kind: 'barra', label: 'Barra' },
        ],
    };

    const tables = extractFloorPlanTables(plan);
    assert.equal(tables.has('12'), true);
    assert.equal(tables.has('B7'), true);
    assert.equal(tables.has('20.1'), true);
    assert.equal(tables.has('BARRA'), false);

    const validated = validateReadingAgainstFloorPlan([
        { clave: 'tk-101', ticket: '101', mesa: '12', tiempo: '1:10' },
        { clave: 'tk-102', ticket: '102', mesa: '88', tiempo: '1:15' },
        { clave: 'tk-103', ticket: '103', mesa: '#103', tiempo: '1:20' },
    ], tables);

    assert.equal(validated[0].mesaDesconocida, false);
    assert.equal(validated[1].mesaDesconocida, true);
    assert.equal(validated[2].mesaDesconocida, undefined);
});

test('isTimerCoherent rechaza saltos imposibles de cronómetro y acepta el avance normal', () => {
    assert.equal(isTimerCoherent({ previousSeconds: 240, nextSeconds: 245, previousClock: 43200, currentClock: 43205 }), true);
    assert.equal(isTimerCoherent({ previousSeconds: 240, nextSeconds: 180, previousClock: 43200, currentClock: 43205 }), false);
    assert.equal(isTimerCoherent({ previousSeconds: 240, nextSeconds: 500, previousClock: 43200, currentClock: 43205 }), false);
    assert.equal(isTimerCoherent({ previousSeconds: 240, nextSeconds: 240, alreadyReady: true }), true);
    assert.equal(isTimerCoherent({ previousSeconds: 240, nextSeconds: 310, alreadyReady: true }), false);
});

test('filterByTrackerConsensus solo descarta alucinaciones si el rastreador ya reconoció tarjetas reales en esa tablet', () => {
    const phantomTickets = [{ clave: 'tk-999', ticket: '999', mesa: '12', tiempo: '0:40' }];
    const calibratedTracker = { frames: 5, nextId: 3 };
    const uncalibratedTracker = { frames: 50, nextId: 1 };

    assert.deepEqual(filterByTrackerConsensus(phantomTickets, { offGrid: false, cards: [] }, calibratedTracker), []);
    // En simulador o tablet con otra rejilla (nextId === 1) no debe tocar nunca los tickets
    assert.equal(filterByTrackerConsensus(phantomTickets, { offGrid: false, cards: [] }, uncalibratedTracker).length, 1);
    assert.equal(filterByTrackerConsensus(phantomTickets, { offGrid: true, cards: [] }, calibratedTracker).length, 1);
    assert.equal(filterByTrackerConsensus(phantomTickets, { offGrid: false, cards: [] }, null).length, 1);
});


// ── 5 · REPLAY DE SECUENCIA COMPLETA + PÍXELES SOBRE LISTO ─────────────

test('replay completo: censo, mesa desconocida retenida, cronómetro corrupto ignorado y píxeles sellando listo al segundo', () => {
    const validTables = extractFloorPlanTables({ piezas: [{ tipo: 'table', label: '12' }] });
    let grid = createEmptyGrid();

    // Lectura 1 (censo): pantalla vacía al conectar
    grid = updateProcessGrid(grid, { tickets: [], hora: '12:00:00', leida: true }, defaultContext);

    // Lectura 2: entra ticket #201 en mesa 12 (válida) y ticket #202 en mesa 99 (fuera del croquis)
    const round2Tickets = validateReadingAgainstFloorPlan([
        { clave: 'tk-201', ticket: '201', mesa: '12', tiempo: '0:05', tipo: 'Entree', listo: false },
        { clave: 'tk-202', ticket: '202', mesa: '99', tiempo: '0:05', tipo: 'Entree', listo: false },
    ], validTables);
    grid = updateProcessGrid(grid, { tickets: round2Tickets, hora: '12:00:05', leida: true }, defaultContext);
    assert.equal(getGridRows(grid).length, 0, 'en la primera vista todavía no se confirma ninguno');

    // Lectura 3: segunda vista — mesa 12 se confirma; mesa 99 (desconocida en croquis) sigue en prueba
    const round3Tickets = validateReadingAgainstFloorPlan([
        { clave: 'tk-201', ticket: '201', mesa: '12', tiempo: '0:10', tipo: 'Entree', listo: false },
        { clave: 'tk-202', ticket: '202', mesa: '99', tiempo: '0:10', tipo: 'Entree', listo: false },
    ], validTables);
    grid = updateProcessGrid(grid, { tickets: round3Tickets, hora: '12:00:10', leida: true }, defaultContext);
    const rowsAfter3 = getGridRows(grid);
    assert.equal(rowsAfter3.length, 1);
    assert.equal(rowsAfter3[0].ticket, '201');
    assert.equal(rowsAfter3[0].mesa, '12');

    // Lectura 4: el modelo mezcla el cronómetro de otra tarjeta (18:00 de golpe 5 s después) → se ignora ese salto
    const corruptedRound = validateReadingAgainstFloorPlan([
        { clave: 'tk-201', ticket: '201', mesa: '12', tiempo: '18:00', tipo: 'Entree', listo: false },
    ], validTables);
    grid = updateProcessGrid(grid, { tickets: corruptedRound, hora: '12:00:15', leida: true }, defaultContext);
    assert.equal(getGridRows(grid)[0].segundosDeVida, 10, 'el salto imposible de cronómetro no corrompe la fila');

    // Señal del rastreador de píxeles: la tarjeta aparece a las 12:00:05 y se despacha con palomitas a las 12:00:18
    let tracker = createTracker();
    let step = advance(tracker, { offGrid: false, cards: [sampleCard({ top: 56 })] }, '12:00:05');
    tracker = step.tracker;
    grid = applyPixelSignals(grid, tracker, step.events);

    step = advance(tracker, { offGrid: false, cards: [sampleCard({ top: 56, header: 'despachada', body: 'despachada', checks: 2, fulfilled: true })] }, '12:00:18');
    tracker = step.tracker;
    grid = applyPixelSignals(grid, tracker, step.events);

    const finalRow = getGridRows(grid)[0];
    assert.equal(finalRow.listoTablet, '12:00:18', 'los píxeles sellan listoTablet al segundo exacto sin esperar al modelo');
    assert.equal(finalRow.listoPorPixeles, true);
});


// ── 6 · EVALUADOR DEL BANCO DE PRUEBAS ─────────────────────────────────

test('parseModelResponse + comparar puntúan aciertos, inventados, tipo y listo', () => {
    const raw = '[{"ticket":"318","mesa":"27","tiempo":"4:15","tipo":"Entree","listo":false},{"ticket":"999","mesa":"1234","tiempo":"1:00","tipo":"","listo":false}]';
    const parsed = parseModelResponse(raw);
    assert.equal(parsed.readable, true);
    assert.equal(parsed.tickets.length, 1, 'la mesa de 4 cifras se descarta');
    assert.equal(parsed.discarded.length, 1);

    const score = comparar(parsed.tickets, [{ ticket: '318', mesa: '27', tiempo: '4:15', tipo: 'Entree', listo: false }]);
    assert.equal(score.aciertos, 1);
    assert.equal(score.tipoAciertos, 1);
    assert.equal(score.listoAciertos, 1);
    assert.equal(score.inventados.length, 0);
});
