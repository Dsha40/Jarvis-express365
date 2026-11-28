import { WrapperText } from '../../../cells/GridCells.jsx';
import { DISH_TYPES, optionsWith } from '../../../../libs/tickets/dishTypes.js';
import SavedTextInput from './SavedTextInput.jsx';
import RegisterSavedNewProcess from './RegisterSavedNewProcess.jsx';


/*  LOS PROCESOS DE UNA ROTACIÓN GUARDADA, DESPLEGADOS (pestaña «Registros»)
 *
 *      # Ticket │ Tipo de plato │ Toma de orden │ Listo en tablet │ Listo en cocina │ Entrega
 *
 *  Se abren con la cápsula «N procesos» de su fila (RegisterSavedRow). Todo se corrige como en la pestaña
 *  Mesas: el número escribiéndolo, el tipo en su select y las horas con doble clic. Cada cambio sale por
 *  'onEdit' con el _id del proceso.
 *
 *  Un proceso guardado antes de que la API les diera _id no se puede señalar: se lee y no se corrige.
 *
 *  Quien guardó la rotación le añade tickets al pie ('onAdd', RegisterSavedNewProcess).
 */


// HOURS = «las horas de un proceso», en su orden
const HOURS = [
    { id: 'orderTaking',         title: 'Toma de orden' },
    { id: 'markedReadyOnTablet', title: 'Listo en tablet' },
    { id: 'readyInTheKitchen',   title: 'Listo en cocina' },
    { id: 'dishDelivery',        title: 'Entrega' },
];


/*  @param {Array}    processes  los procesos de la rotación, como los devuelve la API
 *  @param {function} onEdit     corrige un dato: (data, id) — ver editSaved en Registers. Sin ella (una rotación ya
 *                               verificada) todo se lee y nada se corrige.
 *  @param {Array}    dishOptions  las opciones del tipo de plato: la carta del local o, sin ella, la lista de siempre (dishTypes.js)
 *  @param {function} onAdd      opcional. Añade un ticket: (ticket) => Promise. No llega en una verificada ni en un
 *                               pedido para llevar; con él, al pie va «Añadir ticket» (RegisterSavedNewProcess)
 */
export default function RegisterSavedProcesses({ processes, onEdit, dishOptions = DISH_TYPES, onAdd }) {
    return (
        <div className='register-saved-processes' aria-label='Procesos de esta mesa'>

            <div className='register-saved-processes__row register-saved-processes__head'>
                <span># Ticket</span>
                <span>Tipo de plato</span>
                {HOURS.map(hour => <span key={hour.id}>{hour.title}</span>)}
            </div>

            {
                processes.map((process, position) => {

                    // edit = «corregir un dato de este proceso» (null si no tiene _id, o si la rotación ya se
                    // verificó: entonces no llega onEdit)
                    const edit = process._id && onEdit ? (field) => (value) => onEdit({ [field]: value }, process._id) : null;

                    return (
                        <div key={process._id ?? position} className='register-saved-processes__row'>
                            <SavedTextInput value={process.ticketNumber} onCommit={edit?.('ticketNumber')} label='Número de ticket' />

                            <select
                                className='register-saved-input'
                                value={process.dishType}
                                disabled={!edit}
                                onChange={event => edit('dishType')(event.target.value)}
                                title={process.dishType || undefined}
                                aria-label='Tipo de plato'
                            >
                                <option value=''>-</option>
                                {optionsWith(dishOptions, process.dishType).map(type => <option key={type} value={type}>{type}</option>)}
                            </select>

                            {HOURS.map(hour => <WrapperText key={hour.id} value={process[hour.id]} updateValue={edit?.(hour.id)} compact />)}
                        </div>
                    );
                })
            }

            {/*  Sin ninguno y sin poder añadir no se llega aquí: la cápsula «0 procesos» no se abre  */}
            {processes.length === 0 && <div className='register-saved-processes__empty'>Esta rotación todavía no tiene tickets</div>}

            {onAdd && <RegisterSavedNewProcess hours={HOURS} dishOptions={dishOptions} onSave={onAdd} />}
        </div>
    );
}
