"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DeleteDataControl } from "./delete-data-control";
import { dismissReplacedNotice, useGuestPractice } from "./guest-store";
import { BrandLogo, UserIcon } from "./icons";

function isObjectivePath(pathname: string): boolean {
  return pathname === "/objetivo" || pathname === "/sin-cv";
}

function isPracticePath(pathname: string): boolean {
  return (
    pathname === "/habilidad" ||
    pathname === "/practica" ||
    pathname === "/revision" ||
    pathname === "/resultado" ||
    pathname.startsWith("/habilidades/")
  );
}

export function SiteHeader() {
  const pathname = usePathname();

  useEffect(() => {
    const onPointerDown = () => {
      document.body.classList.add("pointer");
    };
    const onKeyDown = () => {
      document.body.classList.remove("pointer");
    };

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <header className="site-header">
      <Link className="brand" href="/">
        <BrandLogo />
        <span>Solutions-cards</span>
      </Link>

      <nav className="site-nav" aria-label="Principal">
        <Link
          href="/objetivo"
          aria-current={isObjectivePath(pathname) ? "page" : undefined}
        >
          CV y puesto
        </Link>
        <Link
          href="/hechos"
          aria-current={pathname === "/hechos" ? "page" : undefined}
        >
          Hechos
        </Link>
        <Link
          href="/habilidad"
          aria-current={isPracticePath(pathname) ? "page" : undefined}
        >
          Práctica
        </Link>
        <Link
          href="/progreso"
          aria-current={pathname === "/progreso" ? "page" : undefined}
        >
          Progreso
        </Link>
        <Link
          href="/agente"
          aria-current={pathname === "/agente" ? "page" : undefined}
        >
          Tu agente
        </Link>
      </nav>

      <span className="guest">
        <UserIcon />
        <span>Sin cuenta</span>
      </span>
    </header>
  );
}

export function StorageUnavailableBanner() {
  const { hydrated, storageUnavailable } = useGuestPractice();

  if (!hydrated || !storageUnavailable) {
    return null;
  }

  return (
    <div className="note alert storage-banner" role="status">
      <strong>Almacenamiento no disponible:</strong> puedes seguir practicando,
      pero tu avance no se guardará si recargas o cierras esta pestaña.
    </div>
  );
}

export function ContentReplacedNotice() {
  const { replacedNotice } = useGuestPractice();

  if (!replacedNotice) {
    return null;
  }

  return (
    <div className="note alert storage-banner" role="alert">
      <strong>Otra pestaña cambió tu preparación:</strong> lo último que
      escribiste aquí no se aplicó. Revisa lo que ves antes de seguir.{" "}
      <button type="button" className="link" onClick={dismissReplacedNotice}>
        Entendido
      </button>
    </div>
  );
}

export function SiteFooter() {
  const { hydrated, state } = useGuestPractice();
  const preparationLabel =
    hydrated && state.caseId === "daniela-rios"
      ? "Caso ficticio de Daniela Ríos"
      : "Preparación local en tu navegador";

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <p>
          Recorrido de invitado por texto · {preparationLabel} · Revisión de
          ejemplo, sin evaluación automática · Voz pendiente.
        </p>
        <div className="footer-links">
          <Link href="/estado">Estado técnico</Link>
          <DeleteDataControl variant="footer" redirectTo="/" />
        </div>
      </div>
    </footer>
  );
}
