import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Solutions-cards — Base inicial",
    template: "%s | Solutions-cards",
  },
  description:
    "Base ejecutable de Solutions-cards: entrenador de inglés laboral para personas de TI que hablan español.",
};

interface RootLayoutProps {
  readonly children: ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="es">
      <body>
        <div className="site-shell">
          <header className="site-header">
            <div className="container header-inner">
              <Link className="brand" href="/">
                <span className="brand-mark" aria-hidden="true">
                  SC
                </span>
                <span>Solutions-cards</span>
              </Link>
              <nav aria-label="Navegación principal">
                <ul className="nav-list">
                  <li>
                    <Link href="/">Inicio</Link>
                  </li>
                  <li>
                    <Link href="/habilidades/presentarse">Presentarse</Link>
                  </li>
                  <li>
                    <Link href="/habilidades/explicar-proyecto">
                      Explicar un proyecto
                    </Link>
                  </li>
                  <li>
                    <Link href="/estado">Estado técnico</Link>
                  </li>
                </ul>
              </nav>
            </div>
          </header>

          <main className="main-content">
            <div className="container">{children}</div>
          </main>

          <footer className="site-footer">
            <div className="container">
              Solutions-cards — Fase P0 (base ejecutable local con Next.js,
              TypeScript y Amplify Gen 3). La práctica interactiva, la carga de
              CV en PDF, las cuentas, el tutor en Bedrock y la voz siguen
              pendientes; no se muestran métricas acústicas simuladas.
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
