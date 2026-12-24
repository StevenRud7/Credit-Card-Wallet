import { resolveApiUrl } from "@/lib/api-url";

describe("resolveApiUrl", () => {
  const dev = { dev: true, hostUri: "192.168.1.151:8081" };

  it("re-points a local address at the host Expo Go loaded the app from", () => {
    // A Hyper-V/WSL adapter IP the phone can't route to (the blank-screen bug).
    expect(resolveApiUrl({ ...dev, envUrl: "http://172.28.240.1:8000" })).toBe(
      "http://192.168.1.151:8000",
    );
    expect(resolveApiUrl({ ...dev, envUrl: "http://localhost:9000" })).toBe(
      "http://192.168.1.151:9000",
    );
    expect(resolveApiUrl({ ...dev, envUrl: undefined })).toBe("http://192.168.1.151:8000");
  });

  it("keeps public URLs, tunnels and production as configured", () => {
    expect(resolveApiUrl({ ...dev, envUrl: "https://api.example.com" })).toBe(
      "https://api.example.com",
    );
    expect(
      resolveApiUrl({ dev: true, hostUri: "abc-8081.exp.direct", envUrl: "http://10.0.0.5:8000" }),
    ).toBe("http://10.0.0.5:8000");
    expect(resolveApiUrl({ dev: false, hostUri: "192.168.1.151:8081", envUrl: "" })).toBe(
      "http://localhost:8000",
    );
    expect(resolveApiUrl({ dev: true, hostUri: undefined, envUrl: "http://10.0.2.2:8000" })).toBe(
      "http://10.0.2.2:8000",
    );
  });
});
