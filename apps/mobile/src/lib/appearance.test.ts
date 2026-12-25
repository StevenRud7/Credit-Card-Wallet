import * as SecureStore from "expo-secure-store";
import { Appearance } from "react-native";

import { restoreAppearance, setAppearance } from "@/lib/appearance";

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(() => Promise.resolve()),
}));

describe("appearance", () => {
  const setScheme = jest.spyOn(Appearance, "setColorScheme").mockImplementation(() => undefined);
  afterEach(() => {
    setScheme.mockClear();
  });

  it("applies and saves a choice; System hands control back to iOS", () => {
    setAppearance("dark");
    expect(setScheme).toHaveBeenLastCalledWith("dark");
    expect(SecureStore.setItemAsync).toHaveBeenLastCalledWith("rp.appearance", "dark");
    setAppearance("system");
    expect(setScheme).toHaveBeenLastCalledWith("unspecified");
  });

  it("restores a saved choice at launch, and ignores junk", async () => {
    jest.mocked(SecureStore.getItemAsync).mockResolvedValueOnce("light");
    await restoreAppearance();
    expect(setScheme).toHaveBeenLastCalledWith("light");
    setScheme.mockClear();
    jest.mocked(SecureStore.getItemAsync).mockResolvedValueOnce("purple");
    await restoreAppearance();
    expect(setScheme).not.toHaveBeenCalled();
  });
});
