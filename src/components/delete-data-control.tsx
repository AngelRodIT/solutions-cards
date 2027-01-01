"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { clearAllGuestData } from "./guest-store";

interface DeleteDataControlProps {
  readonly variant?: "inline" | "footer";
  readonly redirectTo?: string;
}

export function DeleteDataControl({
  variant = "inline",
  redirectTo,
}: DeleteDataControlProps) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [confirmedDeleted, setConfirmedDeleted] = useState(false);

  async function handleConfirm() {
    await clearAllGuestData();
    setConfirming(false);
    setConfirmedDeleted(true);
    if (redirectTo !== undefined) {
      router.push(redirectTo);
    }
  }

  if (confirming) {
    return (
      <div
        className="confirm-panel"
        role="region"
        aria-label="Confirmar borrado de datos locales"
      >
        <div>
          <strong>¿Borrar tus datos de este navegador?</strong>
          <p className="small">
            Se eliminarán el texto extraído de tu CV, la vacante, tus respuestas
            sin CV, hechos, borradores, intentos y próximos repasos.
          </p>
        </div>
        <div className="row">
          <button type="button" className="danger" onClick={() => void handleConfirm()}>
            Sí, borrar todo
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => setConfirming(false)}
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="row">
      <button
        type="button"
        className={variant === "footer" ? undefined : "secondary"}
        onClick={() => {
          setConfirmedDeleted(false);
          setConfirming(true);
        }}
      >
        Borrar mis datos
      </button>
      {confirmedDeleted && (
        <span className="small" role="status">
          Datos borrados de este navegador.
        </span>
      )}
    </div>
  );
}
