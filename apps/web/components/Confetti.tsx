"use client";

const COLORS = ["#c8ff2e", "#ff3d7f", "#3de0ff", "#ffc53d", "#eef1ff"];

/** One-shot confetti burst from a point on screen. Respects reduced motion. */
export function burst(x = window.innerWidth / 2, y = window.innerHeight / 2): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const canvas = document.createElement("canvas");
  const ratio = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * ratio;
  canvas.height = window.innerHeight * ratio;
  Object.assign(canvas.style, { position: "fixed", inset: "0", width: "100vw", height: "100vh", pointerEvents: "none", zIndex: "80" });
  document.body.appendChild(canvas);
  const context = canvas.getContext("2d");
  if (!context) return canvas.remove();
  context.scale(ratio, ratio);

  const pieces = Array.from({ length: 140 }, () => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1;
    const speed = 7 + Math.random() * 11;
    return {
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 5 + Math.random() * 7,
      spin: Math.random() * Math.PI,
      spinSpeed: (Math.random() - 0.5) * 0.4,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      shape: Math.random() > 0.5 ? "rect" : "circle",
    };
  });

  const started = performance.now();
  const frame = (time: number) => {
    const elapsed = time - started;
    context.clearRect(0, 0, window.innerWidth, window.innerHeight);
    for (const piece of pieces) {
      piece.vy += 0.38;
      piece.vx *= 0.985;
      piece.x += piece.vx;
      piece.y += piece.vy;
      piece.spin += piece.spinSpeed;
      context.save();
      context.globalAlpha = Math.max(0, 1 - elapsed / 1800);
      context.translate(piece.x, piece.y);
      context.rotate(piece.spin);
      context.fillStyle = piece.color;
      if (piece.shape === "rect") context.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2);
      else {
        context.beginPath();
        context.arc(0, 0, piece.size / 2.6, 0, Math.PI * 2);
        context.fill();
      }
      context.restore();
    }
    if (elapsed < 1800) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}
