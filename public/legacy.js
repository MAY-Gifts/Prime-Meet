(function () {
  "use strict";
  var config = window.PRIMEMEET_CONFIG || {};
  var apiUrl = (config.supabaseUrl || "").replace(/\/$/, "");
  var anonKey = config.supabaseAnonKey || "";
  var sessionKey = "primemeet_legacy_session";
  var user = null, session = null, meetings = [], profileDefaults = { reminder: 15, duration: 45, weekStartsOn: 1 };
  var currentView = "dashboard", calendarMode = "month";
  var selectedDate = dateString(new Date());
  var visibleMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  var editingId = null;
  var byId = function (id) { return document.getElementById(id); };

  function show(el, yes) {
    if (!el) return;
    if (yes) el.className = el.className.replace(/\s*hidden/g, "");
    else if (el.className.indexOf("hidden") < 0) el.className += " hidden";
  }
  function text(el, value) {
    el.innerHTML = "";
    el.appendChild(document.createTextNode(value === null || value === undefined ? "" : String(value)));
  }
  function dateString(d) {
    var y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
    return y + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
  }
  function parseDate(s) {
    var p = String(s || "").split("-");
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }
  function addDays(d, n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
  function dateLabel(s, options) {
    var d = parseDate(s);
    return d.toLocaleDateString("en-US", options || { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }
  function timeLabel(s) {
    var p = String(s || "00:00").split(":"), h = Number(p[0]), m = Number(p[1] || 0);
    return (h % 12 || 12) + ":" + (m < 10 ? "0" : "") + m + " " + (h >= 12 ? "PM" : "AM");
  }
  function minutes(s) { var p = String(s || "0:0").split(":"); return Number(p[0]) * 60 + Number(p[1] || 0); }
  function duration(a, b) {
    var n = Math.max(0, minutes(b) - minutes(a));
    return n >= 60 ? Math.floor(n / 60) + "h" + (n % 60 ? " " + (n % 60) + "m" : "") : n + "m";
  }
  function sortChronological(a, b) {
    if (a.meeting_date !== b.meeting_date) return String(a.meeting_date).localeCompare(String(b.meeting_date));
    return String(a.start_time).localeCompare(String(b.start_time));
  }
  function meetingsOn(s) {
    return meetings.filter(function (m) { return m.meeting_date === s && m.status !== "Cancelled"; }).sort(sortChronological);
  }
  function append(parent, tag, cls, value) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (value !== undefined && value !== null) el.appendChild(document.createTextNode(String(value)));
    parent.appendChild(el);
    return el;
  }
  function button(parent, label, cls, handler) {
    var el = append(parent, "button", cls, label);
    el.type = "button";
    el.onclick = handler;
    return el;
  }
  function request(method, path, body, token, callback) {
    var xhr = new XMLHttpRequest();
    xhr.open(method, apiUrl + path, true);
    xhr.setRequestHeader("apikey", anonKey);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.setRequestHeader("Accept", "application/json");
    if (token) xhr.setRequestHeader("Authorization", "Bearer " + token);
    if (method === "POST" || method === "PATCH" || method === "DELETE") xhr.setRequestHeader("Prefer", "return=representation");
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      var data = null;
      try { data = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch (e) {}
      if (xhr.status >= 200 && xhr.status < 300) callback(null, data, xhr);
      else callback(new Error((data && (data.msg || data.message || data.error_description || data.error)) || ("Request failed (" + xhr.status + ")")), data, xhr);
    };
    xhr.onerror = function () { callback(new Error("Network error. Check the internet connection.")); };
    xhr.send(body ? JSON.stringify(body) : null);
  }
  function refreshSession(done) {
    if (!session || !session.refresh_token) return done(new Error("Your session has expired."));
    request("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: session.refresh_token }, null, function (err, data) {
      if (err) { clearSession(); show(byId("login-view"), true); show(byId("app-view"), false); show(byId("signout"), false); return done(err); }
      saveSession(data); done(null);
    });
  }
  function authorized(method, path, body, callback, retried) {
    request(method, path, body, session && session.access_token, function (err, data, xhr) {
      if (err && !retried && xhr && (xhr.status === 401 || /jwt|token/i.test(err.message))) {
        refreshSession(function (refreshErr) {
          if (refreshErr) return callback(refreshErr);
          authorized(method, path, body, callback, true);
        });
        return;
      }
      callback(err, data, xhr);
    });
  }
  function saveSession(data) {
    session = data; user = data.user;
    try { localStorage.setItem(sessionKey, JSON.stringify(data)); } catch (e) {}
  }
  function clearSession() {
    session = null; user = null; meetings = [];
    try { localStorage.removeItem(sessionKey); } catch (e) {}
  }
  function notify(message, isError) {
    var el = byId("app-notice");
    text(el, message);
    el.className = "notice" + (isError ? " error" : "");
    show(el, true);
  }
  function showWorkspace() {
    show(byId("login-view"), false);
    show(byId("app-view"), true);
    show(byId("signout"), true);
    show(byId("nav-dashboard"), true);
    show(byId("nav-calendar"), true);
    var name = (user && user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || (user && user.email) || "Your workspace";
    text(byId("welcome-name"), "Welcome back, " + name.split(" ")[0]);
    text(byId("today-label"), dateLabel(dateString(new Date()), { weekday: "long", month: "long", day: "numeric", year: "numeric" }));
    loadMeetings();
  }
  function loadMeetings() {
    notify("Refreshing your workspace…", false);
    authorized("GET", "/rest/v1/meetings?select=*&user_id=eq." + encodeURIComponent(user.id) + "&order=meeting_date.asc,start_time.asc", null, function (err, rows) {
      if (err) { notify("Unable to load meetings: " + err.message, true); return; }
      meetings = rows || [];
      show(byId("app-notice"), false);
      renderAll();
    });
  }
  function renderAll() {
    renderDashboard();
    renderCalendar();
    renderSelectedDate();
    renderStats();
    if (currentView === "meetings") renderDirectory();
  }
  function renderStats() {
    var today = dateString(new Date());
    var now = new Date();
    var day = now.getDay(), mondayOffset = day === 0 ? -6 : 1 - day;
    var weekStart = dateString(addDays(now, mondayOffset));
    var weekEnd = dateString(addDays(parseDate(weekStart), 6));
    var todayRows = meetings.filter(function (m) { return m.meeting_date === today && m.status !== "Cancelled"; });
    var upcoming = meetings.filter(function (m) {
      return m.status === "Scheduled" && (m.meeting_date > today || (m.meeting_date === today && minutes(m.end_time) >= now.getHours() * 60 + now.getMinutes()));
    });
    var weekRows = meetings.filter(function (m) { return m.meeting_date >= weekStart && m.meeting_date <= weekEnd && m.status !== "Cancelled"; });
    var completed = meetings.filter(function (m) { return m.status === "Completed"; });
    text(byId("stat-today"), todayRows.length);
    text(byId("stat-upcoming"), upcoming.length);
    text(byId("stat-week"), weekRows.length);
    text(byId("stat-completed"), completed.length);
  }
  function makeMeetingCard(m, compact) {
    var card = document.createElement("article"); card.className = "meeting-card";
    var top = append(card, "div", "meeting-card-top");
    var info = append(top, "div", "meeting-info");
    append(info, "div", "meeting-title", m.title || "Untitled meeting");
    append(info, "div", "meeting-meta", (m.client_company || "No client") + " · " + (m.category || "Meeting"));
    append(info, "div", "meeting-meta", dateLabel(m.meeting_date) + " · " + timeLabel(m.start_time) + " – " + timeLabel(m.end_time) + " · " + duration(m.start_time, m.end_time));
    if (m.contact_person) append(info, "div", "meeting-meta", "Contact: " + m.contact_person + (m.contact_email ? " · " + m.contact_email : ""));
    if (m.physical_location) append(info, "div", "meeting-meta", "Location: " + m.physical_location);
    var status = append(top, "span", "status" + (m.status === "Completed" ? " completed" : (m.status === "Cancelled" ? " cancelled" : "")), m.status || "Scheduled");
    var actions = append(card, "div", "meeting-actions");
    button(actions, "Edit details", "", function () { openEditor(m); });
    if (m.online_url && /^https?:\/\//i.test(m.online_url)) {
      var a = append(actions, "a", "", "Join meeting");
      a.href = m.online_url; a.target = "_blank"; a.rel = "noopener";
    }
    if (!compact && m.status === "Scheduled") {
      button(actions, "Mark complete", "", function () { updateStatus(m, "Completed"); });
    }
    return card;
  }
  function renderList(target, rows, emptyTitle, emptyText, compact) {
    var el = byId(target); el.innerHTML = "";
    if (!rows.length) {
      var empty = append(el, "div", "empty-state");
      append(empty, "strong", "", emptyTitle);
      append(empty, "span", "", emptyText);
      return;
    }
    rows.forEach(function (m) { el.appendChild(makeMeetingCard(m, compact)); });
  }
  function renderDashboard() {
    var today = dateString(new Date()), now = new Date();
    var todayRows = meetings.filter(function (m) { return m.meeting_date === today && m.status !== "Cancelled"; }).sort(sortChronological);
    var upcoming = meetings.filter(function (m) {
      return m.status === "Scheduled" && (m.meeting_date > today || (m.meeting_date === today && minutes(m.end_time) >= now.getHours() * 60 + now.getMinutes()));
    }).sort(sortChronological).slice(0, 6);
    var recent = meetings.slice(0).sort(function (a, b) { return String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at)); }).slice(0, 4);
    text(byId("today-subtitle"), todayRows.length ? todayRows.length + " session" + (todayRows.length === 1 ? "" : "s") + " on your calendar today" : "No active meetings scheduled for today");
    renderList("today-list", todayRows, "Your schedule is clear today", "Schedule a discovery call, demonstration or follow-up to get started.", false);
    renderList("upcoming-list", upcoming, "No upcoming meetings queued", "Use the calendar or Schedule Meeting button to plan ahead.", true);
    renderList("recent-list", recent, "No meeting history yet", "Your recently updated meetings will appear here.", true);
  }
  function setView(view) {
    currentView = view;
    show(byId("dashboard-view"), view === "dashboard");
    show(byId("calendar-view"), view === "calendar");
    show(byId("meetings-view"), view === "meetings");
    show(byId("settings-view"), view === "settings");
    byId("nav-dashboard").className = "nav-button" + (view === "dashboard" ? " active" : "");
    byId("nav-calendar").className = "nav-button" + (view === "calendar" ? " active" : "");
    byId("nav-meetings").className = "nav-button" + (view === "meetings" ? " active" : "");
    byId("nav-settings").className = "nav-button" + (view === "settings" ? " active" : "");
    show(byId("meeting-editor"), false);
    if (view === "calendar") renderCalendar();
    if (view === "meetings") renderDirectory();
    if (view === "settings") loadProfileSettings();
  }
  function setCalendarMode(mode) {
    calendarMode = mode;
    var controls = document.getElementsByClassName("view-button");
    for (var i = 0; i < controls.length; i++) controls[i].className = "view-button" + (controls[i].getAttribute("data-view") === mode ? " active" : "");
    renderCalendar();
  }
  function meetingsInRange(start, end) {
    return meetings.filter(function (m) { return m.meeting_date >= start && m.meeting_date <= end && m.status !== "Cancelled"; }).sort(sortChronological);
  }
  function renderCalendar() {
    if (currentView !== "calendar") return;
    var grid = byId("calendar-grid"); grid.innerHTML = "";
    if (calendarMode === "month") {
      var year = visibleMonth.getFullYear(), month = visibleMonth.getMonth();
      text(byId("calendar-title"), visibleMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" }));
      var weekdays = append(grid, "div", "calendar-weekdays");
      var weekdayNames = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
      if (profileDefaults.weekStartsOn === 1) weekdayNames = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
      weekdayNames.forEach(function (d) { append(weekdays, "div", "calendar-weekday", d); });
      var days = append(grid, "div", "calendar-days");
      var first = new Date(year, month, 1);
      var offset = (first.getDay() - profileDefaults.weekStartsOn + 7) % 7;
      var start = addDays(first, -offset);
      var today = dateString(new Date());
      for (var i = 0; i < 42; i++) {
        var date = addDays(start, i), key = dateString(date), dayRows = meetingsOn(key);
        var cls = "calendar-day" + (date.getMonth() !== month ? " outside" : "") + (key === selectedDate ? " selected" : "") + (key === today ? " today" : "");
        var cell = button(days, "", cls, (function (k) { return function () { selectedDate = k; renderCalendar(); renderSelectedDate(); }; }(key)));
        append(cell, "span", "day-number", date.getDate());
        dayRows.slice(0, 2).forEach(function (m) { append(cell, "span", "day-event", timeLabel(m.start_time) + " " + m.title); });
        if (dayRows.length > 2) append(cell, "span", "day-event", "+" + (dayRows.length - 2) + " more");
      }
    } else if (calendarMode === "week") {
      var base = parseDate(selectedDate), weekday = base.getDay(), weekStart = addDays(base, -((weekday - profileDefaults.weekStartsOn + 7) % 7));
      var weekEnd = addDays(weekStart, 6);
      text(byId("calendar-title"), dateLabel(dateString(weekStart), { month: "short", day: "numeric" }) + " – " + dateLabel(dateString(weekEnd), { month: "short", day: "numeric", year: "numeric" }));
      var week = append(grid, "div", "calendar-week-view");
      for (var w = 0; w < 7; w++) {
        var wd = addDays(weekStart, w), wk = dateString(wd), rows = meetingsOn(wk);
        var day = button(week, "", "week-day" + (wk === selectedDate ? " selected" : ""), (function (k) { return function () { selectedDate = k; renderCalendar(); renderSelectedDate(); }; }(wk)));
        append(day, "div", "week-day-name", wd.toLocaleDateString("en-US", { weekday: "short" }));
        append(day, "div", "week-day-number", wd.getDate());
        rows.slice(0, 4).forEach(function (m) { append(day, "div", "week-event", timeLabel(m.start_time) + " " + m.title); });
        if (rows.length > 4) append(day, "div", "week-event", "+" + (rows.length - 4) + " more");
      }
    } else {
      text(byId("calendar-title"), dateLabel(selectedDate, { weekday: "long", month: "long", day: "numeric", year: "numeric" }));
      var dayView = append(grid, "div", "day-view");
      append(dayView, "div", "day-view-date", dateLabel(selectedDate, { weekday: "long", month: "long", day: "numeric", year: "numeric" }));
      var rowsForDay = meetingsOn(selectedDate);
      if (!rowsForDay.length) append(dayView, "div", "empty-state", "No meetings scheduled for this day.");
      rowsForDay.forEach(function (m) { dayView.appendChild(makeMeetingCard(m, false)); });
    }
  }
  function renderSelectedDate() {
    text(byId("selected-date-title"), dateLabel(selectedDate, { weekday: "long", month: "long", day: "numeric" }));
    var rows = meetingsOn(selectedDate);
    text(byId("selected-date-subtitle"), rows.length ? rows.length + " meeting" + (rows.length === 1 ? "" : "s") + " scheduled" : "No meetings scheduled for this date");
    renderList("selected-date-list", rows, "Nothing scheduled", "Select another date or add a meeting to this day.", false);
  }
  function moveCalendar(amount) {
    if (calendarMode === "month") visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + amount, 1);
    else selectedDate = dateString(addDays(parseDate(selectedDate), amount * (calendarMode === "week" ? 7 : 1)));
    renderCalendar(); renderSelectedDate();
  }
  function defaultEndTime(start, durationMinutes) { var p=String(start).split(":"); var total=Number(p[0])*60+Number(p[1]||0)+Number(durationMinutes||45); if(total>=1440) total=1439; var h=Math.floor(total/60),m=total%60; return (h<10?"0":"")+h+":"+(m<10?"0":"")+m; }
  function openEditor(meeting, defaults) {
    editingId = meeting ? meeting.id : null;
    text(byId("editor-title"), meeting ? "Edit meeting" : "Schedule a meeting");
    show(byId("delete-meeting"), !!meeting);
    text(byId("save-meeting"), meeting ? "Save changes" : "Create meeting");
    show(byId("editor-error"), false);
    var values = {
      "meeting-title": meeting ? meeting.title : "",
      "client-company": meeting ? meeting.client_company : "",
      "contact-person": meeting ? (meeting.contact_person || "") : "",
      "contact-email": meeting ? (meeting.contact_email || "") : "",
      "meeting-category": meeting ? meeting.category : "Discovery",
      "meeting-status": meeting ? meeting.status : "Scheduled",
      "meeting-date": meeting ? meeting.meeting_date : ((defaults && defaults.date) || selectedDate || dateString(new Date())),
      "start-time": meeting ? String(meeting.start_time).slice(0,5) : ((defaults && defaults.start) || "10:00"),
      "end-time": meeting ? String(meeting.end_time).slice(0,5) : ((defaults && defaults.end) || defaultEndTime("10:00", profileDefaults.duration)),
      "reminder-minutes": meeting && meeting.reminder_minutes !== null ? String(meeting.reminder_minutes) : String(profileDefaults.reminder),
      "meeting-location": meeting ? (meeting.physical_location || "") : "",
      "meeting-url": meeting ? (meeting.online_url || "") : "",
      "meeting-agenda": meeting ? (meeting.agenda || "") : "",
      "meeting-notes": meeting ? (meeting.notes || "") : ""
    };
    Object.keys(values).forEach(function (id) { byId(id).value = values[id] === null ? "" : values[id]; });
    show(byId("meeting-editor"), true);
    setTimeout(function () { window.scrollTo(0, byId("meeting-editor").offsetTop - 12); }, 30);
  }
  function closeEditor() {
    show(byId("meeting-editor"), false); editingId = null; byId("meeting-form").reset();
  }
  function formValue(id) { return byId(id).value; }
  function reminderSync(meeting, callback) {
    var rid = "/rest/v1/reminders?meeting_id=eq." + encodeURIComponent(meeting.id);
    authorized("DELETE", rid, null, function (delErr) {
      if (delErr) return callback(delErr);
      if (!meeting.reminder_minutes || meeting.status !== "Scheduled") return callback(null);
      var p = String(meeting.start_time).split(":");
      var at = new Date(parseDate(meeting.meeting_date).getFullYear(), parseDate(meeting.meeting_date).getMonth(), parseDate(meeting.meeting_date).getDate(), Number(p[0]), Number(p[1] || 0));
      at.setMinutes(at.getMinutes() - Number(meeting.reminder_minutes));
      authorized("POST", "/rest/v1/reminders", {
        user_id: user.id, meeting_id: meeting.id, minutes_before: Number(meeting.reminder_minutes),
        remind_at: at.toISOString(), sent: false
      }, function (err) { callback(err); });
    });
  }
  function saveMeeting(event) {
    if (event && event.preventDefault) event.preventDefault();
    var title = formValue("meeting-title").replace(/^\s+|\s+$/g, "");
    var company = formValue("client-company").replace(/^\s+|\s+$/g, "");
    var start = formValue("start-time"), end = formValue("end-time"), url = formValue("meeting-url").replace(/^\s+|\s+$/g, "");
    var error = "";
    if (!title || !company || !formValue("meeting-date") || !start || !end) error = "Complete the required title, client, date and time fields.";
    else if (end <= start) error = "End time must be later than start time.";
    else if (url && !/^https?:\/\//i.test(url)) error = "The meeting URL must begin with http:// or https://.";
    else if (formValue("contact-email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formValue("contact-email"))) error = "Enter a valid contact email address.";
    if (error) { text(byId("editor-error"), error); show(byId("editor-error"), true); return false; }
    var payload = {
      user_id: user.id, title: title, client_company: company,
      contact_person: formValue("contact-person"), contact_email: formValue("contact-email"),
      category: formValue("meeting-category"), status: formValue("meeting-status"),
      meeting_date: formValue("meeting-date"), start_time: start, end_time: end,
      reminder_minutes: formValue("reminder-minutes") ? Number(formValue("reminder-minutes")) : null,
      physical_location: formValue("meeting-location"), online_url: url,
      agenda: formValue("meeting-agenda"), notes: formValue("meeting-notes")
    };
    var saveButton = byId("save-meeting"); saveButton.disabled = true; text(saveButton, "Saving…");
    var method = editingId ? "PATCH" : "POST";
    var path = "/rest/v1/meetings" + (editingId ? "?id=eq." + encodeURIComponent(editingId) + "&user_id=eq." + encodeURIComponent(user.id) : "");
    authorized(method, path, payload, function (err, data) {
      if (err) {
        saveButton.disabled = false; text(saveButton, editingId ? "Save changes" : "Create meeting");
        text(byId("editor-error"), "Unable to save meeting: " + err.message); show(byId("editor-error"), true); return;
      }
      var saved = data && data.length ? data[0] : null;
      if (!saved && editingId) saved = meetings.filter(function (m) { return m.id === editingId; })[0];
      if (saved) {
        reminderSync(saved, function (reminderErr) {
          if (reminderErr) notify("Meeting saved, but its reminder could not be refreshed: " + reminderErr.message, true);
          else notify(editingId ? "Meeting updated successfully." : "Meeting created successfully.", false);
          closeEditor(); loadMeetings();
        });
      } else {
        notify("Meeting saved. Refreshing your workspace…", false);
        closeEditor(); loadMeetings();
      }
    });
    return false;
  }
  function updateStatus(meeting, status) {
    authorized("PATCH", "/rest/v1/meetings?id=eq." + encodeURIComponent(meeting.id) + "&user_id=eq." + encodeURIComponent(user.id), { status: status }, function (err, data) {
      if (err) notify("Unable to update meeting: " + err.message, true);
      else {
        var changed = data && data.length ? data[0] : null;
        if (changed) reminderSync(changed, function (reminderErr) {
          if (reminderErr) notify("Status updated, but reminder sync needs attention: " + reminderErr.message, true);
          else notify("Meeting marked " + status.toLowerCase() + ".", false);
          loadMeetings();
        });
        else { notify("Meeting marked " + status.toLowerCase() + ".", false); loadMeetings(); }
      }
    });
  }
  function deleteMeeting() {
    if (!editingId || !window.confirm("Delete this meeting? This cannot be undone.")) return;
    var id = editingId, del = byId("delete-meeting"); del.disabled = true; text(del, "Deleting…");
    authorized("DELETE", "/rest/v1/meetings?id=eq." + encodeURIComponent(id) + "&user_id=eq." + encodeURIComponent(user.id), null, function (err) {
      del.disabled = false; text(del, "Delete meeting");
      if (err) { text(byId("editor-error"), "Unable to delete meeting: " + err.message); show(byId("editor-error"), true); return; }
      closeEditor(); notify("Meeting deleted.", false); loadMeetings();
    });
  }
  function login(email, password, done) {
    request("POST", "/auth/v1/token?grant_type=password", { email: email, password: password }, null, function (err, data) {
      if (err) return done(err);
      if (!data || !data.access_token || !data.user) return done(new Error("Sign-in did not return a valid session."));
      saveSession(data); done(null);
    });
  }

  function renderDirectory() {
    var target = byId("directory-list");
    if (!target) return;
    target.innerHTML = "";
    var q = (byId("directory-search").value || "").toLowerCase().replace(/^\s+|\s+$/g, "");
    var status = byId("directory-status").value;
    var category = byId("directory-category").value;
    var rows = meetings.filter(function (m) {
      var hay = [m.title,m.client_company,m.contact_person,m.contact_email,m.agenda,m.notes].join(" ").toLowerCase();
      return (!q || hay.indexOf(q) >= 0) && (status === "All" || m.status === status) && (category === "All" || m.category === category);
    }).sort(function(a,b){return sortChronological(b,a);});
    text(byId("directory-count"), rows.length + " meeting" + (rows.length === 1 ? "" : "s") + " · " + meetings.length + " total");
    if (!rows.length) {
      var empty = append(target,"div","empty-state");
      append(empty,"strong","","No matching meetings");
      append(empty,"span","","Try changing your search or filters, or schedule a new meeting.");
      return;
    }
    rows.forEach(function(m){target.appendChild(makeMeetingCard(m,false));});
  }
  function loadProfileSettings() {
    if (!user) return;
    authorized("GET","/rest/v1/profiles?select=*&id=eq."+encodeURIComponent(user.id),null,function(err,rows){
      if (err) { settingsNotice("Unable to load profile settings: "+err.message,true); return; }
      var p = rows && rows.length ? rows[0] : {};
      byId("profile-name").value = p.full_name || (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || "";
      byId("profile-role").value = p.role_title || "";
      byId("profile-email").value = p.email || user.email || "";
      byId("profile-timezone").value = p.timezone || "Africa/Lagos";
      profileDefaults.reminder = Number(p.default_reminder_minutes || 15);
      profileDefaults.duration = Number(p.default_duration_minutes || 45);
      profileDefaults.weekStartsOn = p.week_starts_on === 0 ? 0 : 1;
      byId("profile-reminder").value = String(profileDefaults.reminder);
      byId("profile-duration").value = String(profileDefaults.duration);
      byId("profile-week-start").value = String(p.week_starts_on === 0 ? 0 : 1);
      byId("profile-browser-notifications").checked = !!p.browser_notifications_enabled;
      byId("profile-email-reminders").checked = !!p.email_reminders_enabled;
      show(byId("settings-notice"),false);
    });
  }
  function settingsNotice(message,isError) {
    var el=byId("settings-notice"); text(el,message);
    el.className="notice"+(isError?" error":""); show(el,true);
  }
  function saveProfileSettings(event) {
    if(event&&event.preventDefault) event.preventDefault();
    var payload={
      id:user.id,email:user.email||byId("profile-email").value,
      full_name:byId("profile-name").value.replace(/^\s+|\s+$/g,""),
      role_title:byId("profile-role").value.replace(/^\s+|\s+$/g,"")||"Solutions Architect",
      timezone:byId("profile-timezone").value,
      default_reminder_minutes:Number(byId("profile-reminder").value),
      default_duration_minutes:Number(byId("profile-duration").value),
      week_starts_on:Number(byId("profile-week-start").value),
      browser_notifications_enabled:byId("profile-browser-notifications").checked,
      email_reminders_enabled:byId("profile-email-reminders").checked
    };
    if(!payload.full_name){settingsNotice("Enter your name before saving.",true);return false;}
    profileDefaults.reminder=payload.default_reminder_minutes; profileDefaults.duration=payload.default_duration_minutes; profileDefaults.weekStartsOn=payload.week_starts_on;
    var btn=byId("settings-save");btn.disabled=true;text(btn,"Saving…");
    function finishSave(saveErr){
      btn.disabled=false;text(btn,"Save settings");
      if(saveErr){settingsNotice("Unable to save settings: "+saveErr.message,true);return;}
      settingsNotice("Your settings have been saved.",false);
      text(byId("welcome-name"),"Welcome back, "+payload.full_name.split(" ")[0]);
    }
    function insertProfile(insertErr){finishSave(insertErr);}
    function patchProfile(nextPayload){
      authorized("PATCH","/rest/v1/profiles?id=eq."+encodeURIComponent(user.id),nextPayload,function(err,rows){
        if(err && /default_duration_minutes|week_starts_on|column/i.test(err.message)){
          var compatible={};Object.keys(nextPayload).forEach(function(k){if(k!=="default_duration_minutes"&&k!=="week_starts_on")compatible[k]=nextPayload[k];});
          patchProfileFallback(compatible);return;
        }
        if(err){finishSave(err);return;}
        if(!rows||!rows.length)authorized("POST","/rest/v1/profiles",nextPayload,insertProfile);
        else finishSave(null);
      });
    }
    function patchProfileFallback(compatible){
      authorized("PATCH","/rest/v1/profiles?id=eq."+encodeURIComponent(user.id),compatible,function(err,rows){
        if(err){finishSave(err);return;}
        if(!rows||!rows.length)authorized("POST","/rest/v1/profiles",compatible,insertProfile);
        else finishSave(null);
      });
    }
    patchProfile(payload);
    return false;
  }
  function csvCell(value){return '"'+String(value===null||value===undefined?"":value).replace(/"/g,'""')+'"';}
  function downloadFile(name,type,content) {
    var blob=new Blob([content],{type:type});
    var url=window.URL.createObjectURL(blob);
    var a=document.createElement("a");a.href=url;a.download=name;
    document.body.appendChild(a);a.click();document.body.removeChild(a);
    window.setTimeout(function(){window.URL.revokeObjectURL(url);},1000);
  }
  function icsEscape(value) {
    return String(value || "").replace(/\\/g,"\\\\").replace(/,/g,"\\,").replace(/;/g,"\\;").replace(/\r?\n/g,"\\n");
  }
  function exportMeetings(format) {
    var rows=meetings.slice(0).sort(sortChronological);
    if(format==="json") {
      downloadFile("primemeet-meetings-"+dateString(new Date())+".json","application/json;charset=utf-8",JSON.stringify(rows,null,2));
    } else if(format==="csv") {
      var cols=["title","client_company","contact_person","contact_email","category","meeting_date","start_time","end_time","status","physical_location","online_url","agenda","notes","reminder_minutes"];
      var csv=[cols.join(",")];
      rows.forEach(function(m){csv.push(cols.map(function(k){return csvCell(m[k]);}).join(","));});
      downloadFile("primemeet-meetings-"+dateString(new Date())+".csv","text/csv;charset=utf-8","\uFEFF"+csv.join("\r\n"));
    } else {
      var lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//KOASTA Technologies//PrimeMeet//EN"];
      rows.filter(function(m){return m.status!=="Cancelled";}).forEach(function(m){
        var start=String(m.meeting_date).replace(/-/g,"")+"T"+String(m.start_time).replace(/:/g,"").slice(0,4)+"00";
        var end=String(m.meeting_date).replace(/-/g,"")+"T"+String(m.end_time).replace(/:/g,"").slice(0,4)+"00";
        lines.push("BEGIN:VEVENT","UID:"+icsEscape(m.id)+"@primemeet","DTSTAMP:"+new Date().toISOString().replace(/[-:]/g,"").replace(/\.\d{3}/,""),"DTSTART:"+start,"DTEND:"+end,"SUMMARY:"+icsEscape(m.title||"Meeting"),"DESCRIPTION:"+icsEscape(m.agenda||""),"END:VEVENT");
      });
      lines.push("END:VCALENDAR");
      downloadFile("primemeet-calendar-"+dateString(new Date())+".ics","text/calendar;charset=utf-8",lines.join("\r\n"));
    }
  }
  function updatePassword(event) {
    if(event&&event.preventDefault)event.preventDefault();
    var p=byId("new-password").value,confirm=byId("confirm-password").value;
    if(p.length<8){settingsNotice("Use a password with at least 8 characters.",true);return false;}
    if(p!==confirm){settingsNotice("The passwords do not match.",true);return false;}
    var btn=byId("password-save");btn.disabled=true;text(btn,"Updating…");
    authorized("PUT","/auth/v1/user",{password:p},function(err){
      btn.disabled=false;text(btn,"Update password");
      if(err){settingsNotice("Unable to update password: "+err.message,true);return;}
      byId("password-form").reset();settingsNotice("Your password has been updated.",false);
    });
    return false;
  }

  byId("login-form").onsubmit = function (event) {
    if (event.preventDefault) event.preventDefault();
    var btn = byId("login-button"); btn.disabled = true; text(btn, "Signing in…"); show(byId("login-error"), false);
    if (!apiUrl || !anonKey || anonKey.indexOf("%VITE_") === 0) {
      text(byId("login-error"), "PrimeMeet configuration is unavailable. Please contact the administrator.");
      show(byId("login-error"), true); btn.disabled = false; text(btn, "Sign in"); return false;
    }
    login(formValue("email").replace(/^\s+|\s+$/g, "").toLowerCase(), formValue("password"), function (err) {
      btn.disabled = false; text(btn, "Sign in");
      if (err) { text(byId("login-error"), err.message); show(byId("login-error"), true); return; }
      showWorkspace();
    });
    return false;
  };
  byId("meeting-form").onsubmit = saveMeeting;
  byId("refresh-workspace").onclick = loadMeetings;
  byId("signout").onclick = function () {
    if (session && session.access_token) request("POST", "/auth/v1/logout", {}, session.access_token, function () {});
    clearSession(); show(byId("login-view"), true); show(byId("app-view"), false); show(byId("signout"), false);
  };
  byId("nav-dashboard").onclick = function () { setView("dashboard"); };
  byId("nav-meetings").onclick = function(){setView("meetings");};
  byId("nav-settings").onclick = function(){setView("settings");};
  byId("directory-add").onclick = function(){openEditor(null,{date:dateString(new Date())});};
  byId("directory-search").onkeyup = renderDirectory;
  byId("directory-status").onchange = renderDirectory;
  byId("directory-category").onchange = renderDirectory;
  byId("export-csv").onclick = function(){exportMeetings("csv");};
  byId("export-json").onclick = function(){exportMeetings("json");};
  byId("export-ics").onclick = function(){exportMeetings("ics");};
  byId("settings-form").onsubmit = saveProfileSettings;
  byId("password-form").onsubmit = updatePassword;

  byId("nav-calendar").onclick = function () { setView("calendar"); };
  byId("open-calendar").onclick = function () { setView("calendar"); };
  byId("new-meeting").onclick = function () { openEditor(null, { date: dateString(new Date()) }); };
  byId("today-add").onclick = function () { openEditor(null, { date: dateString(new Date()) }); };
  byId("selected-date-add").onclick = function () { openEditor(null, { date: selectedDate }); };
  byId("editor-close").onclick = closeEditor;
  byId("cancel-editor").onclick = closeEditor;
  byId("delete-meeting").onclick = deleteMeeting;
  byId("calendar-prev").onclick = function () { moveCalendar(-1); };
  byId("calendar-next").onclick = function () { moveCalendar(1); };
  byId("calendar-today").onclick = function () { selectedDate = dateString(new Date()); visibleMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1); renderCalendar(); renderSelectedDate(); };
  var viewButtons = document.getElementsByClassName("view-button");
  for (var i = 0; i < viewButtons.length; i++) viewButtons[i].onclick = function () { setCalendarMode(this.getAttribute("data-view")); };

  try {
    var stored = localStorage.getItem(sessionKey);
    if (stored) {
      var parsed = JSON.parse(stored);
      if (parsed && parsed.access_token && parsed.user) { session = parsed; user = parsed.user; showWorkspace(); }
    }
  } catch (e) {}
}());