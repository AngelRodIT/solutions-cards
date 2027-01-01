export interface PdfTextItem {
  readonly str: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly hasEOL?: boolean;
}

export interface ExtractedCvPage {
  readonly pageNumber: number;
  readonly text: string;
}

export type CvExtractionErrorCode =
  | "not_a_pdf"
  | "corrupted"
  | "protected"
  | "file_too_large"
  | "too_many_pages"
  | "no_extractable_text"
  | "worker_load_failed"
  | "timeout"
  | "cancelled";

export interface CvExtractionError {
  readonly code: CvExtractionErrorCode;
  readonly fileName: string;
  readonly fileSizeBytes?: number;
  readonly pageCount?: number;
  readonly message: string;
}

export interface CvExtractionSuccess {
  readonly ok: true;
  readonly fileName: string;
  readonly fileSizeBytes: number;
  readonly pageCount: number;
  readonly pages: readonly ExtractedCvPage[];
  readonly text: string;
  readonly warnings: readonly string[];
}

export interface CvExtractionFailure {
  readonly ok: false;
  readonly error: CvExtractionError;
}

export type CvExtractionResult = CvExtractionSuccess | CvExtractionFailure;

export interface CvExtractionProgress {
  readonly currentPage: number;
  readonly totalPages: number;
}

export interface ExtractCvOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly onProgress?: (progress: CvExtractionProgress) => void;
}

export interface ProposedCvFact {
  readonly id: string;
  readonly text: string;
  readonly sourceRef: string;
  readonly sourcePage?: number;
  readonly sourceExcerpt: string;
  readonly ambiguous: boolean;
  readonly collaborationCue?: string;
}

export type OmittedFragmentReason = "contact" | "too_short";

export interface OmittedContactFragment {
  readonly text: string;
  readonly sourceRef: string;
  readonly sourcePage?: number;
  readonly reason?: OmittedFragmentReason;
}

export interface FactProposalResult {
  readonly facts: readonly ProposedCvFact[];
  readonly overflowFacts: readonly ProposedCvFact[];
  readonly omittedContacts: readonly OmittedContactFragment[];
  readonly omittedShortFragments: readonly OmittedContactFragment[];
}

export interface GuidedQuestion {
  readonly number: 1 | 2 | 3;
  readonly prompt: string;
  readonly placeholder: string;
  readonly helper: string;
}
