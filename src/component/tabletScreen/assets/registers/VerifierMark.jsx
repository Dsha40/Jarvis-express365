import { useState } from 'react';
import { finalMark, markTitle, personName } from '../../../../libs/tickets/verificationMarks.js';


/*  QUIÉN VERIFICÓ ESTA ROTACIÓN (O ESTE TOQUE), EN MINIATURA
 *
 *  Pedido del usuario (2026-11-28): la foto de quien lo verificó en Client365, al momento. Va en un anillo VERDE si
 *  está en el video y ROJO si no está; de las dos verificaciones vale la última que lo miró (finalMark). Sin foto, o si
 *  no carga, sus iniciales. Al pasar el ratón dice quién, a qué hora y qué dijo cada verificación (markTitle).
 *
 *  Aparece con un salto pequeño (registers.css): llega en vivo, y así se nota. Cambia la marca, vuelve a saltar
 *  ('key' con quién, qué y cuándo).
 *
 *  Su aspecto va en las clases 'register-verifier…' de registers.css.
 */


// initialsOf = «las iniciales de quien verificó»: 'AP'; '?' sin nombre
const initialsOf = (person) => [person?.name, person?.surName].map(word => word?.[0] ?? '').join('').toUpperCase() || '?';


/*  @param {object} entry      la rotación o el toque en el índice de marcas: { mark, first, second } (indexMarks)
 *  @param {string} className  clases de más, para colocarla
 */
export default function VerifierMark({ entry, className = '' }) {

    // broken = «la foto no cargó»: van las iniciales
    const [broken, setBroken] = useState(false);

    const mark = finalMark(entry);
    if (!mark) return null;

    const person = mark.by;
    const title = markTitle(entry);

    return (
        <span
            key={`${mark.status}-${person?._id ?? ''}-${mark.at ?? ''}`}
            className={`register-verifier register-verifier--${mark.status === 'notFound' ? 'out' : 'in'} ${className}`}
            role='img'
            aria-label={title || `Verificó ${personName(person) || 'alguien'}`}
            title={title}
        >
            {
                person?.img && !broken
                    ? <img src={`${person.img}?w=48`} alt='' onError={() => setBroken(true)} />
                    : <span aria-hidden='true'>{initialsOf(person)}</span>
            }
        </span>
    );
}
