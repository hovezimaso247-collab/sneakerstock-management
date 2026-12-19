// Lets the CommonJS files in ../lib (shared with the main process) load as plain scripts:
// each lib script is followed by def.js, which files its exports under the script's name.
window.__mods = {};
window.module = { exports: {} };
window.require = (name) => window.__mods[name.replace(/^\.\//, '').replace(/\.js$/, '')];
