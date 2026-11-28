import { localClock } from '../../../../libs/date_time/operationalDay.js';
import { finalMark, isVerified, touchChangesOf, personName, markTitle, VERIFIED_NOTE } from '../../../../libs/tickets/verificationMarks.js';
import { groupTouches } from './managers.js';
import { Chevron } from './RegisterSavedToggle.jsx';
import VerifierMark from './VerifierMark.jsx';
import LockIcon from './LockIcon.jsx';


/*  LO QUE DIJO LA VERIFICACIÓN DE UNA ROTACIÓN GUARDADA (pestaña «Registros»)
 *
 *  Pedido del usuario (2026-11-28): «que cada resultado de la verificación se vea en la fila como verificado por, y si
 *  se agregó o se eliminó un toque, que se vea en una columna con toda esta información». Dos piezas:
 *
 *      la CELDA (columna «Verificación»), en dos líneas:   🔒 (foto) Ana P.
 *                                                          Está  +1 −1  ⌄
 *          quién la verificó —la última verificación que la miró—, qué dijo, y cuántos toques recuperó (+) o negó (−)
 *      el DETALLE (se despliega bajo la fila, como «Edición»): cada verificación con quién, a qué hora y qué dijo, y
 *          cada toque que miró: recuperado del video, no está o sí está, con quién y a qué hora
 *
 *  Una rotación que la verificación ya marcó está BLOQUEADA (isVerified): no se corrige (lo hace RegisterSavedRow; la
 *  API también lo rechaza). El candado lo dice.
 */


// STATUS_SHORT = «lo que dijo, corto»: para la celda
const STATUS_SHORT = { confirmed: 'Está', notFound: 'No está' };

// STATUS_LONG = «lo que dijo, entero»: para el detalle
const STATUS_LONG = { confirmed: 'Está en el video', notFound: 'No está en el video' };

// shortName = «el nombre corto de quien verificó»: 'Ana P.'
const shortName = (person) => [person?.name, person?.surName?.[0] ? `${person.surName[0]}.` : ''].filter(Boolean).join(' ') || 'Alguien';

// whoAndWhen = «quién y a qué hora»: 'Ana Pérez a las 13:47'
const whoAndWhen = (mark) => `${personName(mark?.by) || 'Alguien'}${mark?.at ? ` a las ${localClock(mark.at)}` : ''}`;


/*  LA CELDA. Un botón que despliega el detalle (como la persona de «Edición»).
 *
 *  @param {object}   entry     lo que dijo la verificación de la rotación (indexMarksById), o null
 *  @param {boolean}  open      el detalle está desplegado
 *  @param {function} onToggle  lo despliega o lo pliega
 */
export default function RegisterSavedVerification({ entry, open, onToggle }) {

    const { added, denied } = touchChangesOf(entry);
    const mark = finalMark(entry);
    const touchMarks = entry?.touches?.size ?? 0;

    //  Sin nada de la verificación todavía
    if (!mark && touchMarks === 0) return <span title='La verificación todavía no la ha mirado'>-</span>;

    const locked = isVerified(entry);
    const title = [locked ? VERIFIED_NOTE : 'La verificación ya miró sus toques, la rotación todavía no', markTitle(entry)].filter(Boolean).join(' · ');

    return (
        <button
            type='button'
            className={`register-saved-verification ${mark ? `register-saved-verification--${mark.status === 'notFound' ? 'out' : 'in'}` : ''}`}
            onClick={onToggle}
            aria-expanded={open}
            title={title}
        >
            {/*  Arriba, quién: el candado, su foto y su nombre  */}
            <span className='register-saved-verification__line'>
                {locked && <span className='register-saved-verification__lock' aria-label='Bloqueada'><LockIcon size={11} /></span>}
                {mark ? <VerifierMark entry={entry} /> : null}
                <span className='register-saved-verification__who'>{mark ? shortName(mark.by) : 'Sin verificar'}</span>
            </span>

            {/*  Abajo, qué: lo que dijo y los toques que recuperó o negó  */}
            <span className='register-saved-verification__line'>
                {mark && <span className='register-saved-verification__status'>{STATUS_SHORT[mark.status] ?? mark.status}</span>}
                {added.length > 0 && <span className='register-saved-verification__change register-saved-verification__change--added' title={`${added.length} ${added.length === 1 ? 'toque recuperado' : 'toques recuperados'} del video`}>+{added.length}</span>}
                {denied.length > 0 && <span className='register-saved-verification__change register-saved-verification__change--denied' title={`${denied.length} ${denied.length === 1 ? 'toque que no está' : 'toques que no están'} en el video`}>−{denied.length}</span>}
                <Chevron open={open} />
            </span>
        </button>
    );
}


// TOUCH_KINDS = «cómo se lee lo que dijo la verificación de un toque»: recuperado del video, no está, o sí está
const touchKindOf = (touch) => (touch.origin === 'verification' ? 'added' : touch.mark?.status === 'notFound' ? 'denied' : 'confirmed');
const TOUCH_KIND_TEXT = { added: 'Recuperado del video', denied: 'No está en el video', confirmed: 'Está en el video' };
const TOUCH_KIND_SIGN = { added: '+', denied: '−', confirmed: '✓' };


/*  EL DETALLE, desplegado bajo la fila.
 *
 *  @param {object} entry     lo que dijo la verificación de la rotación (indexMarksById)
 *  @param {object} rotation  la rotación guardada, para leer cada toque (su gerente y su hora)
 *  @param {Array}  managers  los botones de los gerentes del local: la placa de cada toque
 */
export function RegisterSavedVerificationDetail({ entry, rotation, managers }) {

    // touchOf = «cada toque de la rotación por su _id», con su placa (groupTouches)
    const touchOf = new Map(groupTouches(rotation.touch ?? [], managers).map(touch => [touch._id, touch]));

    // marked = «los toques que miró la verificación»: primero los recuperados, luego los que no están, luego los que sí
    const order = { added: 0, denied: 1, confirmed: 2 };
    const marked = [...(entry?.touches ?? new Map()).entries()]
        .map(([id, touch]) => ({ id, touch, kind: touchKindOf(touch), data: touchOf.get(id) ?? null }))
        .sort((one, other) => order[one.kind] - order[other.kind] || String(one.data?.hourTouch ?? '').localeCompare(String(other.data?.hourTouch ?? '')));

    const passes = [entry?.first, entry?.second].filter(Boolean);

    return (
        <div className='register-saved-verification-detail' aria-label='Lo que dijo la verificación de esta mesa'>

            {
                isVerified(entry) && (
                    <div className='register-saved-verification-detail__locked'>
                        <LockIcon size={12} />
                        {VERIFIED_NOTE}
                    </div>
                )
            }

            {
                passes.map(mark => (
                    <div key={mark.pass} className='register-saved-verification-detail__line'>
                        <span className='register-saved-verification-detail__pass'>Verificación {mark.pass}</span>
                        <VerifierMark entry={{ mark, first: mark.pass === 1 ? mark : null, second: mark.pass === 2 ? mark : null }} />
                        <span className='min-w-0 truncate'>{whoAndWhen(mark)}</span>
                        <span className={`register-saved-verification-detail__status register-saved-verification-detail__status--${mark.status === 'notFound' ? 'out' : 'in'}`}>{STATUS_LONG[mark.status] ?? mark.status}</span>
                    </div>
                ))
            }

            {
                marked.length > 0 && (
                    <>
                        <div className='register-saved-verification-detail__title'>Toques que miró la verificación</div>
                        {
                            marked.map(({ id, touch, kind, data }) => (
                                <div key={id} className={`register-saved-verification-detail__line register-saved-verification-detail__touch--${kind}`}>
                                    <span className='register-saved-verification-detail__sign' aria-hidden='true'>{TOUCH_KIND_SIGN[kind]}</span>
                                    <span className='register-saved-verification-detail__touch'>
                                        {data?.label && <span className={`register-touch-label register-manager--${data.label.startsWith('A') ? 'a' : 'g'}`}>{data.label}</span>}
                                        <span className='min-w-0 truncate'>{data ? `${data.name || 'Gerente'} · ${data.hourTouch || 'sin hora'}` : 'Un toque que ya no está en la rotación'}</span>
                                    </span>
                                    <span className={`register-saved-verification-detail__status register-saved-verification-detail__status--${kind === 'denied' ? 'out' : 'in'}`}>{TOUCH_KIND_TEXT[kind]}</span>
                                    <span className='register-saved-verification-detail__by'>
                                        <VerifierMark entry={touch} />
                                        <span className='min-w-0 truncate'>{whoAndWhen(touch.mark)}</span>
                                    </span>
                                </div>
                            ))
                        }
                    </>
                )
            }
        </div>
    );
}
