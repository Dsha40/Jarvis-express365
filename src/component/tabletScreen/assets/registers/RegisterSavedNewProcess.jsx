import { useEffect, useRef, useState } from 'react';
import { DISH_TYPES, optionsWith } from '../../../../libs/tickets/dishTypes.js';
import RecoveredTimeCell from './RecoveredTimeCell.jsx';


/*  AÑADIR UN TICKET A UNA ROTACIÓN GUARDADA (pestaña «Registros»)
 *
 *  Pedido del usuario (2026-11-28): poder añadir tickets a una rotación guardada, «desde allí», desde su lista de
 *  procesos. Va al pie de esa lista (RegisterSavedProcesses), en cualquier rotación que no esté verificada ni sea un
 *  pedido para llevar (llega 'onSave').
 *
 *      [+ Añadir ticket]
 *          ↓
 *      # Ticket │ Tipo de plato │ Toma de orden │ Listo en tablet │ Listo en cocina │ Entrega      (la fila nueva, en verde)
 *      ¿por qué no?                                                  [Cancelar] [Añadir ticket]
 *
 *  Las mismas columnas que los procesos de arriba. El número no puede faltar; el tipo y las horas, sí. Las horas se
 *  escriben como en «Agregar rotación» (RecoveredTimeCell): ya pasaron, así que un clic abre el campo y no estampa la
 *  hora de ahora. Se espera a la API: si contesta, la fila se cierra y el ticket aparece arriba; si no, dice por qué.
 */


// EMPTY_TIMES = «las cuatro horas de un ticket nuevo», sin escribir
const EMPTY_TIMES = { orderTaking: '', markedReadyOnTablet: '', readyInTheKitchen: '', dishDelivery: '' };


/*  @param {Array}    hours        las horas de un proceso, en su orden: [{ id, title }] (las de RegisterSavedProcesses)
 *  @param {Array}    dishOptions  las opciones del tipo de plato (dishTypes.js)
 *  @param {function} onSave       añade el ticket: ({ ticketNumber, dishType, …horas }) => Promise
 */
export default function RegisterSavedNewProcess({ hours, dishOptions = DISH_TYPES, onSave }) {

    // open = «la fila para escribir el ticket está abierta»
    const [open, setOpen] = useState(false);

    // ticketNumber / dishType / times = «lo que se va escribiendo»
    const [ticketNumber, setTicketNumber] = useState('');
    const [dishType, setDishType] = useState('');
    const [times, setTimes] = useState(EMPTY_TIMES);

    // saving = «esperando a la API»; notice = «por qué no se añadió» ('' si nada)
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState('');

    // ticketRef = «el campo del número»: ahí va el cursor al abrir, y cuando falta
    const ticketRef = useRef(null);
    useEffect(() => { if (open) ticketRef.current?.focus(); }, [open]);

    // close = «cerrar la fila, olvidando lo escrito»
    const close = () => {
        setTicketNumber('');
        setDishType('');
        setTimes(EMPTY_TIMES);
        setNotice('');
        setOpen(false);
    };

    // save = «añadirlo»: sin número no se manda
    const save = async (event) => {
        event.preventDefault();
        const ticket = ticketNumber.trim();
        if (!ticket) {
            setNotice('Escribe el número del ticket');
            ticketRef.current?.focus();
            return;
        }

        setSaving(true);
        setNotice('');
        try {
            await onSave({ ticketNumber: ticket, dishType, ...times });
            close();
        }
        catch (error) {
            setNotice(error?.message || 'No se pudo añadir el ticket');
        }
        finally {
            setSaving(false);
        }
    };

    if (!open) return (
        <div className='register-saved-processes__add'>
            <button type='button' className='register-add-button' onClick={() => setOpen(true)} title='Añadir a esta rotación un ticket que no se anotó'>
                <svg width='13' height='13' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2.6' strokeLinecap='round' aria-hidden='true'>
                    <path d='M12 5v14' />
                    <path d='M5 12h14' />
                </svg>
                Añadir ticket
            </button>
        </div>
    );

    return (
        <form className='register-saved-processes__new' onSubmit={save} aria-label='Añadir un ticket a esta rotación' aria-busy={saving}>

            <div className='register-saved-processes__row register-new'>
                <input
                    ref={ticketRef}
                    className='register-saved-input'
                    type='text'
                    inputMode='numeric'
                    value={ticketNumber}
                    onChange={event => { setTicketNumber(event.target.value); setNotice(''); }}
                    placeholder='Ticket'
                    aria-label='Número del ticket nuevo'
                    disabled={saving}
                />

                <select className='register-saved-input' value={dishType} onChange={event => setDishType(event.target.value)} aria-label='Tipo de plato del ticket nuevo' disabled={saving}>
                    <option value=''>-</option>
                    {optionsWith(dishOptions, dishType).map(type => <option key={type} value={type}>{type}</option>)}
                </select>

                {
                    hours.map(hour => (
                        <RecoveredTimeCell
                            key={hour.id}
                            value={times[hour.id]}
                            onChange={time => setTimes(current => ({ ...current, [hour.id]: time }))}
                            label={hour.title}
                        />
                    ))
                }
            </div>

            <div className='register-saved-processes__actions'>
                {notice && <span className='register-saved-processes__notice' role='alert'>{notice}</span>}
                <button type='button' className='register-new-cancel' onClick={close} disabled={saving}>Cancelar</button>
                <button type='submit' className='register-new-save' disabled={saving}>{saving ? 'Añadiendo…' : 'Añadir ticket'}</button>
            </div>
        </form>
    );
}
