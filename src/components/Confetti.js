import React, { useMemo } from "react";

const PARTICLE_COUNT = 60;
const COLORS = [
  "#52c41a",
  "#1677ff",
  "#fa8c16",
  "#f5222d",
  "#722ed1",
  "#eb2f96",
  "#13c2c2",
];
const EMOJIS = ["🎉", "🎊", "✨", "🎈", "⭐"];

const Confetti = () => {
  const particles = useMemo(() => {
    return Array.from({ length: PARTICLE_COUNT }, (_, i) => {
      const angle = (i / PARTICLE_COUNT) * Math.PI * 2 + Math.random() * 0.6;
      const distance = 220 + Math.random() * 280;
      const x = Math.cos(angle) * distance;
      const upY = Math.sin(angle) * distance - 180;
      const fallY = 320 + Math.random() * 200;
      const rot = (Math.random() - 0.5) * 1080;
      const useEmoji = Math.random() < 0.35;
      return {
        id: i,
        x: `${x.toFixed(1)}px`,
        upY: `${upY.toFixed(1)}px`,
        fallY: `${fallY.toFixed(1)}px`,
        rot: `${rot.toFixed(0)}deg`,
        color: COLORS[i % COLORS.length],
        size: 6 + Math.random() * 6,
        delay: (Math.random() * 0.3).toFixed(2),
        duration: (1.4 + Math.random() * 1.0).toFixed(2),
        emoji: useEmoji ? EMOJIS[i % EMOJIS.length] : null,
      };
    });
  }, []);

  return (
    <div className="confetti-container" aria-hidden="true">
      {particles.map((p) => (
        <span
          key={p.id}
          className={p.emoji ? "confetti-piece confetti-emoji" : "confetti-piece"}
          style={{
            "--x": p.x,
            "--upY": p.upY,
            "--fallY": p.fallY,
            "--rot": p.rot,
            "--color": p.color,
            "--size": `${p.size}px`,
            "--delay": `${p.delay}s`,
            "--duration": `${p.duration}s`,
          }}
        >
          {p.emoji || ""}
        </span>
      ))}
    </div>
  );
};

export default Confetti;
