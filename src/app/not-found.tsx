import Link from "next/link";

export default function NotFoundPage() {
  return (
    <section className="hero">
      <span className="eyebrow">404</span>
      <h1>Ruta no encontrada</h1>
      <p className="lead">
        La ruta solicitada no forma parte de esta base inicial de
        Solutions-cards.
      </p>
      <div className="actions">
        <Link className="button-link" href="/">
          Ir al inicio
        </Link>
        <Link className="button-link button-secondary" href="/estado">
          Ver estado técnico
        </Link>
      </div>
    </section>
  );
}
