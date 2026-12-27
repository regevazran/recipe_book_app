import {element, field} from '../dom.js';
import {t} from '../../i18n/index.js';

// A hidden text mirror sizes the field using CSS, including wrapped lines.
// Markers are visual only: recipe data remains plain strings without prefixes.
export function growingText(name, value, onDirty, {numbered = false, hint} = {}) {
 const result = field(t(name), {value, multiline: true});
 const shell = element('div', null, 'growing-text');
 const mirror = element('div', null, 'text-mirror'); mirror.setAttribute('aria-hidden', 'true');
 const input = result.input; input.className = 'growing-input'; input.dir = 'rtl'; input.wrap = 'soft';
 shell.append(mirror, input); result.label.append(shell);
 if (hint) result.label.append(element('small', t(hint), 'help'));
 function refresh() {
  const lines = input.value.split('\n');
  // Respect deliberate blank lines and keep room after the last text line.
  if (lines.at(-1).trim()) lines.push('');
  while (lines.length < 3) lines.push('');
  let number = 0, emptyMarked = false;
  const nodes = lines.map(line => {
   const row = element('div', line || '\u200b', 'text-mirror-line');
   if (line.trim()) row.dataset.marker = numbered ? String(++number) + '.' : '•';
   else if (!emptyMarked) { row.dataset.marker = numbered ? String(number + 1) + '.' : '•'; row.classList.add('is-empty'); emptyMarked = true; }
   return row;
  });
  mirror.replaceChildren(...nodes);
 }
 input.addEventListener('input', () => { refresh(); onDirty(); }); refresh();
 return result;
}
