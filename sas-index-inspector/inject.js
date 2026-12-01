// Exécuté dans le contexte de la page (world: MAIN).
// Intercepte les réponses de l'API de recherche et les transmet au content script.
(() => {
  const PATTERN = /\/json-api\/search\/request/;
  const SOURCE = "sas-index-inspector";

  const forward = (url, data) => {
    try {
      window.postMessage({ source: SOURCE, url: String(url), data }, location.origin);
    } catch (e) { /* ignore */ }
  };

  // --- fetch ---
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const res = await origFetch.apply(this, args);
    try {
      const input = args[0];
      const url = typeof input === "string" ? input : (input && input.url) || "";
      if (PATTERN.test(url)) {
        res.clone().json().then((d) => forward(url, d)).catch(() => {});
      }
    } catch (e) { /* ignore */ }
    return res;
  };

  // --- XMLHttpRequest ---
  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__sasInspectorUrl = String(url);
    return origOpen.call(this, method, url, ...rest);
  };
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...a) {
    if (PATTERN.test(this.__sasInspectorUrl || "")) {
      this.addEventListener("load", () => {
        try {
          const d = this.responseType === "json" ? this.response : JSON.parse(this.responseText);
          forward(this.__sasInspectorUrl, d);
        } catch (e) { /* ignore */ }
      });
    }
    return origSend.apply(this, a);
  };
})();
