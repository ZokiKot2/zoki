// Настройки вида хранятся отдельно от задач: у каждого устройства они свои.
const KEY = 'zoki.view';
const defaults = { days: 5, hour: 56, allday: 176, rail: true, panel: true, tab: 'list', showDone: true, folded: [], lastBackup: 0 };
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* повреждённые настройки просто сбрасываются */ }
export const prefs = { ...defaults, ...saved };
export function setPref(patch) {
  Object.assign(prefs, patch);
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* не критично */ }
}
