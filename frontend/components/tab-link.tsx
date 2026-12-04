"use client";

import React, { useMemo } from "react";
import Link, { type LinkProps } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { parseIndex, tabPath } from "../lib/tab-path";

function resolveSlotFromPath(pathname: string | null): number {
  const m = pathname?.match(/^\/u\/(\d{1,2})(?:\/|$)/);
  const parsed = parseIndex(m?.[1]);
  return parsed ?? 0;
}

export function useSlotIndex(): number {
  const pathname = usePathname();
  return resolveSlotFromPath(pathname);
}

type TabLinkProps = Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href"> &
  Omit<LinkProps, "href"> & {
    href: string;
  };

export function TabLink({ href, ...rest }: TabLinkProps) {
  const slotIndex = useSlotIndex();
  const isExternal = /^(?:https?:\/\/|mailto:|#)/.test(href);
  const resolved = isExternal ? href : tabPath(href, slotIndex);
  return <Link href={resolved} {...rest} />;
}

export function useTabRouter() {
  const router = useRouter();
  const slotIndex = useSlotIndex();
  return useMemo(
    () => ({
      ...router,
      push: (href: string, options?: Parameters<typeof router.push>[1]) => {
        const resolved = /^(?:https?:\/\/|mailto:|#)/.test(href) ? href : tabPath(href, slotIndex);
        return router.push(resolved, options);
      },
      replace: (href: string, options?: Parameters<typeof router.replace>[1]) => {
        const resolved = /^(?:https?:\/\/|mailto:|#)/.test(href) ? href : tabPath(href, slotIndex);
        return router.replace(resolved, options);
      },
    }),
    [router, slotIndex],
  );
}
