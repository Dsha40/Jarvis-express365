/*  SET-OF-MARK SOBRE LA CAPTURA COMPLETA (HÍBRIDO CV + VLM)
 *
 *  Respeta la regla del proyecto: la imagen viaja SIEMPRE entera al modelo (sin trocear en tiras).
 *  Cuando readScreenCards detecta las tarjetas reales de Toast, este módulo puede:
 *
 *    1. mapCardIndexes(screen): numerar de forma determinista (1..N) las tarjetas con cabecera propia
 *       en orden de lectura (columna a columna, de arriba abajo), para cruzar la lectura del modelo
 *       con las tarjetas físicas detectadas por píxeles.
 *    2. annotateScreenCards(blob, screen): pintar una etiqueta discreta [1], [2], … en la esquina
 *       superior izquierda de cada tarjeta sin tapar el «#ticket» ni el cronómetro, devolviendo un
 *       Blob nuevo (o el original si no hay tarjetas o no hay soporte de OffscreenCanvas).
 */


// BADGE_WIDTH / BADGE_HEIGHT = «tamaño de la etiqueta [N] en píxeles»
const BADGE_WIDTH = 22;
const BADGE_HEIGHT = 16;


// mapCardIndexes = «lista ordenada de tarjetas numeradas (1..N)», solo las que tienen cabecera propia
export function mapCardIndexes(screen) {
    if (!screen || screen.offGrid || !Array.isArray(screen.cards)) return [];

    const mainCards = screen.cards
        .filter(card => !card.continued)
        .sort((firstCard, secondCard) => {
            if (firstCard.column !== secondCard.column) return firstCard.column - secondCard.column;
            return firstCard.top - secondCard.top;
        });

    return mainCards.map((card, index) => ({
        markIndex: index + 1,
        column: card.column,
        left: card.left,
        top: card.top,
        bottom: card.bottom,
        height: card.height,
        border: card.border,
        header: card.header,
        fulfilled: Boolean(card.fulfilled),
        checks: card.checks ?? 0,
    }));
}


/*  annotateScreenCards = «pintar etiquetas [1..N] sobre la captura completa»
 *
 *  Si no hay tarjetas válidas, si la captura está offGrid o si el entorno no soporta OffscreenCanvas,
 *  devuelve el Blob original sin tocar.
 */
export async function annotateScreenCards(blob, screen) {
    const marks = mapCardIndexes(screen);
    if (!blob || marks.length === 0) return { blob, marks };
    if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') {
        return { blob, marks };
    }

    const bitmap = await createImageBitmap(blob);
    try {
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);

        context.font = 'bold 11px sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';

        for (const mark of marks) {
            const badgeX = Math.max(0, (mark.left ?? 0) + 2);
            const badgeY = Math.max(0, (mark.top ?? 0) - BADGE_HEIGHT + 4);

            context.fillStyle = '#111827';
            context.fillRect(badgeX, badgeY, BADGE_WIDTH, BADGE_HEIGHT);
            context.strokeStyle = '#facc15';
            context.lineWidth = 1;
            context.strokeRect(badgeX + 0.5, badgeY + 0.5, BADGE_WIDTH - 1, BADGE_HEIGHT - 1);

            context.fillStyle = '#fef08a';
            context.fillText(String(mark.markIndex), badgeX + BADGE_WIDTH / 2, badgeY + BADGE_HEIGHT / 2 + 0.5);
        }

        const annotatedBlob = await canvas.convertToBlob({ type: 'image/png' });
        return { blob: annotatedBlob, marks };
    }
    catch {
        return { blob, marks };
    }
    finally {
        bitmap.close();
    }
}
