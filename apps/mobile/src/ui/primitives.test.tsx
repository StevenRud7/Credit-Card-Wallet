import { fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { CardArt } from "@/components/card-art";
import { Badge, Meter } from "@/ui/badge";
import { Button } from "@/ui/button";
import { LastVerified } from "@/ui/disclaimer";
import { Row, Section } from "@/ui/list";
import { Segmented } from "@/ui/segmented";
import { EmptyState } from "@/ui/states";
import { Stat } from "@/ui/stat";

describe("ui primitives", () => {
  it("renders a section of rows and presses one", async () => {
    const onPress = jest.fn();
    await render(
      <Section title="Details">
        <Row title="Annual fee" detail="$95" />
        <Row title="Open" accessory="chevron" onPress={onPress} />
      </Section>,
    );
    expect(screen.getByText("Details")).toBeTruthy();
    expect(screen.getByText("$95")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button"));
    expect(onPress).toHaveBeenCalled();
  });

  it("labels buttons, stats, meters and badges for VoiceOver", async () => {
    await render(
      <>
        <Button title="Save" onPress={jest.fn()} />
        <Stat label="Earned" value="$12.00" note="on $400.00 spent" />
        <Meter value={40} label="Minimum spend progress" />
        <Badge label="Apple Pay" tone="tint" />
        <EmptyState icon="creditcard" title="No cards yet" message="Add your first card." />
      </>,
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    expect(screen.getByLabelText("Earned: $12.00. on $400.00 spent")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Minimum spend progress" })).toBeTruthy();
    expect(screen.getByText("Apple Pay")).toBeTruthy();
    expect(screen.getByText("No cards yet")).toBeTruthy();
  });

  it("switches segments", async () => {
    const onChange = jest.fn();
    await render(
      <Segmented
        label="Period"
        value="a"
        onChange={onChange}
        options={[
          { value: "a", label: "Month" },
          { value: "b", label: "Year" },
        ]}
      />,
    );
    expect(screen.getByText("Year")).toBeTruthy();
  });

  it("keeps the Last verified badge inside narrow boxes", async () => {
    await render(<LastVerified date="2026-12-12" />);
    const text = screen.getByText("Last verified Dec 12, 2026");
    expect(StyleSheet.flatten(text.props.style)).toMatchObject({ flexShrink: 1 });
    const badge = screen.toJSON() as { props: { style: unknown } } | null;
    expect(StyleSheet.flatten(badge?.props.style as never)).toMatchObject({ maxWidth: "100%" });
  });

  it("describes the card art without issuer imagery", async () => {
    await render(
      <CardArt
        name="Apple Card"
        issuer="Goldman Sachs Bank USA"
        network="Mastercard"
        color="#d4d6db"
      />,
    );
    expect(
      screen.getByRole("image", { name: "Apple Card by Goldman Sachs Bank USA, Mastercard" }),
    ).toBeTruthy();
  });
});
