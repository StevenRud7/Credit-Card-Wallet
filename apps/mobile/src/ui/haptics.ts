/** Light, meaningful haptics (never for scrolling or plain navigation). */
import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

const on = Platform.OS === "ios" || Platform.OS === "android";

export const haptic = {
  /** A choice changed: segmented control, toggle, picker. */
  selection: () => {
    if (on) void Haptics.selectionAsync();
  },
  /** Something was saved or completed. */
  success: () => {
    if (on) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  },
  /** Something failed or was refused. */
  error: () => {
    if (on) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  },
  /** A deliberate press on a prominent control. */
  tap: () => {
    if (on) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  },
};
