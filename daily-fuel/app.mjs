import { dateKey, shiftDay, parseDate, normalizeMeal, summarize, parseImport, readBackup, encodeBackup, mergeMeals, countConflictingAdds, maxImportBytes, metrics } from './meals.mjs';

const $ = id => document.getElementById(id);
const storageKey = 'daily-fuel.meals.v1';
const dateStorageKey = 'daily-fuel.selected-date';
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
let meals = [];
let date = initialDate();
let editingId = null;

function initialDate() {
  try { return parseDate(sessionStorage.getItem(dateStorageKey)); }
  catch { return dateKey(); }
}

function notify(message) {
  $('notice').textContent = message;
  $('notice').hidden = !message;
}

function load() {
  const saved = localStorage.getItem(storageKey);
  return saved ? readBackup(saved) : [];
}

function persist(next) {
  localStorage.setItem(storageKey, encodeBackup(next));
  meals = next;
}

function displayTotal({ value, missing, estimated }, hasMeals) {
  const quality = [
    missing ? 'Partial' : '',
    missing && value !== null ? 'Known values only' : '',
    missing ? `${missing} ${missing === 1 ? 'meal' : 'meals'} missing` : '',
    estimated ? 'Includes estimates' : '',
  ].filter(Boolean).join(' · ');
  return {
    amount: value === null ? '—' : (estimated ? '≈' : '') + number.format(value),
    detail: quality || (hasMeals ? 'All logged meals' : 'No meals logged'),
  };
}

function render() {
  const day = summarize(meals, date);
  $('save-feedback').replaceChildren();
  $('date').value = date;
  $('previous').disabled = date <= '1000-01-01';
  $('next').disabled = date >= '9999-12-31';
  $('today').disabled = date === dateKey();
  for (const field of metrics) {
    const { amount, detail } = displayTotal(day.totals[field], day.meals.length > 0);
    $(`${field}-value`).textContent = amount;
    $(`${field}-detail`).textContent = detail;
    $(`${field}-detail`).classList.toggle('partial', day.totals[field].missing > 0);
  }

  const count = day.meals.length;
  $('meal-count').textContent = `${count} ${count === 1 ? 'meal' : 'meals'}`;
  $('empty').hidden = count !== 0;
  $('meal-list').replaceChildren(...day.meals.slice().reverse().map(mealRow));
  $('export').disabled = meals.length === 0;
}

function showSaveFeedback(message) {
  const feedback = $('save-feedback');
  const { totals } = summarize(meals, date);
  const heading = document.createElement('strong');
  heading.textContent = `${message} Updated day totals:`;
  const lines = [['calories', 'Calories', 'kcal'], ['protein', 'Protein', 'g']].map(([field, label, unit]) => {
    const { amount, detail } = displayTotal(totals[field], true);
    const line = document.createElement('p');
    line.textContent = `${label}: ${amount} ${unit} · ${detail}`;
    return line;
  });
  feedback.replaceChildren(heading, ...lines);
  feedback.scrollIntoView({ block: 'nearest' });
}

function estimateLabel(meal, field, unit) {
  if (meal[field] === null) return `${field === 'calories' ? 'Calories' : 'Protein'} unknown`;
  return `${number.format(meal[field])} ${unit}${meal.estimated[field] ? ' (est.)' : ''}`;
}

function button(label, className, handler) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.textContent = label;
  element.addEventListener('click', handler);
  return element;
}

function mealRow(meal) {
  const row = document.createElement('li');
  const content = document.createElement('div');
  const name = document.createElement('h3');
  name.textContent = meal.name;
  const values = document.createElement('p');
  values.textContent = `${estimateLabel(meal, 'calories', 'kcal')} · ${estimateLabel(meal, 'protein', 'g protein')}`;
  content.append(name, values);
  const edit = button('Edit', 'quiet', () => startEdit(meal));
  edit.setAttribute('aria-label', `Edit ${meal.name}`);
  row.append(content, edit);
  return row;
}

function resetEditor() {
  editingId = null;
  $('meal-form').reset();
  $('editor-title').textContent = 'Add a meal';
  $('save-meal').textContent = 'Add meal';
  $('cancel-edit').hidden = true;
  $('delete-meal')?.remove();
}

function startEdit(meal) {
  resetEditor();
  editingId = meal.id;
  $('editor-title').textContent = 'Edit meal';
  $('save-meal').textContent = 'Save changes';
  $('cancel-edit').hidden = false;
  const remove = button('Delete meal', 'quiet danger', () => {
    if (!window.confirm('Delete this meal from your browser?')) return;
    try {
      persist(load().filter(entry => entry.id !== meal.id));
      resetEditor();
      render();
      notify('Meal deleted.');
      $('meal-name').focus();
    } catch {
      notify('Could not delete the meal from browser storage.');
    }
  });
  remove.id = 'delete-meal';
  $('cancel-edit').after(remove);
  $('meal-name').value = meal.name;
  for (const field of metrics) {
    $(`meal-${field}`).value = meal[field] ?? '';
    $(`estimated-${field}`).checked = meal.estimated[field];
  }
  $('meal-name').focus();
}

function navigate(next) {
  date = next;
  try { sessionStorage.setItem(dateStorageKey, date); } catch { /* Date selection still works without storage. */ }
  resetEditor();
  notify('');
  render();
}

$('date').min = '1000-01-01';
$('date').max = '9999-12-31';
$('date').addEventListener('change', () => {
  try { navigate(parseDate($('date').value)); }
  catch { $('date').value = date; }
});
$('previous').addEventListener('click', () => navigate(shiftDay(date, -1)));
$('next').addEventListener('click', () => navigate(shiftDay(date, 1)));
$('today').addEventListener('click', () => {
  const current = dateKey();
  if (current !== date) navigate(current);
});
window.addEventListener('focus', () => { $('today').disabled = date === dateKey(); });
$('cancel-edit').addEventListener('click', () => { resetEditor(); $('meal-name').focus(); });

$('meal-form').addEventListener('submit', event => {
  event.preventDefault();
  let meal;
  try {
    meal = normalizeMeal({
      date, name: $('meal-name').value,
      calories: $('meal-calories').value, protein: $('meal-protein').value,
      estimated: Object.fromEntries(metrics.map(field => [field, $(`estimated-${field}`).checked])),
    });
  } catch (error) {
    notify(error.message);
    return;
  }
  try {
    const latest = load();
    if (editingId && !latest.some(entry => entry.id === editingId)) {
      notify('This meal no longer exists. Cancel the edit to return to the log.');
      return;
    }
    persist(editingId
      ? latest.map(entry => entry.id === editingId ? { id: editingId, ...meal } : entry)
      : [...latest, { id: crypto.randomUUID(), ...meal }]);
    const result = editingId ? 'Meal updated.' : 'Meal added.';
    notify('');
    resetEditor();
    render();
    $('save-meal').focus({ preventScroll: true });
    showSaveFeedback(result);
  } catch {
    notify('Could not save the meal. Check that this browser allows local storage.');
  }
});

const dialog = $('import-dialog');
$('show-import').addEventListener('click', () => dialog.showModal());
$('close-import').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  $('import-form').reset();
  $('import-error').hidden = true;
  $('import-error').textContent = '';
});
$('import-form').addEventListener('submit', async event => {
  event.preventDefault();
  const submit = event.submitter;
  submit.disabled = true;
  try {
    const file = $('import-file').files[0];
    if (file?.size > maxImportBytes) throw new Error('Choose a file no larger than 16 MB.');
    if (file && $('import-text').value.trim()) throw new Error('Choose either a file or pasted text, not both.');
    const incoming = await parseImport(file ? await file.text() : $('import-text').value);
    if (!dialog.open) return;
    const previous = load();
    const next = mergeMeals(previous, incoming);
    const added = next.length - previous.length;
    const replaced = previous.filter((meal, index) => meal !== next[index]);
    const updated = replaced.length;
    const skipped = incoming.meals.length - added - updated;
    const replacesEditedMeal = replaced.some(meal => meal.id === editingId);
    const conflicts = countConflictingAdds(previous, next.slice(previous.length));
    if (conflicts) {
      const warning = conflicts === 1 ? 'One new entry has' : `${conflicts} new entries have`;
      const separate = conflicts === 1 ? 'a separate entry' : 'separate entries';
      if (!window.confirm(`${warning} the same date and meal name as an existing entry, but different nutrition. This will add ${separate}. If you meant to make a correction, cancel and edit the existing meal instead. Continue?`)) return;
    }
    if (updated) {
      const editWarning = replacesEditedMeal ? ' This will close the open edit.' : '';
      if (!window.confirm(`Update ${updated} matching ${updated === 1 ? 'meal' : 'meals'} with values from this backup?${editWarning}`)) return;
    }
    persist(next);
    if (replacesEditedMeal) resetEditor();
    dialog.close();
    const newest = incoming.meals.map(meal => meal.date).sort().at(-1);
    if (!incoming.meals.some(meal => meal.date === date)) navigate(newest);
    else render();
    const result = [
      added ? `Imported ${added} ${added === 1 ? 'meal' : 'meals'}.` : '',
      updated ? `Updated ${updated} ${updated === 1 ? 'meal' : 'meals'}.` : '',
      skipped ? `Skipped ${skipped} ${skipped === 1 ? 'repeat' : 'repeats'}.` : '',
    ].filter(Boolean).join(' ');
    notify(result);
  } catch (error) {
    $('import-error').textContent = error.name === 'SyntaxError' ? 'That is not a valid Daily Fuel JSON backup.'
      : error.name === 'QuotaExceededError' || error.name === 'SecurityError' ? 'Could not save to browser storage.'
      : error.message;
    $('import-error').hidden = false;
  } finally {
    submit.disabled = false;
  }
});

$('export').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([encodeBackup(meals)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'daily-fuel-backup.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
});

window.addEventListener('storage', event => {
  if (event.key !== storageKey && event.key !== null) return;
  try { meals = load(); render(); }
  catch { notify('Could not reload your meals from browser storage.'); }
});

try {
  meals = load();
  for (const id of ['date', 'show-import', 'meal-fields']) $(id).disabled = false;
  render();
} catch {
  notify('Could not open your meal log. Check that this browser allows local storage.');
}
