(function () {
  "use strict";
  var TOKEN_KEY = "hearthRemoteToken";
  var pairingScreen = document.getElementById("pairing");
  var remoteScreen = document.getElementById("remote");
  var keyboardScreen = document.getElementById("keyboard");
  var pairHint = document.getElementById("pairHint");
  var pairForm = document.getElementById("pairForm");
  var pairError = document.getElementById("pairError");
  var codeInput = document.getElementById("codeInput");
  var statusEl = document.getElementById("status");

  function token() { return localStorage.getItem(TOKEN_KEY) || ""; }
  function setToken(t) { localStorage.setItem(TOKEN_KEY, t); }

  function showPairing(hint) {
    pairingScreen.classList.remove("hidden");
    remoteScreen.classList.add("hidden");
    keyboardScreen.classList.add("hidden");
    if (hint) pairHint.textContent = hint;
  }
  function showRemote() {
    pairingScreen.classList.add("hidden");
    keyboardScreen.classList.add("hidden");
    remoteScreen.classList.remove("hidden");
    loadApps();
    openLive();
  }
  function showKeyboard() {
    remoteScreen.classList.add("hidden");
    keyboardScreen.classList.remove("hidden");
    typeInput.focus();
  }

  var appsEl = document.getElementById("apps");
  var appsLoaded = false;
  function loadApps() {
    if (appsLoaded) return;
    appsLoaded = true;
    fetch("/api/apps?token=" + encodeURIComponent(token()))
      .then(function (r) { return r.json(); })
      .then(function (list) {
        appsEl.innerHTML = "";
        list.forEach(function (a) {
          var btn = document.createElement("button");
          btn.className = "app-btn";
          var img = document.createElement("img");
          img.loading = "lazy";
          img.src = a.hasBanner
            ? "/api/app-icon?token=" + encodeURIComponent(token()) + "&pkg=" + encodeURIComponent(a.package)
            : "/icon-192.png";
          var label = document.createElement("span");
          label.textContent = a.label;
          btn.appendChild(img);
          btn.appendChild(label);
          btn.addEventListener("click", function () { launchApp(a.package); });
          appsEl.appendChild(btn);
        });
      })
      .catch(function () { appsLoaded = false; });
  }

  function launchApp(pkg) {
    if (navigator.vibrate) navigator.vibrate(15);
    fetch("/api/launch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: token(), package: pkg })
    }).catch(function () {});
  }

  // Asking the TV "am I paired?" is also what makes the TV show its 4-digit code, the moment this
  // page finds it is not paired yet - there is nothing else to tap first.
  function checkState() {
    fetch("/api/state?token=" + encodeURIComponent(token()))
      .then(function (r) {
        if (r.status === 403) { showPairing("This phone isn't on the TV's Wi-Fi."); return null; }
        return r.json();
      })
      .then(function (j) {
        if (!j) return;
        if (j.paired) { showRemote(); statusEl.textContent = "Connected"; }
        else {
          pairForm.classList.remove("hidden");
          pairHint.textContent = "Look at your TV for a 4-digit code.";
          codeInput.focus();
        }
      })
      .catch(function () {
        showPairing("Can't reach your TV. Make sure it's on and you're on its Wi-Fi.");
        setTimeout(checkState, 3000);
      });
  }

  pairForm.addEventListener("submit", function (e) {
    e.preventDefault();
    pairError.classList.add("hidden");
    fetch("/api/pair", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: codeInput.value.trim() })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (j.ok) { setToken(j.token); showRemote(); }
      else { pairError.classList.remove("hidden"); codeInput.value = ""; codeInput.focus(); }
    }).catch(function () { pairError.classList.remove("hidden"); });
  });

  // ---- the live channel (docs: RemoteServer.websocket / LinkKeeper) ----
  // One connection kept open while this page is on screen, like Google's TV remote: a press is a
  // tiny frame on an open socket, not a new connection. While it is open the TV keeps its Wi-Fi
  // awake; it closes when the phone screen goes off so the TV can rest.
  var ws = null, wsOpen = false, wsRetry = null;
  function openLive() {
    if (ws || !token() || document.hidden || remoteScreen.classList.contains("hidden") && keyboardScreen.classList.contains("hidden")) return;
    try { ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws?token=" + encodeURIComponent(token())); }
    catch (e) { ws = null; return; }
    ws.onopen = function () { wsOpen = true; statusEl.textContent = "Connected"; };
    ws.onerror = function () {};
    ws.onclose = function () {
      wsOpen = false; ws = null;
      clearTimeout(wsRetry);
      if (!document.hidden) wsRetry = setTimeout(openLive, 1500);
    };
  }
  function closeLive() {
    clearTimeout(wsRetry);
    if (!ws) return;
    var w = ws; ws = null; wsOpen = false; w.onclose = null;
    try { w.close(); } catch (e) {}
  }
  setInterval(function () { if (wsOpen) { try { ws.send('{"p":1}'); } catch (e) {} } }, 5000);
  document.addEventListener("visibilitychange", function () { if (document.hidden) closeLive(); else openLive(); });
  window.addEventListener("pagehide", closeLive);

  function sendKey(key) {
    if (wsOpen) {
      try { ws.send('{"k":"' + key + '"}'); return; } catch (e) {}
    }
    fetch("/api/key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: token(), key: key })
    }).then(function (r) {
      if (r.status === 401) { closeLive(); showPairing("Pairing expired."); setToken(""); checkState(); }
      else if (r.status === 403) { statusEl.textContent = "Not on the TV's Wi-Fi"; }
      else { statusEl.textContent = "Connected"; openLive(); }
    }).catch(function () { statusEl.textContent = "Can't reach TV"; });
  }

  // Keys fire the moment a finger lands (a click waits for it to lift). Arrows and volume repeat
  // while held, like the real remote.
  var REPEAT = { up: 1, down: 1, left: 1, right: 1, volup: 1, voldown: 1 };
  var holdWait = null, holdRep = null;
  function stopHold() { clearTimeout(holdWait); clearInterval(holdRep); holdWait = holdRep = null; }
  [].forEach.call(document.querySelectorAll("[data-key]"), function (btn) {
    var key = btn.dataset.key;
    btn.addEventListener("pointerdown", function (e) {
      if (e.button > 0) return;
      e.preventDefault();
      stopHold();
      if (navigator.vibrate) navigator.vibrate(12);
      btn.classList.add("pressed");
      sendKey(key);
      if (REPEAT[key]) holdWait = setTimeout(function () { holdRep = setInterval(function () { sendKey(key); }, 110); }, 450);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (n) {
      btn.addEventListener(n, function () { btn.classList.remove("pressed"); stopHold(); });
    });
    // a keyboard or switch-access "click" (no pointer): still works
    btn.addEventListener("click", function (e) { if (e.detail === 0) sendKey(key); });
    btn.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  });

  // The full keyboard: its own screen (not a cramped bar under the D-pad), opened on purpose so
  // typing has room to breathe. Typed or dictated with the phone's own keyboard (its mic key already
  // works here - no speech API needed, which matters on iPhone since Safari has none), then sent as
  // plain text to whatever field is focused on the TV right now, in any app.
  var typeForm = document.getElementById("typeForm");
  var typeInput = document.getElementById("typeInput");
  document.getElementById("openKeyboard").addEventListener("click", showKeyboard);
  document.getElementById("closeKeyboard").addEventListener("click", showRemote);
  typeForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var text = typeInput.value;
    if (!text) return;
    if (navigator.vibrate) navigator.vibrate(15);
    fetch("/api/type", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: token(), text: text })
    }).then(function (r) {
      if (r.status === 401) { showPairing("Pairing expired."); setToken(""); checkState(); return; }
      statusEl.textContent = r.status === 403 ? "Not on the TV's Wi-Fi" : "Connected";
    }).catch(function () { statusEl.textContent = "Can't reach TV"; });
    typeInput.value = "";
    typeInput.focus();
  });

  checkState();
})();
