/**
 * Jest mocks for native view modules that can't run in Node: Skia, Victory Native, Liquid
 * Glass, SF Symbols and SwiftUI controls. They render plain Views/Text so screens can be
 * tested for content, labels and behaviour.
 */
import type { ReactNode } from "react";
import type * as ReactNative from "react-native";

jest.mock("@shopify/react-native-skia", () => {
  const { View } = jest.requireActual<typeof ReactNative>("react-native");
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  const Nothing = () => null;
  const builder = () => {
    const b = { addRect: () => b, detach: () => ({}), build: () => ({}) };
    return b;
  };
  return {
    Canvas: ({ children }: { children?: ReactNode }) => (
      <View testID="skia-canvas">{children}</View>
    ),
    Group: Pass,
    Rect: Pass,
    RoundedRect: Pass,
    Path: Nothing,
    ImageSVG: Nothing,
    LinearGradient: Nothing,
    RadialGradient: Nothing,
    vec: (x: number, y: number) => ({ x, y }),
    Skia: {
      SVG: { MakeFromString: () => null },
      PathBuilder: { Make: builder },
      XYWHRect: (x: number, y: number, width: number, height: number) => ({ x, y, width, height }),
      RRectXY: (rect: unknown) => rect,
    },
  };
});

jest.mock("victory-native", () => {
  const { View } = jest.requireActual<typeof ReactNative>("react-native");
  return {
    CartesianChart: () => <View testID="chart" />,
    StackedBar: () => null,
    Bar: () => null,
    Line: () => null,
    Area: () => null,
    Pie: { Chart: () => null, Slice: () => null },
    PolarChart: () => <View testID="chart" />,
  };
});

jest.mock("expo-glass-effect", () => {
  const { View } = jest.requireActual<typeof ReactNative>("react-native");
  return {
    GlassView: View,
    GlassContainer: View,
    isLiquidGlassAvailable: () => false,
    isGlassEffectAPIAvailable: () => false,
  };
});

jest.mock("expo-symbols", () => {
  const { View } = jest.requireActual<typeof ReactNative>("react-native");
  return { SymbolView: View };
});

jest.mock("@expo/ui/swift-ui", () => {
  const RN = jest.requireActual<typeof ReactNative>("react-native");
  const Pass = ({ children }: { children?: ReactNode }) => <RN.View>{children}</RN.View>;
  return {
    Host: Pass,
    Picker: Pass,
    Text: ({ children }: { children?: ReactNode }) => <RN.Text>{children}</RN.Text>,
    Button: ({ label, onPress }: { label?: string; onPress?: () => void }) => (
      <RN.Pressable accessibilityRole="button" onPress={onPress}>
        <RN.Text>{label}</RN.Text>
      </RN.Pressable>
    ),
    Menu: Pass,
    ContextMenu: Object.assign(Pass, { Items: Pass, Trigger: Pass, Preview: Pass }),
    Toggle: Pass,
    Slider: () => null,
    Stepper: Pass,
    DatePicker: Pass,
    Section: Pass,
    Divider: () => null,
  };
});

jest.mock("@expo/ui/swift-ui/modifiers", () => new Proxy({}, { get: () => () => ({}) }));

jest.mock("@react-native-community/datetimepicker", () => {
  const { View } = jest.requireActual<typeof ReactNative>("react-native");
  const DateTimePicker = ({ accessibilityLabel }: { accessibilityLabel?: string }) => (
    <View accessibilityLabel={accessibilityLabel} />
  );
  return {
    __esModule: true,
    default: DateTimePicker,
    DateTimePickerAndroid: { open: jest.fn(), dismiss: jest.fn() },
  };
});

// Swipe rows render their actions inline, so tests can press them.
jest.mock("react-native-gesture-handler/ReanimatedSwipeable", () => {
  const { View } = jest.requireActual<typeof ReactNative>("react-native");
  const Swipeable = ({
    children,
    renderLeftActions,
    renderRightActions,
  }: {
    children?: ReactNode;
    renderLeftActions?: () => ReactNode;
    renderRightActions?: () => ReactNode;
  }) => (
    <View>
      {renderLeftActions?.()}
      {children}
      {renderRightActions?.()}
    </View>
  );
  return { __esModule: true, default: Swipeable };
});
