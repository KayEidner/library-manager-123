// Lending and returning, used by the smartphone and the management page.
import { call, conditionName, el, localDate, t } from './common.js';

const CONDITIONS = ['Sehr gut / Wie neu', 'Gut', 'Altersbedingter Zustand', 'Beschädigt / Unvollständig'];
const today = () => new Date().toLocaleDateString('sv');
export const daysLent = item => (/^\d{4}-\d\d-\d\d$/.test(item.loanedDate) ? Math.max(0, Math.round((Date.parse(today()) - Date.parse(item.loanedDate)) / 864e5)) : null);

async function patch(item, fields) {
  try { return await call('PATCH', `items/${item.id}`, { version: item.version, ...fields }); } catch (e) {
    if (e.message !== 'changed_elsewhere' || !e.body.item) throw e;
    // Do not overwrite what somebody else did with the loan meanwhile.
    if (e.body.item.status !== item.status) throw e;
    return call('PATCH', `items/${item.id}`, { version: e.body.item.version, ...fields, ...(fields.notes !== undefined && { notes: [e.body.item.notes, fields.notes.slice(item.notes.length).trim()].filter(Boolean).join('\n') }) });
  }
}

/** What changes when something comes back. If it suffered, the notes say with whom. */
export function returned(item, condition) {
  const fields = { status: 'Vorhanden', loanedTo: '', loanedDate: '' };
  if (condition === item.condition) return fields;
  const line = t('loan_damage', item.loanedTo || '?', localDate(today()), conditionName(item.condition) || '?', conditionName(condition));
  return { ...fields, condition, notes: [item.notes, line].filter(Boolean).join('\n') };
}

/** The buttons for lending or returning. done(saved) gets the new state, failed(error) a problem. */
export function loanControls(item, done, failed) {
  const row = el('div', { className: 'loan' });
  const act = async fields => {
    for (const n of row.querySelectorAll('button, select')) n.disabled = true;
    try { done(await patch(item, fields)); } catch (e) { for (const n of row.querySelectorAll('button, select')) n.disabled = false; failed(e); }
  };
  if (item.status === 'Verliehen') {
    const pick = el('select', { ariaLabel: t('loan_condition') }, (CONDITIONS.includes(item.condition) ? CONDITIONS : [item.condition, ...CONDITIONS]).map(c => el('option', { value: c, textContent: conditionName(c) || '–' })));
    pick.value = item.condition;
    row.append(el('label', {}, t('loan_condition'), pick), el('button', { type: 'button', className: 'primary', textContent: t('loan_back'), onclick: () => act(returned(item, pick.value)) }));
  } else if (item.status === 'Vorhanden') {
    row.append(el('button', { type: 'button', textContent: t('loan_lend'), onclick: () => {
      const name = prompt(t('loan_to_whom', item.title))?.trim();
      if (name) act({ status: 'Verliehen', loanedTo: name, loanedDate: today() });
    } }));
  }
  return row;
}
