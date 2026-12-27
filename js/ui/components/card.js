import {element, userText} from '../dom.js';
import {t} from '../../i18n/index.js';
export function photoPlaceholder(data) {
 const photo = element('div', t('photoPlaceholder'), 'photo-placeholder');
 if (data.imageVersion) photo.dataset.image = data.id;
 return photo;
}
export function card(data, onOpen) {
 const root = element('button', null, 'card'); root.type = 'button';
 root.append(photoPlaceholder(data), userText('h2', data.title, 'card-title'));
 root.addEventListener('click', onOpen); return root;
}
