/* =========================================================
   Landed — back office (the international office).
   Only a staff account gets past the gate, and the gate is
   the database: every policy here is checked server-side too.
   ========================================================= */
(function () {
  "use strict";

  var DB = window.LANDED;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); };

  var state = { user: null, profile: null, tasks: [], tips: [], people: [], editing: null };

  var toastTimer;
  function toast(msg, isError) {
    var el = $("toast");
    el.textContent = msg;
    el.classList.toggle("error", Boolean(isError));
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, isError ? 5500 : 3000);
  }
  function fail(e) { toast((e && e.message) || "Something went wrong.", true); }

  function when(iso) {
    if (!iso) return "—";
    return new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  }
  function day(d) {
    if (!d) return "—";
    var p = String(d).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }

  function show(which) {
    ["gate", "denied", "office"].forEach(function (k) { $(k).hidden = k !== which; });
  }

  if (!DB.ready) { show("gate"); toast("The database is not configured.", true); return; }

  /* ---------- gate ---------- */
  $("gate-form").addEventListener("submit", function (e) {
    e.preventDefault();
    DB.signIn($("g-email").value.trim(), $("g-pass").value).then(function (res) {
      if (res.error) fail(res.error);
    });
  });
  $("sign-out").addEventListener("click", function () {
    DB.signOut().then(function () { location.reload(); });
  });

  function applySession(session) {
    state.user = session ? session.user : null;
    if (!state.user) { show("gate"); $("who").hidden = true; $("sign-out").hidden = true; return; }
    DB.myProfile(state.user.id).then(function (res) {
      state.profile = res.data;
      var role = state.profile ? state.profile.role : "student";
      $("who").hidden = false;
      $("who").textContent = (state.profile && state.profile.display_name) || state.user.email;
      $("sign-out").hidden = false;
      if (role !== "staff") {
        $("denied-role").textContent = role;
        show("denied");
        return;
      }
      show("office");
      loadAll();
    });
  }

  function loadAll() {
    loadTasks(); loadTips(); loadPeople(); loadCohort(); loadLog();
  }

  /* ---------- steps ---------- */
  function audienceText(a) {
    if (!a || !Object.keys(a).length) return "everyone";
    return Object.keys(a).map(function (k) { return k + ": " + a[k].join(" / "); }).join(" · ");
  }

  function loadTasks() {
    DB.listTasks().then(function (res) {
      if (res.error) return fail(res.error);
      state.tasks = res.data || [];
      $("steps-count").textContent = state.tasks.length + " steps";
      $("steps-rows").innerHTML = state.tasks.map(function (t) {
        return "<tr>" +
          "<td><strong>" + esc(t.title_en) + "</strong><br><span class=\"muted small\">" + esc(t.title_zh) + "</span></td>" +
          "<td>" + esc(t.category) + "</td>" +
          '<td><span class="chip ' + (t.scope === "national" ? "green" : "amber") + '">' +
            (t.scope === "national" ? "national" : "Fu Jen") + "</span></td>" +
          "<td>day " + t.due_offset_days + (t.is_legal ? ' <span class="chip red">legal</span>' : "") +
            (t.requires_task ? "<br><span class=\"muted small\">after " + esc(t.requires_task) + "</span>" : "") + "</td>" +
          "<td class=\"small\">" + esc(audienceText(t.audience)) + "</td>" +
          "<td class=\"small\">" + day(t.verified_on) + "</td>" +
          '<td><span class="chip ' + (t.status === "published" ? "green" : "grey") + '">' + t.status + "</span></td>" +
          '<td><button class="btn btn-outline btn-sm" type="button" data-edit="' + t.id + '">Edit</button></td></tr>';
      }).join("") || '<tr><td colspan="8"><p class="empty">No steps yet.</p></td></tr>';

      $("steps-rows").querySelectorAll("[data-edit]").forEach(function (b) {
        b.addEventListener("click", function () { startEdit(b.getAttribute("data-edit")); });
      });
    });
  }

  $("f-category").innerHTML = DB.CATEGORIES.map(function (c) {
    return '<option value="' + c + '">' + c + "</option>";
  }).join("");

  function startEdit(id) {
    var t = state.tasks.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    state.editing = t;
    $("editor-title").textContent = "Edit: " + t.title_en;
    $("editor-cancel").hidden = false;
    $("f-title-en").value = t.title_en || "";
    $("f-title-zh").value = t.title_zh || "";
    $("f-body-en").value = t.body_en || "";
    $("f-body-zh").value = t.body_zh || "";
    $("f-bring-en").value = t.bring_en || "";
    $("f-bring-zh").value = t.bring_zh || "";
    $("f-category").value = t.category;
    $("f-scope").value = t.scope || "campus";
    $("f-offset").value = t.due_offset_days;
    $("f-status").value = t.status;
    $("f-legal").checked = Boolean(t.is_legal);
    $("step-form").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  $("editor-cancel").addEventListener("click", function () {
    state.editing = null;
    $("step-form").reset();
    $("editor-title").textContent = "Edit a step";
    $("editor-cancel").hidden = true;
  });

  $("step-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var row = {
      title_en: $("f-title-en").value.trim(),
      title_zh: $("f-title-zh").value.trim(),
      body_en: $("f-body-en").value.trim() || null,
      body_zh: $("f-body-zh").value.trim() || null,
      bring_en: $("f-bring-en").value.trim() || null,
      bring_zh: $("f-bring-zh").value.trim() || null,
      category: $("f-category").value,
      scope: $("f-scope").value,
      due_offset_days: parseInt($("f-offset").value, 10) || 0,
      status: $("f-status").value,
      is_legal: $("f-legal").checked,
      verified_on: new Date().toISOString().slice(0, 10)
    };
    if (row.status === "published" && (!row.title_en || !row.title_zh)) {
      return toast("Both languages are required before publishing.", true);
    }
    var btn = $("step-save"); btn.disabled = true;

    var work = state.editing
      ? DB.updateTask(state.editing.id, row)
      : DB.createTask(Object.assign({ code: slug(row.title_en) }, row));

    work.then(function (res) {
      btn.disabled = false;
      if (res.error) return fail(res.error);
      toast(state.editing ? "Saved. Students see it now, with today's checked date." : "Step created.");
      $("editor-cancel").click();
      loadTasks();
      loadLog();
    });
  });

  function slug(s) {
    return (s || "step").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) +
      "-" + Math.random().toString(36).slice(2, 5);
  }

  /* ---------- tips ---------- */
  function loadTips() {
    DB.listTips().then(function (res) {
      if (res.error) return fail(res.error);
      state.tips = res.data || [];
      var pending = state.tips.filter(function (t) { return t.status === "pending"; });
      $("tips-badge").hidden = !pending.length;
      $("tips-badge").textContent = pending.length;

      $("tips-list").innerHTML = state.tips.length ? state.tips.map(function (t) {
        var tone = t.status === "approved" ? "green" : t.status === "pending" ? "amber" : "grey";
        return '<div class="panel" style="box-shadow:none;background:var(--bg-soft)">' +
          '<div class="panel-head" style="margin-bottom:8px">' +
            "<div><strong>" + esc(t.task_code) + '</strong> <span class="chip ' + tone + '">' + t.status + "</span></div>" +
            '<span class="muted small">' + esc(t.author_name || "") + " · " + when(t.created_at) + "</span></div>" +
          "<p style=\"margin:0 0 10px\">" + esc(t.body_en) + "</p>" +
          (t.status === "pending"
            ? '<button class="btn btn-primary btn-sm" type="button" data-ok="' + t.id + '">Approve</button> ' +
              '<button class="btn btn-outline btn-sm" type="button" data-no="' + t.id + '">Reject</button>'
            : '<span class="muted small">reviewed by ' + esc(t.reviewed_by || "—") + "</span>") +
          "</div>";
      }).join("") : '<p class="empty">No tips have been written yet.</p>';

      $("tips-list").querySelectorAll("[data-ok], [data-no]").forEach(function (b) {
        var ok = b.hasAttribute("data-ok");
        b.addEventListener("click", function () {
          b.disabled = true;
          DB.reviewTip(b.getAttribute(ok ? "data-ok" : "data-no"), ok ? "approved" : "rejected",
            (state.profile && state.profile.display_name) || state.user.email)
            .then(function (res) {
              if (res.error) return fail(res.error);
              toast(ok ? "Approved — students can see it now." : "Rejected.");
              loadTips(); loadLog();
            });
        });
      });
    });
  }

  /* ---------- people ---------- */
  function loadPeople() {
    DB.listPeople().then(function (res) {
      if (res.error) return fail(res.error);
      state.people = res.data || [];
      $("people-rows").innerHTML = state.people.map(function (p) {
        var tone = p.role === "staff" ? "" : p.role === "senior" ? "amber" : "green";
        return "<tr><td>" + esc(p.display_name || "—") + "</td><td class=\"small\">" + esc(p.email) + "</td>" +
          '<td><span class="chip ' + tone + '">' + p.role + "</span></td>" +
          "<td class=\"small\">" + day(p.arrival_date) + "</td>" +
          '<td><select data-role="' + p.id + '">' +
            ["student", "senior", "staff"].map(function (r) {
              return '<option value="' + r + '"' + (p.role === r ? " selected" : "") + ">" + r + "</option>";
            }).join("") + "</select></td></tr>";
      }).join("");

      $("people-rows").querySelectorAll("[data-role]").forEach(function (sel) {
        sel.addEventListener("change", function () {
          DB.setRole(sel.getAttribute("data-role"), sel.value).then(function (res) {
            if (res.error) return fail(res.error);
            toast("Role updated.");
            loadPeople();
          });
        });
      });
    });
  }

  /* ---------- cohort ---------- */
  function loadCohort() {
    DB.taskStats().then(function (res) {
      if (res.error) return fail(res.error);
      var stats = {};
      (res.data || []).forEach(function (r) { stats[r.task_code] = r; });
      $("cohort-rows").innerHTML = state.tasks.length ? state.tasks.map(function (t) {
        var s = stats[t.code] || { students: 0, done: 0 };
        var pct = s.students ? Math.round(s.done / s.students * 100) : 0;
        return "<tr><td>" + esc(t.title_en) + "</td><td>" + s.students + "</td><td>" + s.done + "</td>" +
          '<td style="min-width:140px"><div class="bar"><i style="width:' + pct + '%"></i></div>' +
          '<span class="muted small">' + pct + "%</span></td></tr>";
      }).join("") : '<tr><td colspan="4"><p class="empty">No data yet.</p></td></tr>';
    });
  }
  $("cohort-refresh").addEventListener("click", function () { loadTasks(); loadCohort(); });

  /* ---------- log ---------- */
  function changeText(e) {
    var c = e.changes || {};
    if (e.action === "UPDATE") {
      return Object.keys(c).slice(0, 4).map(function (k) {
        var f = c[k].from, t = c[k].to;
        var clean = function (v) { return String(v === null || v === undefined ? "—" : v).replace(/^"|"$/g, "").slice(0, 40); };
        return "<code>" + esc(k) + "</code> " + esc(clean(f)) + " → <strong>" + esc(clean(t)) + "</strong>";
      }).join("<br>");
    }
    return Object.keys(c).slice(0, 3).map(function (k) { return "<code>" + esc(k) + "</code>"; }).join(" ");
  }

  function loadLog() {
    DB.listAudit(60).then(function (res) {
      if (res.error) return fail(res.error);
      $("log-rows").innerHTML = (res.data || []).length ? res.data.map(function (e) {
        return "<tr><td class=\"small\">" + when(e.created_at) + "</td>" +
          "<td class=\"small\">" + esc(e.actor_email || "—") + "</td>" +
          '<td><span class="chip ' + (e.action === "CREATE" ? "green" : e.action === "DELETE" ? "red" : "amber") + '">' +
            e.action + "</span></td>" +
          "<td class=\"small\">" + esc(e.record_label || "—") + "</td>" +
          "<td class=\"small\">" + changeText(e) + "</td></tr>";
      }).join("") : '<tr><td colspan="5"><p class="empty">Nothing recorded yet.</p></td></tr>';
    });
  }
  $("log-refresh").addEventListener("click", loadLog);

  /* ---------- tabs ---------- */
  document.querySelectorAll("[data-tab]").forEach(function (btn, _, all) {
    btn.addEventListener("click", function () {
      all.forEach(function (b) {
        var on = b === btn;
        b.setAttribute("aria-selected", String(on));
        $(b.getAttribute("data-tab")).hidden = !on;
      });
    });
  });

  DB.getSession().then(function (res) { applySession(res.data ? res.data.session : null); });
  DB.onAuthChange(function (_e, session) { applySession(session); });
})();
