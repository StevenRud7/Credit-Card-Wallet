import { ApiError, unwrap } from "@rp/api-client";
import { describe, expect, it } from "vitest";

import { expectNoContent } from "@/lib/no-content";

const noContent = () =>
  Promise.resolve({
    data: undefined,
    error: undefined,
    response: new Response(null, { status: 204 }),
  });

describe("expectNoContent", () => {
  it("accepts a 204 that unwrap rejects (deletes used to show an error on success)", async () => {
    await expect(unwrap(noContent())).rejects.toBeInstanceOf(ApiError);
    await expect(expectNoContent(noContent())).resolves.toBeUndefined();
  });

  it("still throws on an error response", async () => {
    const failed = Promise.resolve({
      error: { title: "Not found", status: 404, detail: "No such card." },
      response: new Response(null, { status: 404 }),
    });
    const error = await expectNoContent(failed).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(404);
  });
});
