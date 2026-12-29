/*
 * External Auditor Framework: a working paper on screen, as the workbook it is exported to.
 *
 * Classic browser script (no modules, no build step) that attaches window.EAF_WORKBOOK:
 *   createWorkbook  a grid with column letters, row numbers, a formula bar and sheet tabs
 *   calculate       works out the formulas the engine writes, for the cells of one sheet
 *   readAmount, readDate, readTable, writeTable   what somebody types or pastes, as values
 *
 * The engine builds the workbook and says for each cell what it holds and where a typed value is kept.
 * This file draws it, moves around in it and hands over what was typed. It saves nothing itself.
 */
(function (root) {
  "use strict";

  const esc = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const letter = (col) => (col > 26 ? String.fromCharCode(64 + Math.floor((col - 1) / 26)) : "") + String.fromCharCode(65 + ((col - 1) % 26));
  const columnOf = (letters) => [...letters].reduce((sum, c) => sum * 26 + c.charCodeAt(0) - 64, 0);
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

  // ---------------------------------------------------------------- values

  /** A typed amount as a number, "" for nothing, or null when it isn't one. */
  function readAmount(text) {
    let raw = String(text ?? "").trim().replace(/[\u00a0\s]/g, "");
    if (!raw) return "";
    const negative = /^\(.*\)$/.test(raw) || /^[-\u2212]/.test(raw) || /-$/.test(raw);
    raw = raw.replace(/^\(|\)$/g, "").replace(/^[-\u2212+]|-$/g, "").replace(/^(?:R|ZAR|USD|EUR|GBP|[$\u20ac\u00a3])/i, "").replace(/^[-\u2212]/, "");
    if (/^\d{1,3}(\.\d{3})+,\d+$/.test(raw)) raw = raw.replace(/\./g, ""); // 1.234,56
    if (/^\d+,\d{1,2}$/.test(raw)) raw = raw.replace(",", ".");
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw)) raw = raw.replace(/,/g, "");
    if (!/^(\d+(\.\d*)?|\.\d+)$/.test(raw)) return null;
    return negative ? -Number(raw) : Number(raw);
  }

  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

  /** A typed date as year-month-day, "" for nothing, or null when it isn't one or could be read two ways. */
  function readDate(text) {
    const raw = String(text ?? "").trim();
    if (!raw) return "";
    let found = /^(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})$/.exec(raw), parts;
    if (found) parts = found.slice(1).map(Number);
    else if ((found = /^(\d{1,2})[-/ ]([a-z]{3,9})\.?[-/ ,]+(\d{4})$/i.exec(raw))) parts = [Number(found[3]), MONTHS.indexOf(found[2].slice(0, 3).toLowerCase()) + 1, Number(found[1])];
    else return null;
    const [year, month, day] = parts;
    const date = new Date(Date.UTC(year, month - 1, day));
    return month >= 1 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null;
  }

  /** Cells copied from a spreadsheet: rows split by lines, columns by tabs, quotes around text with either in it. */
  function readTable(text) {
    const rows = [[]];
    const source = String(text ?? "").replace(/\r\n?/g, "\n").replace(/\n$/, "");
    let cell = "", quoted = false, started = false;
    for (let at = 0; at < source.length; at += 1) {
      const c = source[at];
      if (quoted) {
        if (c === '"' && source[at + 1] === '"') { cell += '"'; at += 1; } else if (c === '"') quoted = false; else cell += c;
      } else if (c === '"' && !started) { quoted = true; started = true; } else if (c === "\t" || c === "\n") {
        rows[rows.length - 1].push(cell);
        if (c === "\n") rows.push([]);
        cell = ""; started = false;
      } else { cell += c; started = true; }
    }
    rows[rows.length - 1].push(cell);
    return rows;
  }

  const writeTable = (rows) => rows.map((row) => row.map((value) => {
    const text = String(value ?? "");
    return /["\t\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join("\t")).join("\n");

  // ---------------------------------------------------------------- formulas

  const TOKEN = /\s*("(?:[^"]|"")*"|\d+(?:\.\d+)?(?:e[-+]?\d+)?|[A-Z]{1,3}\d+(?::[A-Z]{1,3}\d+)?|[A-Z]+(?=\()|<>|<=|>=|[-+*/&=<>(),%])/giy;

  function tokens(text) {
    const out = [];
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < text.length) {
      const from = TOKEN.lastIndex, found = TOKEN.exec(text);
      if (!found) { if (!text.slice(from).trim()) break; throw new Error("formula"); }
      out.push(found[1]);
    }
    return out;
  }

  class Fault extends Error {}

  /** Works out one formula. `cell(col, row)` gives the value of another cell. */
  function evaluate(formula, cell) {
    const list = tokens(String(formula).replace(/^=/, ""));
    let at = 0;
    const peek = () => list[at], take = () => list[at++];
    const want = (token) => { if (take() !== token) throw new Error("formula"); };
    const flat = (value) => (value && value.range ? value.range : [value]);
    const single = (value) => (value && value.range ? value.range[0] : value);
    const number = (value) => {
      const one = single(value);
      if (one === null || one === undefined || one === "") return 0;
      if (typeof one === "boolean") return one ? 1 : 0;
      const parsed = typeof one === "number" ? one : Number(one);
      if (Number.isNaN(parsed)) throw new Fault("#VALUE!");
      return parsed;
    };
    const numbers = (args) => args.flatMap(flat).filter((value) => typeof value === "number");
    const words = (value) => { const one = single(value); return one === null || one === undefined ? "" : String(one); };
    const calls = {
      SUM: (args) => numbers(args).reduce((sum, value) => sum + value, 0),
      ABS: ([value]) => Math.abs(number(value)),
      N: ([value]) => (typeof single(value) === "number" ? single(value) : 0),
      ROUND: ([value, places]) => { const scale = 10 ** number(places), raw = number(value); return Math.sign(raw) * Math.round((Math.abs(raw) + 1e-9) * scale) / scale; },
      COUNT: (args) => numbers(args).length,
      COUNTA: (args) => args.flatMap(flat).filter((value) => value !== null && value !== undefined && value !== "").length,
      COUNTIF: ([range, wanted]) => flat(range).filter((value) => String(value ?? "").toLowerCase() === words(wanted).toLowerCase()).length,
      TEXT: ([value, look]) => (/%/.test(words(look)) ? `${(number(value) * 100).toFixed((/\.(0+)%/.exec(words(look)) || ["", ""])[1].length)}%` : String(number(value))),
      AVERAGE: (args) => { const all = numbers(args); if (!all.length) throw new Fault("#DIV/0!"); return all.reduce((sum, value) => sum + value, 0) / all.length; },
      MIN: (args) => Math.min(...numbers(args), Infinity) || 0,
      MAX: (args) => Math.max(...numbers(args), -Infinity) || 0,
    };
    function atom() {
      const token = take();
      if (token === undefined) throw new Error("formula");
      if (token === "(") { const value = compare(); want(")"); return value; }
      if (token === "-") return -number(atom());
      if (token === "+") return number(atom());
      if (token[0] === '"') return token.slice(1, -1).replace(/""/g, '"');
      if (/^\d/.test(token)) return Number(token);
      if (peek() === "(") {
        const name = token.toUpperCase();
        take();
        if (name === "IF") {
          const test = single(compare()); want(",");
          // Both sides are read, and only the chosen one may fail.
          const side = () => { try { return { value: compare() }; } catch (error) { if (!(error instanceof Fault)) throw error; return { error }; } };
          const from = at, yes = side(); if (yes.error) skip(from);
          let no = { value: false };
          if (peek() === ",") { take(); const start = at; no = side(); if (no.error) skip(start); }
          want(")");
          const chosen = test && test !== "" ? yes : no;
          if (chosen.error) throw chosen.error;
          return chosen.value;
        }
        const args = [];
        if (peek() !== ")") { args.push(compare()); while (peek() === ",") { take(); args.push(compare()); } }
        want(")");
        if (!calls[name]) throw new Error("formula");
        return calls[name](args);
      }
      const [from, to] = token.toUpperCase().split(":").map((ref) => /^([A-Z]+)(\d+)$/.exec(ref));
      if (!from) throw new Error("formula");
      if (!to) return cell(columnOf(from[1]), Number(from[2]));
      const range = [];
      for (let row = Number(from[2]); row <= Number(to[2]); row += 1) for (let col = columnOf(from[1]); col <= columnOf(to[1]); col += 1) range.push(cell(col, row));
      return { range };
    }
    // Moves past one argument that could not be worked out.
    function skip(from) {
      at = from;
      for (let depth = 0; at < list.length; at += 1) {
        if (list[at] === "(") depth += 1;
        else if (list[at] === ")") { if (!depth) return; depth -= 1; } else if (list[at] === "," && !depth) return;
      }
    }
    function percent() { let value = atom(); while (peek() === "%") { take(); value = number(value) / 100; } return value; }
    function product() {
      let value = percent();
      while (peek() === "*" || peek() === "/") {
        const sign = take(), other = number(percent());
        if (sign === "/" && !other) throw new Fault("#DIV/0!");
        value = sign === "*" ? number(value) * other : number(value) / other;
      }
      return value;
    }
    function sum() { let value = product(); while (peek() === "+" || peek() === "-") value = take() === "+" ? number(value) + number(product()) : number(value) - number(product()); return value; }
    function join() { let value = sum(); while (peek() === "&") { take(); value = words(value) + words(sum()); } return value; }
    function compare() {
      const left = join();
      if (!["=", "<>", "<", ">", "<=", ">="].includes(peek())) return left;
      const sign = take(), right = single(join());
      let mine = single(left) ?? "", other = right ?? "";
      if (typeof mine === "number" || typeof other === "number") { if (mine === "") mine = 0; if (other === "") other = 0; } else { mine = String(mine).toLowerCase(); other = String(other).toLowerCase(); }
      return { "=": mine === other, "<>": mine !== other, "<": mine < other, ">": mine > other, "<=": mine <= other, ">=": mine >= other }[sign];
    }
    const value = single(compare());
    if (at < list.length) throw new Error("formula");
    return typeof value === "number" ? Math.round(value * 1e8) / 1e8 : value;
  }

  /** Works out every formula on a sheet, leaving the answer in `cell.is`. */
  function calculate(sheet) {
    const held = new Map();
    sheet.rows.forEach(([number, , cells]) => { if (number) cells.forEach((cell) => held.set(`${cell.c}:${number}`, cell)); });
    const busy = new Set(), done = new Set();
    const read = (col, row) => { const cell = held.get(`${col}:${row}`); return cell ? work(cell) : null; };
    function work(cell) {
      if (cell.f === undefined) return cell.v ?? null;
      if (done.has(cell)) return cell.is;
      if (busy.has(cell)) return 0;
      busy.add(cell);
      try { cell.is = evaluate(cell.f, read); } catch (error) { cell.is = error instanceof Fault ? error.message : "#NAME?"; }
      busy.delete(cell);
      done.add(cell);
      return cell.is;
    }
    sheet.rows.forEach(([, , cells]) => cells.forEach(work));
    return { read };
  }

  function format(value, look) {
    if (typeof value !== "number") return value === null || value === undefined ? "" : typeof value === "boolean" ? String(value).toUpperCase() : String(value);
    if (look.includes("%")) return `${(value * 100).toFixed(1)}%`;
    if (look.includes("0.00")) {
      if (Math.abs(value) < 0.005) return "-";
      const text = Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return value < 0 ? `(${text})` : text;
    }
    if (look.startsWith("#,##0")) return Math.round(value).toLocaleString("en-US");
    return String(value);
  }

  // ---------------------------------------------------------------- the grid

  const GUTTER = 46, HEAD = 21, DRAW_ALL = 500;
  let serial = 0;

  /**
   * options:
   *   canEdit()                 whether anything may be typed
   *   choices(kind, edit)       { items: [[value, words]], strict } for a cell with a list, or null
   *   save(entries)             keeps [{ path, kind, value }]; returns a sentence when it refuses
   *   locked(sheet, cell)       a sentence saying where a cell that isn't typed comes from
   *   tools(sheet, cell)        [{ label, run, title }] for the row of buttons
   *   shown(sheet)              called when another sheet is opened
   *   left()                    called when a cell is no longer being typed in
   */
  function createWorkbook(options) {
    const id = `wb${serial += 1}`;
    const el = document.createElement("div");
    el.className = "wb";
    el.innerHTML = `
      <div class="wb-bar">
        <input class="wb-name" aria-label="Cell. Type a cell such as B12 to go there" autocomplete="off" spellcheck="false" />
        <span class="wb-fx" aria-hidden="true">fx</span>
        <textarea class="wb-formula" rows="1" aria-label="What is in the cell" spellcheck="true"></textarea>
      </div>
      <div class="wb-strip"><div class="wb-tools" role="toolbar" aria-label="On this sheet"></div><span class="wb-message" role="status"></span></div>
      <div class="wb-view" tabindex="0" role="grid" aria-label="Working paper" aria-describedby="${id}-help">
        <div class="wb-canvas">
          <div class="wb-letters" aria-hidden="true"><div class="wb-corner"></div></div>
          <div class="wb-body"><div class="wb-float" aria-hidden="true"></div><div class="wb-numbers" aria-hidden="true"></div><div class="wb-side" aria-hidden="true" hidden></div><div class="wb-cells" role="rowgroup"></div><div class="wb-range" hidden></div><div class="wb-cursor" hidden><span class="wb-handle"></span></div></div>
        </div>
      </div>
      <p class="wb-help" id="${id}-help">Move with the arrow keys. Type to fill in a cell, Enter to keep it, Escape to leave it as it was. Control and Page Down opens the next sheet.</p>
      <div class="wb-foot"><div class="wb-turn"><button type="button" data-turn="-1" aria-label="Earlier sheets">&#9666;</button><button type="button" data-turn="1" aria-label="Later sheets">&#9656;</button></div>
        <div class="wb-tabs" role="tablist" aria-label="Sheets"></div>
        <div class="wb-status"><span class="wb-sum"></span>
          <span class="wb-zoom"><button type="button" data-zoom="-1" aria-label="Smaller">&minus;</button><button type="button" data-zoom="0" class="wb-zoom-now" aria-label="Fit the sheet to the window"></button><button type="button" data-zoom="1" aria-label="Larger">+</button></span></div></div>
      <ul class="wb-list" role="listbox" hidden></ul>`;
    const $ = (name) => el.querySelector(`.wb-${name}`);
    const view = $("view"), cellsEl = $("cells"), numbersEl = $("numbers"), lettersEl = $("letters"), bodyEl = $("body"), floatEl = $("float"), cursorEl = $("cursor"), rangeEl = $("range"), sideEl = $("side");
    const nameEl = $("name"), formulaEl = $("formula"), listEl = $("list"), messageEl = $("message");

    let model = null, sheet = null, lay = null, zoom = 0, scale = 1;
    let sel = { r: 0, c: 1 }, end = { r: 0, c: 1 };
    let editor = null, drawn = [-1, -1], undo = [], redo = [];
    const places = new Map(); // Where each sheet was left: the cell and the scroll.
    const widened = new Map(); // Columns somebody made wider or narrower, by sheet.

    // ---- layout
    function layOut() {
      const own = widened.get(sheet.name) || {};
      const widths = sheet.widths.map((width, at) => own[at + 1] || Math.round(width * 7 + 5));
      const total = widths.reduce((sum, width) => sum + width, 0);
      const room = Math.max(300, view.clientWidth - GUTTER - 4);
      scale = zoom || clamp(room / total, 0.8, 1);
      const px = (value) => Math.round(value * scale);
      const x = [0];
      widths.forEach((width) => x.push(x[x.length - 1] + px(width)));
      const y = [0];
      sheet.rows.forEach(([, height]) => y.push(y[y.length - 1] + px((height * 96) / 72)));
      const cover = sheet.rows.map(([, , cells]) => { const map = new Map(); cells.forEach((cell) => { for (let c = cell.c; c < cell.c + (cell.w || 1); c += 1) map.set(c, cell); }); return map; });
      lay = { x, y, cover, cols: widths.length, rows: sheet.rows.length, all: sheet.rows.length <= DRAW_ALL };
      const width = x[lay.cols], height = y[lay.rows];
      $("canvas").style.width = `${GUTTER + width + 40}px`;
      bodyEl.style.height = `${height + 60}px`;
      cellsEl.style.width = `${width}px`;
      cellsEl.style.height = `${height}px`;
      lettersEl.innerHTML = `<div class="wb-corner"></div>${widths.map((_, at) => `<div class="wb-letter" data-col="${at + 1}" style="left:${GUTTER + x[at]}px;width:${x[at + 1] - x[at]}px">${letter(at + 1)}<span class="wb-grip" data-grip="${at + 1}"></span></div>`).join("")}`;
      $("zoom-now").textContent = `${Math.round(scale * 100)}%`;
      view.setAttribute("aria-rowcount", sheet.rows.length);
      view.setAttribute("aria-colcount", lay.cols);
      drawn = [-1, -1];
    }

    const cellAt = (r, c) => (lay.cover[r] ? lay.cover[r].get(c) || null : null);
    const anchor = (r, c) => { const cell = cellAt(r, c); return { r, c: cell ? cell.c : c }; };
    const valueOf = (cell) => (cell ? (cell.f !== undefined ? cell.is : cell.v) ?? null : null);

    function css(cell) {
      const [bold, italic, size, colour, fill, horizontal, vertical, , indent, look, border, underline] = model.styles[cell.s] || [];
      const right = horizontal === "right" || (!horizontal && typeof valueOf(cell) === "number");
      return { look: look || "", cls: `${border === "total" ? " is-total" : border ? " is-box" : ""}`,
        text: `${bold ? "font-weight:700;" : ""}${italic ? "font-style:italic;" : ""}font-size:${((size || 10) * 96 / 72 * scale).toFixed(2)}px;${colour ? `color:#${colour};` : ""}${fill ? `background:#${fill};` : ""}`
          + `justify-content:${horizontal === "center" ? "center;text-align:center" : right ? "flex-end;text-align:right" : "flex-start"};align-items:${vertical === "center" ? "center" : "flex-end"};${indent ? `padding-${right ? "right" : "left"}:${Math.round(3 + indent * 7 * scale)}px;` : ""}${underline ? "text-decoration:underline;" : ""}` };
    }

    function cellHtml(cell, r, extra = "") {
      const style = css(cell), left = lay.x[cell.c - 1], width = lay.x[cell.c - 1 + (cell.w || 1)] - left;
      const words = cell.r ? cell.r.map(([text, colour, raised]) => `<span style="${colour ? `color:#${colour};` : ""}">${raised ? `<sup>${esc(text)}</sup>` : esc(text)}</span>`).join("") : esc(format(valueOf(cell), style.look));
      const kind = cell.e ? " is-typed" : "";
      return `<div class="wb-cell${style.cls}${kind}${cell.l ? " is-link" : ""}${extra}" role="gridcell" id="${id}-${r}-${cell.c}" aria-colindex="${cell.c}"${cell.w ? ` aria-colspan="${cell.w}"` : ""}${cell.e ? "" : ' aria-readonly="true"'} style="left:${left}px;width:${width}px;${style.text}"><span>${words}</span></div>`;
    }

    function draw(force) {
      if (!sheet) return;
      let first = 0, last = lay.rows - 1;
      if (!lay.all) {
        const top = view.scrollTop - 500, bottom = view.scrollTop + view.clientHeight + 500;
        while (first < last && lay.y[first + 1] < top) first += 1;
        last = first;
        while (last < lay.rows - 1 && lay.y[last + 1] < bottom) last += 1;
      }
      if (force || first !== drawn[0] || last !== drawn[1]) {
        const rows = [], numbers = [];
        for (let r = first; r <= last; r += 1) {
          const [number, , cells] = sheet.rows[r];
          const top = lay.y[r], height = lay.y[r + 1] - top;
          rows.push(`<div class="wb-row${number ? "" : " is-spare"}" role="row" aria-rowindex="${r + 1}" style="top:${top}px;height:${height}px">${cells.map((cell) => cellHtml(cell, r)).join("")}</div>`);
          numbers.push(`<div class="wb-number${number ? "" : " is-spare"}" data-row="${r}" style="top:${top}px;height:${height}px"${number ? "" : ' title="Not in Excel until something is typed here"'}>${number || (cells.some((cell) => cell.e) ? "+" : "")}</div>`);
        }
        cellsEl.innerHTML = rows.join("");
        numbersEl.innerHTML = numbers.join("");
        drawn = [first, last];
      }
      drawSide(force);
      drawHeading();
      drawCursor();
    }

    // The first column stays in view on a sheet that is wider than the window.
    function drawSide(force) {
      const on = view.scrollLeft > 4 && lay.x[lay.cols] > view.clientWidth;
      const key = on ? `${sheet.name}:${drawn}:${Math.round(scale * 100)}` : "";
      sideEl.hidden = !on;
      el.classList.toggle("is-sideways", on);
      if (!on || (!force && sideEl.dataset.for === key)) return;
      sideEl.dataset.for = key;
      sideEl.style.width = `${lay.x[1]}px`;
      const rows = [];
      for (let r = drawn[0]; r <= drawn[1]; r += 1) {
        const cell = sheet.rows[r][2].find((one) => one.c === 1);
        rows.push(`<div class="wb-row" style="top:${lay.y[r]}px;height:${lay.y[r + 1] - lay.y[r]}px">${cell ? cellHtml(cell.w && model.styles[cell.s]?.[5] === "center" ? { ...cell, w: 1, v: "" } : { ...cell, w: 1 }, r, cell.w ? " is-cut" : "").replace(/ id="[^"]*"/, "").replace(' role="gridcell"', "") : ""}</div>`);
      }
      sideEl.innerHTML = rows.join("");
    }

    // The headings of the table being read stay in view, as they do for a table in Excel.
    function drawHeading() {
      const top = view.scrollTop, head = (sheet.heads || []).find(([from, , to]) => lay.y[from - 1] < top && lay.y[to] > top + 60);
      const key = head ? `${head[0]}:${Math.round(scale * 100)}:${sheet.name}` : "";
      const follow = () => [...floatEl.querySelectorAll(".is-first"), ...lettersEl.querySelectorAll('[data-col="1"]')].forEach((node) => { node.style.transform = `translateX(${el.classList.contains("is-sideways") ? view.scrollLeft : 0}px)`; });
      if (floatEl.dataset.for === key) { follow(); return; }
      floatEl.dataset.for = key;
      if (!head) { floatEl.innerHTML = ""; follow(); return; }
      let html = "";
      for (let r = head[0] - 1; r < head[1]; r += 1) {
        const offset = lay.y[r] - lay.y[head[0] - 1];
        html += `<div class="wb-row" style="top:${offset}px;height:${lay.y[r + 1] - lay.y[r]}px">${sheet.rows[r][2].map((cell) => cellHtml(cell, r, cell.c === 1 && !cell.w ? " is-first" : "").replace(/ id="[^"]*"/, "").replace(' role="gridcell"', "")).join("")}</div>`;
      }
      floatEl.innerHTML = html;
      follow();
    }

    const box = (from, to) => {
      const a = anchor(from.r, from.c), b = anchor(to.r, to.c);
      const last = cellAt(to.r, to.c), start = cellAt(from.r, from.c);
      return { r1: Math.min(a.r, b.r), r2: Math.max(a.r, b.r), c1: Math.min(a.c, b.c), c2: Math.max(a.c + (start?.w || 1), b.c + (last?.w || 1)) - 1 };
    };

    function drawCursor() {
      const area = box(sel, sel), whole = box(sel, end);
      const place = (node, { r1, r2, c1, c2 }) => { node.hidden = false; Object.assign(node.style, { left: `${GUTTER + lay.x[c1 - 1]}px`, top: `${lay.y[r1]}px`, width: `${lay.x[c2] - lay.x[c1 - 1]}px`, height: `${lay.y[r2 + 1] - lay.y[r1]}px` }); };
      place(cursorEl, area);
      const many = whole.r1 !== whole.r2 || whole.c1 !== area.c1 || whole.c2 !== area.c2;
      if (many) place(rangeEl, whole); else rangeEl.hidden = true;
      const cell = cellAt(sel.r, sel.c);
      cursorEl.classList.toggle("is-locked", !(cell && cell.e && options.canEdit()));
      lettersEl.querySelectorAll(".wb-letter").forEach((node) => node.classList.toggle("is-on", Number(node.dataset.col) >= whole.c1 && Number(node.dataset.col) <= whole.c2));
      numbersEl.querySelectorAll(".wb-number").forEach((node) => node.classList.toggle("is-on", Number(node.dataset.row) >= whole.r1 && Number(node.dataset.row) <= whole.r2));
      const active = `${id}-${area.r1}-${area.c1}`;
      if (view.getAttribute("aria-activedescendant") !== active) view.setAttribute("aria-activedescendant", active);
    }

    // ---- moving about
    function describe() {
      const cell = cellAt(sel.r, sel.c), number = sheet.rows[sel.r][0];
      nameEl.value = number ? `${letter(anchor(sel.r, sel.c).c)}${number}` : "New line";
      if (!editor) {
        formulaEl.value = cell ? (cell.f !== undefined ? cell.f : cell.e ? typedText(cell) : String(cell.v ?? "")) : "";
        formulaEl.readOnly = !(cell && cell.e && options.canEdit());
      }
      const area = box(sel, end), found = [];
      let filled = 0;
      for (let r = area.r1; r <= area.r2; r += 1) {
        const seen = new Set();
        for (let c = area.c1; c <= area.c2; c += 1) {
          const one = cellAt(r, c);
          if (!one || seen.has(one)) continue;
          seen.add(one);
          const value = valueOf(one);
          if (value !== null && value !== "") filled += 1;
          if (typeof value === "number") found.push(value);
        }
      }
      const total = found.reduce((sum, value) => sum + value, 0);
      $("sum").textContent = filled > 1 && found.length ? `Average ${format(total / found.length, "0.00")}   Count ${filled}   Sum ${format(total, "0.00")}` : "";
      drawTools();
    }

    function drawTools() {
      const cell = cellAt(sel.r, sel.c), list = options.tools(sheet, cell, sheet.rows[sel.r]) || [];
      const key = JSON.stringify(list.map((tool) => [tool.label, tool.title, tool.items && tool.items.length, tool.pressed]));
      if ($("tools").dataset.for === `${sheet.name}${key}`) { drawTools.list = list; return; }
      $("tools").dataset.for = `${sheet.name}${key}`;
      drawTools.list = list;
      const parts = sheet.parts || [];
      $("tools").innerHTML = `${parts.length > 2 ? `<label class="wb-goto"><span>Go to</span><select class="select-input" data-goto><option value="">Part of this sheet</option>${parts.map(([row, words]) => `<option value="${row - 1}">${esc(words.length > 60 ? `${words.slice(0, 58)}…` : words.charAt(0) + words.slice(1).toLowerCase())}</option>`).join("")}</select></label>` : ""}
        ${list.map((tool, at) => tool.accept ? `<label class="btn btn-sm file-button" title="${esc(tool.title || "")}">${esc(tool.label)}<input type="file" data-tool="${at}" /></label>` : `<button type="button" class="btn btn-sm" data-tool="${at}" title="${esc(tool.title || "")}">${esc(tool.label)}</button>`).join("")}`;
    }

    function reveal(r, c) {
      const area = box({ r, c }, { r, c });
      const head = floatEl.innerHTML ? floatEl.lastElementChild.offsetTop + floatEl.lastElementChild.offsetHeight : 0;
      const top = lay.y[area.r1], bottom = lay.y[area.r2 + 1], left = lay.x[area.c1 - 1], right = Math.min(lay.x[area.c2], left + view.clientWidth - GUTTER - 20);
      if (top - head < view.scrollTop) view.scrollTop = Math.max(0, top - head - 2);
      else if (bottom > view.scrollTop + view.clientHeight - HEAD - 16) view.scrollTop = Math.min(top - 2, bottom - view.clientHeight + HEAD + 18);
      if (left < view.scrollLeft + (left && lay.x[lay.cols] > view.clientWidth ? lay.x[1] : 0)) view.scrollLeft = Math.max(0, left - (left ? lay.x[1] : 0));
      else if (right > view.scrollLeft + view.clientWidth - GUTTER - 16) view.scrollLeft = right - view.clientWidth + GUTTER + 18;
    }

    function select(r, c, extend = false) {
      r = clamp(r, 0, lay.rows - 1); c = clamp(c, 1, lay.cols);
      if (extend) end = { r, c };
      else { sel = anchor(r, c); end = { ...sel }; lane = c; }
      say("");
      reveal(r, c);
      draw();
      describe();
    }

    let lane = 1; // The column being walked down, kept while passing cells that are joined across it.

    function step(down, across, extend) {
      const from = extend ? end : sel;
      let { r } = from, c = extend ? from.c : down ? lane : from.c;
      if (across > 0) c = (cellAt(r, from.c)?.c || from.c) + (cellAt(r, from.c)?.w || 1);
      else if (across < 0) c = (cellAt(r, from.c)?.c || from.c) - 1;
      r += down;
      if (c < 1 || c > lay.cols || r < 0 || r >= lay.rows) return;
      const keep = lane;
      select(r, c, extend);
      if (down) lane = keep;
    }

    // Control and an arrow key: to the last filled cell before a gap, or over the gap to the next one.
    function leap(down, across, extend) {
      const from = extend ? end : sel, filled = (r, c) => { const value = valueOf(cellAt(r, c)); return value !== null && value !== ""; };
      let { r } = from, c = down ? lane : from.c;
      const inside = () => r + down >= 0 && r + down < lay.rows && c + across >= 1 && c + across <= lay.cols;
      if (!inside()) return;
      const run = filled(r + down, c + across);
      do { r += down; c += across; } while (inside() && (run ? filled(r + down, c + across) : !filled(r, c)));
      select(r, c, extend);
    }

    // Tab and Enter while filling in go from one cell that is typed to the next.
    function nextTyped(direction) {
      let { r } = sel, c = (cellAt(r, sel.c)?.c || sel.c) + (direction > 0 ? cellAt(r, sel.c)?.w || 1 : -1);
      for (; r >= 0 && r < lay.rows; r += direction, c = direction > 0 ? 1 : lay.cols) {
        for (; c >= 1 && c <= lay.cols; c += direction) {
          const cell = cellAt(r, c);
          if (cell && cell.e && (direction > 0 ? cell.c === c : true)) { select(r, cell.c); return; }
        }
      }
    }

    // ---- typing
    const typedText = (cell) => { const raw = cell.e.t !== undefined ? cell.e.t : cell.v; return raw === null || raw === undefined ? "" : String(raw); };

    function say(text, wrong = false) {
      messageEl.textContent = text;
      messageEl.classList.toggle("is-wrong", wrong);
    }

    /** What was typed, as the value to keep, or a sentence saying what is wrong with it. */
    function understand(cell, text) {
      const { k: kind } = cell.e, raw = String(text ?? "");
      if (kind === "money" || kind === "count") {
        if (/^=/.test(raw.trim())) {
          try {
            const value = evaluate(raw.trim(), calculate(sheet).read);
            return typeof value === "number" ? { value: Math.round(value * 100) / 100 } : { problem: "That sum doesn't come to an amount." };
          } catch (_) { return { problem: "That sum can't be worked out. Check it and try again." }; }
        }
        const value = readAmount(raw);
        return value === null ? { problem: "This cell takes an amount, such as 1250.00." } : { value };
      }
      if (kind === "date") {
        const value = readDate(raw);
        return value === null ? { problem: "Type the date with the year first, for example 2025-03-01." } : { value };
      }
      if (kind === "choice" || kind === "evidence" || kind === "exception") {
        const list = options.choices(cell.e, sheet), wanted = raw.trim().toLowerCase();
        const found = list && list.items.find(([value, words]) => String(value).toLowerCase() === wanted || String(words).toLowerCase() === wanted);
        if (found) return { value: found[0] };
        return list && list.strict && wanted ? { problem: "Choose one from the list." } : { value: raw.trim() };
      }
      return { value: raw.replace(/\s+$/, "") };
    }

    /** Keeps values for a set of cells at once, so one undo takes them all back. */
    function keep(changes, remember = true) {
      const entries = [], back = [];
      for (const { cell, value, path } of changes) {
        const spot = path || cell.e.p;
        if (cell && String(typedText(cell)) === String(value ?? "") && !path) continue;
        back.push({ path: spot, kind: cell ? cell.e.k : "text", value: cell ? (cell.e.t !== undefined ? cell.e.t : cell.v ?? "") : "" });
        entries.push({ path: spot, kind: cell ? cell.e.k : "text", value });
        if (cell && !path) {
          delete cell.r;
          if (cell.f !== undefined) { delete cell.f; delete cell.is; }
          cell.v = value === "" ? null : value;
          if (cell.e.k === "choice" || cell.e.k === "exception") {
            const words = (options.choices(cell.e, sheet)?.items || []).find(([one]) => String(one) === String(value));
            if (words && words[0] !== words[1] && cell.e.k === "choice") cell.v = words[1];
          }
          cell.e.t = value;
        }
      }
      if (!entries.length) return true;
      const problem = options.save(entries, sheet);
      if (problem) { say(problem, true); return false; }
      if (remember) { undo.push({ back, entries, sheet: sheet.name }); redo = []; if (undo.length > 100) undo.shift(); }
      calculate(sheet);
      draw(true);
      describe();
      return true;
    }

    function takeBack(from, to, side) {
      const last = from.pop();
      if (!last) { say(side === "back" ? "There is nothing to undo." : "There is nothing to redo."); return; }
      if (last.sheet !== sheet.name) open(last.sheet);
      const wanted = side === "back" ? last.back : last.entries;
      const problem = options.save(wanted, sheet);
      if (problem) { say(problem, true); from.push(last); return; }
      to.push(last);
      const spots = new Map(wanted.map((entry) => [JSON.stringify(entry.path), entry.value]));
      let first = null;
      sheet.rows.forEach(([, , cells], r) => cells.forEach((cell) => {
        const key = cell.e && JSON.stringify(cell.e.p);
        if (!spots.has(key)) return;
        cell.v = spots.get(key) === "" ? null : spots.get(key); cell.e.t = spots.get(key); delete cell.r;
        first ||= { r, c: cell.c };
      }));
      calculate(sheet);
      if (first) select(first.r, first.c);
      draw(true);
      describe();
      say(side === "back" ? "Undone." : "Done again.");
    }

    function begin(text, { all = false } = {}) {
      const cell = cellAt(sel.r, sel.c);
      if (!options.canEdit()) { say(options.locked(sheet, cell, true), true); return; }
      if (!cell || !cell.e) { say(options.locked(sheet, cell, false), true); return; }
      const area = box(sel, sel), style = css(cell);
      const input = document.createElement("textarea");
      input.className = "wb-editor";
      input.setAttribute("aria-label", `${nameEl.value}`);
      input.rows = 1;
      input.value = text === undefined ? typedText(cell) : text;
      input.style.cssText = `left:${GUTTER + lay.x[area.c1 - 1]}px;top:${lay.y[area.r1]}px;width:${Math.max(lay.x[area.c2] - lay.x[area.c1 - 1], 90) + 1}px;min-height:${lay.y[area.r2 + 1] - lay.y[area.r1] + 1}px;${style.text.replace(/background:[^;]*;/, "")}`;
      bodyEl.append(input);
      editor = { input, cell, fresh: text !== undefined, at: -1 };
      const grow = () => { input.style.height = "auto"; input.style.height = `${input.scrollHeight + 2}px`; };
      input.addEventListener("input", () => { formulaEl.value = input.value; grow(); offer(); });
      input.addEventListener("keydown", editorKey);
      input.addEventListener("blur", () => { if (editor && editor.input === input && !listEl.matches(":hover")) finish(); });
      input.focus({ preventScroll: true });
      if (all) input.select(); else input.setSelectionRange(input.value.length, input.value.length);
      grow();
      offer(text === undefined);
    }

    function close() {
      if (!editor) return;
      const { input } = editor;
      editor = null;
      input.remove();
      listEl.hidden = true;
      describe();
      options.left?.();
    }

    /** Keeps what is being typed. Returns whether the cell could be left. */
    function finish() {
      if (!editor) return true;
      const { cell, input } = editor, read = understand(cell, input.value);
      if (read.problem) { say(read.problem, true); input.focus({ preventScroll: true }); return false; }
      close();
      return keep([{ cell, value: read.value }]);
    }

    function editorKey(event) {
      const { key } = event;
      const list = !listEl.hidden;
      if (key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); say(""); view.focus({ preventScroll: true }); return; }
      if (list && (key === "ArrowDown" || key === "ArrowUp")) { event.preventDefault(); mark(editor.at + (key === "ArrowDown" ? 1 : -1)); return; }
      if (key === "Enter" && event.altKey) {
        event.preventDefault();
        editor.input.setRangeText("\n", editor.input.selectionStart, editor.input.selectionEnd, "end");
        editor.input.dispatchEvent(new Event("input"));
        return;
      }
      const arrow = editor.fresh && { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[key];
      if (key !== "Enter" && key !== "Tab" && !arrow) return;
      event.preventDefault();
      if (list && editor.at >= 0) editor.input.value = listEl.children[editor.at].dataset.value;
      if (!finish()) return;
      view.focus({ preventScroll: true });
      if (key === "Tab") nextTyped(event.shiftKey ? -1 : 1);
      else if (arrow) step(...arrow, false);
      else step(event.shiftKey ? -1 : 1, 0, false);
    }

    // ---- the list under a cell
    function offer(whole = false) {
      const { cell, input } = editor, list = ["choice", "evidence", "exception"].includes(cell.e.k) ? options.choices(cell.e, sheet) : null;
      if (!list || !list.items.length) { listEl.hidden = true; return; }
      const wanted = whole ? "" : input.value.trim().toLowerCase();
      const items = list.items.filter(([value, words]) => !wanted || `${value} ${words}`.toLowerCase().includes(wanted)).slice(0, 60);
      if (!items.length) { listEl.hidden = true; editor.at = -1; return; }
      listEl.innerHTML = items.map(([value, words], at) => `<li role="option" id="${id}-o${at}" data-value="${esc(value)}">${esc(words || "Nothing")}</li>`).join("");
      const spot = input.getBoundingClientRect(), frame = el.getBoundingClientRect();
      listEl.hidden = false;
      const below = frame.bottom - spot.bottom > 180;
      Object.assign(listEl.style, { left: `${Math.min(spot.left, frame.right - 260) - frame.left}px`, minWidth: `${Math.max(spot.width, 160)}px`, top: below ? `${spot.bottom - frame.top}px` : "auto", bottom: below ? "auto" : `${frame.bottom - spot.top}px` });
      const now = items.findIndex(([value]) => String(value) === String(typedText(cell)));
      mark(whole ? now : wanted ? 0 : -1);
    }

    function mark(at) {
      const { children } = listEl;
      editor.at = at < 0 ? -1 : Math.min(at, children.length - 1);
      [...children].forEach((node, index) => node.setAttribute("aria-selected", String(index === editor.at)));
      if (editor.at >= 0) { children[editor.at].scrollIntoView({ block: "nearest" }); editor.input.setAttribute("aria-activedescendant", children[editor.at].id); }
    }

    listEl.addEventListener("mousedown", (event) => {
      const item = event.target.closest("[data-value]");
      if (!item || !editor) return;
      event.preventDefault();
      editor.input.value = item.dataset.value;
      if (finish()) { view.focus({ preventScroll: true }); }
    });

    // ---- copy, paste, clear and fill
    const area = () => box(sel, end);
    function cellsIn({ r1, r2, c1, c2 }) {
      const out = [];
      for (let r = r1; r <= r2; r += 1) {
        const row = [];
        for (let c = c1; c <= c2; c += 1) { const cell = cellAt(r, c); row.push(cell && cell.c === c ? cell : cell ? null : undefined); }
        out.push(row);
      }
      return out;
    }

    function copy(event, cut = false) {
      if (editor || document.activeElement !== view) return;
      event.preventDefault();
      const cells = cellsIn(area());
      event.clipboardData.setData("text/plain", writeTable(cells.map((row) => row.map((cell) => (cell ? valueOf(cell) ?? "" : "")))));
      if (cut) clear(); else say("Copied.");
    }

    function clear() {
      const typed = cellsIn(area()).flat().filter((cell) => cell && cell.e);
      if (!options.canEdit() || !typed.length) { say(options.locked(sheet, cellAt(sel.r, sel.c), !options.canEdit()), true); return; }
      keep(typed.map((cell) => ({ cell, value: "" })));
    }

    function paste(event) {
      if (editor || document.activeElement !== view) return;
      event.preventDefault();
      if (!options.canEdit()) { say(options.locked(sheet, null, true), true); return; }
      const table = readTable(event.clipboardData.getData("text/plain")), where = area();
      // One copied value goes into every cell chosen.
      const single = table.length === 1 && table[0].length === 1;
      const down = single ? where.r2 - where.r1 + 1 : table.length, across = single ? where.c2 - where.c1 + 1 : table[0].length;
      // Some cells here are joined across columns. A table from this workbook has gaps under them. One from elsewhere
      // doesn't, so its columns go to the cells one after the other.
      const starts = [];
      for (let c = where.c1; c <= lay.cols; c += 1) if ((cellAt(where.r1, c)?.c ?? c) === c) starts.push(c);
      const gaps = !single && table.some((row) => row.some((text, j) => text !== "" && !starts.includes(where.c1 + j)));
      const changes = [];
      let skipped = 0, wrong = "";
      for (let i = 0; i < down; i += 1) {
        for (let j = 0; j < across; j += 1) {
          const text = single ? table[0][0] : table[i][j];
          if (text === undefined) continue;
          const c = gaps ? starts[j] : where.c1 + j, cell = c ? cellAt(where.r1 + i, c) : null;
          if (!c) { if (text !== "") skipped += 1; continue; }
          const spill = beyond(where.r1, i, c);
          if (!spill && cell && cell.c !== c) { if (text !== "") skipped += 1; continue; }
          const target = spill ? spill.cell : cell && cell.e ? cell : null;
          if (!target) { if (text !== "") skipped += 1; continue; }
          const read = understand(target, text);
          if (read.problem) { skipped += 1; wrong ||= read.problem; continue; }
          changes.push(spill ? { cell: target, value: read.value, path: spill.path } : { cell: target, value: read.value });
        }
      }
      if (!changes.length) { say(wrong || options.locked(sheet, cellAt(sel.r, sel.c), false), true); return; }
      if (!keep(changes)) return;
      end = { r: Math.min(lay.rows - 1, where.r1 + down - 1), c: Math.min(lay.cols, gaps ? starts[Math.min(across, starts.length) - 1] : where.c1 + across - 1) };
      drawCursor();
      say(`Pasted ${changes.length} cell${changes.length === 1 ? "" : "s"}.${skipped ? ` ${skipped} left out${wrong ? `: ${wrong}` : ", because they are not typed here."}` : ""}`, Boolean(skipped));
    }

    // More lines pasted than the table has empty ones: the rest go on from the last empty line.
    function beyond(top, offset, c) {
      let last = -1;
      for (let r = top; r < lay.rows; r += 1) { const cell = cellAt(r, c); if (cell && cell.c === c && cell.e) last = r; else break; }
      if (last < 0 || sheet.rows[last][0]) return null;
      const cell = cellAt(last, c), at = cell.e.p.findIndex((part) => typeof part === "number");
      if (at < 0 || top + offset <= last) return null;
      return { cell, path: cell.e.p.map((part, index) => (index === at ? part + top + offset - last : part)) };
    }

    function fillDown(where) {
      const source = cellsIn({ ...where, r2: where.r1 })[0], changes = [];
      for (let r = where.r1 + 1; r <= where.r2; r += 1) {
        source.forEach((from, at) => {
          const cell = cellAt(r, where.c1 + at);
          if (from && cell && cell.c === where.c1 + at && cell.e) { const read = understand(cell, from.e ? typedText(from) : valueOf(from) ?? ""); if (!read.problem) changes.push({ cell, value: read.value }); }
        });
      }
      if (changes.length) keep(changes); else say(options.locked(sheet, cellAt(sel.r, sel.c), false), true);
    }

    el.addEventListener("copy", (event) => copy(event));
    el.addEventListener("cut", (event) => copy(event, true));
    el.addEventListener("paste", paste);

    // ---- keys and the mouse
    view.addEventListener("keydown", (event) => {
      if (event.target !== view || !sheet) return;
      const { key, shiftKey } = event, command = event.ctrlKey || event.metaKey;
      const arrow = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[key];
      const stop = () => event.preventDefault();
      if (arrow && event.altKey) { stop(); begin(); return; }
      if (arrow) { stop(); (command ? leap : step)(...arrow, shiftKey); return; }
      if (command && (key === "PageDown" || key === "PageUp")) { stop(); turn(key === "PageDown" ? 1 : -1); return; }
      if (key === "PageDown" || key === "PageUp") {
        stop();
        const by = (key === "PageDown" ? 1 : -1) * Math.max(100, view.clientHeight - 80), from = shiftKey ? end : sel;
        let r = from.r; const goal = lay.y[r] + by;
        while (r > 0 && r < lay.rows - 1 && (by > 0 ? lay.y[r] < goal : lay.y[r] > goal)) r += Math.sign(by);
        if (r === from.r) r = clamp(r + Math.sign(by), 0, lay.rows - 1);
        select(r, lane, shiftKey); return;
      }
      if (key === "Home") { stop(); select(command ? 0 : sel.r, 1, shiftKey); return; }
      if (key === "End") { stop(); select(command ? lay.rows - 1 : sel.r, lay.cols, shiftKey); return; }
      if (key === "Tab") { if (options.canEdit() && !(shiftKey && sel.r === 0)) { stop(); nextTyped(shiftKey ? -1 : 1); } return; }
      if (key === "Enter") { stop(); const cell = cellAt(sel.r, sel.c); if (cell && cell.l && !cell.e) open(cell.l); else step(shiftKey ? -1 : 1, 0, false); return; }
      if (key === "F2") { stop(); begin(); return; }
      if (key === "Delete" || key === "Backspace") { stop(); clear(); return; }
      if (command) {
        const low = key.toLowerCase();
        if (low === "z") { stop(); if (shiftKey) takeBack(redo, undo, "again"); else takeBack(undo, redo, "back"); } else if (low === "y") { stop(); takeBack(redo, undo, "again"); } else if (low === "a") { stop(); sel = { r: 0, c: 1 }; end = { r: lay.rows - 1, c: lay.cols }; drawCursor(); describe(); } else if (low === "d") {
          stop();
          const where = area();
          fillDown(where.r1 === where.r2 && where.r1 > 0 ? { ...where, r1: where.r1 - 1 } : where);
        }
        return;
      }
      if (key.length === 1 && !event.altKey) { stop(); begin(key); }
    });

    const spotOf = (event) => {
      const frame = bodyEl.getBoundingClientRect(), x = event.clientX - frame.left - GUTTER, y = event.clientY - frame.top;
      let r = 0, c = 1;
      while (r < lay.rows - 1 && lay.y[r + 1] <= y) r += 1;
      while (c < lay.cols && lay.x[c] <= x) c += 1;
      return { r, c };
    };

    let drag = null;
    el.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !sheet) return;
      const grip = event.target.closest("[data-grip]"), head = event.target.closest(".wb-letter"), side = event.target.closest(".wb-number");
      if (event.target.closest(".wb-editor, .wb-list")) return;
      if (grip) {
        const col = Number(grip.dataset.grip);
        drag = { kind: "width", col, from: event.clientX, width: (lay.x[col] - lay.x[col - 1]) / scale };
      } else if (event.target.closest(".wb-body, .wb-letters")) {
        if (editor && !finish()) { event.preventDefault(); return; }
        if (head) { sel = anchor(0, Number(head.dataset.col)); end = { r: lay.rows - 1, c: Number(head.dataset.col) }; drawCursor(); describe(); } else if (side) { const r = Number(side.dataset.row); sel = anchor(r, 1); end = { r, c: lay.cols }; drawCursor(); describe(); } else if (event.target.closest(".wb-handle")) drag = { kind: "fill", from: area() };
        else if (event.target.closest(".wb-float, .wb-side")) return;
        else {
          const { r, c } = spotOf(event);
          select(r, c, event.shiftKey);
          drag = { kind: "range" };
          const cell = cellAt(r, c);
          if (cell && cell.l && !event.shiftKey && event.target.closest(".is-link > span")) drag = { kind: "link", to: cell.l };
        }
      } else return;
      event.preventDefault();
      view.focus({ preventScroll: true });
      if (drag) el.setPointerCapture(event.pointerId);
    });
    el.addEventListener("pointermove", (event) => {
      if (!drag) return;
      if (drag.kind === "width") {
        widened.set(sheet.name, { ...(widened.get(sheet.name) || {}), [drag.col]: Math.max(24, Math.round(drag.width + (event.clientX - drag.from) / scale)) });
        layOut(); draw(true);
      } else if (drag.kind !== "link") {
        const { r, c } = spotOf(event);
        if (drag.kind === "fill") { end = { r: Math.max(drag.from.r1, r), c: drag.from.c2 }; drawCursor(); } else if (r !== end.r || c !== end.c) { end = { r, c }; reveal(r, c); draw(); describe(); }
      }
    });
    el.addEventListener("pointerup", () => {
      const done = drag;
      drag = null;
      if (done?.kind === "fill") { const where = area(); if (where.r2 > where.r1) fillDown(where); } else if (done?.kind === "link") open(done.to);
    });
    view.addEventListener("dblclick", (event) => { if (event.target.closest(".wb-cells, .wb-cursor, .wb-range")) begin(); });
    let waiting = 0;
    view.addEventListener("scroll", () => { if (!waiting) waiting = requestAnimationFrame(() => { waiting = 0; draw(); }); });

    nameEl.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      const found = /^\s*([a-z]{1,2})(\d+)\s*$/i.exec(nameEl.value), r = found ? sheet.rows.findIndex(([number]) => number === Number(found[2])) : -1;
      if (r >= 0) { select(r, columnOf(found[1].toUpperCase())); view.focus({ preventScroll: true }); } else { describe(); say("Type a cell such as B12.", true); }
    });
    nameEl.addEventListener("focus", () => nameEl.select());
    nameEl.addEventListener("blur", () => sheet && describe());
    formulaEl.addEventListener("focus", () => { formulaEl.dataset.was = formulaEl.value; });
    formulaEl.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { formulaEl.value = formulaEl.dataset.was; view.focus({ preventScroll: true }); }
      if (event.key === "Enter" && !event.altKey) { event.preventDefault(); if (fromBar()) { view.focus({ preventScroll: true }); step(1, 0, false); } }
    });
    formulaEl.addEventListener("blur", () => fromBar());
    function fromBar() {
      const cell = cellAt(sel.r, sel.c);
      if (formulaEl.readOnly || editor || !cell || !cell.e || formulaEl.value === formulaEl.dataset.was) return true;
      const read = understand(cell, formulaEl.value);
      if (read.problem) { say(read.problem, true); formulaEl.value = formulaEl.dataset.was; return false; }
      formulaEl.dataset.was = formulaEl.value;
      return keep([{ cell, value: read.value }]);
    }

    // ---- sheets
    function drawTabs() {
      $("tabs").innerHTML = model.sheets.map((one) => `<button type="button" role="tab" class="wb-tab${one.blank ? " is-blank" : ""}" aria-selected="${one === sheet}" tabindex="${one === sheet ? 0 : -1}" data-sheet="${esc(one.name)}"${one.blank ? ' title="Nothing is recorded here yet, so Excel does not get this sheet"' : ""}>${esc(one.name)}</button>`).join("");
      const now = $("tabs").querySelector('[aria-selected="true"]');
      if (now) { const strip = $("tabs"), left = now.offsetLeft - strip.offsetLeft; if (left < strip.scrollLeft) strip.scrollLeft = left - 20; else if (left + now.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = left + now.offsetWidth - strip.clientWidth + 20; }
    }

    function remember() { if (sheet) places.set(sheet.name, { sel, end, top: view.scrollTop, left: view.scrollLeft }); }

    function open(name, { quiet = false } = {}) {
      const next = model.sheets.find((one) => one.name === name || (one.key && one.key === name));
      if (!next) return false;
      if (editor && !finish()) return false;
      if (next !== sheet) remember();
      sheet = next;
      if (!sheet.ready) { calculate(sheet); sheet.ready = true; }
      const left = places.get(sheet.name);
      layOut();
      sel = left ? { r: clamp(left.sel.r, 0, lay.rows - 1), c: clamp(left.sel.c, 1, lay.cols) } : { r: 0, c: 1 };
      end = left ? { r: clamp(left.end.r, 0, lay.rows - 1), c: clamp(left.end.c, 1, lay.cols) } : { ...sel };
      lane = sel.c;
      view.scrollTop = left ? left.top : 0; view.scrollLeft = left ? left.left : 0;
      view.setAttribute("aria-label", sheet.name);
      drawTabs();
      floatEl.dataset.for = "";
      draw(true);
      describe();
      if (!quiet) { say(""); options.shown(sheet); }
      return true;
    }

    function turn(by) {
      const next = model.sheets[model.sheets.indexOf(sheet) + by];
      if (next) { open(next.name); view.focus({ preventScroll: true }); }
    }

    el.addEventListener("click", (event) => {
      const tab = event.target.closest("[data-sheet]"), by = event.target.closest("[data-turn]"), size = event.target.closest("[data-zoom]"), tool = event.target.closest("button[data-tool]");
      if (tab) { open(tab.dataset.sheet); view.focus({ preventScroll: true }); }
      if (by) $("tabs").scrollLeft += Number(by.dataset.turn) * 260;
      if (size) { const way = Number(size.dataset.zoom); zoom = way ? clamp(Math.round((scale + way * 0.1) * 10) / 10, 0.5, 2) : 0; layOut(); floatEl.dataset.for = ""; draw(true); }
      if (tool) { const run = drawTools.list[Number(tool.dataset.tool)]?.run; if (run && (!editor || finish())) run(); }
    });
    $("tabs").addEventListener("keydown", (event) => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!by) return;
      event.preventDefault();
      const next = model.sheets[model.sheets.indexOf(sheet) + by];
      if (next && open(next.name)) $("tabs").querySelector('[aria-selected="true"]').focus();
    });
    $("tools").addEventListener("change", (event) => {
      if (event.target.matches("[data-goto]") && event.target.value !== "") {
        const r = Number(event.target.value);
        event.target.value = "";
        select(r, 1);
        view.scrollTop = lay.y[r];
        view.focus({ preventScroll: true });
      }
      const file = event.target.matches("input[type=file][data-tool]") && event.target.files[0];
      if (file) { drawTools.list[Number(event.target.dataset.tool)]?.run(file); event.target.value = ""; }
    });
    const watch = typeof ResizeObserver === "function" ? new ResizeObserver(() => { if (sheet && !editor && view.clientWidth) { layOut(); floatEl.dataset.for = ""; draw(true); } }) : null;
    watch?.observe(view);

    return {
      el,
      open,
      say,
      sheet: () => sheet,
      sheets: () => (model ? model.sheets : []),
      busy: () => Boolean(editor),
      finish,
      focus: () => view.focus({ preventScroll: true }),
      chosen: () => (sheet ? cellAt(sel.r, sel.c) : null),
      /** Puts a value in the chosen cell, as typing it would. */
      put(value) { const cell = cellAt(sel.r, sel.c); return Boolean(cell && cell.e) && keep([{ cell, value }]); },
      /** Goes to the cell where something is kept. */
      find(test) {
        for (const one of model.sheets) for (const [r, [, , cells]] of one.rows.entries()) for (const cell of cells) if (cell.e && test(cell.e, one, cell)) { open(one.name); select(r, cell.c); return true; }
        return false;
      },
      /** A newer version of the workbook. The sheet, the cell and the scroll stay where they are. */
      load(next, name) {
        const now = sheet && (name || sheet.name), spot = sheet && cellAt(sel.r, sel.c)?.e, was = spot && JSON.stringify(spot.p), row = sel.r;
        remember();
        model = next;
        model.sheets.forEach((one) => { one.ready = false; });
        const same = sheet && model.sheets.find((one) => one.name === now || one.key === now && now);
        sheet = null;
        open(same ? same.name : name && model.sheets.some((one) => one.name === name || one.key === name) ? name : model.sheets[0].name, { quiet: true });
        if (was && !name) {
          // The line may have moved because one was added above it.
          const r = sheet.rows.findIndex(([, , cells]) => cells.some((cell) => cell.e && JSON.stringify(cell.e.p) === was));
          if (r >= 0 && r !== row) { sel = { r, c: sel.c }; end = { ...sel }; drawCursor(); describe(); }
        }
      },
      /** After the element was taken out of the page and put back. */
      back() { if (!sheet) return; const left = places.get(sheet.name); layOut(); if (left) { view.scrollTop = left.top; view.scrollLeft = left.left; } floatEl.dataset.for = ""; draw(true); },
      leave: remember,
      /** Another paper is coming: where this one was left no longer matters. */
      forget() { sheet = null; model = null; undo = []; redo = []; places.clear(); widened.clear(); },
    };
  }

  root.EAF_WORKBOOK = { createWorkbook, calculate, evaluate, format, readAmount, readDate, readTable, writeTable };
})(typeof window !== "undefined" ? window : globalThis);
