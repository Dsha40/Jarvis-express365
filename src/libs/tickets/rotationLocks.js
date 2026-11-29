/*  LO QUE SE PUEDE CAMBIAR DE UNA ROTACIÓN, EN MESAS Y EN REGISTROS
 *
 *  Pedido del usuario (2026-11-29):
 *
 *      · SOLO QUIEN LA CREÓ la cambia, O CUALQUIERA DESDE EL EQUIPO DONDE NACIÓ (deviceId.js): con «Cambiar de
 *        usuario», quien entra en el mismo ordenador termina las mesas del anterior. Desde otro equipo se ven —en Mesas
 *        llegan en vivo, y en Registros— pero no se tocan: ni sus horas, ni sus tickets, ni sus toques, ni se limpian,
 *        ni se guardan.
 *      · En cuanto Client365 la VERIFICA (está o no está en el video, en la verificación 1 o en la 2), ni él: su número
 *        de mesa y su Ocupa (VERIFIED_FIELDS) y cada toque que la verificación marcó quedan FIJOS. Lo demás —1ra
 *        atención, Desocupa, Limpieza, tickets y toques nuevos— sigue siendo de su autor: una mesa en vivo se verifica
 *        mientras sigue ocupada, y hay que poder terminarla.
 *
 *  La API dice lo mismo (editProblem y holdVerified, en api_jarvis365 rotation.lib.js) y es la que manda: esto es para
 *  que la pantalla no deje intentarlo y para que un cambio que no vale no se quede a medias en Mesas. Todo es puro.
 *
 *      lock = { mine, owner, verified, touches, note }
 *          mine      la puede cambiar quien usa la app: la creó él, nació en este equipo, o todavía no se sabe de nadie
 *          owner     el nombre de quien la creó, si no es quien usa la app
 *          verified  Client365 marcó la rotación: su mesa y su Ocupa quedan fijas
 *          touches   Set con el id de cada toque que Client365 marcó
 *          note      por qué no se puede cambiar lo que está fijo, dicho al operador
 */


// VERIFIED_FIELDS = «lo de la rotación misma que la verificación deja fijo» (el mismo de la API)
export const VERIFIED_FIELDS = ['tableNumber', 'hourOccupies'];

// UI_FIELDS = «lo de la rotación que es solo de la pantalla de este equipo»: qué listas están desplegadas. Se puede
// cambiar en cualquier rotación, también en la de otro (writeListOpen).
export const UI_FIELDS = ['processesOpen', 'touchesOpen'];

// VERIFIED_NOTE = «por qué no se cambia lo verificado» (la API responde lo mismo: VERIFIED_LOCK_MESSAGE)
export const VERIFIED_NOTE = 'Verificada en Client365: la mesa, Ocupa y los toques verificados ya no se cambian';

// ownerNote = «por qué no se cambia la rotación de otro» (la API: AUTHOR_ONLY_MESSAGE)
export const ownerNote = (owner) => `Es de ${owner || 'otra persona'}, de otro equipo: solo la cambia quien la creó, o cualquiera desde su equipo`;

// FREE = «nada fijo»: la rotación es de quien usa la app y nadie la ha verificado
export const FREE = Object.freeze({ mine: true, owner: '', verified: false, touches: new Set(), note: '' });


// isMine = «la creó quien usa la app»: con el _id de su autor (authorshipOf: createdById) igual al de la sesión. Si
// todavía no se sabe de nadie —la acaba de crear este equipo y no ha subido— o no se sabe quién usa la app, es suya:
// la API, que sí lo sabe, lo vuelve a mirar.
export function isMine(authorId, userId) {
    if (!authorId || !userId) return true;
    return String(authorId) === String(userId);
}

// sameDevice = «la rotación nació en este equipo»: los dos ids, y el mismo
export const sameDevice = (recordDevice, thisDevice) => Boolean(recordDevice && thisDevice) && String(recordDevice) === String(thisDevice);

// lockOf = «lo que se puede cambiar de una rotación de Mesas» (ver arriba)
// Recibe { entry, authorId, owner, userId, device, thisDevice }: lo que dijo Client365 de ella (el índice de marcas:
// { mark, touches: Map id del toque → { mark } }), el _id y el nombre de quien la creó, el _id de quien usa la app, el
// equipo donde nació y el de este equipo (deviceId.js). Sin nada fijo, FREE.
// Una SIN EQUIPO (nació antes de existir el campo) la termina cualquiera: así las mesas que ya estaban abiertas al
// llegar el cambio no se quedan sin poder cerrarse. Al subirla, la API se la apunta a este equipo (syncRotation).
export function lockOf({ entry = null, authorId = null, owner = '', userId = null, device = null, thisDevice = null } = {}) {
    const mine = isMine(authorId, userId) || sameDevice(device, thisDevice) || (!device && Boolean(thisDevice));
    const verified = Boolean(entry?.mark);
    const touches = new Set([...(entry?.touches ?? [])].filter(([, touch]) => touch?.mark).map(([id]) => String(id)));
    if (mine && !verified && touches.size === 0) return FREE;
    return { mine, owner: mine ? '' : owner, verified, touches, note: mine ? VERIFIED_NOTE : ownerNote(owner) };
}

// canChange = «se puede cambiar este dato de la rotación»: de su autor, y si es la mesa o Ocupa, sin verificar
export const canChange = (lock, field) => lock.mine && !(lock.verified && VERIFIED_FIELDS.includes(field));

// canChangeTouch = «se puede corregir o quitar este toque»: de su autor, y que Client365 no lo haya marcado
export const canChangeTouch = (lock, touchId) => lock.mine && !lock.touches.has(String(touchId));

// fixedFor = «por qué no se puede cambiar este dato» ('' si se puede)
export const fixedFor = (lock, field) => (canChange(lock, field) ? '' : lock.mine ? VERIFIED_NOTE : lock.note);

// isProtected = «la rotación no se puede quitar de Mesas» (limpiar la fila, o vaciar Mesas): es de otro, o Client365
// ya marcó algo de ella. Guardarla con el disquete sí, si es suya.
export const isProtected = (lock) => !lock.mine || lock.verified || lock.touches.size > 0;


// keepRecord = «un cambio hecho aquí en una rotación, sin lo que no se puede cambiar» (keepLocked)
// De otro: solo lo de la pantalla (UI_FIELDS). Verificada: su mesa y su Ocupa como estaban. Cada toque marcado, como
// estaba, también si se quitó (vuelve al final). Devuelve 'after' si no hubo que dejar nada como estaba.
function keepRecord(before, after, lock) {
    if (!lock.mine) {
        const same = UI_FIELDS.every(field => before[field] === after[field]);
        const screenOnly = Object.fromEntries(UI_FIELDS.map(field => [field, after[field]]));
        return same ? before : { ...before, ...screenOnly };
    }

    let kept = after;

    if (lock.verified) {
        for (const field of VERIFIED_FIELDS) {
            if (kept[field] !== before[field]) kept = { ...kept, [field]: before[field] };
        }
    }

    if (lock.touches.size > 0) {
        const fixed = (before.touch ?? []).filter(touch => lock.touches.has(String(touch.id)));
        const byId = new Map(fixed.map(touch => [touch.id, touch]));
        const present = new Set();
        let touchChanged = false;

        let touches = (after.touch ?? []).map((touch) => {
            const stored = byId.get(touch.id);
            if (!stored) return touch;
            present.add(touch.id);
            if (stored === touch) return touch;
            touchChanged = true;
            return stored;
        });
        const missing = fixed.filter(touch => !present.has(touch.id));
        if (missing.length > 0) {
            touches = [...touches, ...missing];
            touchChanged = true;
        }
        if (touchChanged) kept = { ...kept, touch: touches };
    }

    return kept;
}

// keepLocked = «un cambio hecho aquí en Mesas, sin lo que no se puede cambiar» (pedido del usuario, 2026-11-29)
// Recibe las rotaciones antes y después del cambio y lockFor(rotación) → su candado (lockOf), o null si es libre. Mira
// solo las que estaban antes (por su id): las nuevas son de quien las crea. Quitar una rotación entera no se mira aquí
// (isProtected, en quien la quita). Devuelve 'after' tal cual si no hubo que dejar nada como estaba; si no, una lista
// nueva con esas rotaciones como estaban.
export function keepLocked(before, after, lockFor) {
    const previous = new Map(before.map(record => [record.id, record]));
    let changed = false;

    const next = after.map((record) => {
        const old = previous.get(record.id);
        if (!old || old === record) return record;
        const lock = lockFor(old);
        if (!lock || lock === FREE) return record;
        const kept = keepRecord(old, record, lock);
        if (kept !== record) changed = true;
        return kept;
    });

    return changed ? next : after;
}
