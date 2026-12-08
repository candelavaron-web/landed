/* =========================================================
   Landed — back office.
   Only a staff account gets in, and the gate is the database:
   every policy enforced here is enforced there too.
   ========================================================= */
(function () {
  "use strict";

  var DB = window.LANDED;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  };

  var DRAFT_KEY = "landed-office-draft";

  var state = {
    user: null, profile: null,
    tasks: [], tips: [], people: [], stats: {}, log: [],
    editing: null, validRows: [], previewOn: false
  };

  /* ---------- small helpers ---------- */
  var toastTimer;
  function toast(msg, isError) {
    var el = $("toast");
    el.textContent = msg;
    el.classList.toggle("error", Boolean(isError));
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, isError ? 6000 : 3200);
  }
  function fail(e) { toast((e && (e.message || e.error_description)) || "Something went wrong.", true); }

  function when(iso) {
    if (!iso) return "—";
    return new Date(iso).toLocaleString("en-GB",
      { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  }
  function day(d) {
    if (!d) return "—";
    var p = String(d).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2])
      .toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }
  function today() { return new Date().toISOString().slice(0, 10); }

  /* The five answers, as the editor offers them. Keeping this next to the
     questions in db.js is what stops the rules and the form drifting apart. */
  function audienceOptions() {
    var out = [{ value: "", label: "Everyone" }];
    DB.QUESTIONS.forEach(function (q) {
      if (q.type !== "choice") return;
      q.options.forEach(function (o) {
        out.push({ value: q.key + ":" + o.value, label: o.en + " (" + q.key + ")" });
      });
    });
    return out;
  }
  function audienceToText(a) {
    if (!a || !Object.keys(a).length) return "everyone";
    return Object.keys(a).map(function (k) { return k + ": " + a[k].join(" / "); }).join(" · ");
  }
  function audienceToValue(a) {
    if (!a || !Object.keys(a).length) return "";
    var k = Object.keys(a)[0];
    return k + ":" + a[k][0];
  }
  function valueToAudience(v) {
    if (!v) return {};
    var p = v.split(":");
    var o = {}; o[p[0]] = [p[1]];
    return o;
  }

  function show(which) {
    ["gate", "denied", "office"].forEach(function (k) { $(k).hidden = k !== which; });
  }

  if (!DB.ready) { show("gate"); toast("The database is not configured.", true); return; }

  /* =========================================================
     1. The gate
     ========================================================= */
  var EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18M10.6 10.6a3 3 0 0 0 4.2 4.2M9.4 5.3A9.8 9.8 0 0 1 12 5c6.4 0 10 6 10 6a17.6 17.6 0 0 1-3.5 4.1M6.2 7.2A17.4 17.4 0 0 0 2 11s3.6 6 10 6a9.7 9.7 0 0 0 3.2-.5"/></svg>';

  $("g-reveal").innerHTML = EYE;
  $("g-reveal").addEventListener("click", function () {
    var i = $("g-pass"), on = i.type === "password";
    i.type = on ? "text" : "password";
    this.innerHTML = on ? EYE_OFF : EYE;
    this.setAttribute("aria-pressed", String(on));
    i.focus();
  });

  var gateMode = "signin";
  function setGateMode(m) {
    gateMode = m;
    var reset = m === "reset";
    $("g-pass-field").hidden = reset;
    $("g-pass").required = !reset;
    $("gate-title").textContent = reset ? "Reset your password" : "Office sign-in";
    $("gate-note").textContent = reset
      ? "We send a link to this address. Open it and you can choose a new password."
      : "This area is for the international office. Students and senior students never see it.";
    $("gate-submit").textContent = reset ? "Send the link" : "Sign in";
    $("forgot").hidden = reset;
    $("back-to-signin").hidden = !reset;
  }
  $("forgot").addEventListener("click", function () { setGateMode("reset"); });
  $("back-to-signin").addEventListener("click", function () { setGateMode("signin"); });

  $("gate-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var email = $("g-email").value.trim();
    var btn = $("gate-submit");
    btn.disabled = true;
    if (gateMode === "reset") {
      DB.resetPassword(email).then(function (r) {
        btn.disabled = false;
        if (r.error) return fail(r.error);
        toast("Sent. Open the link in that inbox to choose a new password.");
        setGateMode("signin");
      });
      return;
    }
    DB.signIn(email, $("g-pass").value).then(function (r) {
      btn.disabled = false;
      if (r.error) fail(r.error);
    });
  });

  $("sign-out").addEventListener("click", function () {
    DB.signOut().then(function () { location.reload(); });
  });

  function applySession(session) {
    state.user = session ? session.user : null;
    if (!state.user) {
      show("gate"); $("who").hidden = true; $("sign-out").hidden = true;
      return;
    }
    DB.myProfile(state.user.id).then(function (res) {
      state.profile = res.data;
      var role = state.profile ? state.profile.role : "student";
      $("who").hidden = false;
      $("who").textContent = (state.profile && state.profile.display_name) || state.user.email;
      $("sign-out").hidden = false;
      if (role !== "staff") {
        $("denied-role").textContent = role;
        return show("denied");
      }
      show("office");
      loadAll();
    });
  }

  function loadAll() {
    loadTasks().then(loadCohort);
    loadTips();
    loadPeople();
    loadLog();
  }

  function paintKpis() {
    var pub = state.tasks.filter(function (t) { return t.status === "published"; }).length;
    var nat = state.tasks.filter(function (t) { return t.scope === "national"; }).length;
    var pending = state.tips.filter(function (t) { return t.status === "pending"; }).length;
    var students = state.people.filter(function (p) { return p.role === "student"; }).length;
    $("kpis").innerHTML = [
      [pub, "Steps published"],
      [nat + " / " + state.tasks.length, "National law"],
      [pending, "Tips waiting"],
      [students, "Students registered"]
    ].map(function (p) {
      return '<div class="stat"><span class="stat-num">' + p[0] +
        '</span><span class="stat-label">' + p[1] + "</span></div>";
    }).join("");
  }

  /* =========================================================
     2. Steps — the content the office owns
     ========================================================= */
  function fillSelects() {
    $("f-category").innerHTML = DB.CATEGORIES.map(function (c) {
      return '<option value="' + c + '">' + c + "</option>";
    }).join("");
    $("s-category").innerHTML = '<option value="">All categories</option>' +
      DB.CATEGORIES.map(function (c) { return '<option value="' + c + '">' + c + "</option>"; }).join("");
    $("f-audience").innerHTML = audienceOptions().map(function (o) {
      return '<option value="' + o.value + '">' + esc(o.label) + "</option>";
    }).join("");
  }

  function fillRequires() {
    var current = $("f-requires").value;
    $("f-requires").innerHTML = '<option value="">Nothing — it can be done straight away</option>' +
      state.tasks
        .filter(function (t) { return !state.editing || t.code !== state.editing.code; })
        .map(function (t) {
          return '<option value="' + esc(t.code) + '">' + esc(t.title_en) + "</option>";
        }).join("");
    $("f-requires").value = current;
  }

  function loadTasks() {
    return DB.listTasks().then(function (res) {
      if (res.error) { fail(res.error); return; }
      state.tasks = res.data || [];
      fillRequires();
      renderSteps();
      paintKpis();
    });
  }

  function filteredSteps() {
    var q = $("s-search").value.trim().toLowerCase();
    var cat = $("s-category").value, sc = $("s-scope").value, st = $("s-status").value;
    return state.tasks.filter(function (t) {
      if (cat && t.category !== cat) return false;
      if (sc && t.scope !== sc) return false;
      if (st && t.status !== st) return false;
      if (!q) return true;
      return [t.title_en, t.title_zh, t.body_en, t.body_zh, t.code]
        .join(" ").toLowerCase().indexOf(q) !== -1;
    });
  }

  function renderSteps() {
    var rows = filteredSteps();
    $("steps-count").textContent = rows.length === state.tasks.length
      ? state.tasks.length + " steps"
      : rows.length + " of " + state.tasks.length + " steps";

    $("steps-rows").innerHTML = rows.length ? rows.map(function (t, i) {
      var req = t.requires_task
        ? state.tasks.filter(function (x) { return x.code === t.requires_task; })[0]
        : null;
      return '<tr data-id="' + t.id + '">' +
        '<td class="order-cell">' +
          '<button class="icon-btn" type="button" data-up ' + (i === 0 ? "disabled" : "") + ' aria-label="Move up">↑</button>' +
          '<button class="icon-btn" type="button" data-down ' + (i === rows.length - 1 ? "disabled" : "") + ' aria-label="Move down">↓</button>' +
        "</td>" +
        "<td><strong>" + esc(t.title_en) + "</strong><br>" +
          '<span class="muted small">' + esc(t.title_zh) + "</span>" +
          (req ? '<br><span class="muted small">after “' + esc(req.title_en) + "”</span>" : "") + "</td>" +
        "<td>" + esc(t.category) + "</td>" +
        '<td><span class="chip ' + (t.scope === "national" ? "green" : "amber") + '">' +
          (t.scope === "national" ? "national" : "Fu Jen") + "</span></td>" +
        "<td>day " + t.due_offset_days + (t.is_legal ? '<br><span class="chip red">legal</span>' : "") + "</td>" +
        '<td class="small">' + esc(audienceToText(t.audience)) + "</td>" +
        '<td class="small">' + day(t.verified_on) + "</td>" +
        '<td><span class="chip ' + (t.status === "published" ? "green" : "grey") + '">' + t.status + "</span></td>" +
        '<td class="row-actions">' +
          '<button class="btn btn-outline btn-sm" type="button" data-edit>Edit</button>' +
          '<button class="icon-btn danger" type="button" data-del aria-label="Delete">&times;</button>' +
        "</td></tr>";
    }).join("") : '<tr><td colspan="9"><p class="empty">Nothing matches those filters.</p></td></tr>';

    $("steps-rows").querySelectorAll("tr[data-id]").forEach(function (tr) {
      var id = tr.getAttribute("data-id");
      var task = state.tasks.filter(function (x) { return x.id === id; })[0];
      tr.querySelector("[data-edit]").addEventListener("click", function () { startEdit(task); });
      tr.querySelector("[data-del]").addEventListener("click", function () { removeStep(task); });
      var up = tr.querySelector("[data-up]"), down = tr.querySelector("[data-down]");
      if (up) up.addEventListener("click", function () { move(task, -1); });
      if (down) down.addEventListener("click", function () { move(task, 1); });
    });
  }

  // Reordering swaps the sort_order of two neighbours, so the order is data,
  // not the accident of when a step was typed in.
  function move(task, delta) {
    var ordered = state.tasks.slice().sort(function (a, b) { return a.sort_order - b.sort_order; });
    var i = ordered.findIndex(function (t) { return t.id === task.id; });
    var j = i + delta;
    if (j < 0 || j >= ordered.length) return;
    var a = ordered[i], b = ordered[j];
    DB.saveOrder([
      { id: a.id, sort_order: b.sort_order },
      { id: b.id, sort_order: a.sort_order }
    ]).then(function () {
      toast("Order saved.");
      loadTasks();
    }).catch(fail);
  }

  function removeStep(task) {
    if (!confirm("Delete “" + task.title_en + "”?\n\n" +
      "Students who already have it on their checklist lose that row. " +
      "If you only want to stop showing it to new students, set it to draft instead.")) return;
    DB.deleteTask(task.id).then(function (res) {
      if (res.error) return fail(res.error);
      toast("Step deleted. The log keeps the record.");
      loadTasks(); loadLog();
    });
  }

  /* ---------- the editor ---------- */
  function readForm() {
    return {
      title_en: $("f-title-en").value.trim(),
      title_zh: $("f-title-zh").value.trim(),
      body_en: $("f-body-en").value.trim() || null,
      body_zh: $("f-body-zh").value.trim() || null,
      bring_en: $("f-bring-en").value.trim() || null,
      bring_zh: $("f-bring-zh").value.trim() || null,
      category: $("f-category").value,
      scope: $("f-scope").value,
      status: $("f-status").value,
      due_offset_days: parseInt($("f-offset").value, 10) || 0,
      requires_task: $("f-requires").value || null,
      audience: valueToAudience($("f-audience").value),
      is_legal: $("f-legal").checked
    };
  }

  function writeForm(t) {
    $("f-title-en").value = t.title_en || "";
    $("f-title-zh").value = t.title_zh || "";
    $("f-body-en").value = t.body_en || "";
    $("f-body-zh").value = t.body_zh || "";
    $("f-bring-en").value = t.bring_en || "";
    $("f-bring-zh").value = t.bring_zh || "";
    $("f-category").value = t.category || DB.CATEGORIES[0];
    $("f-scope").value = t.scope || "campus";
    $("f-status").value = t.status || "published";
    $("f-offset").value = t.due_offset_days != null ? t.due_offset_days : 7;
    fillRequires();
    $("f-requires").value = t.requires_task || "";
    $("f-audience").value = audienceToValue(t.audience);
    $("f-legal").checked = Boolean(t.is_legal);
  }

  function startEdit(t) {
    state.editing = t;
    writeForm(t);
    $("editor-title").textContent = "Edit: " + t.title_en;
    $("editor-reset").hidden = false;
    $("step-save").textContent = "Save and mark checked today";
    clearDraft();
    renderPreview();
    $("step-form").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function resetEditor() {
    state.editing = null;
    $("step-form").reset();
    $("f-offset").value = 7;
    fillRequires();
    $("editor-title").textContent = "Add a step";
    $("editor-reset").hidden = true;
    $("step-save").textContent = "Publish this step";
    clearDraft();
    renderPreview();
  }
  $("editor-reset").addEventListener("click", resetEditor);

  /* Draft autosave: the office writes long bilingual text, and a reload
     should not throw it away. */
  var draftTimer;
  function saveDraft() {
    if (state.editing) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(function () {
      var d = readForm();
      if (!d.title_en && !d.title_zh && !d.body_en && !d.body_zh) return clearDraft();
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch (e) { /* ignore */ }
      $("draft-note").hidden = false;
    }, 600);
  }
  function clearDraft() {
    try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ }
    $("draft-note").hidden = true;
  }
  function restoreDraft() {
    var raw = null;
    try { raw = localStorage.getItem(DRAFT_KEY); } catch (e) { /* ignore */ }
    if (!raw) return;
    try {
      writeForm(JSON.parse(raw));
      $("draft-note").hidden = false;
      toast("Unfinished step restored.");
    } catch (e) { clearDraft(); }
  }

  $("step-form").addEventListener("input", function () { saveDraft(); renderPreview(); });
  $("step-form").addEventListener("change", function () { saveDraft(); renderPreview(); });

  /* Preview: the same card the student sees, so nobody publishes blind. */
  $("preview-toggle").addEventListener("click", function () {
    state.previewOn = !state.previewOn;
    this.textContent = state.previewOn ? "Hide the preview" : "Preview as a student";
    renderPreview();
  });

  function renderPreview() {
    var box = $("preview");
    box.hidden = !state.previewOn;
    if (!state.previewOn) return;
    var d = readForm();
    var req = d.requires_task
      ? state.tasks.filter(function (t) { return t.code === d.requires_task; })[0]
      : null;
    box.innerHTML =
      '<div class="preview-card">' +
        '<p class="small muted" style="margin:0 0 10px">What a student sees</p>' +
        '<div class="detail-head">' +
          '<span class="chip grey">' + esc(d.category) + "</span>" +
          '<span class="chip ' + (d.scope === "national" ? "green" : "amber") + '">' +
            (d.scope === "national" ? "national law" : "Fu Jen") + "</span>" +
          (d.is_legal ? '<span class="chip red">legal deadline</span>' : "") +
          '<span class="chip amber">day ' + d.due_offset_days + " after landing</span>" +
        "</div>" +
        "<h3 style=\"margin:8px 0 2px\">" + (esc(d.title_en) || "<span class='muted'>No English title yet</span>") + "</h3>" +
        '<p class="muted" style="margin:0 0 8px">' + (esc(d.title_zh) || "尚未填寫中文標題") + "</p>" +
        "<p>" + esc(d.body_en || "") + "</p>" +
        (d.bring_en ? '<div class="bring"><h4>Take with you</h4><p>' + esc(d.bring_en) + "</p></div>" : "") +
        (req ? '<p class="locked-note">Grey until “' + esc(req.title_en) + "” is done.</p>" : "") +
        '<p class="verified">Last checked by the office on ' + day(today()) + "</p>" +
      "</div>";
  }

  $("step-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var row = readForm();

    if (row.status === "published" && (!row.title_en || !row.title_zh)) {
      return toast("A published step needs both languages. Save it as a draft, or write the other side.", true);
    }
    if (state.editing && row.requires_task === state.editing.code) {
      return toast("A step cannot wait for itself.", true);
    }

    row.verified_on = today();
    var btn = $("step-save");
    btn.disabled = true;

    var work = state.editing
      ? DB.updateTask(state.editing.id, row)
      : DB.createTask(Object.assign({ code: slug(row.title_en), sort_order: nextOrder() }, row));

    work.then(function (res) {
      btn.disabled = false;
      if (res.error) return fail(res.error);
      toast(state.editing
        ? "Saved. Students see it now, with today as the checked date."
        : "Published. It is on the list from now on.");
      resetEditor();
      loadTasks(); loadLog();
    });
  });

  function nextOrder() {
    return state.tasks.reduce(function (m, t) { return Math.max(m, t.sort_order); }, 0) + 10;
  }
  function slug(s) {
    return ((s || "step").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) ||
      "step") + "-" + Math.random().toString(36).slice(2, 5);
  }

  /* ---------- filters ---------- */
  ["s-search", "s-category", "s-scope", "s-status"].forEach(function (id) {
    $(id).addEventListener("input", renderSteps);
    $(id).addEventListener("change", renderSteps);
  });
  $("s-clear").addEventListener("click", function () {
    $("s-search").value = ""; $("s-category").value = "";
    $("s-scope").value = ""; $("s-status").value = "";
    renderSteps();
  });

  /* =========================================================
     3. CSV — the same shape as the alumni import from class
     ========================================================= */
  var CSV_COLS = ["code", "title_en", "title_zh", "body_en", "body_zh", "bring_en", "bring_zh",
                  "category", "scope", "due_offset_days", "is_legal", "requires_task",
                  "audience", "status"];

  function parseCSV(text) {
    text = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
    var rows = [], row = [], value = "", quoted = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (quoted) {
        if (c === '"') { if (text[i + 1] === '"') { value += '"'; i++; } else quoted = false; }
        else value += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") { row.push(value); value = ""; }
      else if (c === "\n") { row.push(value); rows.push(row); row = []; value = ""; }
      else value += c;
    }
    if (value !== "" || row.length) { row.push(value); rows.push(row); }
    return rows;
  }

  function toCSV(rows, cols) {
    var cell = function (v) {
      v = v == null ? "" : String(v);
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
    return "﻿" + [cols.join(",")].concat(rows.map(function (r) {
      return cols.map(function (c) { return cell(r[c]); }).join(",");
    })).join("\n");
  }

  function download(name, content) {
    var blob = new Blob([content], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  var BOOL_TRUE = ["true", "yes", "y", "1"], BOOL_FALSE = ["false", "no", "n", "0", ""];

  // Nothing is written until the report is clean. The point is not to stop
  // mistakes reaching the screen; it is to stop them reaching the database.
  function validateCSV(text) {
    var rows = parseCSV(text);
    var report = { errors: [], warnings: [], valid: [], total: 0, updates: 0, inserts: 0 };
    if (!rows.length) { report.errors.push("The file is empty."); return report; }

    var header = rows[0].map(function (h) { return h.trim().toLowerCase(); });
    var unknown = header.filter(function (h) { return h && CSV_COLS.indexOf(h) === -1; });
    if (unknown.length) report.errors.push("Columns we do not know: " + unknown.join(", ") + ".");
    ["title_en", "title_zh"].forEach(function (c) {
      if (header.indexOf(c) === -1) report.errors.push("The required column " + c + " is missing.");
    });
    if (report.errors.length) return report;

    var known = {}, codesInFile = {};
    state.tasks.forEach(function (t) { known[t.code] = true; });

    rows.slice(1).forEach(function (cells, index) {
      var line = index + 2;
      if (cells.every(function (c) { return !c.trim(); })) {
        report.warnings.push("Line " + line + ": empty row, skipped.");
        return;
      }
      report.total++;

      var row = {};
      header.forEach(function (key, i) {
        if (!key) return;
        var v = (cells[i] == null ? "" : cells[i]).trim();
        row[key] = v === "" ? null : v;
      });

      if (!row.title_en || !row.title_zh) {
        report.errors.push("Line " + line + ": a step needs a title in both languages.");
        return;
      }

      if (row.category) {
        var cat = DB.CATEGORIES.filter(function (c) {
          return c.toLowerCase() === String(row.category).toLowerCase();
        })[0];
        if (!cat) {
          report.errors.push("Line " + line + ': category "' + row.category +
            '" does not exist (use ' + DB.CATEGORIES.join(", ") + ").");
          return;
        }
        row.category = cat;
      } else row.category = "Settling in";

      if (row.scope) {
        row.scope = String(row.scope).toLowerCase();
        if (["national", "campus"].indexOf(row.scope) === -1) {
          report.errors.push("Line " + line + ": scope must be national or campus.");
          return;
        }
      } else row.scope = "campus";

      if (row.status) {
        row.status = String(row.status).toLowerCase();
        if (["published", "draft"].indexOf(row.status) === -1) {
          report.errors.push("Line " + line + ": status must be published or draft.");
          return;
        }
      } else row.status = "published";

      var off = row.due_offset_days == null ? 7 : parseInt(row.due_offset_days, 10);
      if (isNaN(off) || off < 0 || off > 365) {
        report.errors.push("Line " + line + ": due_offset_days must be a number between 0 and 365.");
        return;
      }
      row.due_offset_days = off;

      var legal = String(row.is_legal == null ? "" : row.is_legal).toLowerCase();
      if (BOOL_TRUE.indexOf(legal) !== -1) row.is_legal = true;
      else if (BOOL_FALSE.indexOf(legal) !== -1) row.is_legal = false;
      else { report.errors.push("Line " + line + ": is_legal must be yes or no."); return; }

      if (row.audience) {
        var parts = String(row.audience).split(":");
        var allowed = audienceOptions().map(function (o) { return o.value; });
        if (parts.length !== 2 || allowed.indexOf(parts[0] + ":" + parts[1]) === -1) {
          report.errors.push("Line " + line + ': audience "' + row.audience +
            '" is not one we can match. Use for example visa:resident, or leave it empty for everyone.');
          return;
        }
        row.audience = valueToAudience(row.audience);
      } else row.audience = {};

      if (row.requires_task && !known[row.requires_task] && !codesInFile[row.requires_task]) {
        report.errors.push("Line " + line + ': requires_task "' + row.requires_task +
          '" is not a step that exists, and it is not earlier in this file.');
        return;
      }

      if (!row.code) row.code = slug(row.title_en);
      if (codesInFile[row.code]) {
        report.errors.push("Line " + line + ": the code " + row.code + " is used twice in this file.");
        return;
      }
      codesInFile[row.code] = true;
      if (known[row.code]) report.updates++; else report.inserts++;

      row.verified_on = today();
      report.valid.push(row);
    });

    return report;
  }

  function showReport(r) {
    var box = $("csv-report");
    var ok = r.valid.length && !r.errors.length;
    box.hidden = false;
    box.className = "import-report " + (r.errors.length ? "has-errors" : "is-ok");
    box.innerHTML =
      "<p><strong>" + r.valid.length + " of " + r.total + " rows are ready</strong>" +
        (ok ? " — " + r.inserts + " new, " + r.updates + " updated." : ".") + " " +
        (r.errors.length ? r.errors.length + " thing(s) to fix before anything is written." : "") + "</p>" +
      (r.errors.length ? '<ul class="err">' + r.errors.slice(0, 12).map(function (e) {
        return "<li>" + esc(e) + "</li>"; }).join("") +
        (r.errors.length > 12 ? "<li>…and " + (r.errors.length - 12) + " more</li>" : "") + "</ul>" : "") +
      (r.warnings.length ? '<ul class="warn">' + r.warnings.slice(0, 8).map(function (w) {
        return "<li>" + esc(w) + "</li>"; }).join("") + "</ul>" : "");
    state.validRows = ok ? r.valid : [];
    $("csv-import").disabled = !ok;
  }

  $("csv-file").addEventListener("change", function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () { showReport(validateCSV(String(reader.result))); };
    reader.readAsText(file, "utf-8");
  });

  $("csv-import").addEventListener("click", function () {
    if (!state.validRows.length) return;
    var btn = this; btn.disabled = true;
    var base = state.tasks.reduce(function (m, t) { return Math.max(m, t.sort_order); }, 0);
    var rows = state.validRows.map(function (r, i) {
      var existing = state.tasks.filter(function (t) { return t.code === r.code; })[0];
      return Object.assign({}, r, { sort_order: existing ? existing.sort_order : base + (i + 1) * 10 });
    });
    DB.importTasks(rows).then(function (res) {
      btn.disabled = false;
      if (res.error) return fail(res.error);
      toast(rows.length + " steps written.");
      $("csv-file").value = "";
      $("csv-report").hidden = true;
      state.validRows = [];
      loadTasks(); loadLog();
    });
  });

  $("csv-template").addEventListener("click", function () {
    var example = [{
      code: "example-step", title_en: "Collect your student ID",
      title_zh: "領取學生證", body_en: "What the student has to do.",
      body_zh: "學生需要做的事。", bring_en: "Passport · 1 photo", bring_zh: "護照 ・ 一吋照片",
      category: "University", scope: "campus", due_offset_days: 3, is_legal: "no",
      requires_task: "", audience: "", status: "published"
    }];
    download("landed-steps-template.csv", toCSV(example, CSV_COLS));
    toast("Template downloaded. Keep the column names exactly as they are.");
  });

  $("s-export").addEventListener("click", function () {
    var rows = filteredSteps().map(function (t) {
      return {
        code: t.code, title_en: t.title_en, title_zh: t.title_zh,
        body_en: t.body_en, body_zh: t.body_zh, bring_en: t.bring_en, bring_zh: t.bring_zh,
        category: t.category, scope: t.scope, due_offset_days: t.due_offset_days,
        is_legal: t.is_legal ? "yes" : "no", requires_task: t.requires_task || "",
        audience: audienceToValue(t.audience), status: t.status
      };
    });
    if (!rows.length) return toast("Nothing to export.", true);
    download("landed-steps-" + today() + ".csv", toCSV(rows, CSV_COLS));
    toast(rows.length + " steps exported.");
  });

  /* =========================================================
     4. Tips
     ========================================================= */
  function loadTips() {
    return DB.listTips().then(function (res) {
      if (res.error) { fail(res.error); return; }
      state.tips = res.data || [];
      var pending = state.tips.filter(function (t) { return t.status === "pending"; }).length;
      $("tips-badge").hidden = !pending;
      $("tips-badge").textContent = pending;
      renderTips();
      paintKpis();
    });
  }

  function renderTips() {
    var want = $("t-status").value;
    var rows = state.tips.filter(function (t) { return !want || t.status === want; });
    var titleOf = function (code) {
      var t = state.tasks.filter(function (x) { return x.code === code; })[0];
      return t ? t.title_en : code;
    };

    $("tips-list").innerHTML = rows.length ? rows.map(function (t) {
      var tone = t.status === "approved" ? "green" : t.status === "pending" ? "amber" : "grey";
      return '<div class="panel soft">' +
        '<div class="panel-head" style="margin-bottom:8px">' +
          "<div><strong>" + esc(titleOf(t.task_code)) + "</strong> " +
            '<span class="chip ' + tone + '">' + t.status + "</span></div>" +
          '<span class="muted small">' + esc(t.author_name || "") + " · " + when(t.created_at) + "</span>" +
        "</div>" +
        '<p style="margin:0 0 10px">' + esc(t.body_en) + "</p>" +
        (t.status === "pending"
          ? '<div class="row-actions">' +
            '<button class="btn btn-primary btn-sm" type="button" data-ok="' + t.id + '">Approve</button>' +
            '<button class="btn btn-outline btn-sm" type="button" data-no="' + t.id + '">Reject</button></div>'
          : '<span class="muted small">reviewed by ' + esc(t.reviewed_by || "—") + " · " + when(t.reviewed_at) + "</span>") +
        "</div>";
    }).join("") : '<p class="empty">Nothing here.</p>';

    $("tips-list").querySelectorAll("[data-ok], [data-no]").forEach(function (b) {
      var ok = b.hasAttribute("data-ok");
      b.addEventListener("click", function () {
        b.disabled = true;
        DB.reviewTip(b.getAttribute(ok ? "data-ok" : "data-no"), ok ? "approved" : "rejected",
          (state.profile && state.profile.display_name) || state.user.email)
          .then(function (res) {
            if (res.error) return fail(res.error);
            toast(ok ? "Approved — students see it now." : "Rejected. The author still sees it, nobody else.");
            loadTips(); loadLog();
          });
      });
    });
  }
  $("t-status").addEventListener("change", renderTips);

  /* =========================================================
     5. People and roles
     ========================================================= */
  function loadPeople() {
    return DB.listPeople().then(function (res) {
      if (res.error) { fail(res.error); return; }
      state.people = res.data || [];
      renderPeople();
      renderRequests();
      paintKpis();
    });
  }

  function renderRequests() {
    var rows = state.people.filter(function (p) {
      return p.senior_requested_at && p.role === "student";
    });
    $("requests-panel").hidden = !rows.length;
    $("people-badge").hidden = !rows.length;
    $("people-badge").textContent = rows.length;
    if (!rows.length) return;

    $("requests-list").innerHTML = rows.map(function (p) {
      return '<div class="panel soft">' +
        '<div class="panel-head" style="margin-bottom:6px">' +
          "<div><strong>" + esc(p.display_name || p.email) + "</strong> " +
            '<span class="muted small">' + esc(p.email) + "</span></div>" +
          '<span class="muted small">asked ' + when(p.senior_requested_at) + "</span></div>" +
        (p.senior_note ? '<p style="margin:0 0 10px">' + esc(p.senior_note) + "</p>" : "") +
        '<div class="row-actions">' +
          '<button class="btn btn-primary btn-sm" type="button" data-grant="' + p.id + '">Make senior student</button>' +
          '<button class="btn btn-outline btn-sm" type="button" data-deny="' + p.id + '">Not now</button>' +
        "</div></div>";
    }).join("");

    $("requests-list").querySelectorAll("[data-grant], [data-deny]").forEach(function (b) {
      var grant = b.hasAttribute("data-grant");
      var id = b.getAttribute(grant ? "data-grant" : "data-deny");
      b.addEventListener("click", function () {
        b.disabled = true;
        var work = grant
          ? DB.setRole(id, "senior")
          : DB.client.from("landed_profiles").update({ senior_requested_at: null }).eq("id", id);
        work.then(function (res) {
          if (res.error) return fail(res.error);
          toast(grant ? "They can write tips now." : "Request cleared.");
          loadPeople(); loadLog();
        });
      });
    });
  }

  function filteredPeople() {
    var q = $("p-search").value.trim().toLowerCase();
    var role = $("p-role").value;
    return state.people.filter(function (p) {
      if (role && p.role !== role) return false;
      if (!q) return true;
      return ((p.display_name || "") + " " + p.email).toLowerCase().indexOf(q) !== -1;
    });
  }

  function renderPeople() {
    var rows = filteredPeople();
    $("people-count").textContent = rows.length === state.people.length
      ? state.people.length + " people"
      : rows.length + " of " + state.people.length + " people";

    $("people-rows").innerHTML = rows.length ? rows.map(function (p) {
      var tone = p.role === "staff" ? "" : p.role === "senior" ? "amber" : "green";
      var me = state.user && p.id === state.user.id;
      return "<tr><td>" + esc(p.display_name || "—") +
          (me ? ' <span class="chip grey">you</span>' : "") + "</td>" +
        '<td class="small">' + esc(p.email) + "</td>" +
        '<td><span class="chip ' + tone + '">' + p.role + "</span></td>" +
        '<td class="small">' + day(p.arrival_date) + "</td>" +
        '<td class="small">' + day(String(p.created_at || "").slice(0, 10)) + "</td>" +
        "<td>" + (me
          ? '<span class="muted small">you cannot change your own role</span>'
          : '<select data-role="' + p.id + '">' +
              ["student", "senior", "staff"].map(function (r) {
                return '<option value="' + r + '"' + (p.role === r ? " selected" : "") + ">" + r + "</option>";
              }).join("") + "</select>") +
        "</td></tr>";
    }).join("") : '<tr><td colspan="6"><p class="empty">Nobody matches.</p></td></tr>';

    $("people-rows").querySelectorAll("[data-role]").forEach(function (sel) {
      var before = sel.value;
      sel.addEventListener("change", function () {
        if (sel.value === "staff" &&
            !confirm("Make this person staff?\n\nThey will be able to edit the content, approve tips and change roles.")) {
          sel.value = before; return;
        }
        DB.setRole(sel.getAttribute("data-role"), sel.value).then(function (res) {
          if (res.error) { sel.value = before; return fail(res.error); }
          toast("Role updated, and written to the log.");
          loadPeople(); loadLog();
        });
      });
    });
  }
  $("p-search").addEventListener("input", renderPeople);
  $("p-role").addEventListener("change", renderPeople);
  $("p-export").addEventListener("click", function () {
    var rows = filteredPeople().map(function (p) {
      return { name: p.display_name || "", email: p.email, role: p.role,
               arrival_date: p.arrival_date || "", joined: String(p.created_at || "").slice(0, 10) };
    });
    if (!rows.length) return toast("Nothing to export.", true);
    download("landed-people-" + today() + ".csv",
      toCSV(rows, ["name", "email", "role", "arrival_date", "joined"]));
    toast(rows.length + " people exported.");
  });

  /* =========================================================
     6. Cohort — counts, never one student's list
     ========================================================= */
  function loadCohort() {
    return DB.taskStats().then(function (res) {
      if (res.error) { fail(res.error); return; }
      state.stats = {};
      (res.data || []).forEach(function (r) { state.stats[r.task_code] = r; });
      renderCohort();
    });
  }

  function renderCohort() {
    var rows = state.tasks.slice().sort(function (a, b) { return a.sort_order - b.sort_order; });
    $("cohort-rows").innerHTML = rows.length ? rows.map(function (t) {
      var s = state.stats[t.code] || { students: 0, done: 0 };
      var open = s.students - s.done;
      var pct = s.students ? Math.round(s.done / s.students * 100) : 0;
      return "<tr><td>" + esc(t.title_en) + "</td><td>" + s.students + "</td><td>" + s.done + "</td>" +
        "<td>" + (open ? open : "—") + "</td>" +
        '<td style="min-width:150px"><div class="bar"><i style="width:' + pct + '%"></i></div>' +
        '<span class="muted small">' + pct + "%</span></td></tr>";
    }).join("") : '<tr><td colspan="5"><p class="empty">No data yet.</p></td></tr>';
  }
  $("c-refresh").addEventListener("click", function () { loadTasks().then(loadCohort); });
  $("c-export").addEventListener("click", function () {
    var rows = state.tasks.map(function (t) {
      var s = state.stats[t.code] || { students: 0, done: 0 };
      return { step: t.title_en, code: t.code, on_a_list: s.students, done: s.done,
               still_open: s.students - s.done };
    });
    download("landed-cohort-" + today() + ".csv",
      toCSV(rows, ["step", "code", "on_a_list", "done", "still_open"]));
    toast("Cohort progress exported.");
  });

  /* =========================================================
     7. The log
     ========================================================= */
  var TABLE_NAMES = { landed_tasks: "step", landed_tips: "tip", landed_profiles: "person" };

  function changeText(e) {
    var c = e.changes || {};
    var clean = function (v) {
      if (v === null || v === undefined) return "—";
      var s = typeof v === "object" ? JSON.stringify(v) : String(v);
      return s.replace(/^"|"$/g, "").slice(0, 46);
    };
    if (e.action === "UPDATE") {
      return Object.keys(c).slice(0, 4).map(function (k) {
        return "<code>" + esc(k) + "</code> " + esc(clean(c[k].from)) +
          " → <strong>" + esc(clean(c[k].to)) + "</strong>";
      }).join("<br>") + (Object.keys(c).length > 4 ? "<br>…" : "");
    }
    return Object.keys(c).slice(0, 5).map(function (k) {
      return "<code>" + esc(k) + "</code>"; }).join(" ");
  }

  function loadLog() {
    return DB.listAudit(200).then(function (res) {
      if (res.error) { fail(res.error); return; }
      state.log = res.data || [];
      var actors = [];
      state.log.forEach(function (e) {
        if (e.actor_email && actors.indexOf(e.actor_email) === -1) actors.push(e.actor_email);
      });
      var keep = $("l-actor").value;
      $("l-actor").innerHTML = '<option value="">Anybody</option>' +
        actors.map(function (a) { return '<option value="' + esc(a) + '">' + esc(a) + "</option>"; }).join("");
      $("l-actor").value = keep;
      renderLog();
    });
  }

  function filteredLog() {
    var a = $("l-action").value, t = $("l-table").value, who = $("l-actor").value;
    return state.log.filter(function (e) {
      if (a && e.action !== a) return false;
      if (t && e.table_name !== t) return false;
      if (who && e.actor_email !== who) return false;
      return true;
    });
  }

  function renderLog() {
    var rows = filteredLog();
    $("log-count").textContent = rows.length === state.log.length
      ? state.log.length + " entries"
      : rows.length + " of " + state.log.length + " entries";
    $("log-rows").innerHTML = rows.length ? rows.map(function (e) {
      return '<tr><td class="small">' + when(e.created_at) + "</td>" +
        '<td class="small">' + esc(e.actor_email || "—") + "</td>" +
        '<td><span class="chip ' +
          (e.action === "CREATE" ? "green" : e.action === "DELETE" ? "red" : "amber") + '">' +
          e.action + "</span></td>" +
        '<td class="small">' + esc(e.record_label || "—") +
          '<br><span class="muted">' + (TABLE_NAMES[e.table_name] || e.table_name) + "</span></td>" +
        '<td class="small">' + changeText(e) + "</td></tr>";
    }).join("") : '<tr><td colspan="5"><p class="empty">Nothing recorded yet.</p></td></tr>';
  }
  ["l-action", "l-table", "l-actor"].forEach(function (id) {
    $(id).addEventListener("change", renderLog);
  });
  $("l-refresh").addEventListener("click", loadLog);
  $("l-export").addEventListener("click", function () {
    var rows = filteredLog().map(function (e) {
      return { when: e.created_at, who: e.actor_email || "", action: e.action,
               what: TABLE_NAMES[e.table_name] || e.table_name,
               record: e.record_label || "", changes: JSON.stringify(e.changes || {}) };
    });
    if (!rows.length) return toast("Nothing to export.", true);
    download("landed-log-" + today() + ".csv",
      toCSV(rows, ["when", "who", "action", "what", "record", "changes"]));
    toast(rows.length + " entries exported.");
  });

  /* =========================================================
     8. Tabs and start
     ========================================================= */
  document.querySelectorAll("[data-tab]").forEach(function (btn, _, all) {
    btn.addEventListener("click", function () {
      all.forEach(function (b) {
        var on = b === btn;
        b.setAttribute("aria-selected", String(on));
        $(b.getAttribute("data-tab")).hidden = !on;
      });
    });
  });

  fillSelects();
  resetEditor();
  restoreDraft();
  setGateMode("signin");

  DB.getSession().then(function (res) { applySession(res.data ? res.data.session : null); });
  DB.onAuthChange(function (event, session) {
    if (event === "PASSWORD_RECOVERY") {
      var pw = prompt("Choose a new password (at least 8 characters):");
      if (pw) DB.updatePassword(pw).then(function (r) {
        toast(r.error ? r.error.message : "Password changed.", Boolean(r.error));
      });
    }
    applySession(session);
  });
})();
