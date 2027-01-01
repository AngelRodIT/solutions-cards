import {
  HomePrimaryActions,
  HomeSkillsGrid,
} from "@/components/home-actions";
import { SparkStar } from "@/components/icons";
import { RouteHeading } from "@/components/route-heading";

export default function HomePage() {
  return (
    <>
      <div className="hero">
        <section>
          <div className="kicker">Inglés para entrevistas de TI</div>
          <RouteHeading>
            Tu experiencia,
            <br />
            <em>en tus palabras.</em>
          </RouteHeading>
          <p className="lead">
            Ensaya en inglés lo que ya hiciste. Sube tu CV en PDF o responde en
            español, confirma tus hechos y quita las pistas hasta poder
            responder por tu cuenta.
          </p>
          <HomePrimaryActions />
          <p className="small" style={{ marginTop: "12px" }}>
            Sin correo ni contraseña. El CV se lee en tu navegador y el ejemplo
            es de una persona ficticia.
          </p>
        </section>

        <div className="art" aria-hidden="true">
          <div className="card">
            <div className="kicker">01 &nbsp; Pregunta</div>
            <p lang="en">Tell me about a project you worked on.</p>
          </div>
          <div className="card">
            <div className="kicker">02 &nbsp; Tu respuesta</div>
            <p lang="en">
              I <u>migrated</u> the payments service from a monolith to a
              Node.js API.
            </p>
          </div>
          <SparkStar />
        </div>
      </div>

      <HomeSkillsGrid />
    </>
  );
}
