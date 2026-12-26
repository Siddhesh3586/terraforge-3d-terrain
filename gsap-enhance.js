/* TerraForge GSAP layer — survey-sheet personality: ledger lines draw in,
   panels rise like map sheets being laid on the table, stamp thumps down.
   No-op without GSAP or with reduced motion; content is never hidden by CSS. */
(function () {
  if (!window.gsap || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var gsap = window.gsap;
  if (window.ScrollTrigger) gsap.registerPlugin(window.ScrollTrigger);

  gsap.from('.hero-copy > *', { y: 26, opacity: 0, duration: .8, stagger: .09, ease: 'back.out(1.6)' });
  gsap.from('.stat-ledger div', { x: 24, opacity: 0, duration: .6, stagger: .08, delay: .25, ease: 'power3.out' });
  gsap.from('.stage-card', { y: 40, opacity: 0, duration: .9, delay: .15, ease: 'power3.out' });
  gsap.fromTo('#stamp',
    { scale: 2.4, opacity: 0, rotate: -18 },
    { scale: 1, opacity: .85, rotate: -7, duration: .45, delay: 1.05, ease: 'power4.in' });

  if (window.ScrollTrigger) {
    gsap.utils.toArray('.panel').forEach(function (panel, i) {
      gsap.from(panel, {
        y: 44, rotate: i % 2 ? .6 : -.6, opacity: 0, duration: .75, ease: 'back.out(1.4)',
        scrollTrigger: { trigger: panel, start: 'top 88%' }
      });
    });
  }
  /* compass needle gentle idle sway (transform only, pauses offscreen) */
  gsap.to('.compass', { rotate: 2.5, duration: 2.6, yoyo: true, repeat: -1, ease: 'sine.inOut' });
})();
