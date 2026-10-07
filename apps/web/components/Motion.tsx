"use client";

import { useEffect, useRef, useState, type CSSProperties, type ElementType, type ReactNode } from "react";

/**
 * True once the element has scrolled into view (and stays true). The ref is a
 * callback, so an element that mounts later (after data loads) is still watched.
 */
export function useInView<T extends Element>(options: { threshold?: number; rootMargin?: string } = {}) {
  const [node, setNode] = useState<T | null>(null);
  const [shown, setShown] = useState(false);
  const { threshold = 0.2, rootMargin = "0px 0px -8% 0px" } = options;
  useEffect(() => {
    if (!node || shown) return;
    if (typeof IntersectionObserver === "undefined") {
      setShown(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setShown(true);
          observer.disconnect();
        }
      },
      { threshold, rootMargin },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, shown, threshold, rootMargin]);
  return { ref: setNode, shown };
}

/** Fades and lifts its children in the first time they scroll into view. */
export function Reveal({
  children,
  delay = 0,
  as: Tag = "div",
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  as?: ElementType;
  className?: string;
}) {
  const { ref, shown } = useInView<HTMLElement>();
  return (
    <Tag ref={ref} data-shown={shown} className={`reveal ${className}`} style={{ "--delay": `${delay}ms` } as CSSProperties}>
      {children}
    </Tag>
  );
}

/** Leans toward the pointer, like a card picked up off the table. Flat for touch and reduced motion. */
export function Tilt({ children, className = "", max = 7 }: { children: ReactNode; className?: string; max?: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const frame = useRef(0);
  const set = (x: number, y: number) => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      ref.current?.style.setProperty("--rx", `${(-y * max).toFixed(2)}deg`);
      ref.current?.style.setProperty("--ry", `${(x * max).toFixed(2)}deg`);
      ref.current?.style.setProperty("--gx", `${((x + 0.5) * 100).toFixed(1)}%`);
      ref.current?.style.setProperty("--gy", `${((y + 0.5) * 100).toFixed(1)}%`);
    });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  return (
    <div
      ref={ref}
      className={`tilt ${className}`}
      onPointerMove={(event) => {
        if (event.pointerType !== "mouse") return;
        const box = event.currentTarget.getBoundingClientRect();
        set((event.clientX - box.left) / box.width - 0.5, (event.clientY - box.top) / box.height - 0.5);
      }}
      onPointerLeave={() => set(0, 0)}
    >
      {children}
    </div>
  );
}

/** Counts from zero to `value` once it's on screen. */
export function CountIn({ value, format = (n) => Math.round(n).toLocaleString(), duration = 1400 }: { value: number; format?: (value: number) => string; duration?: number }) {
  const { ref, shown } = useInView<HTMLSpanElement>({ threshold: 0.6 });
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    if (!shown) return;
    const start = performance.now();
    let frame = 0;
    const step = (time: number) => {
      const t = Math.min(1, (time - start) / duration);
      setCurrent(value * (1 - Math.pow(1 - t, 4)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [shown, value, duration]);
  return (
    <span ref={ref} className="tabular-nums">
      {format(current)}
    </span>
  );
}
