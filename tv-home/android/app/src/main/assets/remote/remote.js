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

  function sendKey(key) {
    if (navigator.vibrate) navigator.vibrate(15);
    fetch("/api/key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: token(), key: key })
    }).then(function (r) {
      if (r.status === 401) { showPairing("Pairing expired."); setToken(""); checkState(); }
      else if (r.status === 403) { statusEl.textContent = "Not on the TV's Wi-Fi"; }
      else { statusEl.textContent = "Connected"; }
    }).catch(function () { statusEl.textContent = "Can't reach TV"; });
  }

  [].forEach.call(document.querySelectorAll("[data-key]"), function (btn) {
    btn.addEventListener("click", function () { sendKey(btn.dataset.key); });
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
