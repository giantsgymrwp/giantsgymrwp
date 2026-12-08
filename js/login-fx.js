// Power Surge: sparks burst when the logo lands, then slow rising embers
(function () {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = document.getElementById('fx'), ctx = cv.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let W = 0, H = 0, parts = [], burstDone = false;
  const t0 = performance.now();
  const rand = (a, b) => a + Math.random() * (b - a);
  function size() { W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  size(); addEventListener('resize', size);

  function burst(px, py, n = 70) {
    const r = document.querySelector('.logo-wrap').getBoundingClientRect();
    const x = px ?? r.left + r.width / 2, y = py ?? r.top + r.height / 2;
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(2, 9);
      parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.5, r: rand(1, 2.6), life: 1, decay: rand(.012, .03),
        c: Math.random() < .3 ? '255,255,255' : '255,230,0', g: .18, spark: true });
    }
  }
  function tick(now) {
    ctx.clearRect(0, 0, W, H);
    if (!burstDone && now - t0 > 600) { burst(); burstDone = true; }
    if (parts.length < 40 && Math.random() < .25)
      parts.push({ x: rand(0, W), y: H + 5, vx: rand(-.2, .2), vy: rand(-.9, -.4), r: rand(1, 2.2), life: 1, decay: rand(.002, .005), c: '255,200,0' });
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy;
      if (p.g) { p.vy += p.g; p.vx *= .985; }
      p.life -= p.decay;
      const a = Math.max(p.life, 0);
      ctx.beginPath();
      if (p.spark) {
        ctx.strokeStyle = `rgba(${p.c},${a})`; ctx.lineWidth = p.r;
        ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2); ctx.stroke();
      } else {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 2);
        g.addColorStop(0, `rgba(${p.c},${a})`); g.addColorStop(1, `rgba(${p.c},0)`);
        ctx.fillStyle = g; ctx.arc(p.x, p.y, p.r * 2, 0, Math.PI * 2); ctx.fill();
      }
    }
    parts = parts.filter(p => p.life > 0 && p.y > -20 && p.y < H + 40);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  window.ggBurst = burst;
})();
