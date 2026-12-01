// Content script : collecte les documents de l'index et décore les cartes de résultats.
(() => {
  const SOURCE = "sas-index-inspector";
  const API_PATTERN = /\/json-api\/search\/request/;
  const MAX_DOCS = 1000;

  // Sélecteur des cartes de résultats de la page SAS (vide = "li.search-card-item").
  const CARD_SELECTOR = "";

  // Environnement courant (affiché dans la fenêtre pour éviter les confusions)
  const ENVS = {
    "sas.sante.fr": { label: "PROD", cls: "prod" },
    "sas.integration.santefr.esante.gouv.fr": { label: "INTÉGRATION", cls: "int" }
  };
  const ENV = ENVS[location.hostname] || { label: location.hostname, cls: "int" };

  // Champs SAS à afficher : [clé index, libellé, type attendu]
  const SAS_FIELDS = [
    ["bs_sas_participation", "Participation au SAS", "bool"],
    ["its_sas_participation_via", "Participation via", "int"],
    ["bs_sas_overbooking", "Surréservation (overbooking)", "bool"],
    ["bs_sas_is_interfaced", "Interfacé (éditeur)", "bool"],
    ["bs_sas_is_pdm_interfaced", "Interfacé PDM", "bool"],
    ["bs_sas_editor_disabled", "Éditeur désactivé", "bool"],
    ["ss_sas_timezone", "Fuseau horaire", "string"],
    ["its_sas_settings_update", "Dernière MAJ paramètres SAS", "date"]
  ];

  // nid -> fiche réduite (on ne garde que l'utile : identité minimale + champs SAS)
  const DOCS = new Map();

  // ---------- Validation & collecte ----------
  const first = (v) => (Array.isArray(v) ? v[0] : v);
  const isStr = (v, max = 300) => typeof v === "string" && v.length <= max;
  const normLatLonRaw = (s) => {
    const m = String(s).split(",").map((x) => parseFloat(x));
    return m.length === 2 && m.every(Number.isFinite) ? m.map((x) => x.toFixed(5)).join(",") : "";
  };

  function validField(value, type) {
    if (value === undefined) return true;
    switch (type) {
      case "bool": return typeof value === "boolean";
      case "int":
      case "date": return Number.isInteger(value);
      case "string": return isStr(value, 64);
      default: return false;
    }
  }

  function reduceDoc(raw) {
    const nid = raw.its_nid;
    if (!Number.isInteger(nid) || nid <= 0) return null;
    if (!SAS_FIELDS.every(([k, , t]) => validField(raw[k], t))) return null;

    const doc = {
      nid: String(nid),
      title: isStr(first(raw.tm_X3b_und_title)) ? first(raw.tm_X3b_und_title) : `nid ${nid}`,
      profession: isStr(first(raw.tm_X3b_und_field_profession_name)) ? first(raw.tm_X3b_und_field_profession_name) : "",
      ville: isStr(first(raw.tm_X3b_und_field_ville)) ? first(raw.tm_X3b_und_field_ville) : "",
      rpps: isStr(raw.ss_field_identifiant_rpps, 20) ? raw.ss_field_identifiant_rpps : "",
      // tous les libellés possibles du professionnel (le champ titre peut contenir plusieurs valeurs)
      names: [
        ...(Array.isArray(raw.tm_X3b_und_title) ? raw.tm_X3b_und_title : [raw.tm_X3b_und_title]),
        [first(raw.tm_X3b_und_field_nom), first(raw.tm_X3b_und_field_prenom)].filter(Boolean).join(" "),
        [first(raw.tm_X3b_und_field_prenom), first(raw.tm_X3b_und_field_nom)].filter(Boolean).join(" ")
      ].filter((n) => isStr(n) && n.trim()).slice(0, 10),
      latlon: isStr(raw.locs_field_geolocalisation_latlon, 60) ? normLatLonRaw(raw.locs_field_geolocalisation_latlon) : "",
      sas: {}
    };
    SAS_FIELDS.forEach(([k]) => { if (k in raw) doc.sas[k] = raw[k]; });
    return doc;
  }

  function collect(obj, depth = 0) {
    if (!obj || typeof obj !== "object" || depth > 12) return;
    if (Array.isArray(obj)) { obj.forEach((o) => collect(o, depth + 1)); return; }
    if ("its_nid" in obj) {
      const doc = reduceDoc(obj);
      if (doc) {
        DOCS.delete(doc.nid); // réinsertion = la plus récente en dernier
        DOCS.set(doc.nid, doc);
        while (DOCS.size > MAX_DOCS) DOCS.delete(DOCS.keys().next().value);
      }
      return;
    }
    Object.values(obj).forEach((v) => collect(v, depth + 1));
  }

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || m.source !== SOURCE || typeof m.url !== "string" || !API_PATTERN.test(m.url)) return;
    if (!m.data || typeof m.data !== "object") return;
    collect(m.data);
    schedule();
  });

  // ---------- Affichage ----------
  const dateFmt = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric"
  });

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function formatValue(value, type) {
    if (value === undefined || value === null) return { html: "<em>absent de l'index</em>", cls: "absent" };
    if (type === "bool") return value ? { html: "✅ Oui", cls: "yes" } : { html: "❌ Non", cls: "no" };
    if (type === "date") {
      const ms = value < 1e12 ? value * 1000 : value; // secondes ou millisecondes
      return { html: `${dateFmt.format(new Date(ms))} <span class="sasii-raw">(${esc(value)})</span>`, cls: "" };
    }
    return { html: esc(value), cls: "" };
  }

  function tableHtml(doc) {
    const rows = SAS_FIELDS.map(([key, label, type]) => {
      const f = formatValue(doc.sas[key], type);
      return `<tr><th>${esc(label)}<br><code>${esc(key)}</code></th><td class="sasii-${f.cls}">${f.html}</td></tr>`;
    }).join("");
    const meta = [doc.profession, doc.ville, doc.rpps && `RPPS ${doc.rpps}`, `nid ${doc.nid}`]
      .filter(Boolean).map(esc).join(" · ");
    return `<div class="sasii-meta">${meta}</div><table class="sasii-table">${rows}</table>`;
  }

  // ---------- Popover ----------
  let popover = null;
  function closePopover() { if (popover) { popover.remove(); popover = null; } }

  function openPopover(nid, anchorEl) {
    const doc = DOCS.get(nid); // toujours la donnée la plus récente
    closePopover();
    if (!doc) return;
    popover = document.createElement("div");
    popover.className = "sasii-popover";
    popover.innerHTML = `
      <div class="sasii-head">
        <span class="sasii-env sasii-env-${ENV.cls}">${esc(ENV.label)}</span>
        <strong>${esc(doc.title)}</strong>
        <button type="button" class="sasii-close" title="Fermer">✕</button>
      </div>
      ${tableHtml(doc)}
      <div class="sasii-actions">
        <button type="button" class="sasii-copy">Copier les champs SAS (JSON)</button>
      </div>`;
    document.body.appendChild(popover);
    popover.querySelector(".sasii-close").addEventListener("click", closePopover);
    const copyBtn = popover.querySelector(".sasii-copy");
    copyBtn.addEventListener("click", () => {
      const payload = { env: ENV.label, nid: doc.nid, ...doc.sas };
      navigator.clipboard.writeText(JSON.stringify(payload, null, 2)).then(() => {
        const t = copyBtn.textContent; copyBtn.textContent = "Copié ✓";
        setTimeout(() => (copyBtn.textContent = t), 1200);
      });
    });

    const r = anchorEl.getBoundingClientRect();
    const pw = popover.offsetWidth, ph = popover.offsetHeight;
    let left = Math.min(r.right - pw, window.innerWidth - pw - 12);
    let top = r.bottom + 6;
    if (top + ph > window.innerHeight - 12) top = Math.max(12, r.top - ph - 6);
    popover.style.left = `${Math.max(12, left)}px`;
    popover.style.top = `${top}px`;
  }

  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePopover(); });
  document.addEventListener("mousedown", (e) => {
    if (popover && !popover.contains(e.target) && !e.target.closest(".sasii-btn")) closePopover();
  }, true);
  window.addEventListener("scroll", closePopover, { passive: true });

  // ---------- Repérage des cartes ----------
  // La page SAS n'expose pas l'its_nid sur la carte. Clé de rapprochement :
  // nom affiché (= tm_X3b_und_title ou nom + prénom) + proximité GPS entre le lien carte (data-details)
  // et locs_field_geolocalisation_latlon. Correspondance ambiguë ou trop éloignée → aucun bouton.
  const norm = (s) => String(s || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\s+/g, " ").trim();
  const normLatLon = (s) => {
    const m = String(s || "").split(",").map((x) => parseFloat(x));
    return m.length === 2 && m.every(Number.isFinite) ? m.map((x) => x.toFixed(5)).join(",") : "";
  };

  // Distance approximative en mètres entre deux "lat,lon" normalisés
  function distM(a, b) {
    const [la1, lo1] = a.split(",").map(Number), [la2, lo2] = b.split(",").map(Number);
    const x = (lo2 - lo1) * Math.cos(((la1 + la2) / 2) * Math.PI / 180);
    return Math.sqrt(x * x + (la2 - la1) ** 2) * 111320;
  }

  // Tolérances : la position de la carte peut différer légèrement de celle de l'index (géocodage)
  const MAX_DIST_SINGLE = 2000;  // un seul professionnel porte ce nom
  const MAX_DIST_HOMONYM = 500;  // plusieurs homonymes : il faut un seul candidat proche

  function matchDoc(cardEl) {
    const name = norm(cardEl.querySelector(".card-title-btn, h2, h3")?.textContent);
    if (!name) return null;
    const bare = name.replace(/^(dr|pr|docteur|professeur)\.? /, "");
    const latlons = [...cardEl.querySelectorAll("[data-details]")]
      .map((a) => normLatLon(a.getAttribute("data-details"))).filter(Boolean);

    const byNid = new Map();
    DOCS.forEach((d) => {
      if (d.names.some((n) => {
        const x = norm(n);
        return x === name || x === bare || x.replace(/^(dr|pr|docteur|professeur)\.? /, "") === bare;
      })) byNid.set(d.nid, d);
    });
    const cands = [...byNid.values()];
    if (!cands.length) return null;

    const dist = (d) => (latlons.length && d.latlon ? Math.min(...latlons.map((l) => distM(l, d.latlon))) : null);
    if (cands.length === 1) {
      const dd = dist(cands[0]);
      return dd === null || dd <= MAX_DIST_SINGLE ? cands[0] : null;
    }
    const near = cands.filter((d) => { const dd = dist(d); return dd !== null && dd <= MAX_DIST_HOMONYM; });
    return near.length === 1 ? near[0] : null;
  }

  function decorate() {
    if (!document.body || !DOCS.size) return;
    document.querySelectorAll(CARD_SELECTOR || "li.search-card-item").forEach((li) => {
      const card = li.querySelector(".search-card") || li;
      const doc = matchDoc(card);
      const existing = card.querySelector(":scope > .sasii-btn");
      if (existing && (!doc || existing.dataset.nid !== doc.nid)) existing.remove(); // carte recyclée par la page
      if (!doc || card.querySelector(":scope > .sasii-btn")) return;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sasii-btn " + (doc.sas.bs_sas_participation ? "sasii-on" : "sasii-off");
      btn.dataset.nid = doc.nid;
      btn.title = `Voir les informations SAS de l'index (${ENV.label})`;
      btn.textContent = doc.sas.bs_sas_participation ? "SAS ●" : "SAS ○";
      btn.addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        openPopover(btn.dataset.nid, btn);
      });

      if (getComputedStyle(card).position === "static") card.style.position = "relative";
      card.classList.add("sasii-card");
      card.appendChild(btn);
    });
  }

  let timer = null;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(decorate, 150);
  }

  // ---------- Observation du DOM (page dynamique) ----------
  function start() {
    new MutationObserver((muts) => {
      if (!DOCS.size) return;
      const ours = muts.every((m) => [...m.addedNodes].every((n) => n.nodeType === 1 && n.matches && n.matches(".sasii-btn, .sasii-popover")));
      if (!ours) schedule();
    }).observe(document.body, { childList: true, subtree: true });
    schedule();
  }
  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start);
})();
