/*  CONCILIACIÓN ENTRE EL RASTREADOR DE PÍXELES Y LA PARRILLA DE PROCESOS
 *
 *  cardTracker.js sigue cada tarjeta física de Toast a 2 capturas por segundo y sabe al segundo exacto
 *  cuándo apareció (`appearedAt`), cuándo se despachó con todas las palomitas verdes (`fulfilledAt`) y
 *  cuándo desapareció (`vanished`).
 *
 *  Este módulo enlaza las tarjetas seguidas por píxeles con las filas abiertas de processGrid.js para que
 *  `useCardTracking` mande sobre «listo en tablet» cuando hay correspondencia clara (sin ambigüedad):
 *
 *    - Si una fila ya tiene `pixelCardId` enlazado y el tracker marca esa tarjeta como `fulfilled` o
 *      `vanished`, se sella `listoTablet` inmediatamente con la hora exacta de los píxeles (`fulfilledAt` / `time`).
 *    - Si hay exactamente 1 fila abierta sin enlazar y exactamente 1 tarjeta activa sin enlazar (o coinciden
 *      en orden y número total de tarjetas abiertas), se enlazan automáticamente para las capturas siguientes.
 *
 *  Todo es puro: devuelve una parrilla nueva si algo cambió, o la misma referencia si no hubo cambios.
 */


// isOpenRow = «fila confirmada, aún abierta y sin 'listoTablet' sellado»
const isOpenRow = (row) => Boolean(row && row.confirmada && !row.cerrado && !row.listoTablet);

// cardOrder = «orden visual en Toast»: columna a columna, de arriba abajo
const cardOrder = (card) => (card.column ?? 0) * 10000 + (card.top ?? 0);


/*  bindRowsToTrackedCards = «enlazar filas abiertas con tarjetas físicas del tracker cuando no hay ambigüedad»
 *
 *  Solo enlaza cuando:
 *    - las tarjetas activas no-enlazadas del tracker coinciden en cantidad con las filas abiertas no-enlazadas
 *      (caso típico de 1 nueva tarjeta que entra o pantalla completa estable), emparejándolas por orden de llegada.
 *  Nunca fuerza un enlace cuando los números no cuadran (mejor no enlazar que enlazar mal).
 */
export function bindRowsToTrackedCards(rowsMap, tracker) {
    if (!(rowsMap instanceof Map) || !tracker?.cards || tracker.cards.size === 0) return rowsMap;

    const usedCardIds = new Set();
    const unboundRows = [];

    for (const row of rowsMap.values()) {
        if (row.pixelCardId) usedCardIds.add(row.pixelCardId);
        else if (isOpenRow(row)) unboundRows.push(row);
    }

    if (unboundRows.length === 0) return rowsMap;

    const unboundCards = [...tracker.cards.values()]
        .filter(card => !usedCardIds.has(card.id))
        .sort((firstCard, secondCard) => {
            if (firstCard.appearedAt !== secondCard.appearedAt) {
                return String(firstCard.appearedAt ?? '').localeCompare(String(secondCard.appearedAt ?? ''));
            }
            return cardOrder(firstCard) - cardOrder(secondCard);
        });

    if (unboundRows.length !== unboundCards.length) return rowsMap;

    unboundRows.sort((firstRow, secondRow) => firstRow.tomaOrdenSegundos - secondRow.tomaOrdenSegundos);

    const nextRows = new Map(rowsMap);
    for (let index = 0; index < unboundRows.length; index++) {
        const row = unboundRows[index];
        const card = unboundCards[index];
        nextRows.set(row.clave, {
            ...row,
            pixelCardId: card.id,
            pixelAppearedAt: row.pixelAppearedAt || card.appearedAt || '',
        });
    }

    return nextRows;
}


/*  applyPixelSignals = «aplicar eventos del rastreador de píxeles a las filas de la parrilla»
 *
 *  Recibe la parrilla (`grid`), el estado del `tracker` y los últimos `events` ({ kind, id, time, card }).
 *  Si una fila enlazada a `card.id` se despacha (`fulfilled`) o desaparece (`vanished`), sella `listoTablet`
 *  con la hora exacta de la captura de píxeles sin esperar a la siguiente vuelta del modelo.
 */
export function applyPixelSignals(grid, tracker, events = []) {
    if (!grid?.rows || !tracker?.cards) return grid;

    const boundRows = bindRowsToTrackedCards(grid.rows, tracker);
    let nextRows = boundRows;
    let changed = boundRows !== grid.rows;

    // Índice rápido de eventos de desaparición recientes por cardId
    const vanishedAt = new Map();
    for (const event of events ?? []) {
        if (event?.kind === 'vanished' && event.id && event.time) {
            vanishedAt.set(event.id, event.time);
        }
    }

    for (const [clave, row] of nextRows) {
        if (!row.pixelCardId || row.listoTablet) continue;

        const trackedCard = tracker.cards.get(row.pixelCardId);
        if (trackedCard?.fulfilled && trackedCard.fulfilledAt) {
            if (!changed) nextRows = new Map(nextRows);
            nextRows.set(clave, {
                ...row,
                listoTablet: trackedCard.fulfilledAt,
                listoPorAusencia: false,
                listoPorPixeles: true,
                ultimoListo: true,
            });
            changed = true;
            continue;
        }

        if (!trackedCard && vanishedAt.has(row.pixelCardId)) {
            const vanishTime = vanishedAt.get(row.pixelCardId);
            if (!changed) nextRows = new Map(nextRows);
            nextRows.set(clave, {
                ...row,
                listoTablet: vanishTime,
                listoPorAusencia: true,
                listoPorPixeles: true,
                cerrado: true,
                cerradoEn: grid.readingsCount,
            });
            changed = true;
        }
    }

    if (!changed) return grid;
    return { ...grid, rows: nextRows };
}
