import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFloorPlan } from '../../hook/useFloorPlan.jsx';
import { zoneRegions, planSummary, pieceKind, isRound, isFurniture, matchesSearch, fitScale } from '../../../../libs/tickets/floorPlanView.js';


/*  LA PESTAÑA «CROQUIS»: EL PLANO DEL LOCAL, SOLO PARA MIRARLO
 *
 *  Pedido del usuario (2026-11-28): «un botón que diga Croquis, solo para ver y memorizar las mesas; no quiero que
 *  señale rotaciones en vivo ni nada por el estilo». Es el croquis que se dibuja en Client365 (Establecimientos →
 *  Croquis), tal cual: cada zona en su recuadro y cada mesa con su número. No se toca y no cambia con lo que pase en
 *  Mesas.
 *
 *      Francisca Doral · 43 mesas · 13 puestos de barra · 164 cubiertos          [ Buscar mesa… ]
 *      [Todas] [Zona 1] [Zona 2] [Zona 3] [Zona 5] [Barra] [Terraza]
 *      ┌ Zona 3 ─────────┐┌ Zona 2 ──────────────┐┌ Zona 1 ─────────────────────┐
 *      │ (33) (32) (31)  ││ (24) (23) (22) (21)  ││ 11 10 9 8 7 6 5 4 3 2      │
 *      …
 *
 *  Para memorizar: una zona se resalta con su botón (las demás se apagan), y «Buscar mesa» enseña dónde está una mesa.
 *  El plano se ajusta al hueco que haya (fitScale). Las mesas en verde, los puestos de barra en ámbar y la barra y los
 *  muebles en gris, como en Client365. Su aspecto va en las clases 'register-plan…' de registers.css.
 *
 *  Se pide la primera vez que se abre la pestaña (useFloorPlan).
 */


// PIECE_NAMES = «qué es cada pieza, dicho»: para el title
const PIECE_NAMES = { table: 'Mesa', seat: 'Puesto de barra', furniture: '' };

// pieceFont = «el tamaño del número de una pieza», en las unidades del plano (luego se encoge con él): lo más grande que
// quepa, para que se lea bien al memorizarlas. Una etiqueta larga ('12.3 y 12.1'), más pequeña.
const pieceFont = (piece) => {
    const side = Math.min(piece.w, piece.h);
    const length = String(piece.label ?? '').length;
    if (length > 4) return Math.min(15, Math.max(11, piece.w / (length * 0.62)));
    return Math.min(20, side * (length > 2 ? 0.4 : 0.48));
};

// pieceTitle = «lo que dice una pieza al pasar el ratón»: 'Mesa 12 · Zona 1 · 4 pax'
const pieceTitle = (piece, zoneLabel) => {
    const kind = pieceKind(piece);
    const name = kind === 'furniture' ? piece.label : `${PIECE_NAMES[kind]} ${piece.label}`;
    return [name, zoneLabel, kind !== 'furniture' && piece.cap > 0 ? `${piece.cap} pax` : ''].filter(Boolean).join(' · ');
};


/*  @param {object}  establishment  el local: { _id, name }
 *  @param {boolean} active         la pestaña está a la vista: la primera vez, se pide el croquis
 */
export default function RegisterFloorPlan({ establishment, active }) {

    const { status, plan, error, reload } = useFloorPlan(establishment?._id, active);

    // zone = «la zona resaltada» ('' = todas); search = «la mesa que se busca»
    const [zone, setZone] = useState('');
    const [search, setSearch] = useState('');

    // areaRef / area = «el hueco donde va el plano» y lo que mide: el plano se ajusta a él
    const areaRef = useRef(null);
    const [area, setArea] = useState({ width: 0, height: 0 });
    useLayoutEffect(() => {
        const element = areaRef.current;
        if (!element) return undefined;
        const observer = new ResizeObserver(([entry]) => setArea({ width: entry.contentRect.width, height: entry.contentRect.height }));
        observer.observe(element);
        return () => observer.disconnect();
    }, [status]);

    const board = plan?.board ?? null;
    const zones = useMemo(() => plan?.zonas ?? [], [plan]);
    const pieces = useMemo(() => plan?.piezas ?? [], [plan]);
    const regions = useMemo(() => (board ? zoneRegions(pieces, zones, board) : []), [pieces, zones, board]);
    const summary = useMemo(() => planSummary(pieces), [pieces]);
    const zoneLabel = useMemo(() => new Map(zones.map(item => [item.id, item.label])), [zones]);

    // found = «las piezas que son la mesa buscada»; searching = «se está buscando algo»
    const searching = search.trim() !== '';
    const found = useMemo(() => pieces.filter(piece => matchesSearch(piece, search)), [pieces, search]);

    // scale = «cuánto se encoge el plano para caber entero», con un poco de aire alrededor
    const scale = fitScale(board, area.width - 24, area.height - 24);

    // dimmed = «la pieza se apaga»: no es de la zona elegida, o se busca otra mesa
    const dimmed = (piece) => (searching ? !found.includes(piece) : zone !== '' && piece.zona !== zone);

    //  Todavía no se abrió, se está trayendo, el local no tiene croquis, o no se pudo traer
    if (status !== 'ready') {
        return (
            <div className='flex-1 min-h-0 flex flex-col items-center justify-center gap-2.5 p-6 text-center bg-jx-lienzo'>
                {(status === 'idle' || status === 'loading') && <span className='text-[13px] text-jx-tinta3'>Trayendo el croquis…</span>}
                {
                    status === 'none' && (
                        <>
                            <span className='text-[14px] font-bold text-jx-tinta'>{establishment?.name || 'Este local'} todavía no tiene croquis</span>
                            <span className='max-w-[380px] text-[12.5px] text-jx-tinta2'>Se dibuja en Client365: Establecimientos, la ficha del local, pestaña Croquis. En cuanto se guarde, sale aquí.</span>
                        </>
                    )
                }
                {
                    status === 'error' && (
                        <>
                            <span className='text-[14px] font-bold text-jx-tinta'>No se pudo traer el croquis</span>
                            <span className='max-w-[380px] text-[12.5px] text-jx-tinta2'>{error}</span>
                            <button type='button' className='register-saved-retry' onClick={reload}>Reintentar</button>
                        </>
                    )
                }
            </div>
        );
    }

    return (
        <div className='flex-1 min-h-0 flex flex-col bg-jx-lienzo'>

            {/*  Qué tiene el local, y buscar una mesa  */}
            <div className='shrink-0 flex flex-wrap items-center gap-2.5 px-4 py-2 border-b border-jx-regla2'>
                <span className='text-[13px] font-semibold text-jx-tinta'>Croquis de {establishment?.name || 'el local'}</span>
                <span className='register-plan-count register-plan-count--table'>{summary.tables} {summary.tables === 1 ? 'mesa' : 'mesas'}</span>
                {summary.seats > 0 && <span className='register-plan-count register-plan-count--seat'>{summary.seats} {summary.seats === 1 ? 'puesto de barra' : 'puestos de barra'}</span>}
                {summary.covers > 0 && <span className='text-[12px] text-jx-tinta3'>{summary.covers} cubiertos</span>}
                <span className='text-[12px] text-jx-tinta3'>· solo para mirar</span>

                <label className='register-plan-search ml-auto'>
                    <svg width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
                        <circle cx='11' cy='11' r='7' />
                        <path d='m20 20-3.5-3.5' />
                    </svg>
                    <input type='text' value={search} onChange={event => setSearch(event.target.value)} placeholder='Buscar mesa…' aria-label='Buscar una mesa en el croquis' />
                </label>
                {searching && (
                    <span className={`text-[12px] font-semibold ${found.length > 0 ? 'text-jx-verde-texto' : 'text-jx-critico-texto'}`} role='status'>
                        {found.length > 0
                            ? `${pieceKind(found[0]) === 'table' ? 'Mesa' : 'Puesto'} ${found[0].label}: ${zoneLabel.get(found[0].zona) ?? 'sin zona'}`
                            : `No hay ninguna mesa «${search.trim()}»`}
                    </span>
                )}
            </div>

            {/*  Las zonas: una se resalta y las demás se apagan  */}
            {
                zones.length > 1 && (
                    <div className='shrink-0 flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-jx-regla' role='group' aria-label='Resaltar una zona'>
                        <button type='button' className='register-plan-zone' aria-pressed={zone === ''} onClick={() => setZone('')}>Todas</button>
                        {
                            zones.map(item => {
                                const count = pieces.filter(piece => piece.zona === item.id && !isFurniture(piece)).length;
                                return (
                                    <button key={item.id} type='button' className='register-plan-zone' aria-pressed={zone === item.id} onClick={() => setZone(current => (current === item.id ? '' : item.id))}>
                                        {item.label}
                                        <span className='register-plan-zone__count'>{count}</span>
                                    </button>
                                );
                            })
                        }
                    </div>
                )
            }

            {/*  El plano, ajustado al hueco y centrado  */}
            <div ref={areaRef} className='flex-1 min-h-0 relative overflow-hidden'>
                {
                    scale > 0 && (
                        <div
                            className='register-plan-board'
                            style={{
                                width: board.w * scale,
                                height: board.h * scale,
                                left: Math.max(12, (area.width - board.w * scale) / 2),
                                top: Math.max(12, (area.height - board.h * scale) / 2),
                            }}
                            role='img'
                            aria-label={`Croquis de ${establishment?.name || 'el local'}: ${summary.tables} mesas en ${regions.length} zonas`}
                        >
                            <div style={{ width: board.w, height: board.h, transform: `scale(${scale})`, transformOrigin: 'top left', position: 'relative' }}>

                                {
                                    regions.map(region => (
                                        <div
                                            key={region.id}
                                            className={`register-plan-region ${zone === region.id ? 'register-plan-region--on' : ''} ${zone !== '' && zone !== region.id ? 'register-plan-region--dim' : ''}`}
                                            style={{ left: region.x, top: region.y, width: region.w, height: region.h }}
                                        >
                                            <span className='register-plan-region__label'>{region.label}</span>
                                        </div>
                                    ))
                                }

                                {
                                    pieces.map(piece => (
                                        <div
                                            key={piece.id}
                                            className={`register-plan-piece register-plan-piece--${pieceKind(piece)} ${isRound(piece) ? 'register-plan-piece--round' : ''} ${dimmed(piece) ? 'register-plan-piece--dim' : ''} ${searching && found.includes(piece) ? 'register-plan-piece--found' : ''}`}
                                            style={{ left: piece.x, top: piece.y, width: piece.w, height: piece.h, fontSize: pieceFont(piece) }}
                                            title={pieceTitle(piece, zoneLabel.get(piece.zona))}
                                        >
                                            <span>{piece.label}</span>
                                        </div>
                                    ))
                                }
                            </div>
                        </div>
                    )
                }
            </div>
        </div>
    );
}
