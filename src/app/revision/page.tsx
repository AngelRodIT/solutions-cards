import type { Metadata } from "next";
import { ReviewFlow } from "@/components/review-flow";

export const metadata: Metadata = {
  title: "Revisión",
  description:
    "Revisión de ejemplo, sin evaluación automática, para comparar tu respuesta escrita.",
};

export default function RevisionPage() {
  return <ReviewFlow />;
}
