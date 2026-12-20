'use strict';

// VS Code restarts the extension host when the display language changes.
// Resolve the language before loading command handlers or their messages.
let active = 'en';
let messages;

function localeOf(language) {
  return /^zh(?:-|$)/i.test(language) ? 'zh' : 'en';
}

function setLanguage(language) {
  active = localeOf(language);
  messages = undefined;
}

function language() {
  return active;
}

function msg(key, ...values) {
  messages ??= active === 'zh' ? require('../l10n/host.zh.json') : require('../l10n/host.en.json');
  const text = messages[key];
  if (typeof text !== 'string') throw new Error('Missing message ' + key);
  return values.length ? text.replace(/\{(\d+)\}/g, (_, i) => values[i]) : text;
}

module.exports = { localeOf, setLanguage, language, msg };
