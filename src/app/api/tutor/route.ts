import { after } from "next/server";
import { createBedrockTutorProvider } from "@/lib/tutor/bedrock-provider";
import { readTutorConfig } from "@/lib/tutor/config";
import { createTutorPostHandler } from "@/lib/tutor/route-handler";
import { ensureGuestSession, withReservation } from "@/lib/usage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const handlePost = createTutorPostHandler({
  usage: { ensureGuestSession, withReservation },
  provider: createBedrockTutorProvider(),
  getConfig: () => readTutorConfig(),
  scheduleAfter: (task) => {
    after(task);
  },
});

export async function POST(request: Request): Promise<Response> {
  return handlePost(request);
}
