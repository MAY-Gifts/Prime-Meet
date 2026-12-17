(function () {
  "use strict";
  var config = window.PRIMEMEET_CONFIG || {};
  var apiUrl = (config.supabaseUrl || "").replace(/\/$/, "");
  var anonKey = config.supabaseAnonKey || "";
  var sessionKey = "primemeet_legacy_session";
  var user = null;
  var session = null;
  var byId = function (id) { return document.getElementById(id); };
  function show(el, yes) { if (yes) { el.className = el.className.replace(/\s*hidden/g, ""); } else if (el.className.indexOf("hidden") < 0) { el.className += " hidden"; } }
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
      try { data = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch (e) { data = null; }
      if (xhr.status >= 200 && xhr.status < 300) callback(null, data, xhr);
      else callback(new Error((data && (data.msg || data.message || data.error_description || data.error)) || ("Request failed (" + xhr.status + ")")), data, xhr);
    };
    xhr.onerror = function () { callback(new Error("Network error. Check the iPad internet connection.")); };
    xhr.send(body ? JSON.stringify(body) : null);
  }
  function notify(message, isError) {
    var el = byId("app-notice");
    el.innerHTML = "";
    el.appendChild(document.createTextNode(message));
    el.className = "notice" + (isError ? " error" : "");
    show(el, true);
  }
  function saveSession(data) {
    session = data;
    user = data.user;
    try { localStorage.setItem(sessionKey, JSON.stringify(data)); } catch (e) {}
  }
  function clearSession() {
    session = null; user = null;
    try { localStorage.removeItem(sessionKey); } catch (e) {}
  }
  function openWorkspace() {
    show(byId("login-view"), false);
    show(byId("app-view"), true);
    show(byId("signout"), true);
    byId("welcome-name").innerHTML = "";
    byId("welcome-name").appendChild(document.createTextNode((user && user.user_metadata && user.user_metadata.full_name) || (user && user.email) || "Your meetings"));
    loadMeetings();
  }
  function login(email, password, done) {
    request("POST", "/auth/v1/token?grant_type=password", { email: email, password: password }, null, function (err, data) {
      if (err) return done(err);
      if (!data || !data.access_token || !data.user) return done(new Error("Sign-in did not return a valid session."));
      saveSession(data);
      done(null);
    });
  }
  function loadMeetings() {
    var list = byId("meeting-list");
    list.innerHTML = "Loading meetings…";
    var path = "/rest/v1/meetings?select=id,title,client_company,meeting_date,start_time,end_time,category,status,physical_location,online_url,agenda&user_id=eq." + encodeURIComponent(user.id) + "&order=meeting_date.asc,start_time.asc";
    request("GET", path, null, session.access_token, function (err, rows) {
      if (err) {
        if (err.message.toLowerCase().indexOf("jwt") >= 0 || err.message.toLowerCase().indexOf("token") >= 0) {
          refreshSession(function (refreshError) { if (!refreshError) loadMeetings(); else notify("Your session has expired. Please sign in again.", true); });
          return;
        }
        list.innerHTML = "";
        list.appendChild(document.createTextNode(err.message));
        return;
      }
      renderMeetings(rows || []);
    });
  }
  function refreshSession(done) {
    if (!session || !session.refresh_token) return done(new Error("No refresh token"));
    request("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: session.refresh_token }, null, function (err, data) {
      if (err) { clearSession(); show(byId("login-view"), true); show(byId("app-view"), false); show(byId("signout"), false); return done(err); }
      saveSession(data); done(null);
    });
  }
  function renderMeetings(rows) {
    var list = byId("meeting-list");
    list.innerHTML = "";
    if (!rows.length) {
      var empty = document.createElement("p"); empty.className = "muted"; empty.appendChild(document.createTextNode("No meetings found. Add your first meeting below.")); list.appendChild(empty); return;
    }
    rows.forEach(function (m) {
      var card = document.createElement("div"); card.className = "meeting-card";
      var title = document.createElement("div"); title.className = "meeting-title"; title.appendChild(document.createTextNode(m.title || "Untitled meeting")); card.appendChild(title);
      var meta = document.createElement("div"); meta.className = "meeting-meta";
      meta.appendChild(document.createTextNode((m.client_company || "No client") + " · " + (m.meeting_date || "") + " · " + (m.start_time || "").slice(0,5) + "–" + (m.end_time || "").slice(0,5)));
      card.appendChild(meta);
      var status = document.createElement("span"); status.className = "status"; status.appendChild(document.createTextNode(m.status || "Scheduled")); card.appendChild(status);
      if (m.physical_location) { var loc = document.createElement("div"); loc.className = "meeting-meta"; loc.appendChild(document.createTextNode(m.physical_location)); card.appendChild(loc); }
      if (m.online_url) { var link = document.createElement("a"); link.href = m.online_url; link.target = "_blank"; link.rel = "noopener"; link.appendChild(document.createTextNode("Open meeting link")); card.appendChild(link); }
      list.appendChild(card);
    });
  }
  function value(id) { return byId(id).value; }
  byId("login-form").onsubmit = function (event) {
    if (event.preventDefault) event.preventDefault();
    var button = byId("login-button"); button.disabled = true; button.innerHTML = "Signing in…";
    show(byId("login-error"), false);
    if (!apiUrl || !anonKey || anonKey.indexOf("%VITE_") === 0) {
      byId("login-error").innerHTML = "PrimeMeet configuration is unavailable. Please contact the administrator.";
      show(byId("login-error"), true); button.disabled = false; button.innerHTML = "Sign in"; return false;
    }
    login(value("email").replace(/^\s+|\s+$/g, "").toLowerCase(), value("password"), function (err) {
      button.disabled = false; button.innerHTML = "Sign in";
      if (err) { byId("login-error").innerHTML = ""; byId("login-error").appendChild(document.createTextNode(err.message)); show(byId("login-error"), true); return; }
      openWorkspace();
    });
    return false;
  };
  byId("meeting-form").onsubmit = function (event) {
    if (event.preventDefault) event.preventDefault();
    var button = byId("save-meeting"); button.disabled = true; button.innerHTML = "Saving…";
    var payload = {
      user_id: user.id,
      title: value("meeting-title").replace(/^\s+|\s+$/g, ""),
      client_company: value("client-company").replace(/^\s+|\s+$/g, ""),
      category: value("meeting-category"),
      meeting_date: value("meeting-date"),
      start_time: value("start-time"),
      end_time: value("end-time"),
      physical_location: value("meeting-location"),
      online_url: value("meeting-url"),
      agenda: value("meeting-agenda"),
      contact_person: "",
      contact_email: "",
      notes: "",
      reminder_minutes: null,
      status: "Scheduled"
    };
    if (!payload.title || !payload.client_company || !payload.meeting_date || !payload.start_time || !payload.end_time) {
      notify("Please complete the required meeting fields.", true); button.disabled = false; button.innerHTML = "Save meeting"; return false;
    }
    if (payload.online_url && !/^https?:\/\//i.test(payload.online_url)) {
      notify("The online meeting link must start with http:// or https://.", true); button.disabled = false; button.innerHTML = "Save meeting"; return false;
    }
    request("POST", "/rest/v1/meetings", payload, session.access_token, function (err) {
      button.disabled = false; button.innerHTML = "Save meeting";
      if (err) { notify("Unable to save meeting: " + err.message, true); return; }
      byId("meeting-form").reset(); notify("Meeting saved successfully.", false); loadMeetings();
    });
    return false;
  };
  byId("reload").onclick = loadMeetings;
  byId("signout").onclick = function () {
    if (session && session.access_token) request("POST", "/auth/v1/logout", {}, session.access_token, function () {});
    clearSession(); show(byId("login-view"), true); show(byId("app-view"), false); show(byId("signout"), false);
  };
  try {
    var stored = localStorage.getItem(sessionKey);
    if (stored) {
      var parsed = JSON.parse(stored);
      if (parsed && parsed.access_token && parsed.user) { session = parsed; user = parsed.user; openWorkspace(); }
    }
  } catch (e) {}
}());
