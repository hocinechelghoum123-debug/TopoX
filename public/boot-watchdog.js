// External boot watchdog: the production CSP correctly blocks inline
// scripts, so this recovery path must be a same-origin file.
// French first for a new visitor; a stored language choice wins,
// and Arabic is the only RTL one.
setTimeout(function () {
  var splash = document.querySelector("[data-boot-splash]");
  if (!splash) return; // app mounted; nothing to do
  var lang = "fr";
  try {
    var stored = window.localStorage.getItem("massahi-lang");
    if (stored === "fr" || stored === "ar" || stored === "en") lang = stored;
  } catch (e) {
    // storage unavailable; French default
  }
  var text = lang === "ar"
    ? {
        dir: "rtl",
        title: "التحميل أخذ وقتاً أطول من المعتاد",
        body: "تحقق من الاتصال ثم أعد التحميل. بياناتك محفوظة ولن تضيع.",
        retry: "إعادة التحميل",
      }
    : lang === "en"
      ? {
          dir: "ltr",
          title: "Loading is taking longer than usual",
          body: "Check your connection, then reload. Your data is saved and will not be lost.",
          retry: "Reload",
        }
      : {
          dir: "ltr",
          title: "Le chargement prend plus de temps que d'habitude",
          body: "Vérifiez votre connexion, puis rechargez. Vos données sont conservées et ne seront pas perdues.",
          retry: "Recharger",
        };
  splash.setAttribute("dir", text.dir);
  splash.innerHTML =
    '<div dir="ltr" style="font-size:34px;font-weight:800;letter-spacing:.16em;color:#0b5d3b">TOP<span style="color:#d9a800">O</span>X</div>' +
    '<p style="font-size:19px;font-weight:700;margin:6px 0 0">' + text.title + "</p>" +
    '<p style="color:#4d6357;margin:0;max-width:320px">' + text.body + "</p>" +
    '<button type="button" id="topox-boot-reload" style="min-height:50px;padding:0 30px;border:none;border-radius:999px;background:#f5c400;color:#1a2b12;font-weight:800;font-size:16px">' + text.retry + "</button>";
  var button = document.getElementById("topox-boot-reload");
  if (button) {
    button.addEventListener("click", function () {
      window.location.reload();
    });
  }
}, 20000);
