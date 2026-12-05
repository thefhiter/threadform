// Threadform website: scroll reveals, lazy feature clips, hero sound toggle, tour dialog.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // reveal on scroll
  const rev = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); rev.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('.reveal').forEach((el) => (reduce ? el.classList.add('in') : rev.observe(el)));

  // feature clips: load when near, play only while visible
  const vids = new IntersectionObserver((es) => es.forEach((e) => {
    const v = e.target;
    if (e.isIntersecting) {
      if (!v.src && v.dataset.src) v.src = v.dataset.src;
      if (!reduce) v.play().catch(() => {});
    } else v.pause();
  }), { rootMargin: '200px 0px' });
  document.querySelectorAll('video[data-src]').forEach((v) => vids.observe(v));

  // hero ad: sound toggle (starts muted so it can autoplay)
  const ad = document.getElementById('ad');
  const snd = document.querySelector('[data-sound]');
  if (reduce) ad.pause();
  snd.addEventListener('click', () => {
    const on = ad.muted;
    ad.muted = !on;
    if (on) { ad.currentTime = 0; ad.play().catch(() => {}); }
    snd.setAttribute('aria-pressed', String(on));
    snd.setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on');
  });

  // full tour in a dialog, with sound
  const dlg = document.getElementById('tour');
  const tv = dlg.querySelector('video');
  document.querySelector('[data-tour]').addEventListener('click', () => {
    ad.pause();
    dlg.showModal();
    tv.currentTime = 0;
    tv.play().catch(() => {});
  });
  const close = () => { tv.pause(); dlg.close(); if (!reduce) ad.play().catch(() => {}); };
  dlg.querySelector('[data-close]').addEventListener('click', close);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener('cancel', () => { tv.pause(); if (!reduce) ad.play().catch(() => {}); });
})();
