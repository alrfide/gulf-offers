/* Gulf Offers motion: one orchestrated hero reveal + varied section reveals.
   Respects prefers-reduced-motion; content is visible if GSAP fails to load. */
(function () {
  "use strict";
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* sticky mobile CTA: show after hero, hide near final CTA */
  var bar = document.querySelector(".sticky-cta");
  if (bar) {
    document.body.classList.add("has-sticky");
    var final = document.querySelector(".final");
    var ticking = false;
    function onScroll() {
      if (ticking) return; ticking = true;
      requestAnimationFrame(function () {
        var y = window.scrollY;
        var nearFinal = final && final.getBoundingClientRect().top < window.innerHeight * 0.85;
        bar.classList.toggle("show", y > 520 && !nearFinal);
        ticking = false;
      });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  if (reduced || !window.gsap) return;
  var els = Array.prototype.slice.call(document.querySelectorAll("[data-reveal]"));
  if (!els.length) return;
  els.forEach(function (el) { el.classList.add("will-reveal"); });

  function show(el, delay) {
    var kind = el.getAttribute("data-reveal") || "rise";
    var vars = { opacity: 1, duration: 0.7, delay: delay || 0, ease: "power3.out", clearProps: "transform,clipPath" };
    if (kind === "rise" || kind === "side") vars.y = 0, vars.x = 0;
    if (kind === "clip") vars.clipPath = "inset(0 0 0% 0)", vars.duration = 0.9;
    gsap.to(el, vars);
  }

  /* hero: choreographed once */
  var hero = els.filter(function (el) { return el.closest("header,.hero"); });
  hero.forEach(function (el, i) { show(el, 0.08 + i * 0.09); });

  var rest = els.filter(function (el) { return hero.indexOf(el) === -1; });
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { show(en.target, 0); io.unobserve(en.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    rest.forEach(function (el) { io.observe(el); });
  } else {
    rest.forEach(function (el) { show(el, 0); });
  }
  /* safety: never leave content hidden */
  setTimeout(function () {
    els.forEach(function (el) {
      if (getComputedStyle(el).opacity === "0" && el.getBoundingClientRect().top < window.innerHeight) show(el, 0);
    });
  }, 2600);
})();
