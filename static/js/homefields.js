// The optional "where you live" fields, shared by joining, My profile and the admin's edit.
import { el, field, input, select } from './ui.js';
import { t } from './i18n.js';

// streets: [{id, apartments: [names]}]. streetSelect: the form's street dropdown, whose choice sets the apartment list.
export function homeFields(streets, streetSelect, current = {}, label = t('Where do you live? (optional)')) {
  const which = select([], null, { name: 'home' });
  const other = input({ maxlength: 60, name: 'apartment' });
  const door = input({ maxlength: 20, name: 'door', value: current.door || '' });
  const otherField = field(t('Apartment name'), other);
  const doorField = field(t('Flat or door number (optional)'), door);
  const listed = () => (streets.find((s) => s.id === streetSelect.value) || { apartments: [] }).apartments;

  function fill(wanted) {
    const names = listed();
    which.replaceChildren(...[['', t('Prefer not to say')], ...names.map((a) => ['a:' + a, a]),
      ['house', t('Independent house')], ['other', t('An apartment not in the list')]]
      .map(([value, text]) => el('option', { value }, text)));
    which.value = wanted;
    if (which.selectedIndex < 0) which.value = '';
    show();
  }
  function show() {
    otherField.hidden = which.value !== 'other';
    doorField.hidden = which.value === '';
  }

  let first = '';
  if (current.home_kind === 'house') first = 'house';
  if (current.home_kind === 'flat') first = listed().includes(current.apartment) ? 'a:' + current.apartment : 'other';
  if (first === 'other') other.value = current.apartment;
  fill(first);
  which.addEventListener('change', () => { if (which.value !== 'other') other.value = ''; show(); });
  streetSelect.addEventListener('change', () => fill(which.value));

  return {
    node: el('div', { class: 'stack' }, el('div', { class: 'two' }, field(label, which), doorField), otherField),
    value() {
      const chosen = which.value;
      if (!chosen) return { home_kind: '', apartment: '', door: '' };
      if (chosen === 'house') return { home_kind: 'house', apartment: '', door: door.value };
      return { home_kind: 'flat', apartment: chosen === 'other' ? other.value : chosen.slice(2), door: door.value };
    },
  };
}
