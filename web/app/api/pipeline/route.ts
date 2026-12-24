// Pipeline status for the browser (top bar pill, pipeline page). The GitHub call is cached on
// the server for a minute, so every visitor shares one copy and the token never leaves the server.
import { getPipelineStatus } from "@/lib/github";

export async function GET() {
  return Response.json(await getPipelineStatus());
}
