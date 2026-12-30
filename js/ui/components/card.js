import {favoriteButton} from './tags.js';
import {element, userText} from '../dom.js';
import {t} from '../../i18n/index.js';
export function photoPlaceholder(data) {
 const photo = element('div', t('photoPlaceholder'), 'photo-placeholder');
 if (data.imageVersion) photo.dataset.image = data.id;
 return photo;
}
export function card(data, onOpen, onFavorite, online) {
 const root = element('article', null, 'card');
 const open = element('button', null, 'card-open'); open.type = 'button';
 open.append(photoPlaceholder(data), userText('h2', data.title, 'card-title')); open.addEventListener('click', onOpen);
 root.append(open, favoriteButton(data, onFavorite, online)); return root;
}
