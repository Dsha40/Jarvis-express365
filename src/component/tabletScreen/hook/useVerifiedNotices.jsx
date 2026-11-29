import { useCallback, useEffect, useRef, useState } from 'react';
import { freshNotice } from '../../../libs/tickets/verificationMarks.js';
import { pushOSNotification, requestNotificationPermission } from '../../../libs/osNotification.js';


/*  EL AVISO DE LO QUE CLIENT365 ACABA DE VERIFICAR, EN MESAS
 *
 *  Pedido del usuario (2026-11-29): «cuando tengo una rotación en vivo y se está verificando desde Client365, y esta
 *  rotación se ha verificado, quiero verlo en la fila de la rotación y un mensaje —puede ser una notificación push—,
 *  una miniatura de la persona».
 *
 *      1. LA FILA     destella unos segundos (justVerified → 'register-rotation--just-verified', registers.css). La
 *                     foto de quien la verificó ya estaba en su celda Mesa (VerifierMark).
 *      2. EL AVISO    del sistema (osNotification.js), uno por mesa, con la foto de quien la verificó como icono y lo que
 *                     dijo (freshNotice). Sin permiso para avisar, solo destella.
 *
 *  Lo dispara useVerificationMarks con lo que llega en vivo por el socket ('announce', su onFresh), y solo para las
 *  rotaciones que están en Mesas: las que pone 'recordsRef' (la sesión le da las del registro en cada pintado).
 *
 *  @returns {{ justVerified, announce, recordsRef }}
 *      justVerified  Set con el id (de Mesas) de las rotaciones que destellan ahora
 *      announce      (lo nuevo) => …: lo que avisa useVerificationMarks (freshMarks)
 *      recordsRef    { current: las rotaciones de Mesas }: se pone desde fuera
 */


// FLASH_MS = «cuánto destella la fila de una rotación que Client365 acaba de verificar»
const FLASH_MS = 8000;


export function useVerifiedNotices() {

    const recordsRef = useRef([]);
    const [justVerified, setJustVerified] = useState(() => new Set());

    // timersRef = «los destellos que faltan por apagar»: se apagan al desmontar
    const timersRef = useRef(new Set());
    useEffect(() => () => timersRef.current.forEach(clearTimeout), []);

    const announce = useCallback((fresh) => {

        // live = «lo nuevo que está en Mesas», con su rotación (para el número de mesa)
        const live = fresh
            .map(item => ({ item, record: recordsRef.current.find(record => record.id === item.clientId && record.date) }))
            .filter(({ record }) => Boolean(record));
        if (live.length === 0) return;

        //  1. La fila destella
        const ids = live.map(({ item }) => item.clientId);
        setJustVerified(current => new Set([...current, ...ids]));
        const timer = setTimeout(() => {
            timersRef.current.delete(timer);
            setJustVerified((current) => {
                const next = new Set(current);
                ids.forEach(id => next.delete(id));
                return next;
            });
        }, FLASH_MS);
        timersRef.current.add(timer);

        //  2. El aviso del sistema, uno por mesa, con la foto de quien la verificó
        requestNotificationPermission()
            .then((granted) => {
                if (!granted) return;
                for (const { item, record } of live) {
                    const notice = freshNotice(item, record.tableNumber);
                    pushOSNotification({
                        title: notice.title,
                        body: notice.body,
                        icon: notice.person?.img ? `${notice.person.img}?w=96` : undefined,
                        tag: `verificada:${item.clientId}`,
                    });
                }
            })
            .catch(() => {});
    }, []);

    return { justVerified, announce, recordsRef };
}
