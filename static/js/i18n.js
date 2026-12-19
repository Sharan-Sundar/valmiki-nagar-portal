// English is the source text. Tamil comes from tamil.js; anything missing there shows in English.
import { TA } from './tamil.js';

let current = 'en';
try { if (localStorage.getItem('vn-lang') === 'ta') current = 'ta'; } catch (e) { /* storage may be unavailable */ }

export function lang() { return current; }
export function locale() { return current === 'ta' ? 'ta-IN' : 'en-IN'; }
export function setLang(value) {
  current = value;
  try { localStorage.setItem('vn-lang', value); } catch (e) { /* not remembered */ }
  document.documentElement.lang = value;
}
export function t(text, values) {
  let out = (current === 'ta' && TA[text]) || text;
  for (const [key, value] of Object.entries(values || {})) out = out.split('{' + key + '}').join(value);
  return out;
}
document.documentElement.lang = current;
