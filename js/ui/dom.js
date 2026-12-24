export function element(tag, text, className) {
 const node = document.createElement(tag);
 if (text) node.textContent = text;
 if (className) node.className = className;
 return node;
}
export function field(labelText, {type = 'text', value = '', readOnly = false} = {}) {
 const label = element('label', null, 'field');
 label.append(element('span', labelText));
 const input = element('input'); Object.assign(input, {type, value, readOnly});
 input.dir = 'auto'; label.append(input); return {label, input};
}
