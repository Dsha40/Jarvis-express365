import { useCallback, useEffect, useRef, useState } from 'react';
import { getFloorPlan } from '../../../libs/fetch_data/floorPlanFetching.js';


/*  EL CROQUIS DEL LOCAL, PARA LA PESTAÑA «CROQUIS»
 *
 *  Se pide la PRIMERA VEZ que se abre la pestaña (active), y otra vez al cambiar de local: quien nunca la abre no pide
 *  nada. Una vez traído no se vuelve a pedir solo —el croquis casi nunca cambia—; «Reintentar» (reload) lo vuelve a
 *  pedir. Solo se lee: no tiene nada en vivo.
 *
 *  @param {string}  establishmentId  el _id del local
 *  @param {boolean} active           la pestaña está abierta
 *  @returns {{ status, plan, error, reload }}
 *      status  'idle' (todavía no se abrió) | 'loading' | 'ready' (con croquis) | 'none' (el local no tiene) | 'error'
 */
export function useFloorPlan(establishmentId, active) {

    const [state, setState] = useState({ status: 'idle', plan: null, error: '', local: null });

    // requestRef = «la última petición»: la de otro local no pisa la de ahora
    const requestRef = useRef(0);

    // load = «traer el croquis de este local»
    const load = useCallback(() => {
        const request = ++requestRef.current;
        if (!establishmentId) return;

        setState({ status: 'loading', plan: null, error: '', local: establishmentId });
        getFloorPlan(establishmentId)
            .then((plan) => {
                if (request !== requestRef.current) return;
                setState({ status: plan ? 'ready' : 'none', plan, error: '', local: establishmentId });
            })
            .catch((error) => {
                if (request !== requestRef.current) return;
                setState({ status: 'error', plan: null, error: error.message, local: establishmentId });
            });
    }, [establishmentId]);

    //  La primera vez que se abre, o al abrirla con otro local
    useEffect(() => {
        if (active && establishmentId && state.local !== establishmentId) load();
    }, [active, establishmentId, state.local, load]);

    return { status: state.local === establishmentId ? state.status : 'idle', plan: state.plan, error: state.error, reload: load };
}
