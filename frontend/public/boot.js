// Apply the saved or preferred theme before first paint. External file so the
// Content-Security-Policy can stay script-src 'self' with no inline scripts.
(function () {
  var theme = "light";
  try {
    var raw = localStorage.getItem("resolvegraph:v1:state");
    var saved = raw ? JSON.parse(raw).theme : null;
    if (saved === "light" || saved === "dark") theme = saved;
    else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) theme = "dark";
  } catch (e) {
    theme = "light";
  }
  document.documentElement.dataset.theme = theme;
})();
