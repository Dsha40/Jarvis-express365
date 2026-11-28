/*  LAS PESTAÑAS DEL REGISTER: «Mesas», «Registros» y «Croquis»
 *
 *  Cambian lo que enseña el register: la tabla de las rotaciones, las rotaciones guardadas, o el plano del
 *  local para mirarlo. Su aspecto va en las clases 'register-tab…' de registers.css.
 *
 *  'data-register-tabs' marca la barra de pestañas: la lista desplegada de una fila de Registros
 *  (RegisterSavedRow) no se cierra al pincharla, para que siga abierta al volver.
 */


// TABS = «las pestañas», en su orden
const TABS = [
    { id: 'mesas',     label: 'Mesas',     icon: <><rect x='3' y='4' width='18' height='16' rx='2' /><path d='M3 10h18' /><path d='M9 10v10' /></> },
    { id: 'registros', label: 'Registros', icon: <><path d='M3 12a9 9 0 1 0 3-6.7L3 8' /><path d='M3 3v5h5' /><path d='M12 7v5l3 2' /></> },
    //  El plano del local, solo para mirarlo (RegisterFloorPlan; pedido del usuario, 2026-11-28)
    { id: 'croquis',   label: 'Croquis',   icon: <><path d='M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z' /><path d='M9 4v14' /><path d='M15 6v14' /></> },
];


/*  @param {string}   view      la pestaña elegida: 'mesas' | 'registros' | 'croquis'
 *  @param {function} onChange  recibe la pestaña pulsada
 */
export default function RegisterViewTabs({ view, onChange }) {
    return (
        <div className='register-tabs' data-register-tabs>
            {
                TABS.map(tab => (
                    <button key={tab.id} type='button' className='register-tab' aria-pressed={view === tab.id} onClick={() => onChange(tab.id)}>
                        <svg width='15' height='15' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
                            {tab.icon}
                        </svg>
                        {tab.label}
                    </button>
                ))
            }
        </div>
    );
}
