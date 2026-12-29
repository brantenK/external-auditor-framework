/*
 * External Auditor Framework — interface behaviour shared by every screen.
 *
 * Classic browser script (no modules, no build step) that attaches window.EAF_UI_KIT:
 *   merge3        combine two sets of edits made from the same starting point
 *   createKeeper  rebuild a screen without moving the cursor, the text being typed or the scroll
 *   createDialog  one dialog with the keyboard, focus and "don't lose my typing" rules built in
 *   createNotice  short confirmations that fade, and problems that stay until they are closed
 */
(function (root) {
  "use strict";

  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const isPlain = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  const ROW_KEYS = ["id", "code", "ref", "accountCode", "sampleId"];

  // The field that names each row in all three lists, if there is one.
  function rowKey(lists) {
    const rows = lists.flat();
    if (!rows.length || !rows.every(isPlain)) return "";
    return ROW_KEYS.find((key) => rows.every((row) => row[key] !== undefined && row[key] !== null && row[key] !== "")
      && lists.every((list) => new Set(list.map((row) => String(row[key]))).size === list.length)) || "";
  }

  // Three-way merge. `conflicts` lists the places both sides changed differently; `value` keeps mine there.
  function merge3(base, mine, theirs, path = "") {
    if (same(mine, theirs) || same(mine, base)) return { value: theirs, conflicts: [] };
    if (same(theirs, base)) return { value: mine, conflicts: [] };
    if (isPlain(mine) && isPlain(theirs)) {
      const from = isPlain(base) ? base : {};
      const value = {};
      const conflicts = [];
      for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
        const part = merge3(from[key], mine[key], theirs[key], path ? `${path}.${key}` : key);
        if (part.value !== undefined) value[key] = part.value;
        conflicts.push(...part.conflicts);
      }
      return { value, conflicts };
    }
    if (Array.isArray(mine) && Array.isArray(theirs)) {
      const from = Array.isArray(base) ? base : [];
      const key = rowKey([from, mine, theirs]);
      if (key) {
        const find = (list, id) => list.find((row) => String(row[key]) === id);
        const ids = [...new Set([...theirs, ...mine].map((row) => String(row[key])))];
        const value = [];
        const conflicts = [];
        for (const id of ids) {
          const part = merge3(find(from, id), find(mine, id), find(theirs, id), `${path}[${id}]`);
          if (part.value !== undefined) value.push(part.value);
          conflicts.push(...part.conflicts);
        }
        return { value, conflicts };
      }
    }
    return { value: mine, conflicts: [path || "value"] };
  }

  // A selector that finds the same control again after its screen has been rebuilt.
  function fieldKey(el) {
    if (!el || !el.tagName) return "";
    if (el.id) return `#${CSS.escape(el.id)}`;
    let names = [...el.attributes].filter((attr) => attr.name.startsWith("data-"));
    if (!names.length) names = [...el.attributes].filter((attr) => ["aria-label", "name"].includes(attr.name));
    return names.length ? el.tagName.toLowerCase() + names.map((attr) => `[${attr.name}="${CSS.escape(attr.value)}"]`).join("") : "";
  }

  const isText = (el) => el.matches("textarea, input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file])");
  const isField = (el) => Boolean(el && el.matches && el.matches("input, select, textarea"));

  function createKeeper(main, scrollers) {
    let lastView = "";
    let onScreen = "";
    // Text set back by code does not fire "change" when the cursor leaves, so send it for the auditor.
    const commitOnLeave = (el) => {
      const done = () => { el.removeEventListener("change", done); el.removeEventListener("blur", leave); };
      const leave = () => { done(); el.dispatchEvent(new Event("change", { bubbles: true })); };
      el.addEventListener("change", done);
      el.addEventListener("blur", leave);
    };
    const boxes = () => [...main.querySelectorAll(scrollers)].map((el, index) => [`${el.className.split(" ")[0]}:${index}`, el]);
    return function rebuild(view, render) {
      const stay = view === lastView;
      const active = document.activeElement;
      const held = stay && active && active !== main && main.contains(active) ? { key: fieldKey(active) } : null;
      if (held && held.key) {
        held.index = [...main.querySelectorAll(held.key)].indexOf(active);
        if (isField(active) && isText(active)) {
          held.value = active.value;
          held.typed = active.value !== active.defaultValue;
          try { held.range = [active.selectionStart, active.selectionEnd]; } catch (_) { /* number and date fields have no caret */ }
        }
      }
      const scroll = new Map(boxes().map(([key, el]) => [key, [el.scrollTop, el.scrollLeft, el]]));
      const index = main.querySelector(".wp-index-scroll");
      const indexTop = index ? index.scrollTop : 0;
      const pageTop = root.scrollY;
      onScreen = view;
      render();
      if (onScreen !== view) return;
      lastView = view;
      const newIndex = main.querySelector(".wp-index-scroll");
      if (newIndex) newIndex.scrollTop = indexTop;
      if (!stay) return;
      for (const [key, el] of boxes()) {
        const was = scroll.get(key);
        if (was) { el.scrollTop = was[0]; el.scrollLeft = was[1]; }
      }
      root.scrollTo(root.scrollX, pageTop);
      const back = held && held.key ? main.querySelectorAll(held.key)[Math.max(0, held.index)] : null;
      if (!back || back === document.activeElement) return;
      if (held.value !== undefined && held.typed && back.value !== held.value) {
        back.value = held.value;
        commitOnLeave(back);
      }
      back.focus({ preventScroll: true });
      if (held.range && held.range[0] !== null) {
        try { back.setSelectionRange(held.range[0], held.range[1]); } catch (_) { /* no caret */ }
      }
    };
  }

  // Ties each visible label to its field, so clicking it works and screen readers can name the field.
  let labelCount = 0;
  function labelFields(area) {
    area.querySelectorAll(".field > label:not([for])").forEach((label) => {
      if (label.querySelector("input, select, textarea")) return;
      const field = label.parentElement.querySelector("input, select, textarea");
      if (!field) return;
      if (!field.id) { labelCount += 1; field.id = `field-${labelCount}`; }
      label.htmlFor = field.id;
    });
  }

  const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex='0']";

  function createDialog(backdrop, card) {
    let returnTo = null;
    let opened = "";
    const isOpen = () => !backdrop.classList.contains("hidden");
    const values = () => JSON.stringify([...card.querySelectorAll("input, select, textarea")]
      .map((el) => (el.type === "checkbox" || el.type === "radio" ? el.checked : el.value)));
    const visible = () => [...card.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
    function close() {
      if (!isOpen()) return;
      backdrop.classList.add("hidden");
      card.innerHTML = "";
      const target = returnTo;
      returnTo = null;
      if (!target) return;
      const again = target.isConnected ? target : (target.id && document.getElementById(target.id));
      if (again) again.focus({ preventScroll: true });
    }
    function open(html) {
      if (!isOpen()) returnTo = document.activeElement === document.body ? null : document.activeElement;
      card.innerHTML = html;
      card.scrollTop = 0;
      backdrop.classList.remove("hidden");
      const title = card.querySelector(".card-title, h2, h3");
      if (title) {
        title.id = title.id || "dialogTitle";
        backdrop.setAttribute("aria-labelledby", title.id);
      }
      card.querySelectorAll("#mClose").forEach((btn) => btn.setAttribute("aria-label", "Close"));
      labelFields(card);
      const first = card.querySelector("input:not([type=hidden]):not([readonly]):not([disabled]), select:not([disabled]), textarea:not([disabled])")
        || visible()[0];
      if (first) first.focus({ preventScroll: true });
      // Forms fill in some fields straight after opening, so take the starting point once they have.
      opened = values();
      queueMicrotask(() => { opened = values(); });
    }
    const changed = () => values() !== opened;
    const leave = () => { if (!changed() || root.confirm("Close this and lose what you typed?")) close(); };
    backdrop.addEventListener("mousedown", (event) => { if (event.target === backdrop && !changed()) close(); });
    document.addEventListener("keydown", (event) => {
      if (!isOpen()) return;
      if (event.key === "Escape") {
        event.preventDefault();
        leave();
      } else if (event.key === "Tab") {
        const stops = visible();
        if (!stops.length) return;
        const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
        if (document.activeElement !== edge && card.contains(document.activeElement)) return;
        event.preventDefault();
        (event.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
      }
    });
    // Shows a problem inside the dialog, next to the work, and points at the field it is about.
    function problem(message, field) {
      let box = card.querySelector(".dialog-problem");
      if (!box) {
        box = document.createElement("div");
        box.className = "banner banner-danger dialog-problem";
        box.setAttribute("role", "alert");
        const foot = card.querySelector(".modal-footer");
        if (foot) foot.before(box);
        else card.append(box);
      }
      box.hidden = !message;
      box.textContent = message || "";
      card.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
      const el = typeof field === "string" ? document.getElementById(field) : field;
      if (message && el) {
        el.setAttribute("aria-invalid", "true");
        el.focus();
      }
      if (message) box.scrollIntoView({ block: "nearest" });
    }
    return { open, close, isOpen, changed, problem };
  }

  function createNotice(el) {
    let timer = 0;
    const hide = () => { clearTimeout(timer); el.classList.remove("show", "is-problem"); };
    return function notice(message, kind = "done", link = null) {
      clearTimeout(timer);
      const problem = kind === "problem";
      el.setAttribute("role", problem ? "alert" : "status");
      el.textContent = "";
      const text = document.createElement("span");
      text.textContent = String(message || "");
      el.append(text);
      if (link) {
        const open = document.createElement("a");
        open.href = link.href;
        open.setAttribute("download", "");
        open.textContent = link.label;
        el.append(" ", open);
      }
      if (problem) {
        const close = document.createElement("button");
        close.type = "button";
        close.className = "toast-close";
        close.setAttribute("aria-label", "Dismiss");
        close.textContent = "✕";
        close.addEventListener("click", hide);
        el.append(close);
      }
      el.classList.toggle("is-problem", problem);
      el.classList.add("show");
      if (!problem) timer = setTimeout(hide, link ? 20000 : Math.min(9000, 2600 + String(message || "").length * 45));
    };
  }

  root.EAF_UI_KIT = { same, merge3, fieldKey, createKeeper, createDialog, createNotice, labelFields };
})(typeof window !== "undefined" ? window : this);
