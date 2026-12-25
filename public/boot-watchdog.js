// External boot watchdog: the production CSP correctly blocks inline
// scripts, so this recovery path must be a same-origin file.
setTimeout(function () {
  var splash = document.querySelector("[data-boot-splash]");
  if (!splash) return; // app mounted; nothing to do
  splash.innerHTML =
    '<div dir="ltr" style="font-size:34px;font-weight:800;letter-spacing:.16em;color:#0b5d3b">TOP<span style="color:#d9a800">O</span>X</div>' +
    '<p style="font-size:19px;font-weight:700;margin:6px 0 0">التحميل أخذ وقتاً أطول من المعتاد</p>' +
    '<p style="color:#4d6357;margin:0;max-width:320px">تحقق من الاتصال ثم أعد التحميل. بياناتك محفوظة ولن تضيع.</p>' +
    '<button type="button" id="topox-boot-reload" style="min-height:50px;padding:0 30px;border:none;border-radius:999px;background:#f5c400;color:#1a2b12;font-weight:800;font-size:16px">إعادة التحميل</button>';
  var button = document.getElementById("topox-boot-reload");
  if (button) {
    button.addEventListener("click", function () {
      window.location.reload();
    });
  }
}, 20000);
