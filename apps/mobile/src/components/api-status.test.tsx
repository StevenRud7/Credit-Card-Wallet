import { render, screen } from "@testing-library/react-native";

import { AttributionsView, HealthView } from "@/components/api-status";

describe("HealthView", () => {
  it("shows a connected API and its checks", async () => {
    await render(
      <HealthView
        apiUrl="http://localhost:8000"
        health={{
          state: "ok",
          data: {
            status: "ok",
            version: "0.1.0",
            app_env: "development",
            auth_mode: "dev_local",
            checks: { database: "ok", redis: "ok" },
          },
        }}
      />,
    );
    expect(screen.getByText("Connected")).toBeTruthy();
    expect(screen.getByText("database: ok")).toBeTruthy();
    expect(screen.getByText(/auth: dev_local/)).toBeTruthy();
  });

  it("explains how to fix an unreachable API", async () => {
    await render(<HealthView apiUrl="http://10.0.2.2:8000" health={{ state: "error" }} />);
    expect(screen.getByText(/Can't reach the API at http:\/\/10\.0\.2\.2:8000/)).toBeTruthy();
  });
});

describe("AttributionsView", () => {
  it("lists credited sources with license and modified status", async () => {
    await render(
      <AttributionsView
        attributions={{
          state: "ok",
          data: {
            disclaimer: "Data may differ.",
            attributions: [
              {
                slug: "opencard-db",
                upstream_name: "opencard-db",
                repo_url: "https://github.com/thedavidweng/opencard-db",
                copyright_holder: null,
                license: "CC BY 4.0",
                license_url: null,
                commit_sha: null,
                what_was_used: "Card records",
                modified: true,
                notes: null,
              },
            ],
          },
        }}
      />,
    );
    expect(screen.getByText("opencard-db — CC BY 4.0 (modified)")).toBeTruthy();
    expect(screen.getByText("Data may differ.")).toBeTruthy();
  });
});
