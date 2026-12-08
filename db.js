/* =========================================================
   Landed — the only file that talks to the database.
   The rules live in Supabase, not here: this file just calls
   them. Row level security decides what comes back.
   ========================================================= */
(function () {
  "use strict";

  var cfg = window.SUPABASE_CONFIG || { url: "", anonKey: "" };
  var client = (cfg.url && cfg.anonKey && window.supabase)
    ? window.supabase.createClient(cfg.url, cfg.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      })
    : null;

  /* The five questions. Dropdowns, never free text: the rules can
     only match clean values. */
  var QUESTIONS = [
    { key: "arrival", type: "date",
      en: "When do you land in Taiwan?", zh: "你哪一天抵達台灣？",
      helpEn: "Every deadline below is counted from this day.",
      helpZh: "以下所有期限都從這一天起算。" },
    { key: "visa", type: "choice",
      en: "Which visa do you hold?", zh: "你持有哪一種簽證？",
      options: [
        { value: "resident", en: "Resident visa", zh: "居留簽證" },
        { value: "visitor", en: "Visitor visa", zh: "停留簽證" }
      ] },
    { key: "status", type: "choice",
      en: "What kind of student are you?", zh: "你的學生身分是？",
      options: [
        { value: "degree", en: "Degree student", zh: "學位生" },
        { value: "exchange", en: "Exchange student", zh: "交換生" }
      ] },
    { key: "funding", type: "choice",
      en: "How are your studies funded?", zh: "你的學費來源是？",
      options: [
        { value: "scholarship", en: "Scholarship", zh: "獎學金" },
        { value: "self", en: "Self-funded", zh: "自費" }
      ] },
    { key: "housing", type: "choice",
      en: "Where will you live?", zh: "你將住在哪裡？",
      options: [
        { value: "dorm", en: "University dormitory", zh: "學校宿舍" },
        { value: "rental", en: "Rented flat", zh: "校外租屋" }
      ] }
  ];

  var ROLES = {
    visitor: { en: "Visitor", zh: "訪客" },
    student: { en: "Student", zh: "學生" },
    senior: { en: "Senior student", zh: "學長姐" },
    staff: { en: "Office", zh: "國際處" }
  };

  var CATEGORIES = ["Immigration", "University", "Money", "Daily life", "Health", "Settling in"];
  /* The category is one controlled value in the database; this is only
     how it is written on screen in each language. */
  var CATEGORY_ZH = {
    "Immigration": "居留", "University": "學校", "Money": "金融",
    "Daily life": "生活", "Health": "健康", "Settling in": "安頓"
  };

  /* ---------- auth ---------- */
  function signIn(email, password) { return client.auth.signInWithPassword({ email: email, password: password }); }
  function signUp(email, password, name) {
    return client.auth.signUp({
      email: email, password: password,
      options: { data: { full_name: name }, emailRedirectTo: location.href }
    });
  }
  function signOut() { return client.auth.signOut(); }
  function resetPassword(email) {
    return client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/office" });
  }
  function updatePassword(pw) { return client.auth.updateUser({ password: pw }); }
  function getSession() { return client.auth.getSession(); }
  function onAuthChange(cb) { return client.auth.onAuthStateChange(cb); }
  function myProfile(uid) { return client.from("landed_profiles").select("*").eq("id", uid).maybeSingle(); }
  function saveName(uid, name) { return client.from("landed_profiles").update({ display_name: name }).eq("id", uid); }

  /* ---------- content ---------- */
  function listTasks() {
    return client.from("landed_tasks").select("*").order("sort_order", { ascending: true });
  }
  function createTask(row) { return client.from("landed_tasks").insert(row).select().single(); }
  function updateTask(id, row) { return client.from("landed_tasks").update(row).eq("id", id).select().single(); }
  function deleteTask(id) { return client.from("landed_tasks").delete().eq("id", id); }

  // Reordering: two rows swap their sort_order, written in one go.
  function saveOrder(pairs) {
    return Promise.all(pairs.map(function (p) {
      return client.from("landed_tasks").update({ sort_order: p.sort_order }).eq("id", p.id);
    }));
  }

  // Bulk import. Rows with a code that already exists are updated, the rest
  // are inserted — the office writes the content in a spreadsheet and loads
  // it here, instead of typing forty steps twice.
  function importTasks(rows) {
    return client.from("landed_tasks")
      .upsert(rows, { onConflict: "code" })
      .select("code");
  }

  /* ---------- my checklist ---------- */
  function onboard(arrival, answers) {
    return client.rpc("rpc_landed_onboard", { p_arrival: arrival, p_answers: answers });
  }
  function tick(code, done) {
    return client.rpc("rpc_landed_tick", { p_code: code, p_done: done });
  }
  function myProgress() {
    return client.from("landed_progress").select("*").order("due_date", { ascending: true });
  }

  /* ---------- tips ---------- */
  function listTips(code) {
    var q = client.from("landed_tips").select("*").order("created_at", { ascending: false });
    if (code) q = q.eq("task_code", code);
    return q;
  }
  function addTip(row) { return client.from("landed_tips").insert(row).select().single(); }
  function reviewTip(id, status, who) {
    return client.from("landed_tips")
      .update({ status: status, reviewed_by: who, reviewed_at: new Date().toISOString() })
      .eq("id", id).select().single();
  }

  /* ---------- office ---------- */
  function listPeople() {
    return client.from("landed_profiles").select("*").order("created_at", { ascending: true });
  }
  function setRole(id, role) {
    return client.from("landed_profiles")
      .update({ role: role, senior_requested_at: null }).eq("id", id);
  }
  function requestSenior(note) { return client.rpc("rpc_landed_request_senior", { p_note: note || null }); }
  function taskStats() { return client.rpc("landed_task_stats"); }
  function listAudit(limit) {
    return client.from("audit_log").select("*")
      .in("table_name", ["landed_tasks", "landed_tips", "landed_profiles"])
      .order("created_at", { ascending: false }).limit(limit || 60);
  }

  window.LANDED = {
    client: client, ready: Boolean(client),
    QUESTIONS: QUESTIONS, ROLES: ROLES, CATEGORIES: CATEGORIES, CATEGORY_ZH: CATEGORY_ZH,
    signIn: signIn, signUp: signUp, signOut: signOut, getSession: getSession,
    onAuthChange: onAuthChange, myProfile: myProfile, saveName: saveName,
    listTasks: listTasks, createTask: createTask, updateTask: updateTask,
    deleteTask: deleteTask, saveOrder: saveOrder, importTasks: importTasks,
    resetPassword: resetPassword, updatePassword: updatePassword, requestSenior: requestSenior,
    onboard: onboard, tick: tick, myProgress: myProgress,
    listTips: listTips, addTip: addTip, reviewTip: reviewTip,
    listPeople: listPeople, setRole: setRole, taskStats: taskStats, listAudit: listAudit
  };
})();
