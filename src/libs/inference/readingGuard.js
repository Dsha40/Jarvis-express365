import { esMesaDeVerdad } from '../tickets/claveDeTicket.js';
import { pieceKind } from '../tickets/floorPlanView.js';


/*  GUARDIA DE COHERENCIA Y CONSENSO DE LAS LECTURAS DE IA
 *
 *  Capa pura entre lo que devuelve el modelo y el seguimiento de procesos (processGrid.js):
 *
 *    1. extractFloorPlanTables(plan)           saca el Set de mesas reales del croquis del local
 *    2. isTimerCoherent(...)                   evita que un cronómetro mezclado de otra tarjeta corrompa la fila
 *    3. validateReadingAgainstFloorPlan(...)   marca mesas inexistentes en el croquis para exigir más lecturas
 *    4. filterByTrackerConsensus(...)          evita alucinaciones cuando el rastreador de píxeles ve 0 tarjetas
 */


// TIMER_BACKWARD_TOLERANCE_S = «cuántos segundos hacia atrás se perdonan por jitter del OCR/reloj»
const TIMER_BACKWARD_TOLERANCE_S = 15;

// TIMER_FORWARD_EXTRA_S = «margen extra hacia delante sobre el tiempo real transcurrido entre dos lecturas»
const TIMER_FORWARD_EXTRA_S = 25;

// SECONDS_PER_DAY = «segundos de un día»
const SECONDS_PER_DAY = 86400;


// normalizeTableLabel = «normalizar una etiqueta de mesa para compararla»: mayúsculas y sin espacios sobrantes
export function normalizeTableLabel(label) {
    return String(label ?? '').trim().toUpperCase();
}


/*  extractFloorPlanTables = «las mesas y puestos de barra reales del croquis del local»
 *
 *  @param {object|null} plan  el croquis del local ({ piezas: [...] })
 *  @returns {Set<string>}     Set en mayúsculas con cada etiqueta válida ('12', 'B7', ...); vacío si no hay croquis
 */
export function extractFloorPlanTables(plan) {
    const tables = new Set();
    const pieces = Array.isArray(plan?.piezas) ? plan.piezas : [];

    for (const piece of pieces) {
        if (pieceKind(piece) === 'furniture') continue;
        const raw = normalizeTableLabel(piece?.label);
        if (!raw) continue;

        tables.add(raw);
        //  Etiquetas compuestas como '12.3 y 12.1' o '10/11': también se aceptan sus partes sueltas
        for (const part of raw.split(/[\s,/&]+|(?:\by\b)/i)) {
            const clean = normalizeTableLabel(part);
            if (clean && (esMesaDeVerdad(clean) || /^[A-Z]?\d{1,3}(?:\.\d+)?$/i.test(clean))) tables.add(clean);
        }
    }

    return tables;
}


/*  isTimerCoherent = «¿el cronómetro nuevo es coherente con el anterior y el reloj transcurrido?»
 *
 *  Si una tarjeta ya llevaba 4:10 y 3 segundos después el modelo dice 14:20 o 0:45, casi seguro mezcló
 *  el cronómetro con el de la tarjeta vecina. Se descarta ese cronómetro para no contaminar la mediana.
 *
 *  @param {object} params
 *    previousSeconds   último cronómetro bueno de la fila (en segundos)
 *    nextSeconds       cronómetro leído ahora (en segundos)
 *    previousClock     reloj de la tablet en la lectura anterior (en segundos, opcional)
 *    currentClock      reloj de la tablet ahora (en segundos, opcional)
 *    alreadyReady      true si la tarjeta ya estaba lista (Toast congela su cronómetro)
 *  @returns {boolean}
 */
export function isTimerCoherent({
    previousSeconds,
    nextSeconds,
    previousClock = null,
    currentClock = null,
    alreadyReady = false,
} = {}) {
    if (previousSeconds === null || previousSeconds === undefined || previousSeconds <= 0) return true;
    if (nextSeconds === null || nextSeconds === undefined || nextSeconds < 0) return false;

    const delta = nextSeconds - previousSeconds;

    //  Un retroceso fuerte nunca pasa en una misma tarjeta de Toast
    if (delta < -TIMER_BACKWARD_TOLERANCE_S) return false;

    //  Si ya estaba lista, su cronómetro está congelado: no debe dar un salto grande hacia delante
    if (alreadyReady && delta > TIMER_FORWARD_EXTRA_S) return false;

    //  Si conocemos el tiempo real transcurrido entre las dos lecturas, el cronómetro no puede adelantar mucho más
    if (previousClock !== null && currentClock !== null && previousClock > 0 && currentClock > 0) {
        const elapsed = (currentClock - previousClock + SECONDS_PER_DAY) % SECONDS_PER_DAY;
        //  Si el reloj saltó más de 6 horas, no restringimos (cambio de sesión o reloj desfasado)
        if (elapsed < 6 * 3600 && delta > elapsed + TIMER_FORWARD_EXTRA_S) return false;
    }

    return true;
}


/*  validateReadingAgainstFloorPlan = «marcar tickets cuya mesa no existe en el croquis del local»
 *
 *  No descarta el ticket (el croquis puede estar incompleto o el pedido puede ser para llevar), pero
 *  añade `mesaDesconocida: true` para que processGrid le exija confirmación reforzada (WEAK_SIGHTINGS_TO_CONFIRM).
 */
export function validateReadingAgainstFloorPlan(tickets, validTables) {
    if (!Array.isArray(tickets) || !(validTables instanceof Set) || validTables.size === 0) return tickets ?? [];

    return tickets.map((ticket) => {
        const table = normalizeTableLabel(ticket?.mesa);
        if (!table || !esMesaDeVerdad(table)) return ticket;
        if (validTables.has(table)) return { ...ticket, mesaDesconocida: false };
        return { ...ticket, mesaDesconocida: true };
    });
}


/*  filterByTrackerConsensus = «contrastar la lista del modelo con lo que ve el rastreador de píxeles»
 *
 *  Solo actúa cuando el rastreador de píxeles YA demostró que reconoce la rejilla de esta tablet
 *  (tracker.nextId > 1, es decir, vio al menos una tarjeta real antes) y confirma explícitamente que
 *  ahora hay CERO tarjetas en pantalla (screen.cards.length === 0, sin offGrid).
 *
 *  En la tablet simulada o en una tablet con otra resolución/tema, readScreenCards devuelve siempre
 *  cards: [] y tracker.nextId se queda en 1: ahí NO interviene nunca para no estorbar.
 */
export function filterByTrackerConsensus(tickets, screen, tracker = null) {
    if (!Array.isArray(tickets) || tickets.length === 0) return tickets ?? [];
    if (!screen || screen.offGrid) return tickets;
    const hasRecognizedGrid = Boolean(tracker && tracker.frames > 0 && tracker.nextId > 1);
    if (!hasRecognizedGrid) return tickets;
    if (Array.isArray(screen.cards) && screen.cards.length === 0) return [];
    return tickets;
}
