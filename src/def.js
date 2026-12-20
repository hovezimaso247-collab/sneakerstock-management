// registers the exports of the lib script right before this tag (see shim.js)
(function () {
  const prev = document.currentScript.previousElementSibling; const name = prev.src.split('/').pop().replace(/\.js$/, '');
  window.__mods[name] = window.module.exports; window.module = { exports: {} };
})();
