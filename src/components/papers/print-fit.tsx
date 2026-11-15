"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import styles from "./print-sheet.module.css";

const MIN_ZOOM = 0.35;

/**
 * Shrinks the sheet so its content fits on `pages` printed pages. The host is
 * laid out `1/zoom` times wider than the page and `zoom` scales it back, so the
 * text keeps the full page width while it shrinks. Four measurement passes are
 * enough to settle the resulting reflow.
 */
export function PrintFit({
  pages,
  children,
}: {
  pages: number;
  children: ReactNode;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const host = hostRef.current;
    const probe = probeRef.current;
    if (!host || !probe) return;

    const parent = host.parentElement;
    const parentStyle = parent ? window.getComputedStyle(parent) : null;
    const pageWidth = parent
      ? parent.clientWidth -
        parseFloat(parentStyle?.paddingLeft ?? "0") -
        parseFloat(parentStyle?.paddingRight ?? "0")
      : 0;

    const apply = (value: number) => {
      host.style.zoom = String(value);
      host.style.width = pageWidth ? `${pageWidth / value}px` : "100%";
    };

    const fit = () => {
      if (pages < 1 || !window.matchMedia("(min-width: 901px)").matches) {
        apply(1);
        return;
      }

      let value = 1;
      apply(value);
      for (let pass = 0; pass < 4; pass += 1) {
        const target = probe.offsetHeight;
        const rendered = host.getBoundingClientRect().height;
        if (!target || !rendered) break;
        if (rendered <= target * 0.995) break;
        value = Math.max(MIN_ZOOM, value * (target / rendered));
        apply(value);
      }
    };

    fit();
    document.fonts?.ready.then(fit).catch(() => undefined);
  }, [pages]);

  return (
    <>
      {pages > 0 ? (
        <span
          ref={probeRef}
          aria-hidden
          className={styles.fitProbe}
          style={{ height: `calc(var(--page-content-h) * ${pages})` }}
        />
      ) : null}
      <div ref={hostRef} className={styles.fitHost}>
        {children}
      </div>
    </>
  );
}
