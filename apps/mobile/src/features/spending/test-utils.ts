/**
 * Test helpers for native header items. Stack.Toolbar buttons and menus and Stack.SearchBar
 * render as props on the native header config (not as pressable views), so tests drive them
 * through the same events the native side sends, with RNTL's (async) fireEvent.
 */
import { fireEvent, screen } from "expo-router/testing-library";

interface HostInstance {
  type: string;
  props: Record<string, unknown>;
}

interface MenuItem {
  type: string;
  title?: string;
  menuId?: string;
  state?: string;
  items?: MenuItem[];
  menu?: { items: MenuItem[] };
}

interface HeaderItem {
  accessibilityLabel?: string;
  title?: string;
  buttonId?: string;
  type: string;
  menu?: { items: MenuItem[] };
}

function hosts(type: string): HostInstance[] {
  return screen.container.queryAll((n) => n.type === type);
}

function headerItems(): { config: HostInstance; item: HeaderItem }[] {
  return hosts("RNSScreenStackHeaderConfig").flatMap((config) => {
    const left = (config.props.headerLeftBarButtonItems as HeaderItem[] | undefined) ?? [];
    const right = (config.props.headerRightBarButtonItems as HeaderItem[] | undefined) ?? [];
    return [...left, ...right].map((item) => ({ config, item }));
  });
}

function find(label: string) {
  return headerItems()
    .filter((h) => h.item.accessibilityLabel === label || h.item.title === label)
    .at(-1);
}

/** The header button or menu with this accessibility label (the top screen's). */
export function headerItem(label: string): HeaderItem | undefined {
  return find(label)?.item;
}

/** Press a Stack.Toolbar.Button by its accessibility label. */
export async function pressHeaderButton(label: string): Promise<void> {
  const match = find(label);
  if (!match?.item.buttonId) throw new Error(`No header button "${label}"`);
  await fireEvent(match.config as never, "pressHeaderBarButtonItem", {
    nativeEvent: { buttonId: match.item.buttonId },
  });
}

function findAction(items: MenuItem[], title: string): MenuItem | undefined {
  for (const it of items) {
    if (it.type === "action" && it.title === title) return it;
    const nested = it.items ?? it.menu?.items;
    const hit = nested ? findAction(nested, title) : undefined;
    if (hit) return hit;
  }
  return undefined;
}

/** Choose an action (by title, searched through submenus) in a header menu. */
export async function pressMenuAction(menuLabel: string, title: string): Promise<void> {
  const match = find(menuLabel);
  const action = match?.item.menu ? findAction(match.item.menu.items, title) : undefined;
  if (!match || !action?.menuId) throw new Error(`No menu action "${title}" in "${menuLabel}"`);
  await fireEvent(match.config as never, "pressHeaderBarButtonMenuItem", {
    nativeEvent: { menuId: action.menuId },
  });
}

/** Whether a menu action shows a checkmark. */
export function menuActionOn(menuLabel: string, title: string): boolean {
  const item = headerItem(menuLabel);
  return item?.menu ? findAction(item.menu.items, title)?.state === "on" : false;
}

/** Type into the native header search bar. */
export async function typeInSearchBar(text: string): Promise<void> {
  const bar = hosts("RNSSearchBar").at(-1);
  if (!bar) throw new Error("No search bar");
  await fireEvent(bar as never, "changeText", { nativeEvent: { text } });
}
