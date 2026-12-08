export const metrics = ['calories', 'protein'];
export const maxImportBytes = 16_000_000;
const limits = { calories: 100000, protein: 10000 };
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');

export function dateKey(date = new Date()) {
  return [String(date.getFullYear()).padStart(4, '0'), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, '0')).join('-');
}

export function parseDate(value) {
  const text = String(value ?? '').trim();
  let parts = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}.*)?$/.exec(text)?.slice(1);
  if (!parts) {
    const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
    const named = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(text);
    if (us) parts = [us[3], us[1], us[2]];
    else if (named) parts = [named[3], months.indexOf(named[1].slice(0, 3).toLowerCase()) + 1, named[2]];
  }
  if (parts) {
    const [year, month, day] = parts.map(Number);
    const date = new Date(year, month - 1, day, 12);
    if (year >= 1000 && date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) {
      return dateKey(date);
    }
  }
  throw new Error('Use a valid meal date (YYYY-MM-DD).');
}

export function shiftDay(key, offset) {
  const [year, month, day] = key.split('-').map(Number);
  return dateKey(new Date(year, month - 1, day + offset, 12));
}

export function normalizeMeal(meal) {
  const name = typeof meal?.name === 'string' ? meal.name.trim() : '';
  if (!name || name.length > 180) throw new Error('Enter a meal name (up to 180 characters).');
  const entry = { date: parseDate(meal.date), name };
  for (const field of metrics) {
    const input = meal[field];
    const value = input === undefined || input === null || input === '' ? null : Number(input);
    if (value !== null && ((typeof input !== 'number' && typeof input !== 'string')
      || (typeof input === 'string' && !input.trim()) || !Number.isFinite(value) || value < 0 || value > limits[field])) {
      throw new Error(`Enter ${field} from 0 to ${limits[field].toLocaleString()}, or leave it blank.`);
    }
    entry[field] = value;
    entry.estimated ??= {};
    entry.estimated[field] = value !== null && meal.estimated?.[field] === true;
  }
  return entry;
}

export function summarize(meals, date) {
  const day = meals.filter(meal => meal.date === date);
  const totals = Object.fromEntries(metrics.map(field => {
    const known = day.filter(meal => meal[field] !== null);
    return [field, {
      value: known.length ? known.reduce((sum, meal) => sum + meal[field], 0) : null,
      missing: day.length - known.length,
      estimated: known.some(meal => meal.estimated[field]),
    }];
  }));
  return { meals: day, totals };
}

function parseCsv(input) {
  const rows = [];
  let row = [];
  let field = '';
  let state = 'plain';
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (state === 'quoted') {
      if (char === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') state = 'closed';
      else field += char;
    } else if (char === ',' || char === '\r' || char === '\n') {
      row.push(field);
      field = '';
      state = 'plain';
      if (char !== ',') {
        rows.push(row);
        row = [];
        if (char === '\r' && input[i + 1] === '\n') i++;
      }
    } else if (char === '"' && !field && state === 'plain') {
      state = 'quoted';
    } else if (char === '"' || state === 'closed') {
      throw new Error('The CSV contains an invalid quoted cell.');
    } else {
      field += char;
    }
  }
  if (state === 'quoted') throw new Error('The CSV contains an unclosed quoted cell.');
  rows.push([...row, field]);
  return rows;
}

function fromCsv(text) {
  const [header, ...rows] = parseCsv(text);
  const keys = header.map(cell => cell.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const column = (...names) => names.map(name => keys.indexOf(name)).find(i => i >= 0);
  const date = column('date', 'mealdate', 'loggeddate', 'day');
  const name = column('name', 'meal', 'mealname', 'food', 'item', 'title', 'entry');
  const columns = {
    calories: column('calories', 'kcal', 'calorieskcal', 'energykcal', 'estimatedcalories', 'caloriesestimate', 'estimatedkcal'),
    protein: column('protein', 'proteing', 'proteingrams', 'estimatedprotein', 'estimatedproteing', 'proteinestimate'),
  };
  const estimate = column('estimated', 'estimate', 'nutritionstatus');
  const estimateColumn = {
    calories: column('caloriesestimated', 'caloriessource', 'caloriesstatus'),
    protein: column('proteinestimated', 'proteinsource', 'proteinstatus'),
  };
  if (date === undefined || name === undefined) throw new Error('The CSV needs Date and Name columns.');
  if (columns.calories === undefined && columns.protein === undefined) throw new Error('The CSV needs a Calories or Protein column.');

  return rows.flatMap((row, i) => {
    if (row.every(cell => !cell.trim())) return [];
    try {
      if (row.length !== header.length) throw new Error('The number of cells does not match the header.');
      const meal = { date: row[date], name: row[name], estimated: {} };
      for (const field of metrics) {
        const index = columns[field];
        const amount = row[index]?.trim() ?? '';
        const isMissing = /^(?:n\/?a|unknown|pending|not logged|[-—–])?$/i.test(amount);
        const hint = row[estimateColumn[field]]?.trim() || row[estimate]?.trim() || '';
        const numeric = amount
          .replace(/^(?:approx\.?\s*|[~≈]\s*|about\s+)/i, '')
          .replace(/\s*(?:kcal|g|grams?)$/i, '')
          .replace(/(?<=\d),(?=\d{3}(?:,|\.|$))/g, '');
        if (!isMissing && !/^\d+(?:\.\d+)?$|^\.\d+$/.test(numeric)) {
          throw new Error(`Enter a number or leave ${field} blank.`);
        }
        meal[field] = isMissing ? null : numeric;
        meal.estimated[field] = /^(?:approx|[~≈]|about)/i.test(amount)
          || /^(?:true|yes|1|estimated?|approximate)$/i.test(hint)
          || /^estimated|estimate$/.test(keys[index] ?? '');
      }
      return [normalizeMeal(meal)];
    } catch (error) {
      throw new Error(`CSV row ${i + 2}: ${error.message}`);
    }
  });
}

export function readBackup(text) {
  const data = JSON.parse(text);
  if (data?.version !== 1 || !Array.isArray(data.meals)) throw new Error('Select a Daily Fuel JSON backup.');
  const ids = new Set();
  return data.meals.map(meal => {
    if (typeof meal?.id !== 'string' || !meal.id || meal.id.length > 180 || ids.has(meal.id)) {
      throw new Error('The backup contains an invalid or duplicate meal ID.');
    }
    ids.add(meal.id);
    return { id: meal.id, ...normalizeMeal(meal) };
  });
}

export function encodeBackup(meals) {
  const serialized = JSON.stringify({ version: 1, meals });
  if (new Blob([serialized]).size > maxImportBytes) throw new Error('This meal log is too large to save.');
  return serialized;
}

export async function parseImport(text) {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Choose a file or paste your meal log.');
  if (new Blob([text]).size > maxImportBytes) throw new Error('Choose a file no larger than 16 MB.');
  const format = trimmed.startsWith('{') ? 'backup' : 'csv';
  const meals = format === 'backup' ? readBackup(trimmed) : await identifyCsvRows(fromCsv(trimmed));
  if (!meals.length) throw new Error('No meals found in this import.');
  return { format, meals };
}

function contentKey(meal) {
  return JSON.stringify([meal.date, meal.name.toLowerCase(), ...nutrientValues(meal)]);
}

function mealNameKey(meal) {
  return JSON.stringify([meal.date, meal.name.toLowerCase()]);
}

function nutrientValues(meal) {
  return metrics.flatMap(field => [meal[field], meal.estimated[field]]);
}

export function countConflictingAdds(existing, added) {
  const byName = new Map();
  for (const meal of existing) {
    const key = mealNameKey(meal);
    if (!byName.has(key)) byName.set(key, new Set());
    byName.get(key).add(JSON.stringify(nutrientValues(meal)));
  }
  return added.filter(meal => {
    const recorded = byName.get(mealNameKey(meal));
    return recorded && (recorded.size > 1 || !recorded.has(JSON.stringify(nutrientValues(meal))));
  }).length;
}

const csvIdPrefix = 'csv-';

async function identifyCsvRows(meals) {
  const rows = [];
  const occurrences = new Map();
  const encoder = new TextEncoder();
  for (const meal of meals) {
    const key = contentKey(meal);
    let repeat = occurrences.get(key);
    if (!repeat) {
      const digest = await crypto.subtle.digest('SHA-256', encoder.encode(key));
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      repeat = { hash, count: 0 };
      occurrences.set(key, repeat);
    }
    rows.push({ id: `${csvIdPrefix}${repeat.hash}-${++repeat.count}`, ...meal });
  }
  return rows;
}

export function mergeMeals(existing, { format, meals: incoming }) {
  const merged = [...existing];
  const positions = new Map(existing.map((meal, index) => [meal.id, index]));
  const counts = new Map();
  if (format === 'csv') {
    for (const meal of existing) {
      if (meal.id.startsWith(csvIdPrefix)) continue;
      const key = contentKey(meal);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  for (const meal of incoming) {
    const index = positions.get(meal.id);
    if (index !== undefined) {
      if (format === 'backup' && JSON.stringify(meal) !== JSON.stringify(merged[index])) {
        merged[index] = meal;
      }
      continue;
    }
    if (format === 'csv') {
      const key = contentKey(meal);
      const count = counts.get(key) || 0;
      if (count > 0) {
        counts.set(key, count - 1);
        continue;
      }
    }
    positions.set(meal.id, merged.length);
    merged.push(meal);
  }
  return merged;
}
