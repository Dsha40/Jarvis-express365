/*  LO QUE SE PUEDE CAMBIAR DE UNA ROTACIÓN, EN MESAS Y EN REGISTROS
 *
 *  CUALQUIERA cambia y guarda cualquier rotación, sea quien sea y desde el equipo que sea. Pedido del usuario
 *  (2026-11-29, por la tarde): «quita todo el bloqueo para editar o guardar». Ese mismo día hubo unas horas un candado
 *  de autor (y luego de autor o su mismo equipo), y a los operadores se les deshacían las horas y los toques al subirlos.
 *
 *  Lo único que queda fijo es lo que VERIFICÓ Client365 (está o no está en el video, en la verificación 1 o en la 2):
 *  su número de mesa y su Ocupa (VERIFIED_FIELDS) y cada toque que la verificación marcó. Lo demás —1ra atención,
 *  Desocupa, Limpieza, tickets y toques nuevos— sigue abierto: una mesa en vivo se verifica mientras sigue ocupada.
 *
 *  La API dice lo mismo (editProblem y holdVerified, en api_jarvis365 rotation.lib.js) y es la que manda: esto es para
 *  que la pantalla no deje intentarlo y para que un cambio que no vale no se quede a medias en Mesas. Todo es puro.
 *
 *      lock = { verified, touches, note }
 *          verified  Client365 marcó la rotación: su mesa y su Ocupa quedan fijas
 *          touches   Set con el id de cada toque que Client365 marcó
 *          note      por qué no se puede cambiar lo que está fijo, dicho al operador
 */


// VERIFIED_FIELDS = «lo de la rotación misma que la verificación deja fijo» (el mismo de la API)
export const VERIFIED_FIELDS = ['tableNumber', 'hourOccupies'];

// VERIFIED_NOTE = «por qué no se cambia lo verificado» (la API responde lo mismo: VERIFIED_LOCK_MESSAGE)
export const VERIFIED_NOTE = 'Verificada en Client365: la mesa, Ocupa y los toques verificados ya no se cambian';

// FREE = «nada fijo»: nadie la ha verificado
export const FREE = Object.freeze({ verified: false, touches: new Set(), note: '' });


// lockOf = «lo que la verificación dejó fijo en una rotación» (ver arriba)
// Recibe { entry }: lo que dijo Client365 de ella (el índice de marcas: { mark, touches: Map id del toque → { mark } }).
// Sin nada fijo, FREE.
export function lockOf({ entry = null } = {}) {
    const verified = Boolean(entry?.mark);
    const touches = new Set([...(entry?.touches ?? [])].filter(([, touch]) => touch?.mark).map(([id]) => String(id)));
    if (!verified && touches.size === 0) return FREE;
    return { verified, touches, note: VERIFIED_NOTE };
}

// canChange = «se puede cambiar este dato de la rotación»: todo, menos la mesa y Ocupa de una verificada
export const canChange = (lock, field) => !(lock.verified && VERIFIED_FIELDS.includes(field));

// canChangeTouch = «se puede corregir o quitar este toque»: si Client365 no lo marcó
export const canChangeTouch = (lock, touchId) => !lock.touches.has(String(touchId));

// fixedFor = «por qué no se puede cambiar este dato» ('' si se puede)
export const fixedFor = (lock, field) => (canChange(lock, field) ? '' : VERIFIED_NOTE);

// isProtected = «la rotación no se puede quitar de Mesas» (limpiar la fila, o vaciar Mesas): Client365 ya marcó algo de
// ella. Guardarla con el disquete sí.
export const isProtected = (lock) => lock.verified || lock.touches.size > 0;


// keepRecord = «un cambio hecho aquí en una rotación, sin lo que no se puede cambiar» (keepLocked)
// Verificada: su mesa y su Ocupa como estaban. Cada toque marcado, como estaba, también si se quitó (vuelve al final).
// Devuelve 'after' si no hubo que dejar nada como estaba.
function keepRecord(before, after, lock) {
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

// keepLocked = «un cambio hecho aquí en Mesas, sin lo que la verificación dejó fijo» (pedido del usuario, 2026-11-29)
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
