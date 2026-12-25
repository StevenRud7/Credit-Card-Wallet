import { fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { CardArt } from "@/components/card-art";

const SAPPHIRE = {
  name: "Sapphire Reserve",
  issuer: "Chase",
  network: "Visa",
  color: "#1f3a68",
  annualFeeCents: 79500,
};

function artStyle() {
  return StyleSheet.flatten(screen.getByRole("image").props.style) as Record<string, unknown>;
}

async function layout(width: number) {
  await fireEvent(screen.getByRole("image"), "layout", {
    nativeEvent: { layout: { width, height: width / 1.586, x: 0, y: 0 } },
  });
}

describe("CardArt", () => {
  it("paints its own background, so it shows before layout and without Skia", async () => {
    await render(<CardArt {...SAPPHIRE} />);
    const style = artStyle();
    expect(style.backgroundColor).toMatch(/^#[0-9a-f]{6}$/i);
    expect(style.backgroundImage).toMatch(/linear-gradient\(/);
    // React Native has no repeating gradients: metal streaks are drawn by Skia instead.
    expect(style.backgroundImage).not.toMatch(/repeating/);
  });

  it("keeps thumbnails canvas-free; full cards add Skia detail after layout", async () => {
    await render(<CardArt {...SAPPHIRE} size="sm" />);
    await layout(48);
    expect(screen.queryByTestId("skia-canvas")).toBeNull();

    await render(<CardArt {...SAPPHIRE} />);
    await layout(320);
    expect(screen.getByTestId("skia-canvas")).toBeTruthy(); // metal: brushed streaks
  });
});
