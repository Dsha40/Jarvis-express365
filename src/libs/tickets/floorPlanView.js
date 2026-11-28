/*  EL CROQUIS DEL LOCAL, PARA MIRARLO EN JARVIS (pestaña «Croquis»)
 *
 *  Pedido del usuario (2026-11-28): un botón «Croquis» solo para ver y memorizar las mesas del local, sin rotaciones
 *  en vivo ni nada por el estilo. El croquis se dibuja en Client365 (Establecimientos → Croquis) y la API lo guarda
 *  con este formato (floorPlan.schema.js):
 *
 *      { board: { w, h, grid }, zonas: [{ id, label }], piezas: [{ id, zona, kind, label, x, y, w, h, cap }] }
 *
 *  Un solo plano para todo el local: las zonas comparten coordenadas y x, y son la esquina de arriba a la izquierda.
 *  Las formas: redonda, cuadrada, larga, taburete, barra y mueble. Las mismas reglas que Client365
 *  (croquis/floorPlan.lib.js): una etiqueta de cifras es una mesa del salón; otra cosa, un puesto de barra; la barra
 *  y los muebles no son mesas. Todo es puro.
 */


// ZONE_MARGIN = «cuánto sobra el recuadro de una zona alrededor de sus piezas», en las unidades del plano
const ZONE_MARGIN = 10;

// isFurniture = «la pieza es la barra o un mueble»: no es una mesa
export const isFurniture = (piece) => piece?.kind === 'mueble' || piece?.kind === 'barra';

// isTableNumber = «la etiqueta es un número de mesa»: '12' sí; 'B5' o '12.3 y 12.1', no (son puestos de barra)
export const isTableNumber = (label) => /^\d+$/.test(String(label ?? '').trim());

// isRound = «la pieza se dibuja redonda»: las mesas redondas y los taburetes
export const isRound = (piece) => piece?.kind === 'redonda' || piece?.kind === 'taburete';

// pieceKind = «qué es una pieza, para pintarla»: 'table' (mesa del salón), 'seat' (puesto de barra) o 'furniture'
export const pieceKind = (piece) => (isFurniture(piece) ? 'furniture' : isTableNumber(piece?.label) ? 'table' : 'seat');


// zoneRegions = «el recuadro de cada zona»: lo que ocupan sus piezas, con un margen y sin salirse del plano. Las
// zonas sin piezas no salen. [{ id, label, x, y, w, h }]
export function zoneRegions(pieces, zones, board) {
    return (zones ?? []).flatMap((zone) => {
        const own = (pieces ?? []).filter(piece => piece.zona === zone.id);
        if (own.length === 0) return [];
        const left = Math.max(0, Math.min(...own.map(piece => piece.x)) - ZONE_MARGIN);
        const top = Math.max(0, Math.min(...own.map(piece => piece.y)) - ZONE_MARGIN);
        const right = Math.min(board.w, Math.max(...own.map(piece => piece.x + piece.w)) + ZONE_MARGIN);
        const bottom = Math.min(board.h, Math.max(...own.map(piece => piece.y + piece.h)) + ZONE_MARGIN);
        return [{ id: zone.id, label: zone.label, x: left, y: top, w: right - left, h: bottom - top }];
    });
}


// planSummary = «lo que tiene el local»: { tables, seats, covers }: mesas del salón, puestos de barra y cubiertos
// (las sillas de todo lo que no es mueble)
export function planSummary(pieces) {
    const counted = (pieces ?? []).filter(piece => !isFurniture(piece));
    return {
        tables: counted.filter(piece => isTableNumber(piece.label)).length,
        seats: counted.filter(piece => !isTableNumber(piece.label)).length,
        covers: counted.reduce((sum, piece) => sum + (Number(piece.cap) || 0), 0),
    };
}


// tableKey = «una etiqueta para compararla»: sin espacios y en mayúsculas ('b5 ' y 'B5' son la misma)
const tableKey = (label) => String(label ?? '').trim().toUpperCase();

// matchesSearch = «la pieza es la mesa que se busca»: su etiqueta es lo buscado, entero. '' no encuentra nada.
export const matchesSearch = (piece, search) => {
    const wanted = tableKey(search);
    return wanted !== '' && !isFurniture(piece) && tableKey(piece.label) === wanted;
};


// fitScale = «cuánto se encoge o se agranda el plano para caber entero» en un hueco de width × height (sin pasar de
// maxScale, para que un plano pequeño no se vea enorme). 0 si no hay hueco todavía.
export const fitScale = (board, width, height, maxScale = 1.6) => {
    if (!board?.w || !board?.h || !(width > 0) || !(height > 0)) return 0;
    return Math.min(maxScale, width / board.w, height / board.h);
};
