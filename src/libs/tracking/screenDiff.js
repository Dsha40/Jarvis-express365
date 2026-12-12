/*  DIFF VISUAL PREVIO PARA NO RELEER PANTALLAS IDÉNTICAS
 *
 *  Si readScreenCards (screenCards.js) ve exactamente las mismas tarjetas —mismas columnas, posiciones,
 *  alturas, marcos, colores de cabecera, cuerpos y número de palomitas— que en la última captura mandada
 *  al modelo, no hace falta volver a gastar GPU ni arriesgar una alucinación nueva sobre una pantalla quieta.
 *
 *  Se fuerza una lectura de respaldo cada MAX_IDLE_RESYNC_MS para refrescar cronómetros o confirmar filas en
 *  prueba, y nunca se salta si no hay tarjetas detectadas (por ejemplo en la tablet simulada, que usa otra
 *  rejilla) o si la pantalla está a mitad de animación.
 *
 *  Todo es puro: fácil de probar en Node sin navegador ni canvas.
 */


// MAX_IDLE_RESYNC_MS = «máximo tiempo sin mandar una captura al modelo cuando la pantalla sigue quieta»
export const MAX_IDLE_RESYNC_MS = 15000;

// TOP_TOLERANCE_PX / HEIGHT_TOLERANCE_PX = «tolerancia en píxeles para considerar igual la geometría de una tarjeta»
const TOP_TOLERANCE_PX = 6;
const HEIGHT_TOLERANCE_PX = 4;


// sortCards = «ordenar tarjetas por columna y posición vertical»
const sortCards = (cards) => [...cards].sort((firstCard, secondCard) => {
    if (firstCard.column !== secondCard.column) return firstCard.column - secondCard.column;
    return (firstCard.top ?? 0) - (secondCard.top ?? 0);
});

// sameCardState = «dos tarjetas ocupan el mismo sitio (con tolerancia) y tienen el mismo estado visual»
const sameCardState = (firstCard, secondCard) => (
    firstCard.column === secondCard.column
    && Math.abs((firstCard.top ?? 0) - (secondCard.top ?? 0)) <= TOP_TOLERANCE_PX
    && Math.abs((firstCard.height ?? 0) - (secondCard.height ?? 0)) <= HEIGHT_TOLERANCE_PX
    && (firstCard.border ?? '') === (secondCard.border ?? '')
    && (firstCard.header ?? '') === (secondCard.header ?? '')
    && (firstCard.body ?? '') === (secondCard.body ?? '')
    && (firstCard.checks ?? 0) === (secondCard.checks ?? 0)
    && Boolean(firstCard.fulfilled) === Boolean(secondCard.fulfilled)
    && Boolean(firstCard.continued) === Boolean(secondCard.continued)
);


// screenSignature = «firma visual de las tarjetas de una captura», o '' si no hay rejilla reconocible
export function screenSignature(screen) {
    if (!screen || screen.offGrid || !Array.isArray(screen.cards) || screen.cards.length === 0) return '';

    return sortCards(screen.cards).map(card => [
        card.column,
        card.top ?? 0,
        card.height ?? 0,
        card.border ?? '',
        card.header ?? '',
        card.body ?? '',
        card.checks ?? 0,
        card.fulfilled ? '1' : '0',
        card.continued ? '1' : '0',
    ].join(':')).join('|');
}


// areScreensEquivalent = «dos capturas tienen exactamente las mismas tarjetas y estado visual»
export function areScreensEquivalent(previousScreen, currentScreen) {
    if (!previousScreen || !currentScreen) return false;
    if (previousScreen.offGrid || currentScreen.offGrid) return false;
    if (!Array.isArray(previousScreen.cards) || !Array.isArray(currentScreen.cards)) return false;
    if (previousScreen.cards.length === 0 || previousScreen.cards.length !== currentScreen.cards.length) return false;

    const previousSorted = sortCards(previousScreen.cards);
    const currentSorted = sortCards(currentScreen.cards);

    return previousSorted.every((card, index) => sameCardState(card, currentSorted[index]));
}


/*  shouldSkipInference = «¿esta captura es visualmente igual a la última enviada al modelo?»
 *
 *  @param {object} params
 *    previousScreen   el screen de la última captura enviada al modelo (o null)
 *    currentScreen    el screen de la captura actual (o null)
 *    lastSentAt       timestamp en ms de la última lectura enviada (0 si ninguna)
 *    now              timestamp actual en ms
 *    maxIdleMs        cada cuánto forzar una lectura de respaldo aunque no cambie nada
 *    hasUnconfirmed   true si hay filas pendientes de confirmación en el seguimiento (no se salta)
 *  @returns {boolean}
 */
export function shouldSkipInference({
    previousScreen = null,
    currentScreen = null,
    lastSentAt = 0,
    now = Date.now(),
    maxIdleMs = MAX_IDLE_RESYNC_MS,
    hasUnconfirmed = false,
} = {}) {
    if (hasUnconfirmed) return false;
    if (!areScreensEquivalent(previousScreen, currentScreen)) return false;

    const elapsedMs = now - lastSentAt;
    if (elapsedMs >= maxIdleMs) return false;

    return true;
}
