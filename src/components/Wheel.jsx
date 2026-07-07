import React, { useEffect, useRef, useState } from 'react';

const COLORS = [
  '#4f8cff', '#ff6b6b', '#51cf66', '#ffd43b', '#cc5de8',
  '#20c997', '#f06595', '#74c0fc', '#ff922b', '#a9e34b',
];

function drawWheel(canvas, options, rotation) {
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const cx = size / 2;
  const cy = size / 2;
  const radius = size / 2 - 6;
  const sliceAngle = (2 * Math.PI) / options.length;
  const dpr = window.devicePixelRatio || 1;

  canvas.width = size * dpr;
  canvas.height = size * dpr;
  canvas.style.width = size + 'px';
  canvas.style.height = size + 'px';
  ctx.scale(dpr, dpr);

  ctx.clearRect(0, 0, size, size);

  const r = rotation * (Math.PI / 180);

  for (let i = 0; i < options.length; i++) {
    const startAngle = r + i * sliceAngle - Math.PI / 2;
    const endAngle = startAngle + sliceAngle;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = COLORS[i % COLORS.length];
    ctx.fill();
    ctx.strokeStyle = '#0f1115';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(startAngle + sliceAngle / 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    const fontSize = Math.max(11, Math.min(15, 200 / options.length));
    ctx.font = `bold ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
    const text = options[i].length > 10 ? options[i].slice(0, 9) + '\u2026' : options[i];
    ctx.fillText(text, radius - 16, 5);
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, 2 * Math.PI);
  ctx.fillStyle = '#0f1115';
  ctx.fill();
  ctx.strokeStyle = '#2a313d';
  ctx.lineWidth = 2;
  ctx.stroke();
}

export default function Wheel({ options, targetIndex, resultLabel, onClose }) {
  const canvasRef = useRef(null);
  const rotationRef = useRef(0);
  const [spinning, setSpinning] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (options.length && canvasRef.current) {
      drawWheel(canvasRef.current, options, 0);
    }
  }, [options]);

  const spin = () => {
    if (spinning) return;
    setSpinning(true);

    const spinRounds = 6 + Math.floor(Math.random() * 4); // 6-9 full rotations
    const sliceAngle = 360 / options.length;
    // Landing position: center of the target slice, pointing up (top center)
    const targetMidAngle = targetIndex * sliceAngle + sliceAngle / 2;
    const landingAngle = (360 - targetMidAngle) % 360;
    const totalSpin = spinRounds * 360 + landingAngle;

    const startRotation = rotationRef.current;
    rotationRef.current += totalSpin;

    const canvas = canvasRef.current;
    const duration = 4500;
    const startTime = performance.now();

    function easeOutQuart(t) {
      return 1 - Math.pow(1 - t, 4);
    }

    function animate(now) {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = easeOutQuart(progress);
      const currentRotation = startRotation + totalSpin * eased;

      drawWheel(canvas, options, currentRotation);

      if (progress < 1) {
        requestAnimationFrame(animate);
      } else {
        rotationRef.current = currentRotation % 360;
        setSpinning(false);
        setDone(true);
      }
    }

    requestAnimationFrame(animate);
  };

  // Auto-start spin after short delay
  useEffect(() => {
    const t = setTimeout(spin, 500);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="wheel-overlay" onClick={done ? onClose : undefined}>
      <div className="wheel-container" onClick={(e) => e.stopPropagation()}>
        <div className="wheel-wrap">
          <div className="wheel-pointer" />
          <canvas ref={canvasRef} width={340} height={340} className="wheel-canvas" />
        </div>

        {!done && !spinning ? (
          <button className="primary wheel-btn" onClick={spin}>Çevir!</button>
        ) : done ? (
          <div className="wheel-result">
            <div className="wheel-result-label">Kazanan!</div>
            <div className="wheel-result-text">{resultLabel}</div>
            <button className="primary wheel-btn" onClick={onClose}>Kapat</button>
          </div>
        ) : (
          <div className="wheel-result" style={{ opacity: 0.6 }}>
            <div className="muted">Dönüyor...</div>
          </div>
        )}
      </div>
    </div>
  );
}
