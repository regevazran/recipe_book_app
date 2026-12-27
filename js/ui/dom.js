export function element(tag, text, className) {
 const node = document.createElement(tag);
 if (text !== undefined && text !== null) node.textContent = text;
 if (className) node.className = className;
 return node;
}
export function field(labelText, {type = 'text', value = '', readOnly = false, multiline = false} = {}) {
 const label = element('label', null, 'field'); label.append(element('span', labelText));
 const input = element(multiline ? 'textarea' : 'input');
 Object.assign(input, {value, readOnly}); if (!multiline) input.type = type;
 input.dir = 'auto'; label.append(input); return {label, input};
}
export function button(text, action, {primary = false, disabled = false} = {}) {
 const node = element('button', text, primary ? 'button button-primary' : 'button');
 node.type = 'button'; node.disabled = disabled; node.addEventListener('click', action); return node;
}
export function userText(tag, text, className) { const node = element(tag, text, className); node.dir = 'auto'; return node; }
