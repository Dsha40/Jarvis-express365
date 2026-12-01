import { useCallback, useContext, useMemo, useState } from 'react';
import { ReactReduxContext } from 'react-redux';
import { showBoxModal } from '../../../store/slices/boxModal.js';
import { isStaleRecord, recordDay, staleSaveProblem, dayText, daysBetween } from '../../../libs/tickets/staleRecords.js';


/*  LAS ROTACIONES DE DÍAS ANTERIORES, EN MESAS (propuesta «B · Pendientes aparte», elegida por el usuario)
 *
 *  Las rotaciones que se quedaron sin guardar en un día operativo que ya pasó (staleRecords.js) están bloqueadas:
 *  no se modifican, solo se guardan o se eliminan. Este hook dice cuáles son y hace las dos cosas, de una en una o
 *  todas a la vez; lo visible es RegisterStaleBlock.
 *
 *      guardar    como el disquete (store.closeRecord): sube CERRADA por la cola de la subida en vivo y su fila se
 *                 limpia ya, también sin internet. La API la guarda en SU día operativo y la marca como abandonada
 *                 ('abandoned'); cuando contesta, entra en Registros. Si no la acepta, vuelve a Mesas.
 *                 Una a la que le falta la mesa o la hora de Ocupa no se puede guardar: ya no se puede escribir.
 *      traer a hoy  la que no se puede guardar por eso vuelve a nacer hoy y deja de estar bloqueada, para
 *                 completarla (pedido del usuario, 2026-11-20: «no quisiera perderlas»). Antes solo se podía eliminar.
 *      eliminar   su fila de Mesas queda en blanco, sin guardarse. Se pregunta antes: no se puede deshacer.
 *
 *  LAS QUE CLIENT365 YA VERIFICÓ (isVerified) no se eliminan: lo verificado queda (la API también lo niega). Antes la
 *  papelera no hacía nada y no decía por qué; ahora lo dice. Y como su Ocupa tampoco se puede escribir, se GUARDAN
 *  aunque les falte (staleSaveProblem con `verified`; pedido del usuario, 2026-12-01): esa es su salida.
 *
 *  Se pregunta con el BoxModal de la aplicación; en la ventana flotante, que no monta Redux, con window.confirm.
 */


// plural = «una o varias rotaciones»
const plural = (count) => (count === 1 ? 'la rotación' : `las ${count} rotaciones`);

// verifiedNotice = «por qué no se eliminaron», dicho al operador
const verifiedNotice = (count) => (count === 1
    ? 'Una está verificada en Client365: no se elimina, guárdala con el disquete'
    : `${count} están verificadas en Client365: no se eliminan, guárdalas con el disquete`);


/*  @param {Array}    records          las rotaciones de Mesas (store.records)
 *  @param {string}   today            el día operativo de hoy, 'AAAA-MM-DD' (useOperationalDay)
 *  @param {string}   establishmentId  el _id del local, para guardarlas
 *  @param {function} closeRecord      guardarla, como el disquete (store.closeRecord): false si no se pudo
 *  @param {function} clearRecord      dejar una fila en blanco (store.clearRecord)
 *  @param {function} bringToToday     traer a hoy una que no se puede guardar (store.bringToToday)
 *  @param {function} isVerified       Client365 ya marcó algo de ella (store.isVerifiedRecord)
 */
export default function useStaleRotations({ records, today, establishmentId, closeRecord, clearRecord, bringToToday, isVerified = () => false }) {

    const reduxStore = useContext(ReactReduxContext)?.store ?? null;

    // problemOf = «por qué no se puede guardar en su día», o '': a una verificada no se le pide Ocupa
    const problemOf = useCallback((record) => staleSaveProblem(record, { verified: isVerified(record) }), [isVerified]);

    // stale = «las rotaciones de días anteriores», en el orden de Mesas; ids, para apartarlas de la tabla
    const stale = useMemo(() => records.filter(record => isStaleRecord(record, today)), [records, today]);
    const ids = useMemo(() => new Set(stale.map(record => record.id)), [stale]);

    // days = «de qué días son», del más viejo al más nuevo
    const days = useMemo(() => [...new Set(stale.map(recordDay))].sort(), [stale]);

    // busy = «se está guardando»: con la cola no se espera a la API, así que las teclas nunca se quedan quietas.
    // Se sigue devolviendo para RegisterStaleBlock. notice = «lo que no salió»
    const busy = false;
    const [notice, setNotice] = useState('');


    // ask = «preguntar antes de hacer algo que no se deshace»
    const ask = useCallback((title, message, acceptLabel, onAccept) => {
        if (!reduxStore) {
            if (window.confirm(`${message}\n\n¿Seguir?`)) onAccept();
            return;
        }
        reduxStore.dispatch(showBoxModal({ tone: 'warning', title, message, onAccept, acceptLabel, cancelLabel: 'Cancelar' }));
    }, [reduxStore]);


    // save = «guardar estas rotaciones», como el disquete: se cierran por la cola y sus filas se limpian ya (optimista).
    // Las que no se pueden guardar se cuentan y se dicen. Cómo va la subida lo dice la barra (SyncStatus).
    const save = useCallback((list) => {
        if (!establishmentId) return setNotice('Elige primero el local');

        const savable = list.filter(record => !problemOf(record));
        const skipped = list.length - savable.length;
        const failed = savable.filter(record => !closeRecord(record)).length;

        setNotice([
            failed > 0 ? `${failed === 1 ? 'Una no se pudo guardar' : `${failed} no se pudieron guardar`}: falta el local` : '',
            skipped > 0 ? `${skipped === 1 ? 'Una no se pudo guardar' : `${skipped} no se pudieron guardar`}: les falta la mesa o la hora de Ocupa. Tráelas a hoy para completarlas` : '',
        ].filter(Boolean).join(' · '));
    }, [establishmentId, closeRecord, problemOf]);

    // bringOne = «traer a hoy una rotación que no se puede guardar en su día», para completarla. A una que sí se puede
    // guardar no: se guarda en su día, que es donde pasó.
    const bringOne = useCallback((record) => {
        if (!bringToToday || !problemOf(record)) return;
        setNotice('');
        bringToToday(record.id);
    }, [bringToToday, problemOf]);

    // remove = «quitar estas rotaciones de Mesas, sin guardarlas». Las verificadas se quedan, y se dice por qué
    const remove = useCallback((list) => {
        const kept = list.filter(record => clearRecord(record.id) === false).length;
        setNotice(kept > 0 ? verifiedNotice(kept) : '');
    }, [clearRecord]);


    // saveOne / saveAll = «guardar una / todas». Todas, se pregunta: es mucho de una vez.
    const saveOne = useCallback((record) => save([record]), [save]);
    const saveAll = useCallback(() => {
        if (stale.length === 0) return;
        const late = days.length === 1 ? ` del ${dayText(days[0])}, ${daysBetween(days[0], today)} ${daysBetween(days[0], today) === 1 ? 'día' : 'días'} tarde` : ' de días anteriores';
        ask(
            'Guardar rotaciones de días anteriores',
            `Se van a guardar ${plural(stale.length)}${late}. Cada una va a Registros de su día, marcada como abandonada: no se guardó a tiempo.\n\nLas que no tengan mesa u hora de Ocupa no se pueden guardar.`,
            'Guardar',
            () => save(stale),
        );
    }, [stale, days, today, ask, save]);

    // deleteOne / deleteAll = «eliminar una / todas», preguntando antes
    const deleteOne = useCallback((record) => {
        // Una verificada no se elimina: se dice ya, sin preguntar algo que luego no se va a hacer
        if (isVerified(record)) {
            setNotice(`Mesa ${record.tableNumber || 'sin número'}: verificada en Client365, no se elimina. Guárdala con el disquete`);
            return;
        }
        ask(
            'Eliminar una rotación de otro día',
            `Se elimina de Mesas la rotación de la mesa ${record.tableNumber || 'sin número'} del ${dayText(recordDay(record))}, sin guardarse.\n\nNo se puede deshacer.`,
            'Eliminar',
            () => remove([record]),
        );
    }, [ask, remove, isVerified]);
    const deleteAll = useCallback(() => {
        if (stale.length === 0) return;
        ask(
            'Eliminar rotaciones de días anteriores',
            `Se eliminan de Mesas ${plural(stale.length)} de días anteriores, sin guardarse.\n\nNo se puede deshacer.`,
            'Eliminar',
            () => remove(stale),
        );
    }, [stale, ask, remove]);


    return useMemo(
        () => ({ records: stale, ids, days, today, busy, notice, saveOne, saveAll, bringOne, deleteOne, deleteAll, problemOf, isVerified }),
        [stale, ids, days, today, busy, notice, saveOne, saveAll, bringOne, deleteOne, deleteAll, problemOf, isVerified]
    );
}
