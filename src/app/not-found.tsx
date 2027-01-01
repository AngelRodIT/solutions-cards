import Link from "next/link";
import { ArrowIcon, IllustrationArt } from "@/components/icons";
import { RouteHeading } from "@/components/route-heading";

export default function NotFoundPage() {
  return (
    <div className="layout">
      <section className="intro">
        <div className="kicker">404</div>
        <RouteHeading>
          Ruta no <em>encontrada.</em>
        </RouteHeading>
        <p className="lead">
          La dirección que abriste no forma parte del recorrido disponible de
          Solutions-cards.
        </p>
        <IllustrationArt kind="facts" />
      </section>

      <section className="sheet">
        <div className="stack">
          <h2>Puedes volver al recorrido</h2>
          <p className="small">
            Desde el inicio puedes probar el caso ficticio sin cuenta o revisar
            el estado técnico.
          </p>
          <div className="actions actions-flush">
            <Link className="primary" href="/">
              Ir al inicio <ArrowIcon />
            </Link>
            <Link className="link" href="/estado">
              Ver estado técnico
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
