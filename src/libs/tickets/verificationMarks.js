import { localClock } from '../date_time/operationalDay.js';


/*  QUIÉN VERIFICÓ CADA ROTACIÓN Y CADA TOQUE DE MESAS
 *
 *  Client365 verifica cada turno contra el video —también las rotaciones que siguen abiertas en Mesas— en dos
 *  verificaciones, y marca cada rotación y cada toque: 'confirmed' (está en el video) o 'notFound' (no está). Mesas
 *  enseña la foto de quien lo verificó, en vivo (pedido del usuario, 2026-11-28).
 *
 *  Las marcas llegan de la API por verificación entera (GET /shift-verification/marks y el socket
 *  'verification-marks:<_id del local>'), con el id de Mesas de cada rotación y de cada toque (clientId):
 *
 *      { verification, shift, rotations: [{ clientId, first, second, touches: [{ clientId, first, second }] }] }
 *      first / second = { status, pass, at, by: { _id, name, surName, img } } | null
 *
 *  Aquí se ordenan por rotación —de Mesas por su clientId (indexMarks), de Registros por su _id (indexMarksById)—, para
 *  que cada fila encuentre la suya. En Registros, una rotación ya verificada queda bloqueada (isVerified), y su columna
 *  «Verificación» dice qué toques recuperó o negó la verificación (touchChangesOf). Todo es puro.
 */


// finalMark = «la marca que vale»: la de la verificación 2 si dijo algo; si no, la de la 1. null sin ninguna.
export const finalMark = (item) => item?.second ?? item?.first ?? null;

// markOf = «una rotación o un toque como lo leen Mesas y Registros»: sus dos marcas, la que vale y quién lo anotó
// ('operator', o 'verification' si lo recuperó la verificación del video)
const markOf = (item) => ({ mark: finalMark(item), first: item?.first ?? null, second: item?.second ?? null, origin: item?.origin ?? 'operator' });


// indexBy = «las marcas por rotación», con la llave que diga keyOf (de la rotación y de cada toque). Lo que no tiene
// llave no entra.
function indexBy(verifications, keyOf) {
    const index = new Map();
    for (const verification of verifications ?? []) {
        for (const rotation of verification?.rotations ?? []) {
            const key = keyOf(rotation, 'rotation');
            if (!key) continue;
            const touches = new Map((rotation.touches ?? []).filter(touch => keyOf(touch, 'touch')).map(touch => [String(keyOf(touch, 'touch')), markOf(touch)]));
            index.set(String(key), { ...markOf(rotation), touches });
        }
    }
    return index;
}

// indexMarks = «las marcas por rotación de MESAS»
// Recibe las verificaciones con sus marcas, como llegan de la API. Devuelve un Map: id de la rotación en Mesas
// (clientId) → { mark, first, second, origin, touches: Map id del toque en Mesas → { mark, first, second, origin } }. Lo
// que no tiene clientId (una rotación recuperada del video, que nunca estuvo en Mesas) no entra.
export const indexMarks = (verifications) => indexBy(verifications, item => item?.clientId);

// indexMarksById = «las marcas por rotación de REGISTROS»: lo mismo, pero por el _id de la API de la rotación y de cada
// toque, que es lo que traen las guardadas (también las de antes de tener clientId, y las recuperadas del video)
export const indexMarksById = (verifications) => indexBy(verifications, (item, kind) => item?.[kind]);


// isVerified = «la verificación ya dijo algo de esta rotación» (está o no está, en la 1 o en la 2): en Registros queda
// BLOQUEADA, no se corrige (pedido del usuario, 2026-11-28; la API también lo rechaza)
export const isVerified = (entry) => Boolean(entry?.mark);

// VERIFIED_NOTE = «por qué no se corrige», dicho al operador (la API responde lo mismo: VERIFIED_LOCK_MESSAGE)
export const VERIFIED_NOTE = 'Verificada en Client365: ya no se puede corregir';

// touchChangesOf = «qué cambió la verificación en los toques de una rotación»: { added, denied }, los _id (o ids de
// Mesas) de los toques que recuperó del video y de los que dijo que no están
export function touchChangesOf(entry) {
    const added = [];
    const denied = [];
    for (const [id, touch] of entry?.touches ?? []) {
        if (touch.origin === 'verification') added.push(id);
        else if (touch.mark?.status === 'notFound') denied.push(id);
    }
    return { added, denied };
}


// putVerification = «poner las marcas de una verificación que llegan por el socket»: reemplaza a la que había (por su
// _id) o entra al final. Lo que no llega marcado ya no lo está.
export function putVerification(list, incoming) {
    if (!incoming?.verification) return list;
    const rest = list.filter(item => item.verification !== incoming.verification);
    return [...rest, incoming];
}


// sameEntry = «dos entradas del índice dicen lo mismo», con sus toques
const sameEntry = (one, other) => JSON.stringify({ ...one, touches: [...one.touches] }) === JSON.stringify({ ...other, touches: [...other.touches] });

// keepSame = «el índice nuevo, con los MISMOS objetos del viejo donde nada cambió»: la tabla de Mesas va con 'memo', y
// así cada fila solo se repinta cuando cambia lo suyo. Si no cambió nada, el MISMO Map viejo.
export function keepSame(previous, next) {
    let changed = previous.size !== next.size;
    const kept = new Map();
    for (const [id, entry] of next) {
        const before = previous.get(id);
        if (before && sameEntry(before, entry)) kept.set(id, before);
        else {
            kept.set(id, entry);
            changed = true;
        }
    }
    return changed ? kept : previous;
}


// STATUS_TEXT = «lo que dijo cada marca, dicho»
const STATUS_TEXT = { confirmed: 'está en el video', notFound: 'no está en el video' };

// personName = «nombre y apellido de quien verificó», o ''
export const personName = (person) => [person?.name, person?.surName].filter(Boolean).join(' ');

// passText = «una marca, en una línea»: 'Ana Pérez a las 13:47: está en el video (verificación 1)'
export const passText = (mark) => {
    const who = personName(mark.by) || 'Alguien';
    const time = mark.at ? ` a las ${localClock(mark.at)}` : '';
    return `${who}${time}: ${STATUS_TEXT[mark.status] ?? mark.status} (verificación ${mark.pass})`;
};

// markTitle = «lo que dice la miniatura al pasar el ratón»: quién verificó, cuándo y qué dijo, de las dos
// verificaciones si las dos lo miraron. '' sin marca.
export function markTitle(entry) {
    const marks = [entry?.first, entry?.second].filter(Boolean);
    if (marks.length === 0) return '';
    return `Verificado en Client365 · ${marks.map(passText).join(' · ')}`;
}
