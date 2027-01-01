"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MAX_CV_FILE_SIZE_BYTES,
  MAX_CV_PAGES,
  MAX_CV_TEXT_LENGTH,
  MAX_VACANCY_LENGTH,
  formatFileSizeLimitLabel,
} from "@/lib/cv/limits";
import type {
  CvExtractionError,
  CvExtractionProgress,
} from "@/lib/cv/types";
import {
  contentIdentity,
  evaluateCvReplacementAuthorization,
  getGuestStateReplaceToken,
  getObjectiveVacancyInputValue,
} from "@/lib/practice";
import { getLatestGuestState, useGuestPractice } from "./guest-store";
import {
  ArrowIcon,
  DocumentIcon,
  IllustrationArt,
  WarnIcon,
} from "./icons";
import { RouteHeading } from "./route-heading";

type UploadUiState =
  | { readonly kind: "idle" }
  | {
      readonly kind: "reading";
      readonly fileName: string;
      readonly progress: CvExtractionProgress | null;
    }
  | { readonly kind: "error"; readonly error: CvExtractionError };

type PendingConfirmation =
  | {
      readonly kind: "replace-pdf";
      readonly file: File;
      readonly authorizedToken: string;
      readonly changedSinceConfirmation?: boolean;
    }
  | { readonly kind: "switch-sample" }
  | { readonly kind: "repropose-facts" };

interface ErrorCopy {
  readonly headingLead: string;
  readonly headingAccent: string;
  readonly summary: string;
  readonly guidance: string;
}

function getErrorCopy(error: CvExtractionError): ErrorCopy {
  const sizeLabel = formatFileSizeLimitLabel(MAX_CV_FILE_SIZE_BYTES);
  switch (error.code) {
    case "not_a_pdf":
      return {
        headingLead: "No es un",
        headingAccent: "PDF.",
        summary:
          "Este archivo no tiene la firma real de un documento PDF, aunque su nombre termine en .pdf.",
        guidance:
          "Exporta tu CV como PDF real desde Word, Google Docs o LinkedIn y vuelve a seleccionarlo.",
      };
    case "corrupted":
      return {
        headingLead: "No pudimos",
        headingAccent: "abrirlo.",
        summary: "El archivo PDF parece estar dañado, vacío o incompleto.",
        guidance:
          "Ábrelo en tu equipo para comprobar que se lee bien, vuelve a exportarlo y súbelo de nuevo.",
      };
    case "protected":
      return {
        headingLead: "Tu PDF tiene",
        headingAccent: "contraseña.",
        summary: "No podemos abrir el archivo mientras esté protegido.",
        guidance:
          "Guarda una copia sin contraseña y vuelve a subirla para extraer el texto.",
      };
    case "file_too_large":
      return {
        headingLead: "El archivo es",
        headingAccent: "muy grande.",
        summary: `Admitimos hasta ${sizeLabel} (límite provisional) y este archivo lo supera.`,
        guidance:
          "Comprime el PDF o exporta una versión más ligera sin imágenes pesadas.",
      };
    case "too_many_pages":
      return {
        headingLead: "Tiene demasiadas",
        headingAccent: "páginas.",
        summary: `Detectamos ${error.pageCount ?? "más de " + MAX_CV_PAGES} páginas y el límite provisional es de ${MAX_CV_PAGES} páginas.`,
        guidance:
          "Sube una versión más corta de tu CV. Con tu experiencia reciente es suficiente.",
      };
    case "no_extractable_text":
      return {
        headingLead: "No encontramos",
        headingAccent: "texto.",
        summary:
          "El PDF parece una imagen escaneada o no tiene texto seleccionable. No aplicamos OCR en esta versión.",
        guidance:
          "No lo tratamos como un CV sin experiencia: exporta tu CV con texto seleccionable desde Word, Google Docs o LinkedIn, o sigue sin CV en español.",
      };
    case "worker_load_failed":
      return {
        headingLead: "Recarga",
        headingAccent: "la página.",
        summary:
          "No pudimos cargar el lector de PDF porque la versión de la aplicación cambió o falló la carga del módulo.",
        guidance:
          "Tu archivo no está dañado. Recarga esta página para actualizar la aplicación y vuelve a subir tu PDF.",
      };
    case "timeout":
      return {
        headingLead: "La lectura tardó",
        headingAccent: "demasiado.",
        summary:
          "Detuvimos la lectura del PDF para no bloquear tu navegador.",
        guidance:
          "Prueba con una versión más ligera de tu PDF o continúa sin CV respondiendo tres preguntas en español.",
      };
    case "cancelled":
      return {
        headingLead: "Lectura",
        headingAccent: "cancelada.",
        summary: "Detuvimos la lectura del archivo.",
        guidance: "Puedes elegir otro PDF cuando quieras.",
      };
    default: {
      const _exhaustive: never = error.code;
      return _exhaustive;
    }
  }
}

export function ObjectiveFlow() {
  const router = useRouter();
  const { hydrated, state, dispatch } = useGuestPractice();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);

  const [uiState, setUiState] = useState<UploadUiState>({ kind: "idle" });
  const [dragging, setDragging] = useState(false);
  const [warnings, setWarnings] = useState<readonly string[]>([]);
  const [pendingConfirm, setPendingConfirm] =
    useState<PendingConfirmation | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const hasUploadedCv =
    hydrated &&
    state.caseId === "custom" &&
    state.sourceKind === "uploaded-pdf" &&
    state.cvPages.length > 0;
  const hasCustomFacts =
    hydrated && state.caseId === "custom" && state.facts.length > 0;
  const sizeLimitLabel = formatFileSizeLimitLabel(MAX_CV_FILE_SIZE_BYTES);

  function openFilePicker() {
    fileInputRef.current?.click();
  }

  function cancelOngoingExtraction() {
    runIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setUiState({ kind: "idle" });
    setStatusMessage("Lectura cancelada. Puedes elegir otro archivo.");
  }

  async function startReadingFile(
    file: File,
    authorizedToken: string | null,
  ) {
    // Cancel any previous in-flight reading so results can never mix
    abortControllerRef.current?.abort();
    const runId = runIdRef.current + 1;
    runIdRef.current = runId;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setPendingConfirm(null);
    setStatusMessage(null);
    setWarnings([]);
    setUiState({
      kind: "reading",
      fileName: file.name,
      progress: null,
    });

    const { extractCv } = await import("@/lib/cv/pdf-adapter");
    if (runIdRef.current !== runId || controller.signal.aborted) {
      return;
    }

    const result = await extractCv(file, {
      signal: controller.signal,
      onProgress: (progress) => {
        if (runIdRef.current !== runId) {
          return;
        }
        setUiState({
          kind: "reading",
          fileName: file.name,
          progress,
        });
      },
    });

    if (runIdRef.current !== runId) {
      return;
    }

    if (abortControllerRef.current === controller) {
      abortControllerRef.current = null;
    }

    if (!result.ok) {
      if (result.error.code === "cancelled") {
        setUiState({ kind: "idle" });
        return;
      }
      setUiState({ kind: "error", error: result.error });
      return;
    }

    const loadResult = await dispatch({
      type: "LOAD_CV_PREPARATION",
      fileName: result.fileName,
      pages: result.pages,
      confirmReplaceWork: authorizedToken !== null,
      expectedStateToken: authorizedToken ?? undefined,
    });

    if (!loadResult.valid && loadResult.reason === "active_work_exists") {
      const latestState = getLatestGuestState();
      setUiState({ kind: "idle" });
      setPendingConfirm({
        kind: "replace-pdf",
        file,
        authorizedToken: getGuestStateReplaceToken(latestState),
        changedSinceConfirmation: authorizedToken !== null,
      });
      return;
    }

    setWarnings(result.warnings);
    setUiState({ kind: "idle" });
    setStatusMessage(
      `Texto leído de «${result.fileName}» (${result.pageCount} ${result.pageCount === 1 ? "página" : "páginas"}). Revísalo abajo antes de confirmar tus hechos.`,
    );
  }

  function handleSelectedFile(file: File | undefined) {
    if (file === undefined) {
      return;
    }

    // Cancela cualquier lectura previa en curso para no mezclar resultados
    if (uiState.kind === "reading") {
      runIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    }

    // Comprueba el estado guardado más reciente (incluyendo cambios desde otra pestaña) antes de reemplazar
    const latestState = getLatestGuestState();
    if (
      evaluateCvReplacementAuthorization(latestState, null) ===
      "needs_confirmation"
    ) {
      setUiState({ kind: "idle" });
      setPendingConfirm({
        kind: "replace-pdf",
        file,
        authorizedToken: getGuestStateReplaceToken(latestState),
      });
      return;
    }

    void startReadingFile(file, null);
  }

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    handleSelectedFile(file);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    handleSelectedFile(file);
  }

  async function handleUseSampleCase() {
    const res = await dispatch({ type: "SWITCH_TO_SAMPLE_CASE" });
    if (!res.valid && res.reason === "active_work_exists") {
      setPendingConfirm({ kind: "switch-sample" });
      return;
    }
    if (res.valid) {
      router.push("/hechos");
    }
  }

  async function handleProceedToFacts() {
    if (hasUploadedCv && state.cvTextChangedSinceProposal) {
      const res = await dispatch({ type: "PROPOSE_FACTS_FROM_CV" });
      if (!res.valid && res.reason === "active_work_exists") {
        setPendingConfirm({ kind: "repropose-facts" });
        return;
      }
      if (res.valid) {
        router.push("/hechos");
      }
      return;
    }
    router.push("/hechos");
  }

  async function handleConfirmPending() {
    if (pendingConfirm === null) {
      return;
    }
    const action = pendingConfirm;
    setPendingConfirm(null);

    if (action.kind === "replace-pdf") {
      const latestState = getLatestGuestState();
      if (
        evaluateCvReplacementAuthorization(
          latestState,
          action.authorizedToken,
        ) === "needs_confirmation"
      ) {
        setPendingConfirm({
          kind: "replace-pdf",
          file: action.file,
          authorizedToken: getGuestStateReplaceToken(latestState),
          changedSinceConfirmation: true,
        });
        return;
      }
      void startReadingFile(action.file, action.authorizedToken);
      return;
    }

    if (action.kind === "switch-sample") {
      const res = await dispatch({
        type: "SWITCH_TO_SAMPLE_CASE",
        confirmReplaceWork: true,
      });
      if (res.valid) {
        router.push("/hechos");
      }
      return;
    }

    const res = await dispatch({
      type: "PROPOSE_FACTS_FROM_CV",
      confirmReplaceWork: true,
    });
    if (res.valid) {
      router.push("/hechos");
    }
  }

  const hiddenFileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".pdf,application/pdf"
      className="sr-only"
      aria-label="Seleccionar archivo PDF de tu CV"
      onChange={handleFileInputChange}
    />
  );

  if (uiState.kind === "reading") {
    const progressText =
      uiState.progress !== null
        ? `Página ${uiState.progress.currentPage} de ${uiState.progress.totalPages}`
        : "Comprobando el archivo…";

    return (
      <div className="layout">
        {hiddenFileInput}
        <section className="intro">
          <div className="kicker">Tu CV</div>
          <RouteHeading>
            Leyendo <em>tu CV.</em>
          </RouteHeading>
          <p className="lead">
            Extraemos el texto del PDF directamente en tu navegador. El archivo
            no se envía ni se guarda.
          </p>
          <IllustrationArt kind="facts" />
        </section>

        <section className="sheet" aria-label="Leyendo PDF">
          <div className="stack" role="status" aria-live="polite">
            <div className="note file">
              <span className="spin" aria-hidden="true" />
              <div>
                <b>{uiState.fileName}</b>
                <p className="small">{progressText}</p>
              </div>
            </div>

            <div className="actions actions-flush">
              <button
                type="button"
                className="secondary"
                onClick={openFilePicker}
              >
                Elegir otro archivo
              </button>
              <button
                type="button"
                className="link"
                onClick={cancelOngoingExtraction}
              >
                Cancelar
              </button>
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (uiState.kind === "error") {
    const copy = getErrorCopy(uiState.error);
    return (
      <div className="layout">
        {hiddenFileInput}
        <section className="intro">
          <div className="kicker">Tu CV</div>
          <RouteHeading>
            {copy.headingLead} <em>{copy.headingAccent}</em>
          </RouteHeading>
          <p className="lead">{copy.summary}</p>
          <IllustrationArt kind="facts" />
        </section>

        <section className="sheet" aria-label="Problema con el archivo PDF">
          <div className="stack">
            <div className="note alert file" role="alert">
              <WarnIcon />
              <div>
                <b>Qué puedes hacer</b>
                <p>{copy.guidance}</p>
              </div>
            </div>

            <p className="small">{uiState.error.fileName}</p>

            <div className="actions actions-flush">
              {uiState.error.code === "worker_load_failed" ? (
                <button
                  type="button"
                  className="primary"
                  onClick={() => window.location.reload()}
                >
                  Recargar la página <ArrowIcon />
                </button>
              ) : (
                <button
                  type="button"
                  className="primary"
                  onClick={openFilePicker}
                >
                  Elegir otro PDF <ArrowIcon />
                </button>
              )}
              <Link className="link" href="/sin-cv">
                Seguir sin CV
              </Link>
              {uiState.error.code === "worker_load_failed" && (
                <button
                  type="button"
                  className="link"
                  onClick={openFilePicker}
                >
                  Elegir otro PDF
                </button>
              )}
              {hasUploadedCv && (
                <button
                  type="button"
                  className="link"
                  onClick={() => setUiState({ kind: "idle" })}
                >
                  Volver a mi CV anterior
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    );
  }

  const displayedVacancy = getObjectiveVacancyInputValue(state);

  return (
    <div className="layout">
      {hiddenFileInput}
      <section className="intro">
        <div className="kicker">Antes de practicar</div>
        <RouteHeading>
          ¿Para qué <em>puesto?</em>
        </RouteHeading>
        <p className="lead">
          Sube tu CV en PDF con texto seleccionable, revisa lo leído y añade la
          vacante o el puesto. Después confirmas qué hechos son tuyos.
        </p>

        <div className="side">
          <div className="note side-block">
            <strong>En tu navegador, sin subir el PDF</strong>
            <p className="small">
              Leemos el archivo localmente con límites provisionales de{" "}
              {sizeLimitLabel} y {MAX_CV_PAGES} páginas. No aplicamos OCR ni
              guardamos el archivo PDF.
            </p>
          </div>
        </div>

        <IllustrationArt kind="facts" />
      </section>

      <section className="sheet" aria-label="Subir CV y escribir vacante">
        <div className="stack">
          {hydrated && state.caseId === "daniela-rios" && (
            <div className="note" role="status">
              <strong>Estás usando el caso de ejemplo</strong>
              <p className="small">
                Actualmente tienes cargado el caso ficticio de Daniela Ríos. Si
                subes tu PDF o sigues sin CV, prepararás tus propios hechos por
                separado.
              </p>
            </div>
          )}

          {pendingConfirm !== null && (
            <div
              className="confirm-panel"
              role="region"
              aria-label="Confirmar reemplazo de trabajo"
            >
              <div>
                <strong>
                  {pendingConfirm.kind === "switch-sample"
                    ? "¿Cambiar al CV de ejemplo?"
                    : pendingConfirm.kind === "repropose-facts"
                      ? "¿Volver a proponer hechos desde el texto editado?"
                      : pendingConfirm.changedSinceConfirmation
                        ? "Tu preparación guardada cambió"
                        : "¿Reemplazar tu preparación actual?"}
                </strong>
                <p className="small">
                  {pendingConfirm.kind === "switch-sample"
                    ? "Se reemplazará tu preparación actual en este navegador por el caso ficticio de Daniela Ríos."
                    : pendingConfirm.kind === "repropose-facts"
                      ? "Los hechos propuestos se regenerarán como pendientes a partir del texto editado y perderás confirmaciones o borradores actuales. Los hechos que añadiste a mano se conservan."
                      : pendingConfirm.changedSinceConfirmation
                        ? `Tu preparación guardada cambió en otra pestaña mientras leíamos «${pendingConfirm.file.name}». Confirma de nuevo si quieres reemplazar el estado actual.`
                        : `Si cargas «${pendingConfirm.file.name}», se reemplazarán tu CV anterior, los hechos y el avance guardado en este navegador.`}
                </p>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="danger"
                  onClick={handleConfirmPending}
                >
                  {pendingConfirm.kind === "switch-sample"
                    ? "Sí, usar el ejemplo"
                    : pendingConfirm.kind === "repropose-facts"
                      ? "Sí, actualizar hechos"
                      : "Sí, cargar este PDF"}
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setPendingConfirm(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {statusMessage !== null && (
            <div className="note" role="status">
              <p className="small">{statusMessage}</p>
            </div>
          )}

          <h2>Tu CV</h2>

          {hasUploadedCv ? (
            <>
              <div className="note file">
                <DocumentIcon />
                <div>
                  <b>{state.cvFileName}</b>
                  <p className="small">
                    {state.cvPages.length}{" "}
                    {state.cvPages.length === 1 ? "página" : "páginas"} · Texto
                    leído
                  </p>
                </div>
                <button
                  type="button"
                  className="secondary"
                  onClick={openFilePicker}
                >
                  Cambiar PDF
                </button>
              </div>

              {warnings.length > 0 && (
                <div className="note yellow" role="note">
                  <strong>Revisa el orden del texto</strong>
                  {warnings.map((warning) => (
                    <p className="small" key={warning}>
                      {warning}
                    </p>
                  ))}
                </div>
              )}

              <div className="page-editor">
                <div>
                  <h3>Texto extraído (editable)</h3>
                  <p className="small">
                    Corrige cualquier línea mal leída o reordena fragmentos
                    antes de confirmar tus hechos.
                  </p>
                </div>
                {state.cvPages.map((page) => (
                  <label className="field-label" key={page.pageNumber}>
                    <b>
                      {state.cvFileName} · pág. {page.pageNumber}
                    </b>
                    <textarea
                      rows={6}
                      maxLength={MAX_CV_TEXT_LENGTH}
                      value={page.text}
                      onChange={(event) => {
                        void dispatch({
                          type: "UPDATE_CV_PAGE_TEXT",
                          pageNumber: page.pageNumber,
                          text: event.target.value,
                          over: contentIdentity(state, "cv"),
                        });
                      }}
                    />
                  </label>
                ))}
              </div>
            </>
          ) : (
            <div
              className={dragging ? "drop dragging" : "drop"}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
            >
              <DocumentIcon />
              <b>Arrastra tu PDF aquí</b>
              <button
                type="button"
                className="secondary"
                onClick={openFilePicker}
              >
                Elegir archivo
              </button>
            </div>
          )}

          <p className="small">
            PDF con texto seleccionable, hasta {sizeLimitLabel} y {MAX_CV_PAGES}{" "}
            páginas (límites provisionales). Se lee en tu navegador y no se
            envía ni se guarda.
          </p>

          <div className="rule stack">
            <label className="field-label">
              <span className="field-meta">
                <b>La vacante o el puesto</b>
                <small>
                  {displayedVacancy.length} / {MAX_VACANCY_LENGTH}
                </small>
              </span>
              <textarea
                rows={5}
                maxLength={MAX_VACANCY_LENGTH}
                placeholder="Pega la oferta o escribe solo el puesto (ej. Backend Engineer, remoto)"
                value={displayedVacancy}
                onChange={(event) =>
                  void dispatch({
                    type: "UPDATE_VACANCY",
                    vacancyText: event.target.value,
                    over: contentIdentity(state, "vacancy"),
                  })
                }
              />
            </label>
            <p className="small">
              Opcional, pero ayuda a mostrar el puesto durante tu práctica.
            </p>
          </div>

          <div className="actions actions-flush">
            {hasUploadedCv || hasCustomFacts ? (
              <button
                type="button"
                className="primary"
                onClick={handleProceedToFacts}
              >
                Revisar mis hechos <ArrowIcon />
              </button>
            ) : (
              <button
                type="button"
                className="primary"
                onClick={openFilePicker}
              >
                Elegir PDF <ArrowIcon />
              </button>
            )}
            <Link className="link" href="/sin-cv">
              No tengo CV
            </Link>
            <button
              type="button"
              className="link"
              onClick={handleUseSampleCase}
            >
              Usar un CV de ejemplo
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
