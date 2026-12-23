"use client";

import { unwrap } from "@rp/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CircleUser,
  Database,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  ScrollText,
  Settings,
  ShieldCheck,
  Sun,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { ME_QUERY_KEY, useMe, type Me } from "@/lib/auth";
import { useNotices } from "@/lib/notices";
import { unreadLabel } from "@rp/shared/reports";
import { isThemeChoice, useSavedTheme } from "@/lib/theme";

/** Menu rows: roomy enough to tap (44px on touch screens). */
const ITEM = "min-h-9 gap-2.5 px-2.5 pointer-coarse:min-h-11";

/** Unread notices (card data changes and reminders): a bell with a count that links to them
 * on the changelog page. */
function NoticesIndicator({ unread }: { unread: number }) {
  if (unread === 0) return null;
  const label = `${unread} unread ${unread === 1 ? "notice" : "notices"}`;
  return (
    <Button asChild variant="ghost" size="icon" className="relative size-10 rounded-full">
      <Link href="/changelog#your-cards" aria-label={label} title={label}>
        <Bell aria-hidden="true" className="size-[1.125rem]" />
        <span className="absolute top-1 right-0.5 min-w-4 rounded-full bg-primary px-1 text-[0.625rem] leading-4 font-semibold text-primary-foreground tabular-nums">
          {unreadLabel(unread)}
        </span>
      </Link>
    </Button>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0], parts.at(-1)] : [parts[0]];
  return (
    letters
      .map((p) => p?.[0] ?? "")
      .join("")
      .toUpperCase() || "?"
  );
}

function MenuLink({
  href,
  icon: Icon,
  children,
}: {
  href: string;
  icon: LucideIcon;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenuItem asChild className={ITEM}>
      <Link href={href}>
        <Icon aria-hidden="true" className="text-muted-foreground" />
        {children}
      </Link>
    </DropdownMenuItem>
  );
}

function ThemeChoices() {
  const { theme, choose } = useSavedTheme();
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel className="px-2.5 text-xs font-medium text-muted-foreground">
        Theme
      </DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={theme}
        onValueChange={(value) => {
          if (isThemeChoice(value)) choose(value);
        }}
      >
        <DropdownMenuRadioItem value="light" className={ITEM}>
          <Sun aria-hidden="true" className="text-muted-foreground" /> Light
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="dark" className={ITEM}>
          <Moon aria-hidden="true" className="text-muted-foreground" /> Dark
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="system" className={ITEM}>
          <Monitor aria-hidden="true" className="text-muted-foreground" /> Match device
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </DropdownMenuGroup>
  );
}

/** Links everyone can use: what changed and where the card data comes from. */
function InfoLinks({ unread }: { unread: number }) {
  return (
    <DropdownMenuGroup>
      <MenuLink href="/changelog" icon={ScrollText}>
        <span className="flex-1">Changelog</span>
        {unread > 0 ? (
          <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground tabular-nums">
            {unreadLabel(unread)}
          </span>
        ) : null}
      </MenuLink>
      <MenuLink href="/credits" icon={Database}>
        Data sources
      </MenuLink>
    </DropdownMenuGroup>
  );
}

function SignedInMenu({ me, unread }: { me: Me; unread: number }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const logout = useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/auth/logout")),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      router.push("/login");
    },
  });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-10 rounded-full"
          aria-label={`Account menu for ${me.display_name}`}
        >
          <span
            aria-hidden="true"
            className="flex size-8 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary ring-1 ring-primary/15"
          >
            {initials(me.display_name)}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-64 p-1.5">
        <DropdownMenuLabel className="px-2.5 py-2">
          <span className="block truncate text-sm font-semibold text-foreground">
            {me.display_name}
          </span>
          {me.email ? (
            <span className="block truncate text-xs font-normal text-muted-foreground">
              {me.email}
            </span>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <MenuLink href="/settings" icon={Settings}>
            Settings
          </MenuLink>
          <MenuLink href="/account" icon={CircleUser}>
            Account
          </MenuLink>
          {me.is_admin ? (
            <MenuLink href="/admin" icon={ShieldCheck}>
              Admin
            </MenuLink>
          ) : null}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <InfoLinks unread={unread} />
        <DropdownMenuSeparator />
        <ThemeChoices />
        {me.auth_mode === "accounts" ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className={ITEM}
              disabled={logout.isPending}
              onSelect={() => {
                logout.mutate();
              }}
            >
              <LogOut aria-hidden="true" className="text-muted-foreground" />
              Sign out
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Signed out (or the API is unreachable, `offerSignIn` false): sign-in links, info and theme. */
function SignedOutMenu({ offerSignIn }: { offerSignIn: boolean }) {
  return (
    <>
      {offerSignIn ? (
        <>
          <Button asChild variant="ghost" className="hidden sm:inline-flex">
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild className="hidden sm:inline-flex">
            <Link href="/register">Create account</Link>
          </Button>
        </>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-10 rounded-full" aria-label="Menu">
            <CircleUser aria-hidden="true" className="size-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={8} className="w-60 p-1.5">
          {offerSignIn ? (
            <>
              <DropdownMenuGroup>
                <MenuLink href="/login" icon={LogIn}>
                  Sign in
                </MenuLink>
                <MenuLink href="/register" icon={UserPlus}>
                  Create account
                </MenuLink>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
            </>
          ) : null}
          <InfoLinks unread={0} />
          <DropdownMenuSeparator />
          <ThemeChoices />
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

/**
 * Header account controls: the unread-notices bell and one menu holding settings, account,
 * changelog, data sources, admin (admins only), the theme and sign out. Signed out, it
 * offers sign in / create account instead.
 */
export function AccountMenu() {
  const me = useMe();
  const notices = useNotices();
  const unread = notices.data?.unread_count ?? 0;

  if (me.isPending) return <Skeleton className="size-8 rounded-full" aria-hidden="true" />;
  // API unreachable: keep the theme and info links reachable; pages show their own errors.
  if (me.isError) return <SignedOutMenu offerSignIn={false} />;
  if (me.data === null) return <SignedOutMenu offerSignIn />;
  return (
    <>
      <NoticesIndicator unread={unread} />
      <SignedInMenu me={me.data} unread={unread} />
    </>
  );
}
