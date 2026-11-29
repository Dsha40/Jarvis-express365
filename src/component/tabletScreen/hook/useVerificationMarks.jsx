import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getVerificationMarks } from '../../../libs/fetch_data/verificationFetching.js';
import { indexMarks, indexMarksById, putVerification, keepSame, freshMarks } from '../../../libs/tickets/verificationMarks.js';
import { localOperationalDay } from '../../../libs/date_time/operationalDay.js';
import { onJarvisReconnect } from '../../../libs/socket/noveltyEvents.js';
import { socketAppManager } from '../../../store/slices/socketio.js';
import useOperationalDay from './useOperationalDay.jsx';


/*  QUIÉN VERIFICÓ CADA ROTACIÓN Y CADA TOQUE DE MESAS, EN VIVO
 *
 *  Pedido del usuario (2026-11-28): Client365 verifica también las rotaciones que siguen abiertas en Mesas, y Mesas
 *  enseña, en una miniatura con la foto, quién verificó cada rotación y cada toque, al momento.
 *
 *      1. AL ABRIR, al cambiar de local y a las 08:00 (otro día operativo), se piden las marcas del día
 *         (GET /shift-verification/marks). Si falla, se vuelve a pedir cada RETRY_MS hasta que conteste.
 *      2. EN VIVO: cada vez que Client365 marca algo, la API manda las marcas de esa verificación entera por el
 *         socket ('verification-marks:<_id del local>'), y reemplazan a las que había.
 *      3. AL VOLVER LA CONEXIÓN se vuelven a pedir: lo marcado mientras tanto no llegó por el socket.
 *
 *  VIVE EN LA SESIÓN (useTabletSession): un solo oyente y una sola petición para toda la tabla.
 *
 *  LO QUE SE ACABA DE VERIFICAR (pedido del usuario, 2026-11-29): cada vez que llega una verificación por el socket, lo
 *  que estrena marca —o la cambia— sale por 'onFresh' (freshMarks), para avisar y hacer destellar su fila. Solo lo que
 *  llega en vivo: lo que trae la petición al abrir ya estaba verificado, y mientras va de camino no se avisa de nada.
 *
 *  @param {string} establishmentId  el _id del local
 *  @param {function} onFresh        opcional. (lo nuevo) => …: [{ clientId, mark, touches }] (freshMarks)
 *  @returns {{ byClient: Map, byId: Map }}  las marcas por rotación (libs/tickets/verificationMarks.js):
 *      byClient  para MESAS, por el id de Mesas (clientId) de la rotación y de cada toque (indexMarks)
 *      byId      para REGISTROS, por el _id de la API de la rotación y de cada toque (indexMarksById)
 *  Cada entrada: { mark, first, second, origin, touches: Map → { mark, first, second, origin } }. Las que no cambian
 *  siguen siendo el MISMO objeto, y el MISMO Map si no cambió nada: las tablas van con 'memo'.
 */


// RETRY_MS = «cada cuánto se vuelven a pedir si la última petición falló»
const RETRY_MS = 60_000;

// marksEvent = «el aviso en vivo de las marcas de un local»: el mismo nombre que arma la API (verificationMarksEvent)
const marksEvent = (establishmentId) => `verification-marks:${establishmentId}`;


export function useVerificationMarks(establishmentId, onFresh = null) {

    // day = «el día operativo de Mesas», con la hora de Windows: cambia solo a las 08:00
    const day = useOperationalDay(localOperationalDay);

    // verifications = «las verificaciones del día con sus marcas», como llegan de la API
    const [verifications, setVerifications] = useState([]);

    // requestRef = «la última petición»: la de otro local u otro día no pisa la de ahora
    // failedRef = «la última petición falló»: se repite cada RETRY_MS
    // arrivedRef = «lo que llegó por el socket mientras la petición iba de camino» (null si no va ninguna): al
    // contestar, se vuelve a poner encima, para que una respuesta que salió antes no pise una marca que llegó después
    const requestRef = useRef(0);
    const failedRef = useRef(false);
    const arrivedRef = useRef(null);

    // listRef = «las verificaciones de ahora», para comparar con lo que llega (freshMarks); onFreshRef = «a quién se
    // avisa», siempre el último. En refs: el oyente del socket no se vuelve a poner por ellas.
    const listRef = useRef(verifications);
    listRef.current = verifications;
    const onFreshRef = useRef(onFresh);
    onFreshRef.current = onFresh;

    // load = «pedir las marcas del día de este local»
    const load = useCallback(() => {
        const request = ++requestRef.current;
        if (!establishmentId) {
            arrivedRef.current = null;
            setVerifications([]);
            return;
        }

        arrivedRef.current = [];
        getVerificationMarks(establishmentId, day)
            .then((list) => {
                if (request !== requestRef.current) return;
                failedRef.current = false;
                setVerifications((arrivedRef.current ?? []).reduce(putVerification, list));
            })
            .catch(() => {
                if (request === requestRef.current) failedRef.current = true;
            })
            .finally(() => {
                if (request === requestRef.current) arrivedRef.current = null;
            });
    }, [establishmentId, day]);

    //  1. Al abrir, al cambiar de local o de día, y otra vez si la última falló
    useEffect(() => {
        setVerifications([]);
        load();
    }, [load]);

    useEffect(() => {
        const timer = setInterval(() => { if (failedRef.current) load(); }, RETRY_MS);
        return () => clearInterval(timer);
    }, [load]);

    //  2. En vivo: las marcas de una verificación entera
    useEffect(() => {
        if (!establishmentId) return undefined;

        const event = marksEvent(establishmentId);
        const listener = (payload) => {
            if (arrivedRef.current) arrivedRef.current = [...arrivedRef.current, payload];
            else {
                const before = listRef.current.find(item => item.verification === payload?.verification) ?? null;
                const fresh = freshMarks(before, payload);
                if (fresh.length > 0) onFreshRef.current?.(fresh);
            }
            setVerifications(current => putVerification(current, payload));
        };
        socketAppManager.on(event, listener);
        return () => socketAppManager.off(event, listener);
    }, [establishmentId]);

    //  3. Al volver la conexión
    useEffect(() => onJarvisReconnect(load), [load]);

    // indexRef = «el índice de antes»: lo que no cambió conserva su objeto (keepSame)
    const indexRef = useRef(new Map());
    const byIdRef = useRef(new Map());
    return useMemo(() => {
        indexRef.current = keepSame(indexRef.current, indexMarks(verifications));
        byIdRef.current = keepSame(byIdRef.current, indexMarksById(verifications));
        return { byClient: indexRef.current, byId: byIdRef.current };
    }, [verifications]);
}
