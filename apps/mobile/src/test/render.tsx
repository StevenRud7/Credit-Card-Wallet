/**
 * Render a screen inside the app's providers and a real Expo Router stack, so Stack.Toolbar,
 * links and params work. `routes` maps file paths to components (see expo-router/testing-library).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { renderRouter } from "expo-router/testing-library";
import type { ComponentType, ReactNode } from "react";

export function testQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
}

export async function renderScreen(
  routes: Record<string, ComponentType>,
  options: { initialUrl?: string; client?: QueryClient } = {},
) {
  const client = options.client ?? testQueryClient();
  const Layout = () => (
    <QueryClientProvider client={client}>
      <Stack />
    </QueryClientProvider>
  );
  const result = await renderRouter(
    { _layout: Layout, ...routes },
    { initialUrl: options.initialUrl ?? "/" },
  );
  return { ...result, client };
}

export function Providers({ children, client }: { children: ReactNode; client?: QueryClient }) {
  return <QueryClientProvider client={client ?? testQueryClient()}>{children}</QueryClientProvider>;
}
