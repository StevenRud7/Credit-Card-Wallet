import { ApiError, isProblem } from "@rp/api-client";

/**
 * For endpoints that answer 204 No Content (deletes): `unwrap` insists on a body and
 * throws on success, so check only that the request succeeded.
 */
export async function expectNoContent(
  request: Promise<{ error?: unknown; response: Response }>,
): Promise<void> {
  const { error, response } = await request;
  if (error !== undefined || !response.ok) {
    throw new ApiError(response.status, isProblem(error) ? error : undefined);
  }
}
