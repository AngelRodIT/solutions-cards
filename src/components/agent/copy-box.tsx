"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./agent.module.css";

interface CopyBoxProps {
  readonly label: string;
  readonly value: string;
  readonly copyLabel: string;
  readonly onChange?: (value: string) => void;
  readonly onRestore?: () => void;
}

/** Texto completo y copiable; si el portapapeles falla, queda seleccionado. */
export function CopyBox({
  label,
  value,
  copyLabel,
  onChange,
  onRestore,
}: CopyBoxProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [attempt, setAttempt] = useState<{ value: string; ok: boolean }>();
  const current = attempt?.value === value ? attempt : undefined;

  function fit() {
    const box = ref.current;
    if (box === null) {
      return;
    }
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
  }

  useLayoutEffect(fit, [value]);
  useEffect(() => {
    window.addEventListener("resize", fit);
    void document.fonts?.ready.then(fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setAttempt({ value, ok: true });
    } catch {
      ref.current?.focus();
      ref.current?.select();
      setAttempt({ value, ok: false });
    }
  }

  return (
    <div>
      <label className={styles.label}>
        {label}
        <textarea
          ref={ref}
          className={styles.copyText}
          value={value}
          readOnly={onChange === undefined}
          onChange={(event) => onChange?.(event.target.value)}
          spellCheck={false}
        />
      </label>
      <div className={`actions ${styles.copyActions}`}>
        <button
          type="button"
          className="primary"
          onClick={() => void copy()}
          disabled={value.trim().length === 0}
        >
          {copyLabel}
        </button>
        {onRestore && (
          <button type="button" className="link" onClick={onRestore}>
            Restaurar mensaje original
          </button>
        )}
      </div>
      <p role="status" className={styles.status}>
        {current &&
          (current.ok
            ? "Copiado."
            : "No pudimos usar el portapapeles. El texto quedó seleccionado: cópialo con Ctrl+C, Cmd+C o desde el menú.")}
      </p>
    </div>
  );
}
