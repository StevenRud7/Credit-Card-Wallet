/**
 * Sign in (accounts mode only). Email and password, then a two-factor code when it's on.
 * The bearer token goes to the keychain (expo-secure-store), never to plain storage.
 * Creating an account and resetting a password happen on the web for now.
 */
import { unwrap } from "@rp/api-client";
import { isRecoveryCode, isTotpCode, normalizeCode } from "@rp/shared/mfa";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type TextInputInstance,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/icon";
import { Section } from "@/ui/list";
import { errorMessage } from "@/ui/states";
import { Txt } from "@/ui/text";
import { SPACE, useTheme } from "@/ui/theme";

export default function SignInScreen() {
  const { colors } = useTheme();
  const session = useSession();
  const passwordRef = useRef<TextInputInstance>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const finish = async (token: string | null | undefined) => {
    if (!token) throw new Error("No token in the sign-in response.");
    haptic.success();
    await session.signIn(token);
  };

  const login = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/auth/login", {
          body: { email: email.trim(), password, client: "mobile" },
        }),
      ),
    onSuccess: async (res) => {
      if (res.mfa_required && res.mfa_token) {
        setChallenge(res.mfa_token);
        return;
      }
      await finish(res.token);
    },
    onError: (e) => {
      haptic.error();
      setError(errorMessage(e));
    },
  });
  const mfa = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/api/v1/auth/login/mfa", {
          body: { mfa_token: challenge ?? "", code: normalizeCode(code), client: "mobile" },
        }),
      ),
    onSuccess: (res) => finish(res.token),
    onError: (e) => {
      haptic.error();
      setError(errorMessage(e));
    },
  });

  const codeOk = isTotpCode(code) || isRecoveryCode(code);
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.hero}>
            <View style={[styles.logo, { backgroundColor: colors.tint }]}>
              <Icon
                name={{ ios: "creditcard.fill", android: "credit_card" }}
                size={30}
                color="#ffffff"
              />
            </View>
            <Txt variant="largeTitle" center>
              {challenge ? "Two-factor code" : "Sign in"}
            </Txt>
            <Txt variant="subheadline" color="secondaryLabel" center>
              {challenge
                ? "Enter the 6-digit code from your authenticator app, or a recovery code."
                : "Your cards, spending and plans. No bank links, no card numbers."}
            </Txt>
          </View>
          {challenge ? (
            <Section>
              <Field
                label="Code"
                value={code}
                onChangeText={(t) => {
                  setCode(t);
                  setError(null);
                }}
                autoFocus
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                keyboardType="number-pad"
                returnKeyType="go"
                onSubmitEditing={() => {
                  if (codeOk) mfa.mutate();
                }}
              />
            </Section>
          ) : (
            <Section>
              <Field
                label="Email"
                value={email}
                onChangeText={(t) => {
                  setEmail(t);
                  setError(null);
                }}
                autoCapitalize="none"
                autoComplete="email"
                textContentType="username"
                keyboardType="email-address"
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
              />
              <Field
                ref={passwordRef}
                label="Password"
                value={password}
                onChangeText={(t) => {
                  setPassword(t);
                  setError(null);
                }}
                secureTextEntry
                autoComplete="current-password"
                textContentType="password"
                returnKeyType="go"
                onSubmitEditing={() => {
                  if (email && password) login.mutate();
                }}
              />
            </Section>
          )}
          {error ? (
            <Txt variant="footnote" color="destructive" center accessibilityLiveRegion="polite">
              {error}
            </Txt>
          ) : null}
          {challenge ? (
            <View style={styles.actions}>
              <Button
                title="Verify"
                size="large"
                block
                loading={mfa.isPending}
                disabled={!codeOk}
                onPress={() => {
                  mfa.mutate();
                }}
              />
              <Button
                title="Start over"
                variant="plain"
                onPress={() => {
                  setChallenge(null);
                  setCode("");
                  setError(null);
                }}
                style={styles.center}
              />
            </View>
          ) : (
            <View style={styles.actions}>
              <Button
                title="Sign in"
                size="large"
                block
                loading={login.isPending}
                disabled={!email || !password}
                onPress={() => {
                  login.mutate();
                }}
              />
              <Txt variant="footnote" color="secondaryLabel" center>
                New here, or forgot your password? Use the website, then sign in here.
              </Txt>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: SPACE.lg, paddingTop: SPACE.section * 2, gap: SPACE.xxl },
  hero: { alignItems: "center", gap: SPACE.sm, paddingHorizontal: SPACE.lg },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 16,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACE.sm,
  },
  actions: { gap: SPACE.md },
  center: { alignSelf: "center" },
});
