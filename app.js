/* =========================================================
   Landed — the student and senior-student app.
   Five questions → a dated checklist → one step at a time.
   ========================================================= */
(function () {
  "use strict";

  var DB = window.LANDED;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); };
  var bi = function (en, zh) { return '<span lang="en">' + en + '</span><span lang="zh-Hant">' + (zh || en) + "</span>"; };

  /* A colour and a mark for each category, so the list reads at a glance. */
  var CAT_CLASS = {
    "Immigration": "cat-immigration", "University": "cat-university", "Money": "cat-money",
    "Daily life": "cat-daily", "Health": "cat-health", "Settling in": "cat-settling"
  };
  var CAT_ICON = {
    "Immigration": '<path d="M5 3h14v18H5z"/><path d="M9 7h6M9 11h6M9 15h3"/>',
    "University": '<path d="m2 8 10-5 10 5-10 5z"/><path d="M6 10.5V16c3 2.2 9 2.2 12 0v-5.5"/>',
    "Money": '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .9-3 2s1 1.7 3 2 3 1 3 2.1-1.3 1.9-3 1.9c-1.4 0-2.6-.6-3-1.5M12 6v2M12 16v2"/>',
    "Daily life": '<rect x="4" y="4" width="16" height="13" rx="3"/><path d="M4 11h16M8 21l1.5-4M16 21l-1.5-4"/>',
    "Health": '<path d="M12 21s-7-4.7-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.3-7 10-7 10Z"/>',
    "Settling in": '<path d="m3 11 9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>'
  };
  function catClass(c) { return CAT_CLASS[c] || "cat-settling"; }
  function catIcon(c) {
    return '<span class="cat-dot"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
      (CAT_ICON[c] || CAT_ICON["Settling in"]) + "</svg></span>";
  }

  var cat = function (c) { return bi(esc(c), esc((DB.CATEGORY_ZH || {})[c] || c)); };

  var state = {
    ready: false,  // true once the first session check has come back
    user: null, profile: null, role: "visitor",
    tasks: [], progress: [], tips: {}, answers: {}, arrival: null,
    mode: "signin", openTask: null
  };

  /* ---------- language ---------- */
  function lang() { return document.documentElement.getAttribute("data-lang") || "en"; }
  function setLang(l) {
    document.documentElement.setAttribute("data-lang", l);
    document.documentElement.setAttribute("lang", l === "zh" ? "zh-Hant" : "en");
    try { localStorage.setItem("landed-lang", l); } catch (e) { /* ignore */ }
    render();
  }
  try {
    var stored = localStorage.getItem("landed-lang");
    if (stored) document.documentElement.setAttribute("data-lang", stored);
  } catch (e) { /* ignore */ }
  $("lang-toggle").addEventListener("click", function () { setLang(lang() === "en" ? "zh" : "en"); });

  /* ---------- toast ---------- */
  var toastTimer;
  function toast(msg, isError) {
    var el = $("toast");
    el.textContent = msg;
    el.classList.toggle("error", Boolean(isError));
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, isError ? 5500 : 3000);
  }
  function fail(err) { toast((err && (err.message || err.error_description)) || "Something went wrong.", true); }

  if (!DB.ready) {
    toast("The database is not configured yet.", true);
    return;
  }

  /* ---------- dates ---------- */
  function today() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function parseDate(s) { if (!s) return null; var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function daysUntil(s) {
    var d = parseDate(s); if (!d) return null;
    return Math.round((d - today()) / 86400000);
  }
  function prettyDate(s) {
    var d = parseDate(s); if (!d) return "—";
    return d.toLocaleDateString(lang() === "zh" ? "zh-TW" : "en-GB",
      { day: "numeric", month: "short", year: "numeric" });
  }
  function dueLabel(s) {
    var n = daysUntil(s);
    if (n === null) return "";
    if (n < 0) return lang() === "zh" ? "已逾期 " + (-n) + " 天" : (-n) + " days overdue";
    if (n === 0) return lang() === "zh" ? "今天到期" : "due today";
    if (n === 1) return lang() === "zh" ? "明天到期" : "due tomorrow";
    return lang() === "zh" ? n + " 天後到期" : "in " + n + " days";
  }

  /* ---------- routing ---------- */
  function go(hash) { location.hash = hash; }
  function route() {
    var h = (location.hash || "#guide").slice(1);
    var views = { guide: "view-guide", onboard: "view-onboard", list: "view-checklist", task: "view-task" };
    var name = h.split("=")[0];
    if (h.indexOf("tasks") === 0) name = "guide";
    if (!views[name]) name = "guide";
    // Wait for the session check before sending anybody to the sign-in box,
    // otherwise a signed-in student sees it for a second on a hard refresh.
    if ((name === "onboard" || name === "list") && !state.user) {
      if (state.ready) { openAuth(); name = "guide"; } else { name = "guide"; }
    }
    if (name === "task") state.openTask = decodeURIComponent(h.split("=")[1] || "");
    Object.keys(views).forEach(function (k) { $(views[k]).hidden = k !== name; });
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
    render();
  }
  window.addEventListener("hashchange", route);

  /* ---------- auth ---------- */
  function openAuth() { $("auth-modal").hidden = false; }
  function closeAuth() { $("auth-modal").hidden = true; }
  $("auth-btn").addEventListener("click", function () {
    if (state.user) { DB.signOut().then(function () { location.href = "index.html"; }); }
    else openAuth();
  });
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-close-auth]") || e.target.id === "auth-modal") closeAuth();
  });
  document.querySelectorAll("[data-mode]").forEach(function (b) {
    b.addEventListener("click", function () { setMode(b.getAttribute("data-mode")); });
  });
  function setMode(m) {
    state.mode = m;
    var up = m === "signup";
    $("field-name").hidden = !up;
    $("pass-help").hidden = !up;
    $("a-pass").setAttribute("autocomplete", up ? "new-password" : "current-password");
    $("auth-title").innerHTML = up ? bi("Create your account", "註冊帳號") : bi("Sign in", "登入");
    $("auth-submit").innerHTML = up ? bi("Create account", "建立帳號") : bi("Sign in", "登入");
    document.querySelector('[data-mode="signup"]').hidden = up;
    document.querySelector('[data-mode="signin"]').hidden = !up;
  }
  $("auth-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var email = $("a-email").value.trim(), pass = $("a-pass").value;
    var btn = $("auth-submit"); btn.disabled = true;
    var work = state.mode === "signup" ? DB.signUp(email, pass, $("a-name").value.trim()) : DB.signIn(email, pass);
    work.then(function (res) {
      btn.disabled = false;
      if (res.error) return fail(res.error);
      if (state.mode === "signup" && res.data.user && !res.data.session) {
        toast("Check your inbox to confirm the address, then sign in.");
        return setMode("signin");
      }
      closeAuth();
    });
  });

  var DEMO = [
    { email: "landed.student@demo.fju.edu.tw", en: "Student", zh: "學生" },
    { email: "landed.senior@demo.fju.edu.tw", en: "Senior", zh: "學長姐" },
    { email: "landed.office@demo.fju.edu.tw", en: "Office", zh: "國際處" }
  ];
  $("demo-accounts").innerHTML = DEMO.map(function (d) {
    return '<button class="choice" type="button" data-demo="' + d.email + '">' + bi(d.en, d.zh) + "</button>";
  }).join("");
  $("demo-accounts").addEventListener("click", function (e) {
    var b = e.target.closest("[data-demo]"); if (!b) return;
    DB.signIn(b.getAttribute("data-demo"), "landed-demo-2026").then(function (res) {
      if (res.error) return fail(res.error);
      closeAuth();
    });
  });

  $("cta-start").addEventListener("click", function () {
    if (!state.user) return openAuth();
    go(state.profile && state.profile.onboarded_at ? "list" : "onboard");
  });
  $("redo-answers").addEventListener("click", function () { go("onboard"); });
  $("senior-ask-btn").addEventListener("click", function () {
    var btn = this; btn.disabled = true;
    DB.requestSenior($("senior-note").value).then(function (res) {
      if (res.error) { btn.disabled = false; return fail(res.error); }
      toast(lang() === "zh" ? "已送出，等待國際處審核。" : "Asked. The office will have a look.");
      return DB.myProfile(state.user.id).then(function (r) {
        state.profile = r.data;
        renderChecklist();
      });
    });
  });
  $("back-to-list").addEventListener("click", function () { go("list"); });

  /* ---------- session ---------- */
  function applySession(session) {
    state.ready = true;
    state.user = session ? session.user : null;
    if (!state.user) {
      state.profile = null; state.role = "visitor"; state.progress = [];
      paintHeader(); route(); return;
    }
    DB.myProfile(state.user.id).then(function (res) {
      state.profile = res.data || null;
      state.role = state.profile ? state.profile.role : "student";
      state.answers = (state.profile && state.profile.answers) || {};
      state.arrival = state.profile && state.profile.arrival_date;
      paintHeader();
      // Tips are reloaded with the session: a senior must see their own
      // pending tip, and only the office sees everybody's.
      return Promise.all([loadProgress(), loadTips()]);
    }).then(function () {
      var h = (location.hash || "").slice(1);
      if (!h || h === "guide") go(state.profile && state.profile.onboarded_at ? "list" : "onboard");
      else route();
    });
  }

  function paintHeader() {
    var chip = $("role-chip");
    if (!state.user) {
      chip.hidden = true;
      $("office-link").hidden = true;
      $("auth-btn").innerHTML = bi("Sign in", "登入");
      return;
    }
    var r = DB.ROLES[state.role] || DB.ROLES.student;
    chip.hidden = false;
    chip.className = "chip " + (state.role === "staff" ? "" : state.role === "senior" ? "amber" : "green");
    chip.innerHTML = bi(r.en, r.zh);
    $("office-link").hidden = state.role !== "staff";
    $("auth-btn").innerHTML = bi("Sign out", "登出");
  }

  /* ---------- data ---------- */
  function loadTasks() {
    return DB.listTasks().then(function (res) {
      if (res.error) { fail(res.error); return; }
      state.tasks = res.data || [];
    });
  }
  function loadProgress() {
    if (!state.user) return Promise.resolve();
    return DB.myProgress().then(function (res) {
      if (res.error) { fail(res.error); return; }
      state.progress = res.data || [];
    });
  }
  function loadTips() {
    return DB.listTips().then(function (res) {
      state.tips = {};
      (res.data || []).forEach(function (t) {
        (state.tips[t.task_code] = state.tips[t.task_code] || []).push(t);
      });
    });
  }

  function taskByCode(code) {
    return state.tasks.filter(function (t) { return t.code === code; })[0];
  }
  function progressFor(code) {
    return state.progress.filter(function (p) { return p.task_code === code; })[0];
  }
  function isLocked(task) {
    if (!task.requires_task) return false;
    var p = progressFor(task.requires_task);
    return !(p && p.status === "done");
  }

  /* ---------- render ---------- */
  function render() {
    if ($("view-guide").hidden === false) renderPublic();
    if ($("view-onboard").hidden === false) renderOnboard();
    if ($("view-checklist").hidden === false) renderChecklist();
    if ($("view-task").hidden === false) renderTask();
  }

  // A step is either Taiwanese law, the same at every university, or this
  // campus's own process. That split is what a second university reuses.
  function scopeChip(scope) {
    return scope === "national"
      ? '<span class="chip green">' + bi("national law", "全國適用") + "</span>"
      : '<span class="chip amber">' + bi("Fu Jen", "輔大") + "</span>";
  }

  function renderPublic() {
    var rows = state.tasks.filter(function (t) { return t.status === "published"; });
    $("public-count").innerHTML = bi(rows.length + " steps", rows.length + " 個步驟");

    var nat = rows.filter(function (t) { return t.scope === "national"; }).length;
    var own = rows.length - nat;
    $("scope-note").innerHTML =
      "<p style=\"margin:0 0 6px\"><strong>" +
        bi(nat + " of these " + rows.length + " steps are Taiwanese law or nationwide practice.",
           "這 " + rows.length + " 個步驟中，有 " + nat + " 個屬於台灣法規或全國通用程序。") +
      "</strong></p><p class=\"muted small\" style=\"margin:0\">" +
        bi("They are identical for an international student at any university in Taiwan. Only " + own +
           " belong to Fu Jen. A second campus reuses the national layer and writes its own " + own + ".",
           "對任何在台就讀的國際學生而言，這些步驟完全相同；只有 " + own +
           " 個屬於輔仁大學。其他學校可直接沿用全國層，只需自行撰寫那 " + own + " 個校內步驟。") +
      "</p>";
    $("public-tasks").innerHTML = rows.map(function (t) {
      return '<li><div class="task ' + catClass(t.category) + '" style="cursor:default">' +
        catIcon(t.category) +
        '<div class="task-body">' +
          '<span class="t-title">' + bi(esc(t.title_en), esc(t.title_zh)) + "</span>" +
          '<div class="t-meta">' +
            '<span class="chip grey">' + cat(t.category) + "</span>" +
            "<span>" + bi("day " + t.due_offset_days + " after you land", "抵達後第 " + t.due_offset_days + " 天") + "</span>" +
            (t.is_legal ? '<span class="chip red">' + bi("legal deadline", "法定期限") + "</span>" : "") +
            scopeChip(t.scope) +
            (t.requires_task ? '<span class="chip">' + bi("needs an earlier step", "需先完成其他步驟") + "</span>" : "") +
          "</div></div></div></li>";
    }).join("");
  }

  function renderOnboard() {
    var form = $("onboard-form");
    if (form.dataset.built !== "1") {
      form.innerHTML = DB.QUESTIONS.map(function (q, i) {
        var head = '<p class="q-step">' + bi("Question " + (i + 1) + " of 5", "第 " + (i + 1) + " / 5 題") + "</p>" +
          "<label>" + bi(q.en, q.zh) + "</label>" +
          (q.helpEn ? '<p class="help">' + bi(q.helpEn, q.helpZh) + "</p>" : "");
        if (q.type === "date") {
          return '<div class="field">' + head + '<input type="date" id="q-arrival"></div>';
        }
        return '<div class="field" data-q="' + q.key + '">' + head + '<div class="choices">' +
          q.options.map(function (o) {
            return '<button class="choice" type="button" data-val="' + o.value + '" aria-pressed="false">' +
              bi(o.en, o.zh) + "</button>";
          }).join("") + "</div></div>";
      }).join("");
      form.dataset.built = "1";
      form.addEventListener("click", function (e) {
        var b = e.target.closest(".choice"); if (!b) return;
        var wrap = b.closest("[data-q]");
        wrap.querySelectorAll(".choice").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        state.answers[wrap.getAttribute("data-q")] = b.getAttribute("data-val");
      });
    }
    if (state.arrival) $("q-arrival").value = state.arrival;
    Object.keys(state.answers).forEach(function (k) {
      var wrap = form.querySelector('[data-q="' + k + '"]');
      if (!wrap) return;
      wrap.querySelectorAll(".choice").forEach(function (x) {
        x.setAttribute("aria-pressed", String(x.getAttribute("data-val") === state.answers[k]));
      });
    });
  }

  $("onboard-save").addEventListener("click", function () {
    var arrival = $("q-arrival") && $("q-arrival").value;
    if (!arrival) return toast(lang() === "zh" ? "請先填寫抵達日期。" : "Tell us the day you land first.", true);
    var missing = DB.QUESTIONS.filter(function (q) { return q.type === "choice" && !state.answers[q.key]; });
    if (missing.length) return toast(lang() === "zh" ? "還有問題沒有回答。" : "One of the questions is still unanswered.", true);

    var btn = this; btn.disabled = true;
    DB.onboard(arrival, state.answers).then(function (res) {
      btn.disabled = false;
      if (res.error) return fail(res.error);
      state.arrival = arrival;
      toast(lang() === "zh"
        ? "已建立你的清單：" + res.data.tasks + " 個步驟。"
        : "Your checklist is ready: " + res.data.tasks + " steps.");
      return DB.myProfile(state.user.id).then(function (r) {
        state.profile = r.data;
        return loadProgress();
      }).then(function () { go("list"); });
    });
  });

  function renderChecklist() {
    var mine = state.progress.map(function (p) {
      var t = taskByCode(p.task_code);
      return t ? { t: t, p: p } : null;
    }).filter(Boolean);

    var done = mine.filter(function (x) { return x.p.status === "done"; });
    var pct = mine.length ? Math.round(done.length / mine.length * 100) : 0;
    $("ring").style.setProperty("--p", pct);
    $("ring-num").textContent = pct + "%";
    var name = (state.profile && state.profile.display_name) || (state.user && state.user.email) || "";
    $("greeting").innerHTML = bi("Your first 30 days", "你的前 30 天") +
      (name ? ' <span class="muted" style="font-size:.6em;font-family:var(--font)">· ' + esc(name.split("@")[0]) + "</span>" : "");
    $("arrival-line").innerHTML = state.arrival
      ? bi("You land on " + prettyDate(state.arrival) + " · " + done.length + " of " + mine.length + " steps done",
           "抵達日：" + prettyDate(state.arrival) + " ・ 已完成 " + done.length + " / " + mine.length + " 項")
      : "";

    var groups = [
      { key: "late", en: "Overdue", zh: "已逾期", items: [] },
      { key: "now", en: "Do this week", zh: "本週要做", items: [] },
      { key: "later", en: "Later", zh: "之後", items: [] },
      { key: "locked", en: "Locked for now", zh: "尚未解鎖", items: [] },
      { key: "done", en: "Done", zh: "已完成", items: [] }
    ];
    mine.forEach(function (x) {
      if (x.p.status === "done") return groups[4].items.push(x);
      if (isLocked(x.t)) return groups[3].items.push(x);
      var n = daysUntil(x.p.due_date);
      if (n !== null && n < 0) return groups[0].items.push(x);
      if (n !== null && n <= 7) return groups[1].items.push(x);
      groups[2].items.push(x);
    });

    $("checklist-groups").innerHTML = mine.length ? groups.filter(function (g) { return g.items.length; }).map(function (g) {
      return '<div class="task-group"><h3>' + bi(g.en, g.zh) +
        '<span class="chip grey">' + g.items.length + "</span></h3>" +
        '<ul class="task-list">' + g.items.map(function (x) { return taskRow(x.t, x.p); }).join("") + "</ul></div>";
    }).join("") : '<p class="empty">' + bi("Answer the five questions to build your checklist.", "回答五個問題以建立清單。") + "</p>";

    // Asking to become a senior student: the button writes a request,
    // never the role. Only the office can grant it.
    var ask = $("senior-ask");
    if (ask) {
      var isStudent = state.role === "student";
      ask.hidden = !isStudent;
      if (isStudent) {
        var asked = Boolean(state.profile && state.profile.senior_requested_at);
        $("senior-pending").hidden = !asked;
        $("senior-ask-btn").disabled = asked;
        $("senior-note").disabled = asked;
      }
    }

    $("checklist-groups").querySelectorAll("[data-open]").forEach(function (el) {
      el.addEventListener("click", function () { go("task=" + encodeURIComponent(el.getAttribute("data-open"))); });
    });
  }

  function taskRow(t, p) {
    var locked = isLocked(t), done = p.status === "done";
    var n = daysUntil(p.due_date);
    var cls = "task " + catClass(t.category) + (done ? " done" : "") + (locked ? " locked" : "");
    var dueCls = n !== null && n < 0 ? " late" : (n !== null && n <= 3 ? " soon" : "");
    return '<li><button class="' + cls + '" type="button" data-open="' + esc(t.code) + '">' +
      '<span class="tick"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></span>' +
      '<span class="task-body">' +
        '<span class="t-title">' + bi(esc(t.title_en), esc(t.title_zh)) + "</span>" +
        '<span class="t-meta">' +
          '<span class="chip grey">' + cat(t.category) + "</span>" +
          (done ? "" : '<span class="t-due' + dueCls + '">' + esc(prettyDate(p.due_date)) + " · " + dueLabel(p.due_date) + "</span>") +
          (t.is_legal && !done ? '<span class="chip red">' + bi("legal", "法定") + "</span>" : "") +
          (locked ? '<span class="chip">' + bi("needs an earlier step", "需先完成其他步驟") + "</span>" : "") +
        "</span></span></button></li>";
  }

  function renderTask() {
    var t = taskByCode(state.openTask);
    var box = $("task-detail");
    if (!t) { box.innerHTML = '<p class="empty">' + bi("Step not found.", "找不到這個步驟。") + "</p>"; return; }
    var p = progressFor(t.code);
    var locked = isLocked(t), done = p && p.status === "done";
    var req = t.requires_task ? taskByCode(t.requires_task) : null;
    var tips = (state.tips[t.code] || []).filter(function (x) {
      return x.status === "approved" || (state.user && x.author_id === state.user.id) || state.role === "staff";
    });

    box.innerHTML =
      '<div class="detail-banner ' + catClass(t.category) + '">' +
        catIcon(t.category) +
        '<b style="margin-left:12px">' + cat(t.category) + "</b>" +
      "</div>" +
      '<div class="detail-head">' +
        '<span class="chip grey">' + cat(t.category) + "</span>" +
        scopeChip(t.scope) +
        (t.is_legal ? '<span class="chip red">' + bi("legal deadline", "法定期限") + "</span>" : "") +
        (p ? '<span class="chip ' + (done ? "green" : "amber") + '">' +
          (done ? bi("done", "已完成") : bi(esc(prettyDate(p.due_date)) + " · " + dueLabel(p.due_date),
                                           esc(prettyDate(p.due_date)) + " ・ " + dueLabel(p.due_date))) + "</span>" : "") +
      "</div>" +
      "<h1>" + bi(esc(t.title_en), esc(t.title_zh)) + "</h1>" +
      "<p>" + bi(esc(t.body_en || ""), esc(t.body_zh || "")) + "</p>" +
      (t.bring_en ? '<div class="bring"><h4>' + bi("Take with you", "需攜帶") + "</h4><p>" +
        bi(esc(t.bring_en), esc(t.bring_zh || t.bring_en)) + "</p></div>" : "") +
      (locked ? '<p class="locked-note">' + bi(
          "This one is grey because you need <strong>" + esc(req ? req.title_en : t.requires_task) + "</strong> first. That saves you a wasted trip.",
          "此項目尚未開放，需先完成<strong>" + esc(req ? req.title_zh : t.requires_task) + "</strong>，以免白跑一趟。") + "</p>" : "") +
      (p && !locked ? '<button class="btn ' + (done ? "btn-outline" : "btn-primary") + '" type="button" id="tick-btn">' +
        (done ? bi("Mark as not done", "取消完成") : bi("Mark as done", "標記為完成")) + "</button>" : "") +
      (!state.user ? '<p class="muted small">' + bi("Sign in to tick this off and get your own date.", "登入後即可勾選並取得你的日期。") + "</p>" : "") +
      '<p class="verified" style="margin-top:18px">' +
        bi("Last checked by the office on " + prettyDate(t.verified_on), "國際處最後查核日：" + prettyDate(t.verified_on)) + "</p>" +
      "<h2 style=\"margin-top:26px\">" + bi("Tips from senior students", "學長姐的提示") + "</h2>" +
      (tips.length ? tips.map(function (x) {
        return '<div class="tip"><div>' + esc(x.body_en) + "</div><div class=\"who\">" +
          esc(x.author_name || "") +
          (x.status !== "approved" ? " · " + bi("waiting for the office to approve", "等待國際處審核") : "") +
          "</div></div>";
      }).join("") : '<p class="muted small">' + bi("No tips on this step yet.", "這個步驟還沒有提示。") + "</p>") +
      (state.role === "senior" || state.role === "staff"
        ? '<div class="panel" style="margin-top:14px"><div class="field"><label for="tip-body">' +
            bi("Add a tip", "新增提示") + '</label><p class="help">' +
            bi("The office reads it before it appears to students.", "國際處審核後才會顯示給學生。") +
            '</p><textarea id="tip-body" maxlength="400"></textarea></div>' +
            '<button class="btn btn-outline btn-sm" type="button" id="tip-send">' +
            bi("Send for approval", "送出審核") + "</button></div>"
        : "");

    if ($("tick-btn")) {
      $("tick-btn").addEventListener("click", function () {
        var btn = this; btn.disabled = true;
        DB.tick(t.code, !done).then(function (res) {
          btn.disabled = false;
          if (res.error) return fail(res.error);
          toast(done ? (lang() === "zh" ? "已取消完成。" : "Put back on your list.")
                     : (lang() === "zh" ? "完成一項，繼續下一步。" : "One down. Next step."));
          return loadProgress().then(function () { renderTask(); });
        });
      });
    }
    if ($("tip-send")) {
      $("tip-send").addEventListener("click", function () {
        var body = $("tip-body").value.trim();
        if (!body) return toast("Write the tip first.", true);
        var btn = this; btn.disabled = true;
        DB.addTip({
          task_code: t.code, author_id: state.user.id,
          author_name: (state.profile && state.profile.display_name) || state.user.email,
          body_en: body
        }).then(function (res) {
          btn.disabled = false;
          if (res.error) return fail(res.error);
          $("tip-body").value = "";
          toast(lang() === "zh" ? "已送出，等待國際處審核。" : "Sent. The office will review it.");
          return loadTips().then(renderTask);
        });
      });
    }
  }

  /* ---------- fade sections in as they arrive ----------
     Position-based rather than IntersectionObserver: the sections of this
     page are tall, and the observer does not fire reliably on them. */
  function rise() {
    var h = window.innerHeight || 800;
    document.querySelectorAll(".rise").forEach(function (el) {
      if (el.getBoundingClientRect().top < h - 60) el.classList.add("in");
    });
  }
  ["scroll", "resize", "load", "hashchange"].forEach(function (e) {
    window.addEventListener(e, rise, { passive: true });
  });
  setTimeout(rise, 80);

  /* ---------- start ---------- */
  Promise.all([loadTasks(), loadTips()]).then(function () {
    setMode("signin");
    route();
    DB.getSession().then(function (res) { applySession(res.data ? res.data.session : null); });
    DB.onAuthChange(function (_e, session) { applySession(session); });
  });
})();
